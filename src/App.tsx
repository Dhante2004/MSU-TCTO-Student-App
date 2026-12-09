import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  Building2,
  GraduationCap,
  Landmark,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import {
  cacheSnapshotData,
  getOrCreateDeviceId,
  loadOfflineSnapshot,
  syncPendingQueueToFirestore,
} from './lib/offlineSync';
import {
  FULL_ADMIN_PERMISSIONS,
  fetchOrgMembers,
  seedSampleUniversityData,
} from './lib/firestoreService';
import { buildQrPassPayload } from './lib/qrTools';
import {
  createInitialDemoDataset,
  type DemoAccountId,
  type DemoDataset,
} from './lib/demoData';
import {
  formatPeso,
  sanitizeId,
  SUPER_ADMIN_EMAIL,
  type AcademicTerm,
  type Announcement,
  type AuditLog,
  type FeeAssessment,
  type OfflinePendingTransaction,
  type Organization,
  type OrganizationMember,
  type OrgPermissions,
  type PaymentTransaction,
  type RosterStudent,
  type StudentClearance,
  type StudentFeedback,
  type StudentPrivateInfo,
  type StudentPublicProfile,
  type TransactionConflict,
  type WorkspaceInterface,
} from './types/app';
import { StudentInterface } from './components/StudentInterface';
import { OrganizationInterface } from './components/OrganizationInterface';
import { OsrInterface } from './components/OsrInterface';
import { DolphinAssistant } from './components/DolphinAssistant';

