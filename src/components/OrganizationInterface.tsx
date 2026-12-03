import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Megaphone,
  MessageSquare,
  Plus,
  QrCode,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { verifyStudentFromQr } from '../lib/qrTools';
import {
  DEFAULT_OFFICER_PERMISSIONS,
  fetchOrgMembers,
  postAnnouncement,
  respondToFeedback,
  submitOrganizationApplication,
  updateOrganizationProfile,
  upsertOrganizationMember,
} from '../lib/firestoreService';
import {
  enqueueOfflinePayment,
  syncPendingQueueToFirestore,
} from '../lib/offlineSync';
import {
  exportRosterStatusCsv,
  exportTransactionsToCsv,
  exportTransactionsToExcel,
  exportTransactionsToPdf,
} from '../lib/reportExport';
import {
  formatPeso,
  sanitizeId,
  type AcademicTerm,
  type Announcement,
  type FeeAssessment,
  type OfflinePendingTransaction,
  type Organization,
  type OrganizationMember,
  type OrgPermissions,
  type PaymentTransaction,
  type RosterStudent,
  type StudentClearance,
  type StudentFeedback,
} from '../types/app';
import { QrCameraScanner } from './QrCameraScanner';
import { PaymentStatusText } from './StatusText';

interface OrgDemoHandlers {
  onRecordCash: (
    item: OfflinePendingTransaction,
    forceOfflineDuplicateTest: boolean
  ) => Promise<{
    mode: 'offline' | 'paid' | 'conflict';
    message: string;
  }>;
  onManualSync: () => Promise<{
    syncedPaidCount: number;
    flaggedConflictCount: number;
    failedCount: number;
  }>;
  onSaveMember: (
    org: Organization,
    memberInput: {
      uid: string;
      fullName: string;
      roleTitle: string;
      status: 'active' | 'revoked';
      permissions: OrgPermissions;
    }
  ) => Promise<void>;
  onUpdateProfile: (
    orgId: string,
    updates: { description: string; contactEmail: string }
  ) => Promise<void>;
  onPostAnnouncement: (input: {
    orgId: string;
    orgName: string;
    title: string;
    body: string;
    category: Announcement['category'];
    isPinned: boolean;
  }) => Promise<void>;
  onRespondFeedback: (
    feedbackId: string,
    status: StudentFeedback['status'],
    response: string
  ) => Promise<void>;
  onApplyOrg: (input: {
    code: string;
    name: string;
    category: Organization['category'];
    collegeScope: string;
    description: string;
    contactEmail: string;
  }) => Promise<string>;
}

interface OrganizationInterfaceProps {
  user: User;
  isOsrAdmin: boolean;
  organizations: Organization[];
  myMemberships: Record<string, OrganizationMember>;
  activeTerm: AcademicTerm | null;
  roster: RosterStudent[];
  assessments: FeeAssessment[];
  clearances: StudentClearance[];
  transactions: PaymentTransaction[];
  pendingQueue: OfflinePendingTransaction[];
  announcements: Announcement[];
  feedbackList: StudentFeedback[];
  isOnline: boolean;
  deviceId: string;
  lastSyncedAt: string | null;
  onPendingQueueChange: (queue: OfflinePendingTransaction[]) => void;
  onSyncCompleted: () => void;
  demoMembersByOrg?: Record<string, OrganizationMember[]>;
  demoHandlers?: OrgDemoHandlers;
}

type OrgTab = 'collect' | 'roster' | 'team' | 'comms' | 'apply';

const PERMISSION_LABELS: Array<{ key: keyof OrgPermissions; label: string }> = [
  { key: 'canScanQr', label: 'Scan QR IDs' },
  { key: 'canRecordCash', label: 'Record Cash' },
  { key: 'canSyncTransactions', label: 'Sync Queue' },
  { key: 'canManageMembers', label: 'Manage Officers' },
  { key: 'canExportReports', label: 'Export Reports' },
  { key: 'canPostAnnouncements', label: 'Post Notices' },
  { key: 'canManageFeedback', label: 'Reply Feedback' },
  { key: 'canManageProfile', label: 'Edit Profile' },
];

