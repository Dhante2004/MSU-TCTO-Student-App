import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AcademicTerm,
  Announcement,
  FeeAssessment,
  OfflinePendingTransaction,
  Organization,
  PaymentTransaction,
  RosterStudent,
  StudentClearance,
} from '../types/app';
import { sanitizeId } from '../types/app';

interface MsuTctoOfflineDB extends DBSchema {
  roster: {
    key: string;
    value: RosterStudent;
  };
  assessments: {
    key: string;
    value: FeeAssessment;
  };
  clearances: {
    key: string;
    value: StudentClearance;
  };
  transactions: {
    key: string;
    value: PaymentTransaction;
  };
  organizations: {
    key: string;
    value: Organization;
  };
  announcements: {
    key: string;
    value: Announcement;
  };
  terms: {
    key: string;
    value: AcademicTerm;
  };
  pendingQueue: {
    key: string;
    value: OfflinePendingTransaction;
  };
  meta: {
    key: string;
    value: { key: string; value: string };
  };
}

const DB_NAME = 'msu_tcto_student_app_offline_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<MsuTctoOfflineDB>> | null = null;

function getOfflineDb(): Promise<IDBPDatabase<MsuTctoOfflineDB>> {
  if (!dbPromise) {
    dbPromise = openDB<MsuTctoOfflineDB>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains('roster')) {
          database.createObjectStore('roster', { keyPath: 'studentId' });
        }
        if (!database.objectStoreNames.contains('assessments')) {
          database.createObjectStore('assessments', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('clearances')) {
          database.createObjectStore('clearances', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('transactions')) {
          database.createObjectStore('transactions', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('organizations')) {
          database.createObjectStore('organizations', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('announcements')) {
          database.createObjectStore('announcements', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('terms')) {
          database.createObjectStore('terms', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('pendingQueue')) {
          database.createObjectStore('pendingQueue', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('meta')) {
          database.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const idb = await getOfflineDb();
  const existing = await idb.get('meta', 'deviceId');
  if (existing?.value) return existing.value;
  const randomSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  const deviceId = `DEV-${randomSuffix}`;
  await idb.put('meta', { key: 'deviceId', value: deviceId });
  return deviceId;
}

export async function getLastSyncTimestamp(): Promise<string | null> {
  const idb = await getOfflineDb();
  const record = await idb.get('meta', 'lastSyncedAt');
  return record?.value ?? null;
}

export async function setLastSyncTimestamp(iso: string): Promise<void> {
  const idb = await getOfflineDb();
  await idb.put('meta', { key: 'lastSyncedAt', value: iso });
}

export async function cacheSnapshotData(payload: {
  roster?: RosterStudent[];
  assessments?: FeeAssessment[];
  clearances?: StudentClearance[];
  transactions?: PaymentTransaction[];
  organizations?: Organization[];
  announcements?: Announcement[];
  terms?: AcademicTerm[];
}): Promise<void> {
  const idb = await getOfflineDb();
  const writeStore = async <K extends keyof MsuTctoOfflineDB>(
    storeName: K,
    items: MsuTctoOfflineDB[K]['value'][] | undefined
  ) => {
    if (!items) return;
    // Strip Firestore Timestamp objects so IndexedDB structured cloning is lossless
    const tx = idb.transaction(storeName as never, 'readwrite');
    await tx.store.clear();
    for (const item of items) {
      await tx.store.put(JSON.parse(JSON.stringify(item)));
    }
    await tx.done;
  };

  await Promise.all([
    writeStore('roster', payload.roster),
    writeStore('assessments', payload.assessments),
    writeStore('clearances', payload.clearances),
    writeStore('transactions', payload.transactions),
    writeStore('organizations', payload.organizations),
    writeStore('announcements', payload.announcements),
    writeStore('terms', payload.terms),
  ]);
}

export async function loadOfflineSnapshot(): Promise<{
  roster: RosterStudent[];
  assessments: FeeAssessment[];
  clearances: StudentClearance[];
  transactions: PaymentTransaction[];
  organizations: Organization[];
  announcements: Announcement[];
  terms: AcademicTerm[];
  pendingQueue: OfflinePendingTransaction[];
  lastSyncedAt: string | null;
}> {
  const idb = await getOfflineDb();
  const [
    roster,
    assessments,
    clearances,
    transactions,
    organizations,
    announcements,
    terms,
    pendingQueue,
    lastSyncedAt,
  ] = await Promise.all([
    idb.getAll('roster'),
    idb.getAll('assessments'),
    idb.getAll('clearances'),
    idb.getAll('transactions'),
    idb.getAll('organizations'),
    idb.getAll('announcements'),
    idb.getAll('terms'),
    idb.getAll('pendingQueue'),
    getLastSyncTimestamp(),
  ]);

  return {
    roster,
    assessments,
    clearances,
    transactions,
    organizations,
    announcements,
    terms,
    pendingQueue,
    lastSyncedAt,
  };
}

export async function enqueueOfflinePayment(
  item: OfflinePendingTransaction
): Promise<OfflinePendingTransaction[]> {
  const idb = await getOfflineDb();
  // Prevent duplicate enqueue for the same idempotencyKey in local queue
  const currentQueue = await idb.getAll('pendingQueue');
  const alreadyQueued = currentQueue.find(
    (q) => q.idempotencyKey === item.idempotencyKey || (q.studentId === item.studentId && q.feeId === item.feeId && q.termId === item.termId)
  );
  if (alreadyQueued) {
    throw new Error('This student already has a PENDING SYNC cash payment queued on this device for this fee.');
  }
  await idb.put('pendingQueue', item);
  return idb.getAll('pendingQueue');
}

export async function getPendingQueue(): Promise<OfflinePendingTransaction[]> {
  const idb = await getOfflineDb();
  return idb.getAll('pendingQueue');
}

export interface SyncBatchSummary {
  syncedPaidCount: number;
  flaggedConflictCount: number;
  failedCount: number;
  remainingQueue: OfflinePendingTransaction[];
}

/**
 * Atomic synchronization engine:
 * - Processes each offline-queued cash payment with an idempotency key.
 * - Uses Firestore `runTransaction` on `/studentClearances/{termId}_{studentId}_{feeId}` to prevent double-counting.
 * - If clearance is already PAID under a DIFFERENT idempotencyKey, records the payment as NEEDS REVIEW
 *   and opens a `/transactionConflicts/{conflictId}` item instead of silently discarding the transaction.
 */
export async function syncPendingQueueToFirestore(actor: {
  uid: string;
  email: string;
  role: 'OSR' | 'ORG_OFFICER' | 'STUDENT';
}): Promise<SyncBatchSummary> {
  const idb = await getOfflineDb();
  const queue = await idb.getAll('pendingQueue');
  let syncedPaidCount = 0;
  let flaggedConflictCount = 0;
  let failedCount = 0;

  for (const item of queue) {
    const clearanceId = sanitizeId(`${item.termId}_${item.studentId}_${item.feeId}`);
    const clearanceRef = doc(db, 'studentClearances', clearanceId);
    const txRef = doc(db, 'transactions', item.id);
    const feeRef = doc(db, 'feeAssessments', item.feeId);

    try {
      const outcome = await runTransaction(db, async (transaction) => {
        const feeSnap = await transaction.get(feeRef);
        const clearanceSnap = await transaction.get(clearanceRef);
        const existingTxSnap = await transaction.get(txRef);

        // Idempotent retry: if this exact txId already landed on server, treat as synced
        if (existingTxSnap.exists()) {
          return 'ALREADY_SYNCED' as const;
        }

        if (!feeSnap.exists() || feeSnap.data().status !== 'authorized') {
          const conflictId = sanitizeId(`CONF_${item.id}`);
          const conflictRef = doc(db, 'transactionConflicts', conflictId);
          transaction.set(txRef, {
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
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          transaction.set(conflictRef, {
            id: conflictId,
            txId: item.id,
            existingTxId: item.id,
            clearanceId,
            termId: item.termId,
            orgId: item.orgId,
            studentId: item.studentId,
            studentName: item.studentName,
            feeId: item.feeId,
            feeTitle: item.feeTitle,
            amountCentavos: item.amountCentavos,
            reason: 'UNAUTHORIZED_FEE',
            status: 'OPEN',
            orgViewerUids: item.orgViewerUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return 'CONFLICT' as const;
        }

        const feeData = feeSnap.data();
        const existingClearance = clearanceSnap.exists() ? clearanceSnap.data() : null;

        // Duplicate payment detected from independent offline device!
        if (
          existingClearance &&
          existingClearance.status === 'PAID' &&
          existingClearance.idempotencyKey !== item.idempotencyKey
        ) {
          const conflictId = sanitizeId(`CONF_${item.id}`);
          const conflictRef = doc(db, 'transactionConflicts', conflictId);
          transaction.set(txRef, {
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
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          transaction.set(conflictRef, {
            id: conflictId,
            txId: item.id,
            existingTxId: existingClearance.txId || 'UNKNOWN',
            clearanceId,
            termId: item.termId,
            orgId: item.orgId,
            studentId: item.studentId,
            studentName: item.studentName,
            feeId: item.feeId,
            feeTitle: item.feeTitle,
            amountCentavos: item.amountCentavos,
            reason: 'DUPLICATE_OFFLINE_PAYMENT',
            status: 'OPEN',
            orgViewerUids: item.orgViewerUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return 'CONFLICT' as const;
        }

        // Amount mismatch check
        if (feeData.amountCentavos !== item.amountCentavos) {
          const conflictId = sanitizeId(`CONF_${item.id}`);
          const conflictRef = doc(db, 'transactionConflicts', conflictId);
          transaction.set(txRef, {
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
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          transaction.set(conflictRef, {
            id: conflictId,
            txId: item.id,
            existingTxId: existingClearance?.txId || item.id,
            clearanceId,
            termId: item.termId,
            orgId: item.orgId,
            studentId: item.studentId,
            studentName: item.studentName,
            feeId: item.feeId,
            feeTitle: item.feeTitle,
            amountCentavos: item.amountCentavos,
            reason: 'AMOUNT_MISMATCH',
            status: 'OPEN',
            orgViewerUids: item.orgViewerUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return 'CONFLICT' as const;
        }

        // Nominal validation: atomically mark clearance PAID and commit immutable transaction
        transaction.set(txRef, {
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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        transaction.set(
          clearanceRef,
          {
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
            paidAt: item.clientRecordedAt,
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );

        const logId = sanitizeId(`LOG_SYNC_${item.id}`);
        transaction.set(doc(collection(db, 'auditLogs'), logId), {
          id: logId,
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: item.recordedOffline ? 'OFFLINE_PAYMENT_SYNCED' : 'CASH_PAYMENT_RECORDED',
          targetCollection: 'transactions',
          targetId: item.id,
          summary: `Validated physical cash payment for ${item.studentId} (${item.feeTitle}) on ${item.deviceId}.`,
          createdAt: serverTimestamp(),
        });

        return 'PAID' as const;
      });

      await idb.delete('pendingQueue', item.id);
      if (outcome === 'CONFLICT') {
        flaggedConflictCount += 1;
      } else {
        syncedPaidCount += 1;
      }
    } catch (error) {
      failedCount += 1;
      const updatedItem: OfflinePendingTransaction = {
        ...item,
        retryCount: item.retryCount + 1,
        lastError: error instanceof Error ? error.message : 'Sync failed',
      };
      await idb.put('pendingQueue', updatedItem);
      if (error instanceof Error && error.message.includes('permission')) {
        handleFirestoreError(error, OperationType.WRITE, `transactions/${item.id}`);
      }
    }
  }

  const remainingQueue = await idb.getAll('pendingQueue');
  if (failedCount === 0) {
    await setLastSyncTimestamp(new Date().toISOString());
  }

  return {
    syncedPaidCount,
    flaggedConflictCount,
    failedCount,
    remainingQueue,
  };
}