function applyDemoQueueSync(
  dataset: DemoDataset,
  itemsToSync: OfflinePendingTransaction[],
  actor: User,
  actorRole: 'ORG_OFFICER' | 'OSR'
): {
  nextDataset: DemoDataset;
  syncedPaidCount: number;
  flaggedConflictCount: number;
  failedCount: number;
} {
  let clearances = [...dataset.clearances];
  let transactions = [...dataset.transactions];
  let conflicts = [...dataset.conflicts];
  let auditLogs = [...dataset.auditLogs];
  const syncedIds = new Set<string>();

  let syncedPaidCount = 0;
  let flaggedConflictCount = 0;

  for (const item of itemsToSync) {
    const clearanceId = sanitizeId(`${item.termId}_${item.studentId}_${item.feeId}`);
    const existingClr = clearances.find((c) => c.id === clearanceId);
    const feeDoc = dataset.assessments.find((f) => f.id === item.feeId);

    const amountMatches =
      feeDoc && feeDoc.status === 'authorized' && feeDoc.amountCentavos === item.amountCentavos;
    const isDuplicate = Boolean(existingClr && existingClr.status === 'PAID');

    if (isDuplicate || !amountMatches) {
      const conflictId = sanitizeId(`CONF_${item.id}`);
      const reason = isDuplicate ? 'DUPLICATE_OFFLINE_PAYMENT' : 'AMOUNT_MISMATCH';

      const newTx: PaymentTransaction = {
        id: item.id,
        idempotencyKey: item.idempotencyKey,
        termId: item.termId,
        studentUid: item.studentUid,
        studentId: item.studentId,
        studentName: item.studentName,
        orgId: item.orgId,
        orgName: item.orgName,
        feeId: item.feeId,
        feeTitle: item.feeTitle,
        amountCentavos: item.amountCentavos,
        paymentMethod: 'PHYSICAL_CASH',
        status: 'NEEDS REVIEW',
        collectedByUid: item.collectedByUid,
        collectedByName: item.collectedByName,
        orgViewerUids: item.orgViewerUids,
        deviceId: item.deviceId,
        recordedOffline: item.recordedOffline,
        clientRecordedAt: item.clientRecordedAt,
        conflictId,
      };
      transactions = [newTx, ...transactions.filter((t) => t.id !== newTx.id)];

      const newConflict: TransactionConflict = {
        id: conflictId,
        txId: item.id,
        existingTxId: existingClr?.txId || 'N/A',
        clearanceId,
        termId: item.termId,
        orgId: item.orgId,
        studentId: item.studentId,
        studentName: item.studentName,
        feeId: item.feeId,
        feeTitle: item.feeTitle,
        amountCentavos: item.amountCentavos,
        reason,
        status: 'OPEN',
        orgViewerUids: item.orgViewerUids,
      };
      conflicts = [newConflict, ...conflicts];

      auditLogs = [
        {
          id: `LOG_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          actorUid: actor.uid,
          actorEmail: actor.email || '',
          actorRole,
          action: 'OFFLINE_SYNC_CONFLICT',
          targetCollection: 'transactionConflicts',
          targetId: conflictId,
          summary: `Flagged ${item.id} (${item.studentId}) as NEEDS REVIEW: ${reason}`,
        },
        ...auditLogs,
      ];

      syncedIds.add(item.id);
      flaggedConflictCount += 1;
    } else {
      const paidTx: PaymentTransaction = {
        id: item.id,
        idempotencyKey: item.idempotencyKey,
        termId: item.termId,
        studentUid: item.studentUid,
        studentId: item.studentId,
        studentName: item.studentName,
        orgId: item.orgId,
        orgName: item.orgName,
        feeId: item.feeId,
        feeTitle: item.feeTitle,
        amountCentavos: item.amountCentavos,
        paymentMethod: 'PHYSICAL_CASH',
        status: 'PAID',
        collectedByUid: item.collectedByUid,
        collectedByName: item.collectedByName,
        orgViewerUids: item.orgViewerUids,
        deviceId: item.deviceId,
        recordedOffline: item.recordedOffline,
        clientRecordedAt: item.clientRecordedAt,
      };
      transactions = [paidTx, ...transactions.filter((t) => t.id !== paidTx.id)];

      const newClr: StudentClearance = {
        id: clearanceId,
        termId: item.termId,
        studentId: item.studentId,
        studentUid: item.studentUid,
        orgId: item.orgId,
        feeId: item.feeId,
        amountCentavos: item.amountCentavos,
        status: 'PAID',
        txId: item.id,
        idempotencyKey: item.idempotencyKey,
        orgViewerUids: item.orgViewerUids,
        paidAt: new Date().toISOString(),
      };
      clearances = [newClr, ...clearances.filter((c) => c.id !== clearanceId)];

      auditLogs = [
        {
          id: `LOG_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          actorUid: actor.uid,
          actorEmail: actor.email || '',
          actorRole,
          action: 'OFFLINE_CASH_VALIDATED',
          targetCollection: 'transactions',
          targetId: item.id,
          summary: `Validated physical cash tx ${item.id} for ${item.studentId} (${item.feeTitle})`,
        },
        ...auditLogs,
      ];

      syncedIds.add(item.id);
      syncedPaidCount += 1;
    }
  }

  return {
    nextDataset: {
      ...dataset,
      clearances,
      transactions,
      conflicts,
      auditLogs,
      pendingQueue: dataset.pendingQueue.filter((q) => !syncedIds.has(q.id)),
    },
    syncedPaidCount,
    flaggedConflictCount,
    failedCount: 0,
  };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);

  // Interactive Demo Sandbox Mode
  const [demoMode, setDemoMode] = useState(false);
  const [demoDataset, setDemoDataset] = useState<DemoDataset | null>(null);
  const [demoPreviewCards, setDemoPreviewCards] = useState<DemoDataset['accounts']>([]);
  const [activeDemoAccountId, setActiveDemoAccountId] =
    useState<DemoAccountId>('student_nur');
  const [startingDemo, setStartingDemo] = useState(false);

  const [activeInterface, setActiveInterface] = useState<WorkspaceInterface>('student');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulateOffline, setSimulateOffline] = useState(false);
  const isOnline = browserOnline && !simulateOffline;

  const [deviceId, setDeviceId] = useState('DEV-LOCAL');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [seedingUat, setSeedingUat] = useState(false);

  // Live Domain datasets (synced between Firestore & IndexedDB)
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [studentProfile, setStudentProfile] = useState<StudentPublicProfile | null>(null);
  const [studentPrivate, setStudentPrivate] = useState<StudentPrivateInfo | null>(null);
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [myMemberships, setMyMemberships] = useState<Record<string, OrganizationMember>>({});
  const [assessments, setAssessments] = useState<FeeAssessment[]>([]);
  const [clearances, setClearances] = useState<StudentClearance[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [conflicts, setConflicts] = useState<TransactionConflict[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [feedbackList, setFeedbackList] = useState<StudentFeedback[]>([]);
  const [pendingQueue, setPendingQueue] = useState<OfflinePendingTransaction[]>([]);

  const isOsrAdmin = useMemo(() => {
    if (!user) return false;
    const isSuper = Boolean(user.emailVerified && user.email === SUPER_ADMIN_EMAIL);
    return isSuper || isAdminDoc;
  }, [user, isAdminDoc]);

  // Apply light/dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Network listeners + IndexedDB bootstrap + initial demo persona cards
  useEffect(() => {
    testConnection();
    getOrCreateDeviceId().then(setDeviceId);
    createInitialDemoDataset().then((ds) => {
      setDemoPreviewCards(ds.accounts);
    });
    loadOfflineSnapshot().then((snap) => {
      if (snap.terms.length) setTerms(snap.terms);
      if (snap.roster.length) setRoster(snap.roster);
      if (snap.assessments.length) setAssessments(snap.assessments);
      if (snap.clearances.length) setClearances(snap.clearances);
      if (snap.transactions.length) setTransactions(snap.transactions);
      if (snap.organizations.length) setOrganizations(snap.organizations);
      if (snap.announcements.length) setAnnouncements(snap.announcements);
      setPendingQueue(snap.pendingQueue);
      setLastSyncedAt(snap.lastSyncedAt);
      setLoadingData(false);
    });

    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setDemoMode(false);
        try {
          const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
          setIsAdminDoc(adminSnap.exists());
        } catch {
          setIsAdminDoc(false);
        }
      } else {
        setIsAdminDoc(false);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Auto-seed December 2026 UAT data on first OSR Admin login if empty
  useEffect(() => {
    if (demoMode || !user || !isOsrAdmin || !isOnline) return;
    let cancelled = false;
    const ensureSeeded = async () => {
      try {
        const snap = await getDoc(doc(db, 'academicTerms', '2026-2027-2S'));
        if (!snap.exists() && !cancelled) {
          setSeedingUat(true);
          await seedSampleUniversityData(user);
        }
      } catch {
        // Ignore if offline
      } finally {
        if (!cancelled) setSeedingUat(false);
      }
    };
    ensureSeeded();
    return () => {
      cancelled = true;
    };
  }, [demoMode, user, isOsrAdmin, isOnline]);

  // Firestore real-time listeners gated on authenticated verified user (disabled in Demo Mode)
  useEffect(() => {
    if (demoMode || !user || !user.emailVerified) return;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'academicTerms'), where('status', 'in', ['upcoming', 'active', 'closed'])),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as AcademicTerm);
          setTerms(rows);
          cacheSnapshotData({ terms: rows });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'academicTerms')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'students', user.uid),
        (snap) => {
          setStudentProfile(snap.exists() ? (snap.data() as StudentPublicProfile) : null);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `students/${user.uid}`)
      )
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'students', user.uid, 'private', 'info'),
        (snap) => {
          setStudentPrivate(snap.exists() ? (snap.data() as StudentPrivateInfo) : null);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `students/${user.uid}/private/info`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'studentRoster'), where('isCollectionActive', '==', true)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as RosterStudent);
          setRoster(rows);
          cacheSnapshotData({ roster: rows });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'studentRoster')
      )
    );

    if (isOsrAdmin) {
      unsubs.push(
        onSnapshot(
          collection(db, 'organizations'),
          (snap) => {
            const rows = snap.docs.map((d) => d.data() as Organization);
            setOrganizations(rows);
            cacheSnapshotData({ organizations: rows });
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'organizations')
        )
      );
    } else {
      let approvedList: Organization[] = [];
      let myOrgList: Organization[] = [];
      const mergeOrgs = () => {
        const map = new Map<string, Organization>();
        [...approvedList, ...myOrgList].forEach((o) => map.set(o.id, o));
        const rows = Array.from(map.values());
        setOrganizations(rows);
        cacheSnapshotData({ organizations: rows });
      };
      unsubs.push(
        onSnapshot(
          query(collection(db, 'organizations'), where('status', '==', 'approved')),
          (snap) => {
            approvedList = snap.docs.map((d) => d.data() as Organization);
            mergeOrgs();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'organizations')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'organizations'), where('officerUids', 'array-contains', user.uid)),
          (snap) => {
            myOrgList = snap.docs.map((d) => d.data() as Organization);
            mergeOrgs();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'organizations')
        )
      );
    }

    unsubs.push(
      onSnapshot(
        query(collection(db, 'feeAssessments'), where('status', '==', 'authorized')),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as FeeAssessment);
          setAssessments(rows);
          cacheSnapshotData({ assessments: rows });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'feeAssessments')
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'announcements'),
          where('category', 'in', ['enrollment', 'clearance', 'organization', 'general'])
        ),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as Announcement);
          setAnnouncements(rows);
          cacheSnapshotData({ announcements: rows });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
      )
    );

    if (isOsrAdmin) {
      unsubs.push(
        onSnapshot(
          collection(db, 'studentClearances'),
          (snap) => {
            const rows = snap.docs.map((d) => d.data() as StudentClearance);
            setClearances(rows);
            cacheSnapshotData({ clearances: rows });
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'studentClearances')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'transactions'),
          (snap) => {
            const rows = snap.docs.map((d) => d.data() as PaymentTransaction);
            setTransactions(rows);
            cacheSnapshotData({ transactions: rows });
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'transactionConflicts'),
          (snap) => setConflicts(snap.docs.map((d) => d.data() as TransactionConflict)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'transactionConflicts')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'auditLogs'),
          (snap) => setAuditLogs(snap.docs.map((d) => d.data() as AuditLog)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
        )
      );
      unsubs.push(
        onSnapshot(
          collection(db, 'feedback'),
          (snap) => setFeedbackList(snap.docs.map((d) => d.data() as StudentFeedback)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'feedback')
        )
      );
    } else {
      let stuClr: StudentClearance[] = [];
      let orgClr: StudentClearance[] = [];
      const mergeClr = () => {
        const m = new Map<string, StudentClearance>();
        [...stuClr, ...orgClr].forEach((c) => m.set(c.id, c));
        const rows = Array.from(m.values());
        setClearances(rows);
        cacheSnapshotData({ clearances: rows });
      };
      unsubs.push(
        onSnapshot(
          query(collection(db, 'studentClearances'), where('studentUid', '==', user.uid)),
          (snap) => {
            stuClr = snap.docs.map((d) => d.data() as StudentClearance);
            mergeClr();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'studentClearances')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'studentClearances'), where('orgViewerUids', 'array-contains', user.uid)),
          (snap) => {
            orgClr = snap.docs.map((d) => d.data() as StudentClearance);
            mergeClr();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'studentClearances')
        )
      );

      let stuTx: PaymentTransaction[] = [];
      let orgTx: PaymentTransaction[] = [];
      const mergeTx = () => {
        const m = new Map<string, PaymentTransaction>();
        [...stuTx, ...orgTx].forEach((t) => m.set(t.id, t));
        const rows = Array.from(m.values());
        setTransactions(rows);
        cacheSnapshotData({ transactions: rows });
      };
      unsubs.push(
        onSnapshot(
          query(collection(db, 'transactions'), where('studentUid', '==', user.uid)),
          (snap) => {
            stuTx = snap.docs.map((d) => d.data() as PaymentTransaction);
            mergeTx();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'transactions'), where('orgViewerUids', 'array-contains', user.uid)),
          (snap) => {
            orgTx = snap.docs.map((d) => d.data() as PaymentTransaction);
            mergeTx();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'feedback'), where('studentUid', '==', user.uid)),
          (snap) => setFeedbackList(snap.docs.map((d) => d.data() as StudentFeedback)),
          (err) => handleFirestoreError(err, OperationType.LIST, 'feedback')
        )
      );
    }

    setLastSyncedAt(new Date().toISOString());

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [demoMode, user, isOsrAdmin]);

  // Fetch membership permissions in Live Mode
  useEffect(() => {
    if (demoMode || !user || !isOnline || organizations.length === 0) return;
    const myOrgs = organizations.filter((o) => o.officerUids.includes(user.uid));
    if (myOrgs.length === 0) return;

    Promise.all(
      myOrgs.map(async (org) => {
        try {
          const list = await fetchOrgMembers(org.id);
          return list.find((m) => m.uid === user.uid) || null;
        } catch {
          return null;
        }
      })
    ).then((results) => {
      const map: Record<string, OrganizationMember> = {};
      results.forEach((m) => {
        if (m) map[m.orgId] = m;
      });
      setMyMemberships(map);
    });
  }, [demoMode, user, isOnline, organizations]);

  // Demo account resolution
  const activeDemoAccount = useMemo(() => {
    if (!demoMode || !demoDataset) return null;
    return (
      demoDataset.accounts.find((a) => a.id === activeDemoAccountId) ||
      demoDataset.accounts[0] ||
      null
    );
  }, [demoMode, demoDataset, activeDemoAccountId]);

  const effectiveUser = demoMode ? activeDemoAccount?.user || null : user;
  const effectiveIsOsrAdmin = demoMode ? Boolean(activeDemoAccount?.isOsrAdmin) : isOsrAdmin;
  const effectiveTerms = demoMode && demoDataset ? demoDataset.terms : terms;
  const effectiveOrganizations =
    demoMode && demoDataset ? demoDataset.organizations : organizations;
  const effectiveRoster = demoMode && demoDataset ? demoDataset.roster : roster;
  const effectiveAssessments =
    demoMode && demoDataset ? demoDataset.assessments : assessments;
  const effectiveClearances =
    demoMode && demoDataset ? demoDataset.clearances : clearances;
  const effectiveTransactions =
    demoMode && demoDataset ? demoDataset.transactions : transactions;
  const effectiveConflicts = demoMode && demoDataset ? demoDataset.conflicts : conflicts;
  const effectiveAuditLogs = demoMode && demoDataset ? demoDataset.auditLogs : auditLogs;
  const effectiveAnnouncements =
    demoMode && demoDataset ? demoDataset.announcements : announcements;
  const effectiveFeedbackList =
    demoMode && demoDataset ? demoDataset.feedbackList : feedbackList;
  const effectivePendingQueue =
    demoMode && demoDataset ? demoDataset.pendingQueue : pendingQueue;
  const effectiveProfile = demoMode
    ? activeDemoAccount?.studentProfile || null
    : studentProfile;
  const effectivePrivate = demoMode
    ? activeDemoAccount?.studentPrivate || null
    : studentPrivate;

  const effectiveMyMemberships = useMemo(() => {
    if (!demoMode || !demoDataset || !activeDemoAccount) return myMemberships;
    const map: Record<string, OrganizationMember> = {};
    Object.entries(demoDataset.membersByOrg).forEach(([orgId, list]) => {
      const match = list.find((m) => m.uid === activeDemoAccount.user.uid);
      if (match) map[orgId] = match;
    });
    return map;
  }, [demoMode, demoDataset, activeDemoAccount, myMemberships]);

  // Automatic synchronization when connectivity returns
  const triggerAutoSync = useCallback(async () => {
    if (!isOnline || effectivePendingQueue.length === 0) return;
    if (demoMode) {
      if (!demoDataset || !activeDemoAccount) return;
      const res = applyDemoQueueSync(
        demoDataset,
        demoDataset.pendingQueue,
        activeDemoAccount.user,
        activeDemoAccount.isOsrAdmin ? 'OSR' : 'ORG_OFFICER'
      );
      setDemoDataset(res.nextDataset);
      setLastSyncedAt(new Date().toISOString());
      return;
    }
    if (!user) return;
    try {
      const res = await syncPendingQueueToFirestore({
        uid: user.uid,
        email: user.email || '',
        role: isOsrAdmin ? 'OSR' : 'ORG_OFFICER',
      });
      setPendingQueue(res.remainingQueue);
      setLastSyncedAt(new Date().toISOString());
    } catch {
      // Errors remain safely in pendingQueue for retry
    }
  }, [isOnline, effectivePendingQueue.length, demoMode, demoDataset, activeDemoAccount, user, isOsrAdmin]);

  const prevOnlineRef = useRef(isOnline);
  useEffect(() => {
    const transitionedOnline = !prevOnlineRef.current && isOnline;
    prevOnlineRef.current = isOnline;
    if (!isOnline || effectivePendingQueue.length === 0 || !effectiveUser) return;
    if (demoMode && !transitionedOnline) return;
    triggerAutoSync();
  }, [isOnline, effectivePendingQueue.length, effectiveUser, demoMode, triggerAutoSync]);

  const activeTerm = useMemo(
    () => effectiveTerms.find((t) => t.status === 'active') || effectiveTerms[0] || null,
    [effectiveTerms]
  );

  // Start or switch Demo Mode
  const startDemoMode = async (accountId: DemoAccountId = 'student_nur') => {
    setStartingDemo(true);
    try {
      const dataset = demoDataset || (await createInitialDemoDataset());
      const preset = dataset.accounts.find((a) => a.id === accountId) || dataset.accounts[0];
      setDemoDataset(dataset);
      setActiveDemoAccountId(preset.id);
      setActiveInterface(preset.defaultInterface);
      setDemoMode(true);
      setLastSyncedAt(new Date().toISOString());
    } finally {
      setStartingDemo(false);
    }
  };

  const switchDemoAccount = (accountId: DemoAccountId) => {
    if (!demoDataset) return;
    const preset = demoDataset.accounts.find((a) => a.id === accountId);
    if (!preset) return;
    setActiveDemoAccountId(preset.id);
    setActiveInterface(preset.defaultInterface);
  };

  const resetDemoDataset = async () => {
    const fresh = await createInitialDemoDataset();
    setDemoDataset(fresh);
    const preset = fresh.accounts.find((a) => a.id === activeDemoAccountId) || fresh.accounts[0];
    setActiveDemoAccountId(preset.id);
    setActiveInterface(preset.defaultInterface);
    setLastSyncedAt(new Date().toISOString());
  };

  // Demo action handlers for all 3 interfaces
  const studentDemoHandlers = useMemo(() => {
    if (!demoMode || !demoDataset || !activeDemoAccount) return undefined;
    return {
      onSaveProfile: async (input: {
        studentId: string;
        fullName: string;
        college: string;
        program: string;
        yearLevel: string;
        phone: string;
        address: string;
      }) => {
        const cleanId = input.studentId.trim();
        const qrPassCode = await buildQrPassPayload(cleanId, activeDemoAccount.user.uid);
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const nextAccounts = prev.accounts.map((acc) =>
            acc.id === activeDemoAccount.id
              ? {
                  ...acc,
                  label: input.fullName.trim(),
                  studentProfile: {
                    ...acc.studentProfile,
                    studentId: cleanId,
                    fullName: input.fullName.trim(),
                    college: input.college.trim(),
                    program: input.program.trim(),
                    yearLevel: input.yearLevel.trim(),
                    qrPassCode,
                  },
                  studentPrivate: {
                    ...acc.studentPrivate,
                    phone: input.phone.trim(),
                    address: input.address.trim(),
                  },
                }
              : acc
          );
          const nextRoster = prev.roster.map((r) =>
            r.studentUid === activeDemoAccount.user.uid
              ? {
                  ...r,
                  studentId: cleanId,
                  fullName: input.fullName.trim(),
                  college: input.college.trim(),
                  program: input.program.trim(),
                  yearLevel: input.yearLevel.trim(),
                  qrPassCode,
                }
              : r
          );
          return { ...prev, accounts: nextAccounts, roster: nextRoster };
        });
      },
      onSubmitFeedback: async (
        targetOrg: { id: string; name: string; officerUids: string[] },
        input: { subject: string; message: string; category: StudentFeedback['category'] }
      ) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const nextFb: StudentFeedback = {
            id: `FB_DEMO_${Date.now().toString(36).toUpperCase()}`,
            studentUid: activeDemoAccount.user.uid,
            studentId: activeDemoAccount.studentProfile.studentId,
            studentName: activeDemoAccount.studentProfile.fullName,
            orgId: targetOrg.id,
            orgName: targetOrg.name,
            subject: input.subject.trim(),
            message: input.message.trim(),
            category: input.category,
            status: 'open',
            orgViewerUids: targetOrg.officerUids.slice(0, 25),
          };
          return { ...prev, feedbackList: [nextFb, ...prev.feedbackList] };
        });
      },
    };
  }, [demoMode, demoDataset, activeDemoAccount]);

  const orgDemoHandlers = useMemo(() => {
    if (!demoMode || !demoDataset || !activeDemoAccount) return undefined;
    return {
      onRecordCash: async (
        item: OfflinePendingTransaction,
        forceOfflineDuplicateTest: boolean
      ): Promise<{ mode: 'offline' | 'paid' | 'conflict'; message: string }> => {
        const queuedDataset: DemoDataset = {
          ...demoDataset,
          pendingQueue: [...demoDataset.pendingQueue, item],
        };
        if (isOnline && !forceOfflineDuplicateTest) {
          const syncRes = applyDemoQueueSync(
            queuedDataset,
            queuedDataset.pendingQueue,
            activeDemoAccount.user,
            activeDemoAccount.isOsrAdmin ? 'OSR' : 'ORG_OFFICER'
          );
          setDemoDataset(syncRes.nextDataset);
          setLastSyncedAt(new Date().toISOString());
          if (syncRes.flaggedConflictCount > 0) {
            return {
              mode: 'conflict',
              message:
                'Recorded & flagged NEEDS REVIEW due to conflicting server clearance. Sent to OSR Conflict Queue.',
            };
          }
          return {
            mode: 'paid',
            message: `Confirmed ${formatPeso(item.amountCentavos)} physical cash from ${item.studentName}. Status: PAID.`,
          };
        }
        setDemoDataset(queuedDataset);
        return {
          mode: 'offline',
          message: `Saved offline on ${item.deviceId} (${item.id}). Status: PENDING SYNC until synchronized.`,
        };
      },
      onManualSync: async () => {
        const syncRes = applyDemoQueueSync(
          demoDataset,
          demoDataset.pendingQueue,
          activeDemoAccount.user,
          activeDemoAccount.isOsrAdmin ? 'OSR' : 'ORG_OFFICER'
        );
        setDemoDataset(syncRes.nextDataset);
        setLastSyncedAt(new Date().toISOString());
        return {
          syncedPaidCount: syncRes.syncedPaidCount,
          flaggedConflictCount: syncRes.flaggedConflictCount,
          failedCount: syncRes.failedCount,
        };
      },
      onSaveMember: async (
        org: Organization,
        memberInput: {
          uid: string;
          fullName: string;
          roleTitle: string;
          status: 'active' | 'revoked';
          permissions: OrgPermissions;
        }
      ) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const uid = memberInput.uid.trim();
          const existingList = prev.membersByOrg[org.id] || [];
          const nextMember: OrganizationMember = {
            uid,
            orgId: org.id,
            fullName: memberInput.fullName.trim(),
            roleTitle: memberInput.roleTitle.trim(),
            status: memberInput.status,
            permissions: memberInput.permissions,
            orgAdminUids: existingList
              .filter((m) => m.permissions.canManageMembers)
              .map((m) => m.uid),
            grantedByUid: activeDemoAccount.user.uid,
          };
          const filtered = existingList.filter((m) => m.uid !== uid);
          const nextOrgs = prev.organizations.map((o) =>
            o.id === org.id
              ? {
                  ...o,
                  officerUids: o.officerUids.includes(uid)
                    ? o.officerUids
                    : [...o.officerUids, uid],
                }
              : o
          );
          return {
            ...prev,
            organizations: nextOrgs,
            membersByOrg: {
              ...prev.membersByOrg,
              [org.id]: [...filtered, nextMember],
            },
          };
        });
      },
      onUpdateProfile: async (
        orgId: string,
        updates: { description: string; contactEmail: string }
      ) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            organizations: prev.organizations.map((o) =>
              o.id === orgId
                ? {
                    ...o,
                    description: updates.description.trim(),
                    contactEmail: updates.contactEmail.trim(),
                  }
                : o
            ),
          };
        });
      },
      onPostAnnouncement: async (input: {
        orgId: string;
        orgName: string;
        title: string;
        body: string;
        category: Announcement['category'];
        isPinned: boolean;
      }) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const newAnn: Announcement = {
            id: `ANN_DEMO_${Date.now().toString(36).toUpperCase()}`,
            orgId: input.orgId,
            orgName: input.orgName,
            title: input.title.trim(),
            body: input.body.trim(),
            category: input.category,
            authorUid: activeDemoAccount.user.uid,
            authorName: activeDemoAccount.user.displayName || 'Officer',
            isPinned: input.isPinned,
          };
          return { ...prev, announcements: [newAnn, ...prev.announcements] };
        });
      },
      onRespondFeedback: async (
        feedbackId: string,
        status: StudentFeedback['status'],
        response: string
      ) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            feedbackList: prev.feedbackList.map((f) =>
              f.id === feedbackId
                ? {
                    ...f,
                    status,
                    response: response.trim(),
                    respondedByUid: activeDemoAccount.user.uid,
                  }
                : f
            ),
          };
        });
      },
      onApplyOrg: async (input: {
        code: string;
        name: string;
        category: Organization['category'];
        collegeScope: string;
        description: string;
        contactEmail: string;
      }) => {
        const orgId = sanitizeId(`ORG_${input.code}_${Date.now().toString(36)}`);
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const newOrg: Organization = {
            id: orgId,
            code: input.code.trim().toUpperCase(),
            name: input.name.trim(),
            category: input.category,
            collegeScope: input.collegeScope.trim(),
            description: input.description.trim(),
            contactEmail: input.contactEmail.trim(),
            status: 'pending_approval',
            applicantUid: activeDemoAccount.user.uid,
            officerUids: [activeDemoAccount.user.uid],
          };
          const founderMember: OrganizationMember = {
            uid: activeDemoAccount.user.uid,
            orgId,
            fullName: activeDemoAccount.user.displayName || 'Lead Officer',
            roleTitle: 'Founding Officer',
            status: 'active',
            permissions: { ...FULL_ADMIN_PERMISSIONS },
            orgAdminUids: [activeDemoAccount.user.uid],
            grantedByUid: activeDemoAccount.user.uid,
          };
          return {
            ...prev,
            organizations: [...prev.organizations, newOrg],
            membersByOrg: {
              ...prev.membersByOrg,
              [orgId]: [founderMember],
            },
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'ORG_OFFICER',
                action: 'ORG_APPLICATION_SUBMITTED',
                targetCollection: 'organizations',
                targetId: orgId,
                summary: `Submitted organization application for ${input.name} (${input.code}).`,
              },
              ...prev.auditLogs,
            ],
          };
        });
        return orgId;
      },
    };
  }, [demoMode, demoDataset, activeDemoAccount, isOnline]);

  const osrDemoHandlers = useMemo(() => {
    if (!demoMode || !demoDataset || !activeDemoAccount) return undefined;
    return {
      onUpdateOrgStatus: async (orgId: string, status: Organization['status']) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            organizations: prev.organizations.map((o) =>
              o.id === orgId
                ? {
                    ...o,
                    status,
                    approvedByUid:
                      status === 'approved' ? activeDemoAccount.user.uid : o.approvedByUid,
                  }
                : o
            ),
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'ORG_STATUS_UPDATED',
                targetCollection: 'organizations',
                targetId: orgId,
                summary: `Changed organization ${orgId} status to ${status}.`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onCreateTerm: async (input: {
        code: string;
        name: string;
        status: AcademicTerm['status'];
        enrollmentStart: string;
        enrollmentEnd: string;
      }) => {
        const termId = sanitizeId(input.code);
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const nextTerm: AcademicTerm = {
            id: termId,
            code: input.code.trim(),
            name: input.name.trim(),
            status: input.status,
            enrollmentStart: input.enrollmentStart,
            enrollmentEnd: input.enrollmentEnd,
          };
          return {
            ...prev,
            terms: [...prev.terms.filter((t) => t.id !== termId), nextTerm],
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'ACADEMIC_TERM_CREATED',
                targetCollection: 'academicTerms',
                targetId: termId,
                summary: `Created academic term ${input.name} (${input.code}).`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onUpdateTermStatus: async (termId: string, status: AcademicTerm['status']) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            terms: prev.terms.map((t) => {
              if (t.id === termId) return { ...t, status };
              if (status === 'active' && t.status === 'active') return { ...t, status: 'closed' };
              return t;
            }),
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'ACADEMIC_TERM_STATUS_CHANGED',
                targetCollection: 'academicTerms',
                targetId: termId,
                summary: `Updated academic term ${termId} status to ${status}.`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onAddRosterStudent: async (input: {
        studentId: string;
        fullName: string;
        college: string;
        program: string;
        yearLevel: string;
      }) => {
        const cleanId = input.studentId.trim();
        const studentUid = `DEMO_ROSTER_${sanitizeId(cleanId)}`;
        const qrPassCode = await buildQrPassPayload(cleanId, studentUid);
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const nextStudent: RosterStudent = {
            studentId: cleanId,
            studentUid,
            fullName: input.fullName.trim(),
            college: input.college.trim(),
            program: input.program.trim(),
            yearLevel: input.yearLevel.trim(),
            qrPassCode,
            enrollmentStatus: 'enrolled',
            isCollectionActive: true,
          };
          return {
            ...prev,
            roster: [
              ...prev.roster.filter((s) => s.studentId !== cleanId),
              nextStudent,
            ],
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'ROSTER_STUDENT_ADDED',
                targetCollection: 'studentRoster',
                targetId: cleanId,
                summary: `Enrolled student ${cleanId} (${input.fullName}) into collection roster.`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onCreateFee: async (input: {
        termId: string;
        orgId: string;
        orgName: string;
        title: string;
        category: FeeAssessment['category'];
        amountCentavos: number;
        isMandatory: boolean;
        targetCollege: string;
        osrAuthorizationCode: string;
      }) => {
        const feeId = sanitizeId(`FEE_${input.orgId}_${Date.now().toString(36)}`);
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const newFee: FeeAssessment = {
            id: feeId,
            termId: input.termId,
            orgId: input.orgId,
            orgName: input.orgName,
            title: input.title.trim(),
            category: input.category,
            amountCentavos: input.amountCentavos,
            isMandatory: input.isMandatory,
            targetCollege: input.targetCollege.trim(),
            osrAuthorizationCode: input.osrAuthorizationCode.trim(),
            status: 'authorized',
            authorizedByUid: activeDemoAccount.user.uid,
          };
          return {
            ...prev,
            assessments: [...prev.assessments, newFee],
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'FEE_ASSESSMENT_AUTHORIZED',
                targetCollection: 'feeAssessments',
                targetId: feeId,
                summary: `Authorized fee "${input.title}" (${formatPeso(input.amountCentavos)}) for ${input.orgName}.`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onResolveConflict: async (
        conflict: TransactionConflict,
        resolution: 'RESOLVED_KEPT_FIRST' | 'RESOLVED_REVERSED_DUPLICATE',
        note: string
      ) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            conflicts: prev.conflicts.map((c) =>
              c.id === conflict.id
                ? {
                    ...c,
                    status: resolution,
                    resolvedByUid: activeDemoAccount.user.uid,
                    resolutionNote: note.trim(),
                  }
                : c
            ),
            transactions: prev.transactions.map((t) =>
              t.id === conflict.txId && resolution === 'RESOLVED_REVERSED_DUPLICATE'
                ? {
                    ...t,
                    status: 'REVERSED',
                    reversalReason: note.trim(),
                    reversedByUid: activeDemoAccount.user.uid,
                  }
                : t
            ),
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'CONFLICT_RESOLVED',
                targetCollection: 'transactionConflicts',
                targetId: conflict.id,
                summary: `Resolved conflict ${conflict.id} (${resolution}): ${note}`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onReverseTransaction: async (tx: PaymentTransaction, reason: string) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const clearanceId = sanitizeId(`${tx.termId}_${tx.studentId}_${tx.feeId}`);
          return {
            ...prev,
            transactions: prev.transactions.map((t) =>
              t.id === tx.id
                ? {
                    ...t,
                    status: 'REVERSED',
                    reversalReason: reason.trim(),
                    reversedByUid: activeDemoAccount.user.uid,
                  }
                : t
            ),
            clearances: prev.clearances.filter((c) => c.id !== clearanceId),
            auditLogs: [
              {
                id: `LOG_${Date.now().toString(36)}`,
                actorUid: activeDemoAccount.user.uid,
                actorEmail: activeDemoAccount.user.email || '',
                actorRole: 'OSR',
                action: 'TRANSACTION_REVERSED',
                targetCollection: 'transactions',
                targetId: tx.id,
                summary: `Reversed confirmed tx ${tx.id} (${tx.studentId}, ${formatPeso(tx.amountCentavos)}). Reason: ${reason}`,
              },
              ...prev.auditLogs,
            ],
          };
        });
      },
      onPostAnnouncement: async (input: {
        orgId: string;
        orgName: string;
        title: string;
        body: string;
        category: Announcement['category'];
        isPinned: boolean;
      }) => {
        setDemoDataset((prev) => {
          if (!prev) return prev;
          const ann: Announcement = {
            id: `ANN_OSR_${Date.now().toString(36).toUpperCase()}`,
            orgId: input.orgId,
            orgName: input.orgName,
            title: input.title.trim(),
            body: input.body.trim(),
            category: input.category,
            authorUid: activeDemoAccount.user.uid,
            authorName: activeDemoAccount.user.displayName || 'OSR Director',
            isPinned: input.isPinned,
          };
          return { ...prev, announcements: [ann, ...prev.announcements] };
        });
      },
    };
  }, [demoMode, demoDataset, activeDemoAccount]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleSignOutOrExitDemo = async () => {
    if (demoMode) {
      setDemoMode(false);
      return;
    }
    await signOut(auth);
  };

  const dolphinContext = useMemo(() => {
    if (!effectiveUser) {
      return 'Landing screen (unauthenticated). User can browse 4 Demo Accounts or Sign In with Google.';
    }
    return `Mode: ${demoMode ? 'Demo Sandbox' : 'Live Firebase'} | Interface tab: ${activeInterface} | User: ${
      effectiveUser.displayName || effectiveUser.email
    } (${effectiveIsOsrAdmin ? 'OSR Authorized' : 'Student/Officer'}) | Term: ${
      activeTerm?.name || '2nd Sem A.Y. 2026-2027'
    } | Connectivity: ${isOnline ? 'Online' : 'Offline Simulated'} | Pending sync queue: ${
      effectivePendingQueue.length
    }`;
  }, [
    effectiveUser,
    demoMode,
    activeInterface,
    effectiveIsOsrAdmin,
    activeTerm,
    isOnline,
    effectivePendingQueue.length,
  ]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="h-5 w-40 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse" />
          <div className="h-10 w-32 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  // Unauthenticated Landing & Demo Sandbox Launcher
  if (!effectiveUser) {
    return (
      <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F5F5F7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        {/* Strict 3-Zone Top Bar Contract */}
        <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-8">
            <a
              href="#top"
              className="text-base sm:text-lg font-bold tracking-tight text-[#03045E] dark:text-white whitespace-nowrap shrink-0 flex items-center gap-2 sm:gap-2.5"
            >
              <img
                src="/src/assets/images/msu_tcto_seal_crest_1796273707572.jpg"
                alt="MSU-TCTO Crest"
                referrerPolicy="no-referrer"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg object-contain"
              />
              <span className="sm:hidden">MSU-TCTO</span>
              <span className="hidden sm:inline">MSU-TCTO Student App</span>
            </a>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
              <a href="#students" className="hover:text-[#61063B] whitespace-nowrap shrink-0">
                Students
              </a>
              <a href="#organizations" className="hover:text-[#61063B] whitespace-nowrap shrink-0">
                Organizations
              </a>
              <a href="#osr" className="hover:text-[#61063B] whitespace-nowrap shrink-0">
                OSR Oversight
              </a>
              <a href="#demo-accounts" className="hover:text-[#61063B] whitespace-nowrap shrink-0">
                Demo Accounts
              </a>
            </nav>

            <button
              type="button"
              onClick={handleSignIn}
              className="min-h-[42px] px-3.5 sm:px-4 py-2 rounded-xl bg-[#61063B] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#4c052e] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <LogIn className="w-4 h-4" />
              <span className="sm:hidden">Sign In</span>
              <span className="hidden sm:inline">Sign In with Google</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 lg:py-14 pb-24 space-y-8 sm:space-y-12">
          {/* 2-Column Editorial Hero Split */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-10 flex flex-col justify-between space-y-6 sm:space-y-8"
            >
              <div className="space-y-3 sm:space-y-4">
                <p className="text-xs font-semibold text-[#61063B] dark:text-pink-300 leading-snug">
                  Mindanao State University–Tawi-Tawi College of Technology and Oceanography
                </p>
                <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold text-[#03045E] dark:text-white leading-[1.15] text-balance">
                  Simple Campus Fee Tracker &amp; QR Cash Pass
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Check what student fees you need to pay, show one QR pass when paying cash at an organization booth, and keep your digital proof of payment on your phone — even without internet.
                </p>
              </div>

              <div className="space-y-3.5 sm:space-y-4">
                {authError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{authError}</p>
                )}
                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    disabled={startingDemo}
                    onClick={() => startDemoMode('student_nur')}
                    className="justify-center min-h-[48px] px-5 py-3 rounded-xl bg-[#03045E] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#020346] transition-colors"
                  >
                    {startingDemo ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-pink-300" />
                    )}
                    <span>{startingDemo ? 'Loading Demo...' : 'Try Student Demo (No Sign-In)'}</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={handleSignIn}
                    className="justify-center min-h-[48px] px-5 py-3 rounded-xl bg-[#61063B] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#4c052e] transition-colors"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Sign In with Google</span>
                  </motion.button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Cash payments only at campus booths · 1 QR pass for all offices · Digital proof replaces paper receipts
                </p>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 rounded-2xl sm:rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[220px] sm:min-h-[320px] relative bg-[#03045E] group"
            >
              <motion.img
                initial={{ scale: 1.05 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                src="/src/assets/images/msu_tcto_campus_hero_1796273708694.jpg"
                alt="MSU-TCTO Coastal Campus in Bongao, Tawi-Tawi"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex items-end p-5 sm:p-8">
                <div className="text-white space-y-1">
                  <p className="text-xs text-white/80">2nd Semester Enrollment · A.Y. 2026–2027</p>
                  <p className="font-display text-lg sm:text-xl font-bold">
                    Bongao Campus Digital Clearance Readiness
                  </p>
                </div>
              </div>
            </motion.div>
          </section>

          {/* How It Works in 3 Easy Steps for Students */}
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 space-y-5"
          >
            <div>
              <p className="text-xs font-semibold text-[#61063B] dark:text-pink-300">
                Built for Every MSU-TCTO Student
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#03045E] dark:text-white mt-1">
                How It Works in 3 Simple Steps
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  step: 'Step 1 · Check Your Fees',
                  color: 'text-[#61063B] dark:text-pink-300',
                  title: 'See What Is Paid or Unpaid',
                  body: 'Open My Fees to see every official semester fee, the exact peso amount, and whether it is Unpaid, Saving, or Paid.',
                },
                {
                  step: 'Step 2 · Show QR & Pay Cash',
                  color: 'text-[#03045E] dark:text-blue-300',
                  title: 'Scan Once at Any Booth',
                  body: 'Show your QR ID Pass to the organization officer and hand over your physical cash. No online bank or e-wallet needed.',
                },
                {
                  step: 'Step 3 · Proof Saves Automatically',
                  color: 'text-emerald-700 dark:text-emerald-400',
                  title: 'No Paper Receipts to Lose',
                  body: "Even if campus signal drops, your payment saves on the collector's phone and turns into verified digital proof once online.",
                },
              ].map((card, idx) => (
                <motion.div
                  key={card.step}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.28, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  className="p-4 sm:p-5 rounded-2xl bg-[#F5F5F7]/80 dark:bg-slate-950 space-y-1.5 transition-shadow hover:shadow-sm"
                >
                  <div className={`text-xs font-bold ${card.color}`}>{card.step}</div>
                  <div className="text-base font-bold text-slate-900 dark:text-white">
                    {card.title}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {card.body}
                  </p>
                </motion.div>
              ))}
            </div>
          </motion.section>

          {/* Meet Your Campus AI Partners: Tee Cee & Tee Oh */}
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
              <div className="flex items-center -space-x-3 shrink-0">
                <motion.img
                  animate={{ y: [0, -4, 0] }}
                  transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                  src="/src/assets/images/tee_cee_dolphin_1796286684429.jpg"
                  alt="Tee Cee Pink Female Dolphin"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 border-[#61063B] bg-white shadow-sm"
                />
                <motion.img
                  animate={{ y: [0, -4, 0] }}
                  transition={{ duration: 2.8, delay: 0.45, repeat: Infinity, ease: 'easeInOut' }}
                  src="/src/assets/images/tee_oh_dolphin_1796286685340.jpg"
                  alt="Tee Oh Blue Male Dolphin"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 border-[#03045E] bg-white shadow-sm"
                />
              </div>
              <div className="space-y-1.5 max-w-2xl">
                <p className="text-xs font-semibold text-[#61063B] dark:text-pink-300">
                  Campus AI Partners · Always Together
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#03045E] dark:text-white">
                  Meet Tee Cee &amp; Tee Oh
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong className="text-[#61063B] dark:text-pink-300">Tee Cee</strong> (pink female dolphin) guides you through student fees, clearances, and campus offices, while her partner{' '}
                  <strong className="text-[#03045E] dark:text-blue-300">Tee Oh</strong> (blue male dolphin) helps with your QR ID Pass, offline sync, and MSU-TCTO questions.
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => setAssistantOpen(true)}
              className="justify-center min-h-[48px] px-5 py-3 rounded-xl bg-[#61063B] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#4c052e] transition-colors shrink-0"
            >
              <Sparkles className="w-4 h-4 text-pink-200" />
              <span>Chat with Tee Cee &amp; Tee Oh</span>
            </motion.button>
          </motion.section>

          {/* Interactive Mock Accounts Quick-Launch */}
          <section
            id="demo-accounts"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#61063B] dark:text-pink-300">
                  Instant Interactive Sandbox · No Sign-In Required
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#03045E] dark:text-white mt-1">
                  Try Ready-Made MSU-TCTO Accounts
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md leading-relaxed">
                Tap any card below to explore the student fee wallet, organization QR cash scanner, or OSR oversight dashboard with realistic campus data.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
              {demoPreviewCards.map((acct, idx) => (
                <motion.button
                  key={acct.id}
                  type="button"
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.25, delay: idx * 0.05, ease: [0.16, 1, 0.3, 1] }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.97 }}
                  disabled={startingDemo}
                  onClick={() => startDemoMode(acct.id)}
                  className="group text-left p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F5F5F7]/70 dark:bg-slate-950 hover:border-[#61063B] dark:hover:border-pink-400 hover:shadow-sm transition-colors flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#61063B] dark:text-pink-300">
                      {acct.shortRole}
                    </div>
                    <div className="text-base font-bold text-slate-900 dark:text-white">
                      {acct.label}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {acct.description}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#03045E] dark:text-blue-300">
                    <span>Try as {acct.shortRole}</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </div>
                </motion.button>
              ))}
            </div>
          </section>

          {/* Three Unified Interfaces Breakdown */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            <motion.div
              id="students"
              whileHover={{ y: -2 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2 transition-shadow hover:shadow-sm"
            >
              <GraduationCap className="w-6 h-6 text-[#61063B]" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">For Students</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                See your semester fees clearly, open your QR ID pass with one tap, view saved digital payment proofs offline, and message campus organizations.
              </p>
            </motion.div>
            <motion.div
              id="organizations"
              whileHover={{ y: -2 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2 transition-shadow hover:shadow-sm"
            >
              <Building2 className="w-6 h-6 text-[#03045E] dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">For Student Organizations</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Scan student QR passes with your phone camera, record cash payments online or offline, manage collector permissions, and export PDF, Excel, or CSV reports.
              </p>
            </motion.div>
            <motion.div
              id="osr"
              whileHover={{ y: -2 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2 transition-shadow hover:shadow-sm"
            >
              <Landmark className="w-6 h-6 text-[#61063B]" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">For Office of Student Relations</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Approve recognized organizations, authorize official fees, manage semesters, review duplicate offline conflicts, and verify campus audit logs.
              </p>
            </motion.div>
          </section>
        </main>

        <DolphinAssistant
          appContext={dolphinContext}
          hasBottomNav={false}
          isOpen={assistantOpen}
          onOpenChange={setAssistantOpen}
        />
      </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-[#F5F5F7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract (56px mobile + 60px bottom tab bar <= 15% sticky height) */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-8">
          <a
            href="#workspace"
            className="text-sm sm:text-lg font-bold tracking-tight text-[#03045E] dark:text-white whitespace-nowrap shrink-0 flex items-center gap-2 sm:gap-2.5"
          >
            <img
              src="/src/assets/images/msu_tcto_seal_crest_1796273707572.jpg"
              alt="MSU-TCTO Crest"
              referrerPolicy="no-referrer"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg object-contain"
            />
            <span className="sm:hidden">MSU-TCTO</span>
            <span className="hidden sm:inline">MSU-TCTO Student App</span>
          </a>

          <nav className="flex items-center gap-3.5 sm:gap-7 text-xs sm:text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveInterface('student')}
              className={`relative min-h-[40px] py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeInterface === 'student'
                  ? 'text-[#61063B] dark:text-pink-300 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Students
              {activeInterface === 'student' && (
                <motion.span
                  layoutId="workspace-nav-indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#61063B] dark:bg-pink-300 rounded-full"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveInterface('organization')}
              className={`relative min-h-[40px] py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeInterface === 'organization'
                  ? 'text-[#61063B] dark:text-pink-300 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span className="sm:hidden">Orgs</span>
              <span className="hidden sm:inline">Organizations</span>
              {activeInterface === 'organization' && (
                <motion.span
                  layoutId="workspace-nav-indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#61063B] dark:bg-pink-300 rounded-full"
                />
              )}
            </button>
            {effectiveIsOsrAdmin && (
              <button
                type="button"
                onClick={() => setActiveInterface('osr')}
                className={`relative min-h-[40px] py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeInterface === 'osr'
                    ? 'text-[#61063B] dark:text-pink-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="sm:hidden">OSR</span>
                <span className="hidden sm:inline">OSR Admin</span>
                {activeInterface === 'osr' && (
                  <motion.span
                    layoutId="workspace-nav-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#61063B] dark:bg-pink-300 rounded-full"
                  />
                )}
              </button>
            )}
          </nav>

          <button
            type="button"
            aria-label={demoMode ? 'Exit demo mode' : 'Sign out'}
            onClick={handleSignOutOrExitDemo}
            className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden sm:inline">{demoMode ? 'Exit Demo' : 'Sign Out'}</span>
          </button>
        </div>
      </header>

      {/* Workspace Status & Sync Bar (Outside Top Bar Contract, non-sticky) */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-slate-600 dark:text-slate-300 min-w-0">
            {demoMode && demoDataset ? (
              <div className="flex items-center gap-2">
                <label htmlFor="demo-account-switcher" className="text-[11px] font-semibold text-[#61063B] dark:text-pink-300 whitespace-nowrap">
                  Demo Account:
                </label>
                <select
                  id="demo-account-switcher"
                  value={activeDemoAccountId}
                  onChange={(e) => switchDemoAccount(e.target.value as DemoAccountId)}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F5F7] dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  {demoDataset.accounts.map((acct) => (
                    <option key={acct.id} value={acct.id}>
                      {acct.label} ({acct.shortRole})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px] sm:max-w-none">
                {effectiveUser.displayName || effectiveUser.email}
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span className="truncate">{activeTerm?.name || '2nd Sem, A.Y. 2026–2027'}</span>
            {effectiveIsOsrAdmin && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-medium text-[#61063B] dark:text-pink-300 whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  OSR Authorized
                </span>
              </>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3">
            {/* Explicit Connection Status & Last Synchronization Time */}
            <div className="flex items-center flex-wrap gap-2">
              <div
                className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                  isOnline
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </div>

              <span className="text-slate-400">·</span>
              <span className="text-slate-500 dark:text-slate-400 font-mono-num whitespace-nowrap">
                Sync:{' '}
                {lastSyncedAt
                  ? new Date(lastSyncedAt).toLocaleTimeString('en-PH', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Cached'}
              </span>

              {effectivePendingQueue.length > 0 && (
                <>
                  <span className="text-slate-400">·</span>
                  <button
                    type="button"
                    onClick={triggerAutoSync}
                    disabled={!isOnline}
                    className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400 hover:underline disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {effectivePendingQueue.length} pending
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {demoMode && (
                <button
                  type="button"
                  onClick={resetDemoDataset}
                  title="Reset Demo Sandbox Data"
                  className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.97] transition-all inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden sm:inline">Reset Demo</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSimulateOffline((prev) => !prev)}
                className="min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.97] transition-all whitespace-nowrap"
              >
                {simulateOffline ? 'Go Online' : 'Test Offline'}
              </button>

              <button
                type="button"
                aria-label="Toggle light or dark theme"
                onClick={() => setDarkMode((prev) => !prev)}
                className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.97] transition-all flex items-center justify-center"
              >
                {darkMode ? <Sun className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> : <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Viewport */}
      <main id="workspace" className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-28 md:pb-10">
        {seedingUat ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
            <RefreshCw className="w-6 h-6 text-[#61063B] animate-spin mx-auto" />
            <p className="text-sm font-semibold">Initializing December 2026 Simulated Enrollment Dataset...</p>
          </div>
        ) : !demoMode && loadingData ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="h-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
            <div className="h-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={activeInterface}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeInterface === 'student' ? (
                <StudentInterface
                  user={effectiveUser}
                  profile={effectiveProfile}
                  privateInfo={effectivePrivate}
                  activeTerm={activeTerm}
                  assessments={effectiveAssessments}
                  clearances={effectiveClearances}
                  transactions={effectiveTransactions}
                  pendingQueue={effectivePendingQueue}
                  organizations={effectiveOrganizations}
                  announcements={effectiveAnnouncements}
                  feedbackList={effectiveFeedbackList}
                  isOnline={isOnline}
                  onRefresh={() => setLastSyncedAt(new Date().toISOString())}
                  demoHandlers={studentDemoHandlers}
                  onOpenAssistant={() => setAssistantOpen(true)}
                />
              ) : activeInterface === 'organization' ? (
                <OrganizationInterface
                  user={effectiveUser}
                  isOsrAdmin={effectiveIsOsrAdmin}
                  organizations={effectiveOrganizations}
                  myMemberships={effectiveMyMemberships}
                  activeTerm={activeTerm}
                  roster={effectiveRoster}
                  assessments={effectiveAssessments}
                  clearances={effectiveClearances}
                  transactions={effectiveTransactions}
                  pendingQueue={effectivePendingQueue}
                  announcements={effectiveAnnouncements}
                  feedbackList={effectiveFeedbackList}
                  isOnline={isOnline}
                  deviceId={deviceId}
                  lastSyncedAt={lastSyncedAt}
                  onPendingQueueChange={setPendingQueue}
                  onSyncCompleted={() => setLastSyncedAt(new Date().toISOString())}
                  demoMembersByOrg={demoMode && demoDataset ? demoDataset.membersByOrg : undefined}
                  demoHandlers={orgDemoHandlers}
                />
              ) : (
                <OsrInterface
                  user={effectiveUser}
                  terms={effectiveTerms}
                  activeTerm={activeTerm}
                  organizations={effectiveOrganizations}
                  roster={effectiveRoster}
                  assessments={effectiveAssessments}
                  transactions={effectiveTransactions}
                  conflicts={effectiveConflicts}
                  auditLogs={effectiveAuditLogs}
                  announcements={effectiveAnnouncements}
                  isOnline={isOnline}
                  demoHandlers={osrDemoHandlers}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      <DolphinAssistant
        appContext={dolphinContext}
        hasBottomNav={true}
        isOpen={assistantOpen}
        onOpenChange={setAssistantOpen}
      />
    </div>
    </MotionConfig>
  );
}