export function OrganizationInterface({
  user,
  isOsrAdmin,
  organizations,
  myMemberships,
  activeTerm,
  roster,
  assessments,
  clearances,
  transactions,
  pendingQueue,
  announcements,
  feedbackList,
  isOnline,
  deviceId,
  lastSyncedAt,
  onPendingQueueChange,
  onSyncCompleted,
  demoMembersByOrg,
  demoHandlers,
}: OrganizationInterfaceProps) {
  const manageableOrgs = useMemo(() => {
    if (isOsrAdmin) return organizations;
    return organizations.filter(
      (o) =>
        o.applicantUid === user.uid ||
        o.officerUids.includes(user.uid) ||
        Boolean(myMemberships[o.id])
    );
  }, [isOsrAdmin, organizations, user.uid, myMemberships]);

  const [selectedOrgId, setSelectedOrgId] = useState<string>(
    manageableOrgs[0]?.id || ''
  );
  const [activeTab, setActiveTab] = useState<OrgTab>(
    manageableOrgs.length > 0 ? 'collect' : 'apply'
  );

  useEffect(() => {
    if (manageableOrgs.length > 0) {
      if (!manageableOrgs.some((o) => o.id === selectedOrgId)) {
        setSelectedOrgId(manageableOrgs[0].id);
      }
      if (activeTab === 'apply') setActiveTab('collect');
    } else if (selectedOrgId) {
      setSelectedOrgId('');
    }
  }, [manageableOrgs, selectedOrgId, activeTab]);

  const activeOrg = useMemo(
    () => organizations.find((o) => o.id === selectedOrgId) || null,
    [organizations, selectedOrgId]
  );

  const permissions: OrgPermissions = useMemo(() => {
    if (isOsrAdmin) {
      return {
        canScanQr: true,
        canRecordCash: true,
        canSyncTransactions: true,
        canManageMembers: true,
        canExportReports: true,
        canPostAnnouncements: true,
        canManageFeedback: true,
        canManageProfile: true,
      };
    }
    if (activeOrg && myMemberships[activeOrg.id]?.status === 'active') {
      return myMemberships[activeOrg.id].permissions;
    }
    return {
      canScanQr: false,
      canRecordCash: false,
      canSyncTransactions: false,
      canManageMembers: false,
      canExportReports: false,
      canPostAnnouncements: false,
      canManageFeedback: false,
      canManageProfile: false,
    };
  }, [isOsrAdmin, activeOrg, myMemberships]);

  // Org Fees & Transactions
  const orgFees = useMemo(
    () =>
      assessments.filter(
        (f) =>
          activeOrg &&
          f.orgId === activeOrg.id &&
          f.status === 'authorized' &&
          (!activeTerm || f.termId === activeTerm.id)
      ),
    [assessments, activeOrg, activeTerm]
  );

  const [selectedFeeId, setSelectedFeeId] = useState<string>('');
  useEffect(() => {
    if (orgFees.length > 0 && !orgFees.some((f) => f.id === selectedFeeId)) {
      setSelectedFeeId(orgFees[0].id);
    }
  }, [orgFees, selectedFeeId]);

  const selectedFee = useMemo(
    () => orgFees.find((f) => f.id === selectedFeeId) || null,
    [orgFees, selectedFeeId]
  );

  const orgTransactions = useMemo(
    () => transactions.filter((t) => activeOrg && t.orgId === activeOrg.id),
    [transactions, activeOrg]
  );

  const orgPendingQueue = useMemo(
    () => pendingQueue.filter((q) => activeOrg && q.orgId === activeOrg.id),
    [pendingQueue, activeOrg]
  );

  // QR Scan State
  const [scannedStudent, setScannedStudent] = useState<RosterStudent | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [collectionNotice, setCollectionNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Roster filter
  const [rosterStatusFilter, setRosterStatusFilter] = useState<'all' | 'PAID' | 'UNPAID' | 'PENDING SYNC'>('all');
  const [rosterSearch, setRosterSearch] = useState('');

  // Team members state
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [newMemberUid, setNewMemberUid] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('Authorized Cash Collector');
  const [newMemberPerms, setNewMemberPerms] = useState<OrgPermissions>(
    DEFAULT_OFFICER_PERMISSIONS
  );
  const [teamNotice, setTeamNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) {
      setMembers([]);
      return;
    }
    if (demoMembersByOrg) {
      setMembers(demoMembersByOrg[activeOrg.id] || []);
      return;
    }
    if (isOnline && activeTab === 'team') {
      fetchOrgMembers(activeOrg.id)
        .then(setMembers)
        .catch(() => {});
    }
  }, [activeOrg, isOnline, activeTab, demoMembersByOrg]);

  // Org profile & comms state
  const [orgDescEdit, setOrgDescEdit] = useState('');
  const [orgEmailEdit, setOrgEmailEdit] = useState('');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [fbReplyMap, setFbReplyMap] = useState<Record<string, string>>({});
  const [commsNotice, setCommsNotice] = useState<string | null>(null);

  useEffect(() => {
    if (activeOrg) {
      setOrgDescEdit(activeOrg.description);
      setOrgEmailEdit(activeOrg.contactEmail);
    }
  }, [activeOrg]);

  // New org application state
  const [appCode, setAppCode] = useState('');
  const [appName, setAppName] = useState('');
  const [appCategory, setAppCategory] = useState<Organization['category']>('academic_society');
  const [appScope, setAppScope] = useState('College of Arts & Sciences');
  const [appEmail, setAppEmail] = useState(user.email || '');
  const [appDesc, setAppDesc] = useState('');
  const [appNotice, setAppNotice] = useState<string | null>(null);

  useEffect(() => {
    setAppEmail(user.email || '');
    setCollectionNotice(null);
    setTeamNotice(null);
    setCommsNotice(null);
    setAppNotice(null);
  }, [user.uid, user.email]);

  const handleQrDecoded = (rawValue: string) => {
    setCollectionNotice(null);
    const result = verifyStudentFromQr(rawValue, roster);
    if (result.student) {
      setScannedStudent(result.student);
      setScanError(null);
    } else {
      setScannedStudent(null);
      setScanError(result.error || 'Invalid QR identification code.');
    }
  };

  const scannedStudentStatus = useMemo(() => {
    if (!scannedStudent || !selectedFee) return null;
    const queued = pendingQueue.find(
      (q) => q.studentId === scannedStudent.studentId && q.feeId === selectedFee.id
    );
    if (queued) return 'PENDING SYNC' as const;
    const clearance = clearances.find(
      (c) => c.studentId === scannedStudent.studentId && c.feeId === selectedFee.id
    );
    if (clearance?.status === 'PAID') return 'PAID' as const;
    if (clearance?.status === 'NEEDS REVIEW') return 'NEEDS REVIEW' as const;
    return 'UNPAID' as const;
  }, [scannedStudent, selectedFee, pendingQueue, clearances]);

  const handleRecordCashPayment = async (forceOfflineDuplicateTest = false) => {
    if (!activeOrg || !selectedFee || !scannedStudent || !activeTerm) return;
    if (!permissions.canRecordCash) {
      setCollectionNotice({
        type: 'error',
        text: 'Your officer role does not have permission to record cash payments.',
      });
      return;
    }
    if (activeOrg.status !== 'approved') {
      setCollectionNotice({
        type: 'error',
        text: `Collections disabled: ${activeOrg.name} is currently ${activeOrg.status.replace('_', ' ')}.`,
      });
      return;
    }
    if (!forceOfflineDuplicateTest && scannedStudentStatus === 'PAID') {
      setCollectionNotice({
        type: 'warning',
        text: `${scannedStudent.fullName} is already PAID for ${selectedFee.title}. Duplicate cash collection blocked.`,
      });
      return;
    }

    setIsRecording(true);
    setCollectionNotice(null);

    try {
      const txId = sanitizeId(`TX_${Date.now().toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`);
      const idempotencyKey = `IDEM_${activeTerm.id}_${scannedStudent.studentId}_${selectedFee.id}_${Date.now().toString(36)}`;
      const pendingItem: OfflinePendingTransaction = {
        id: txId,
        idempotencyKey,
        termId: activeTerm.id,
        studentUid: scannedStudent.studentUid,
        studentId: scannedStudent.studentId,
        studentName: scannedStudent.fullName,
        orgId: activeOrg.id,
        orgName: activeOrg.name,
        feeId: selectedFee.id,
        feeTitle: selectedFee.title,
        amountCentavos: selectedFee.amountCentavos,
        paymentMethod: 'PHYSICAL_CASH',
        status: 'PENDING SYNC',
        collectedByUid: user.uid,
        collectedByName: user.displayName || user.email || 'Org Collector',
        orgViewerUids: activeOrg.officerUids.slice(0, 25),
        deviceId: forceOfflineDuplicateTest ? `${deviceId}-ALT` : deviceId,
        recordedOffline: true,
        clientRecordedAt: new Date().toISOString(),
        retryCount: 0,
      };

      if (demoHandlers) {
        const res = await demoHandlers.onRecordCash(pendingItem, forceOfflineDuplicateTest);
        onSyncCompleted();
        setCollectionNotice({
          type: res.mode === 'paid' ? 'success' : 'warning',
          text: res.message,
        });
      } else {
        const nextQueue = await enqueueOfflinePayment(pendingItem);
        onPendingQueueChange(nextQueue);

        if (isOnline && !forceOfflineDuplicateTest) {
          const syncResult = await syncPendingQueueToFirestore({
            uid: user.uid,
            email: user.email || '',
            role: 'ORG_OFFICER',
          });
          onPendingQueueChange(syncResult.remainingQueue);
          onSyncCompleted();

          if (syncResult.flaggedConflictCount > 0) {
            setCollectionNotice({
              type: 'warning',
              text: `Recorded & flagged NEEDS REVIEW due to conflicting server clearance. Sent to OSR Conflict Queue.`,
            });
          } else {
            setCollectionNotice({
              type: 'success',
              text: `Confirmed ${formatPeso(selectedFee.amountCentavos)} physical cash from ${scannedStudent.fullName}. Status: PAID.`,
            });
          }
        } else {
          setCollectionNotice({
            type: 'warning',
            text: `Saved offline on ${pendingItem.deviceId} (${txId}). Status: PENDING SYNC until synchronized.`,
          });
        }
      }
    } catch (err) {
      setCollectionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to record cash payment.',
      });
    } finally {
      setIsRecording(false);
    }
  };

  const handleManualSync = async () => {
    if (!isOnline) {
      setCollectionNotice({
        type: 'error',
        text: 'Cannot synchronize while offline. Reconnect to sync queued transactions.',
      });
      return;
    }
    setIsSyncing(true);
    try {
      if (demoHandlers) {
        const result = await demoHandlers.onManualSync();
        onSyncCompleted();
        setCollectionNotice({
          type: result.flaggedConflictCount > 0 ? 'warning' : 'success',
          text: `Sync complete: ${result.syncedPaidCount} PAID, ${result.flaggedConflictCount} flagged NEEDS REVIEW, ${result.failedCount} failed.`,
        });
      } else {
        const result = await syncPendingQueueToFirestore({
          uid: user.uid,
          email: user.email || '',
          role: isOsrAdmin ? 'OSR' : 'ORG_OFFICER',
        });
        onPendingQueueChange(result.remainingQueue);
        onSyncCompleted();
        setCollectionNotice({
          type: result.flaggedConflictCount > 0 ? 'warning' : 'success',
          text: `Sync complete: ${result.syncedPaidCount} PAID, ${result.flaggedConflictCount} flagged NEEDS REVIEW, ${result.failedCount} failed.`,
        });
      }
    } catch (err) {
      setCollectionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Synchronization failed.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const rosterWithStatus = useMemo(() => {
    return roster
      .map((student) => {
        const queued = orgPendingQueue.find(
          (q) => q.studentId === student.studentId && (!selectedFee || q.feeId === selectedFee.id)
        );
        const clearance = clearances.find(
          (c) =>
            c.studentId === student.studentId &&
            activeOrg &&
            c.orgId === activeOrg.id &&
            (!selectedFee || c.feeId === selectedFee.id)
        );
        const status: 'PAID' | 'UNPAID' | 'PENDING SYNC' | 'NEEDS REVIEW' = queued
          ? 'PENDING SYNC'
          : clearance?.status || 'UNPAID';
        return { student, status, clearance };
      })
      .filter((row) => {
        if (rosterStatusFilter !== 'all' && row.status !== rosterStatusFilter) return false;
        if (rosterSearch.trim()) {
          const q = rosterSearch.toLowerCase();
          return (
            row.student.fullName.toLowerCase().includes(q) ||
            row.student.studentId.toLowerCase().includes(q) ||
            row.student.college.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [roster, orgPendingQueue, clearances, activeOrg, selectedFee, rosterStatusFilter, rosterSearch]);

  const orgTotals = useMemo(() => {
    const paidTx = orgTransactions.filter((t) => t.status === 'PAID');
    const collectedCentavos = paidTx.reduce((s, t) => s + t.amountCentavos, 0);
    const reviewCount = orgTransactions.filter((t) => t.status === 'NEEDS REVIEW').length;
    return {
      collectedCentavos,
      paidCount: paidTx.length,
      pendingCount: orgPendingQueue.length,
      reviewCount,
    };
  }, [orgTransactions, orgPendingQueue]);

  const handleExport = (kind: 'pdf' | 'xlsx' | 'csv') => {
    if (!activeOrg || !permissions.canExportReports) return;
    const meta = {
      title: `${activeOrg.name} Collection Report`,
      subtitle: `${activeOrg.code} · ${activeOrg.collegeScope}`,
      termName: activeTerm?.name || 'A.Y. 2026–2027',
      generatedBy: user.displayName || user.email || 'Org Officer',
    };
    if (kind === 'csv') {
      exportTransactionsToCsv(orgTransactions, meta);
    } else if (kind === 'pdf') {
      exportTransactionsToPdf(orgTransactions, meta);
    } else {
      const paidSet = new Set(orgTransactions.filter((t) => t.status === 'PAID').map((t) => t.studentId));
      const summary = roster.map((s) => {
        const studentTx = orgTransactions.filter((t) => t.studentId === s.studentId && t.status === 'PAID');
        return {
          studentId: s.studentId,
          fullName: s.fullName,
          college: s.college,
          program: s.program,
          paidCount: studentTx.length,
          unpaidCount: paidSet.has(s.studentId) ? 0 : 1,
          totalPaidCentavos: studentTx.reduce((sum, t) => sum + t.amountCentavos, 0),
        };
      });
      exportTransactionsToExcel(orgTransactions, summary, meta);
    }
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !newMemberUid.trim() || !newMemberName.trim()) return;
    setTeamNotice(null);
    try {
      const input = {
        uid: newMemberUid,
        fullName: newMemberName,
        roleTitle: newMemberRole,
        status: 'active' as const,
        permissions: newMemberPerms,
      };
      if (demoHandlers) {
        await demoHandlers.onSaveMember(activeOrg, input);
      } else {
        await upsertOrganizationMember(user, activeOrg, input);
        const refreshed = await fetchOrgMembers(activeOrg.id);
        setMembers(refreshed);
      }
      setNewMemberUid('');
      setNewMemberName('');
      setTeamNotice('Authorized officer permissions saved.');
    } catch (err) {
      setTeamNotice(err instanceof Error ? err.message : 'Unable to save officer.');
    }
  };

  const handleToggleMemberPermission = async (
    member: OrganizationMember,
    key: keyof OrgPermissions
  ) => {
    if (!activeOrg || !permissions.canManageMembers) return;
    const updatedPerms = {
      ...member.permissions,
      [key]: !member.permissions[key],
    };
    const input = {
      uid: member.uid,
      fullName: member.fullName,
      roleTitle: member.roleTitle,
      status: member.status,
      permissions: updatedPerms,
    };
    if (demoHandlers) {
      await demoHandlers.onSaveMember(activeOrg, input);
    } else {
      await upsertOrganizationMember(user, activeOrg, input);
      const refreshed = await fetchOrgMembers(activeOrg.id);
      setMembers(refreshed);
    }
  };

  const handleApplyOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setAppNotice('Submitting an organization application requires an active connection.');
      return;
    }
    setAppNotice(null);
    try {
      const appPayload = {
        code: appCode,
        name: appName,
        category: appCategory,
        collegeScope: appScope,
        description: appDesc,
        contactEmail: appEmail,
      };
      const id = demoHandlers
        ? await demoHandlers.onApplyOrg(appPayload)
        : await submitOrganizationApplication(user, appPayload, false);
      setAppCode('');
      setAppName('');
      setAppDesc('');
      setSelectedOrgId(id);
      setAppNotice('Application submitted to the Office of Student Relations (OSR) for approval.');
    } catch (err) {
      setAppNotice(err instanceof Error ? err.message : 'Failed to submit application.');
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Organization Switcher & KPI Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-2.5 sm:gap-4">
          <div className="space-y-1 w-full sm:w-auto">
            <label htmlFor="org-select" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              Active Student Organization
            </label>
            <select
              id="org-select"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="w-full sm:w-auto min-h-[46px] sm:min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {manageableOrgs.length === 0 ? (
                <option value="">No assigned organizations</option>
              ) : (
                manageableOrgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.status.replace('_', ' ')})
                  </option>
                ))
              )}
            </select>
          </div>
          {activeOrg && (
            <div className="text-xs text-slate-500 dark:text-slate-400 pb-0.5 sm:pb-2">
              <span>Code: <strong className="font-mono-num text-slate-800 dark:text-slate-200">{activeOrg.code}</strong></span>
              <span className="mx-2">·</span>
              <span>
                Status:{' '}
                <strong
                  className={
                    activeOrg.status === 'approved'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }
                >
                  {activeOrg.status.replace('_', ' ').toUpperCase()}
                </strong>
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-6">
          <div className="grid grid-cols-3 sm:flex sm:items-center gap-3 sm:gap-6 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Confirmed Cash</div>
              <div className="font-mono-num text-base sm:text-xl font-bold text-[#03045E] dark:text-white">
                {formatPeso(orgTotals.collectedCentavos)}
              </div>
            </div>
            <div>
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Paid Records</div>
              <div className="font-mono-num text-base sm:text-xl font-bold text-slate-900 dark:text-white">
                {orgTotals.paidCount}
              </div>
            </div>
            <div>
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Offline Queue</div>
              <div className="font-mono-num text-base sm:text-xl font-bold text-amber-700 dark:text-amber-400">
                {orgTotals.pendingCount}
              </div>
            </div>
          </div>
          {permissions.canSyncTransactions && (
            <button
              type="button"
              disabled={isSyncing || !isOnline || pendingQueue.length === 0}
              onClick={handleManualSync}
              className="w-full sm:w-auto justify-center min-h-[48px] sm:min-h-[44px] px-4 py-2 rounded-xl bg-[#61063B] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#4c052e] active:scale-[0.98] disabled:opacity-40 transition-all whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync Queue ({pendingQueue.length})
            </button>
          )}
        </div>
      </div>

      {/* Organization Sub-Navigation Tabs (Desktop) */}
      <div className="hidden md:flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
        {(
          [
            { id: 'collect', label: 'QR Cash Counter', icon: QrCode },
            { id: 'roster', label: 'Roster & Reports', icon: FileSpreadsheet },
            { id: 'team', label: 'Officers & Permissions', icon: Users },
            { id: 'comms', label: 'Profile & Feedback', icon: Megaphone },
            { id: 'apply', label: 'Register Organization', icon: Plus },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="org-desktop-tab"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-[#03045E]"
                />
              )}
              <Icon className="relative z-10 w-4 h-4" />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
      {/* TAB 1: FAST QR CASH COUNTER */}
      {activeTab === 'collect' && activeOrg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Step 1. Scan Student QR Pass
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Scan a student&apos;s QR code or pick from the cached roster ({roster.length} students)—works offline too.
                </p>
              </div>
            </div>
            <QrCameraScanner
              roster={roster}
              onScanValue={handleQrDecoded}
              disabled={!permissions.canScanQr || activeOrg.status !== 'approved'}
            />
            {scanError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {scanError}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Step 2. Collect Cash &amp; Issue Digital Proof
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Choose an approved {activeOrg.code} fee, collect exact cash, and confirm—no paper receipt needed.
                </p>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Authorized Fee Item
                </span>
                <select
                  value={selectedFeeId}
                  onChange={(e) => setSelectedFeeId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {orgFees.length === 0 ? (
                    <option value="">No OSR-authorized fees assigned to {activeOrg.code}</option>
                  ) : (
                    orgFees.map((fee) => (
                      <option key={fee.id} value={fee.id}>
                        {fee.title} — {formatPeso(fee.amountCentavos)} ({fee.osrAuthorizationCode})
                      </option>
                    ))
                  )}
                </select>
              </label>

              {scannedStudent ? (
                <div className="p-4 rounded-xl bg-[#F5F5F7] dark:bg-slate-800/70 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Verified Student Identity
                      </div>
                      <div className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                        {scannedStudent.fullName}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        <span className="font-mono-num">{scannedStudent.studentId}</span>
                        <span className="mx-1.5">·</span>
                        <span>{scannedStudent.college}</span>
                        <span className="mx-1.5">·</span>
                        <span>{scannedStudent.yearLevel}</span>
                      </div>
                    </div>
                    {scannedStudentStatus && (
                      <PaymentStatusText status={scannedStudentStatus} />
                    )}
                  </div>

                  {selectedFee && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <span className="text-xs text-slate-600 dark:text-slate-300">
                        Cash to Collect
                      </span>
                      <span className="font-mono-num text-xl font-bold text-[#61063B] dark:text-pink-300">
                        {formatPeso(selectedFee.amountCentavos)}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={
                        isRecording ||
                        !selectedFee ||
                        !permissions.canRecordCash ||
                        activeOrg.status !== 'approved' ||
                        scannedStudentStatus === 'PAID' ||
                        scannedStudentStatus === 'PENDING SYNC'
                      }
                      onClick={() => handleRecordCashPayment(false)}
                      className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#03045E] text-white text-sm font-semibold hover:bg-[#020346] active:scale-[0.98] disabled:opacity-40 transition-all whitespace-nowrap"
                    >
                      {isRecording
                        ? 'Processing...'
                        : isOnline
                        ? 'Confirm Cash Received'
                        : 'Queue Offline Cash Payment'}
                    </button>
                    {scannedStudentStatus === 'PAID' && (
                      <button
                        type="button"
                        disabled={isRecording}
                        onClick={() => handleRecordCashPayment(true)}
                        title="Simulates a second offline booth recording a duplicate cash payment for OSR review"
                        className="min-h-[48px] sm:min-h-[44px] px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/40 active:scale-[0.98] transition-all whitespace-nowrap"
                      >
                        Test Duplicate Check
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                  Scan a student QR pass or pick a student from the preloaded roster to verify eligibility.
                </div>
              )}

              {collectionNotice && (
                <div
                  className={`p-3.5 rounded-xl text-xs font-medium flex items-start gap-2 ${
                    collectionNotice.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                      : collectionNotice.type === 'warning'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                      : 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{collectionNotice.text}</span>
                </div>
              )}
            </div>

            {/* Persistent Offline Queue Panel */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Offline Sync Queue ({orgPendingQueue.length})
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Device: <span className="font-mono-num">{deviceId}</span> · Last sync:{' '}
                    {lastSyncedAt
                      ? new Date(lastSyncedAt).toLocaleTimeString('en-PH')
                      : 'Pending initial sync'}
                  </p>
                </div>
              </div>
              {orgPendingQueue.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  All physical cash collections on this device are synchronized.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {orgPendingQueue.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.studentName} ({item.studentId})
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 font-mono-num">
                          {item.id} · {item.feeTitle}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono-num font-semibold text-slate-900 dark:text-white">
                          {formatPeso(item.amountCentavos)}
                        </div>
                        <PaymentStatusText status="PENDING SYNC" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PAID/UNPAID ROSTER & PDF/EXCEL/CSV REPORTS */}
      {activeTab === 'roster' && activeOrg && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Student Collection Roster &amp; Financial Reports
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Monitor paid vs. unpaid students and export official {activeOrg.code} reports.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!permissions.canExportReports}
                  onClick={() => handleExport('pdf')}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#61063B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#4b052d] active:scale-[0.98] disabled:opacity-40 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Export PDF
                </button>
                <button
                  type="button"
                  disabled={!permissions.canExportReports}
                  onClick={() => handleExport('xlsx')}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#03045E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#020346] active:scale-[0.98] disabled:opacity-40 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export Excel
                </button>
                <button
                  type="button"
                  disabled={!permissions.canExportReports}
                  onClick={() => handleExport('csv')}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Ledger CSV
                </button>
                <button
                  type="button"
                  disabled={!permissions.canExportReports}
                  onClick={() => {
                    const paidSet = new Set(
                      rosterWithStatus
                        .filter((r) => r.status === 'PAID')
                        .map((r) => r.student.studentId)
                    );
                    exportRosterStatusCsv(roster, paidSet, activeOrg.code);
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Roster CSV
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="w-full sm:w-auto overflow-x-auto no-scrollbar">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  {(['all', 'PAID', 'UNPAID', 'PENDING SYNC'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setRosterStatusFilter(st)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        rosterStatusFilter === st
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {st === 'all' ? 'All Students' : st}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Search ID, name, or college..."
                className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs w-full sm:w-64"
              />
            </div>

            {/* Mobile Roster Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {rosterWithStatus.map(({ student, status, clearance }) => (
                <div key={student.studentId} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {student.fullName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="font-mono-num font-medium">{student.studentId}</span>
                        <span className="mx-1.5">·</span>
                        <span>{student.college}</span>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <PaymentStatusText status={status} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">{student.program}</span>
                    <span className="font-mono-num shrink-0">{clearance?.txId || '—'}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Roster Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Student ID</th>
                    <th className="py-2.5 pr-4 font-medium">Name</th>
                    <th className="py-2.5 pr-4 font-medium">College &amp; Program</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 font-medium text-right">Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {rosterWithStatus.map(({ student, status, clearance }) => (
                    <tr key={student.studentId}>
                      <td className="py-3 pr-4 font-mono-num text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {student.studentId}
                      </td>
                      <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                        {student.fullName}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400">
                        {student.college} · {student.program}
                      </td>
                      <td className="py-3 pr-4">
                        <PaymentStatusText status={status} />
                      </td>
                      <td className="py-3 text-right font-mono-num text-xs text-slate-500 dark:text-slate-400">
                        {clearance?.txId || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: OFFICERS & CONFIGURABLE PERMISSIONS */}
      {activeTab === 'team' && activeOrg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#03045E] dark:text-blue-300" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Designated Officers &amp; Collectors ({members.length})
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cashiers and officers operate within this unified organization workspace with role-specific permissions.
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {members.map((member) => (
                <div key={member.uid} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {member.fullName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {member.roleTitle} · <span className="font-mono-num">{member.uid}</span> ·{' '}
                        <span className="font-semibold">{member.status}</span>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PERMISSION_LABELS.map((p) => {
                      const enabled = member.permissions[p.key];
                      return (
                        <button
                          key={p.key}
                          type="button"
                          disabled={!permissions.canManageMembers || !isOnline}
                          onClick={() => handleToggleMemberPermission(member, p.key)}
                          className={`min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl sm:rounded-lg text-xs font-medium border text-left active:scale-[0.98] transition-all ${
                            enabled
                              ? 'border-[#03045E] bg-[#03045E]/10 text-[#03045E] dark:border-blue-400 dark:bg-blue-950/50 dark:text-blue-200'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {enabled ? '✓ ' : '○ '}
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Designate Authorized User
            </h3>
            <form onSubmit={handleSaveMember} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">User Auth UID</span>
                <input
                  required
                  value={newMemberUid}
                  onChange={(e) => setNewMemberUid(e.target.value)}
                  placeholder="Firebase Auth UID of student officer"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Full Name</span>
                <input
                  required
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Officer full name"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Role Title</span>
                <input
                  required
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-2 pt-1">
                {PERMISSION_LABELS.map((p) => (
                  <label key={p.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newMemberPerms[p.key]}
                      onChange={(e) =>
                        setNewMemberPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))
                      }
                    />
                    {p.label}
                  </label>
                ))}
              </div>
              {teamNotice && (
                <p className="text-xs text-[#61063B] dark:text-pink-300">{teamNotice}</p>
              )}
              <button
                type="submit"
                disabled={!permissions.canManageMembers || !isOnline}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#61063B] text-white text-sm font-semibold hover:bg-[#4c052e] disabled:opacity-40"
              >
                Assign Officer &amp; Permissions
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 4: ORG PROFILE, ANNOUNCEMENTS & STUDENT FEEDBACK */}
      {activeTab === 'comms' && activeOrg && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Organization Profile ({activeOrg.code})
              </h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCommsNotice(null);
                  const updates = {
                    description: orgDescEdit,
                    contactEmail: orgEmailEdit,
                  };
                  if (demoHandlers) {
                    await demoHandlers.onUpdateProfile(activeOrg.id, updates);
                  } else {
                    await updateOrganizationProfile(user, activeOrg.id, updates);
                  }
                  setCommsNotice('Organization profile updated.');
                }}
                className="space-y-3"
              >
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Official Contact Email</span>
                  <input
                    required
                    type="email"
                    value={orgEmailEdit}
                    onChange={(e) => setOrgEmailEdit(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Directory Description</span>
                  <textarea
                    required
                    rows={3}
                    value={orgDescEdit}
                    onChange={(e) => setOrgDescEdit(e.target.value)}
                    className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </label>
                <button
                  type="submit"
                  disabled={!permissions.canManageProfile || !isOnline}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#03045E] text-white text-xs font-semibold disabled:opacity-40"
                >
                  Save Profile
                </button>
              </form>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Publish Organization Announcement
              </h3>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!annTitle.trim() || !annBody.trim()) return;
                  const annPayload = {
                    orgId: activeOrg.id,
                    orgName: activeOrg.name,
                    title: annTitle,
                    body: annBody,
                    category: 'organization' as const,
                    isPinned: false,
                  };
                  if (demoHandlers) {
                    await demoHandlers.onPostAnnouncement(annPayload);
                  } else {
                    await postAnnouncement(user, annPayload);
                  }
                  setAnnTitle('');
                  setAnnBody('');
                  setCommsNotice('Announcement published to student feed.');
                }}
                className="space-y-3"
              >
                <input
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Announcement headline"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <textarea
                  required
                  rows={3}
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Collection schedule, venue, or student advisory..."
                  className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                {commsNotice && (
                  <p className="text-xs text-[#61063B] dark:text-pink-300">{commsNotice}</p>
                )}
                <button
                  type="submit"
                  disabled={!permissions.canPostAnnouncements || !isOnline}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#61063B] text-white text-xs font-semibold disabled:opacity-40"
                >
                  Publish Notice
                </button>
              </form>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                {announcements
                  .filter((a) => a.orgId === activeOrg.id)
                  .map((a) => (
                    <div key={a.id} className="text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{a.title}</span>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">{a.body}</p>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#61063B] dark:text-pink-300" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Student Feedback &amp; Inquiries
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {feedbackList.filter((f) => f.orgId === activeOrg.id).length === 0 ? (
                <p className="py-6 text-xs text-slate-500 dark:text-slate-400">
                  No student inquiries routed to {activeOrg.code} yet.
                </p>
              ) : (
                feedbackList
                  .filter((f) => f.orgId === activeOrg.id)
                  .map((fb) => (
                    <div key={fb.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {fb.studentName} ({fb.studentId}) · {fb.category} ·{' '}
                        <span className="font-semibold">{fb.status}</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {fb.subject}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{fb.message}</p>
                      {fb.response && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-300">
                          Sent reply: {fb.response}
                        </p>
                      )}
                      {permissions.canManageFeedback && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            value={fbReplyMap[fb.id] || ''}
                            onChange={(e) =>
                              setFbReplyMap((prev) => ({ ...prev, [fb.id]: e.target.value }))
                            }
                            placeholder="Write official response..."
                            className="flex-1 min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const reply = fbReplyMap[fb.id] || '';
                              if (!reply.trim()) return;
                              if (demoHandlers) {
                                await demoHandlers.onRespondFeedback(fb.id, 'resolved', reply);
                              } else {
                                await respondToFeedback(user, fb.id, 'resolved', reply);
                              }
                              setFbReplyMap((prev) => ({ ...prev, [fb.id]: '' }));
                            }}
                            className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl sm:rounded-lg bg-[#03045E] text-white text-xs font-semibold active:scale-[0.98] transition-all whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: NEW ORGANIZATION ACCOUNT APPLICATION */}
      {activeTab === 'apply' && (
        <div className="max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Apply for Student Organization Account
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Applications require review and approval by the Office of Student Relations (OSR) before cash collection is enabled.
            </p>
          </div>
          <form onSubmit={handleApplyOrg} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Acronym / Code</span>
              <input
                required
                maxLength={24}
                value={appCode}
                onChange={(e) => setAppCode(e.target.value)}
                placeholder="e.g. COED-SC"
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Organization Name</span>
              <input
                required
                maxLength={120}
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="College of Education Student Council"
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Category</span>
              <select
                value={appCategory}
                onChange={(e) => setAppCategory(e.target.value as Organization['category'])}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="university_wide">University-Wide</option>
                <option value="college_council">College Council</option>
                <option value="academic_society">Academic Society</option>
                <option value="special_interest">Special Interest</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">College Scope</span>
              <input
                required
                value={appScope}
                onChange={(e) => setAppScope(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Official Contact Email</span>
              <input
                required
                type="email"
                value={appEmail}
                onChange={(e) => setAppEmail(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Mandate &amp; Description</span>
              <textarea
                required
                rows={3}
                value={appDesc}
                onChange={(e) => setAppDesc(e.target.value)}
                placeholder="Describe student representation scope and planned fee collection activities..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            {appNotice && (
              <p className="sm:col-span-2 text-xs text-[#61063B] dark:text-pink-300">{appNotice}</p>
            )}
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={!isOnline}
                className="w-full sm:w-auto min-h-[48px] sm:min-h-[44px] px-6 py-2.5 rounded-xl bg-[#61063B] text-white text-sm font-semibold hover:bg-[#4b052d] active:scale-[0.98] disabled:opacity-40 transition-all"
              >
                Submit Application to OSR
              </button>
            </div>
          </form>
        </div>
      )}
        </motion.div>
      </AnimatePresence>

      {/* MOBILE BOTTOM TAB BAR */}
      <nav
        aria-label="Organization mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'collect', label: 'Scan QR', icon: QrCode },
            { id: 'roster', label: 'Roster', icon: FileSpreadsheet },
            { id: 'team', label: 'Team', icon: Users },
            { id: 'comms', label: 'Notices', icon: Megaphone },
            { id: 'apply', label: 'Register', icon: Plus },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium active:scale-95 transition-transform ${
                active
                  ? 'text-[#03045E] dark:text-blue-300 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="org-mobile-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-[#03045E] dark:bg-blue-300"
                />
              )}
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
