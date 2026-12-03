import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { buildQrPassPayload } from './qrTools';
import {
  type AcademicTerm,
  type Announcement,
  type AuditLog,
  type FeeAssessment,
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
  sanitizeId,
} from '../types/app';

export const DEFAULT_OFFICER_PERMISSIONS: OrgPermissions = {
  canScanQr: true,
  canRecordCash: true,
  canSyncTransactions: true,
  canManageMembers: false,
  canExportReports: true,
  canPostAnnouncements: false,
  canManageFeedback: true,
  canManageProfile: false,
};

export const FULL_ADMIN_PERMISSIONS: OrgPermissions = {
  canScanQr: true,
  canRecordCash: true,
  canSyncTransactions: true,
  canManageMembers: true,
  canExportReports: true,
  canPostAnnouncements: true,
  canManageFeedback: true,
  canManageProfile: true,
};

export async function recordAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: 'OSR' | 'ORG_OFFICER' | 'STUDENT';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}) {
  const id = sanitizeId(`LOG_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail.slice(0, 160),
      actorRole: params.actorRole,
      action: params.action.slice(0, 80),
      targetCollection: params.targetCollection.slice(0, 64),
      targetId: params.targetId.slice(0, 128),
      summary: params.summary.slice(0, 320),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function registerOrUpdateStudentProfile(
  user: User,
  payload: {
    studentId: string;
    fullName: string;
    college: string;
    program: string;
    yearLevel: string;
    phone: string;
    address: string;
  }
): Promise<void> {
  const uid = user.uid;
  const cleanStudentId = sanitizeId(payload.studentId);
  const qrPassCode = await buildQrPassPayload(cleanStudentId, uid);
  const publicRef = doc(db, 'students', uid);
  const privateRef = doc(db, 'students', uid, 'private', 'info');
  const rosterRef = doc(db, 'studentRoster', cleanStudentId);

  try {
    const existingSnap = await getDoc(publicRef);
    const batch = writeBatch(db);

    if (!existingSnap.exists()) {
      batch.set(publicRef, {
        uid,
        studentId: cleanStudentId,
        fullName: payload.fullName.trim().slice(0, 120),
        college: payload.college.trim().slice(0, 120),
        program: payload.program.trim().slice(0, 120),
        yearLevel: payload.yearLevel.trim().slice(0, 32),
        qrPassCode,
        enrollmentStatus: 'enrolled',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(publicRef, {
        fullName: payload.fullName.trim().slice(0, 120),
        college: payload.college.trim().slice(0, 120),
        program: payload.program.trim().slice(0, 120),
        yearLevel: payload.yearLevel.trim().slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(privateRef, {
      uid,
      email: (user.email || 'student@msutcto.edu.ph').slice(0, 160),
      phone: payload.phone.trim().slice(0, 32),
      address: payload.address.trim().slice(0, 240),
      updatedAt: serverTimestamp(),
    });

    const rosterSnap = await getDoc(rosterRef);
    if (!rosterSnap.exists()) {
      batch.set(rosterRef, {
        studentId: cleanStudentId,
        studentUid: uid,
        fullName: payload.fullName.trim().slice(0, 120),
        college: payload.college.trim().slice(0, 120),
        program: payload.program.trim().slice(0, 120),
        yearLevel: payload.yearLevel.trim().slice(0, 32),
        qrPassCode,
        enrollmentStatus: 'enrolled',
        isCollectionActive: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(rosterRef, {
        fullName: payload.fullName.trim().slice(0, 120),
        college: payload.college.trim().slice(0, 120),
        program: payload.program.trim().slice(0, 120),
        yearLevel: payload.yearLevel.trim().slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `students/${uid}`);
  }
}

export async function submitOrganizationApplication(
  user: User,
  payload: {
    code: string;
    name: string;
    category: Organization['category'];
    collegeScope: string;
    description: string;
    contactEmail: string;
  },
  autoApprove = false
): Promise<string> {
  const orgId = sanitizeId(`ORG_${payload.code.toUpperCase()}_${Date.now().toString(36).slice(-4)}`);
  const orgRef = doc(db, 'organizations', orgId);
  const memberRef = doc(db, 'organizations', orgId, 'members', user.uid);

  try {
    await setDoc(orgRef, {
      id: orgId,
      code: payload.code.trim().toUpperCase().slice(0, 24),
      name: payload.name.trim().slice(0, 120),
      category: payload.category,
      collegeScope: payload.collegeScope.trim().slice(0, 120),
      description: payload.description.trim().slice(0, 500),
      contactEmail: payload.contactEmail.trim().slice(0, 160),
      status: autoApprove ? 'approved' : 'pending_approval',
      applicantUid: user.uid,
      officerUids: [user.uid],
      ...(autoApprove ? { approvedByUid: user.uid } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(memberRef, {
      uid: user.uid,
      orgId,
      fullName: (user.displayName || user.email || 'Organization Officer').slice(0, 120),
      roleTitle: 'President / Lead Officer',
      status: 'active',
      permissions: FULL_ADMIN_PERMISSIONS,
      orgAdminUids: [user.uid],
      grantedByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await recordAuditLog({
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole: autoApprove ? 'OSR' : 'ORG_OFFICER',
      action: autoApprove ? 'ORG_CREATED_APPROVED' : 'ORG_APPLICATION_SUBMITTED',
      targetCollection: 'organizations',
      targetId: orgId,
      summary: `${payload.name} (${payload.code}) submitted for organization account registration.`,
    });

    return orgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `organizations/${orgId}`);
  }
}

export async function updateOrganizationStatus(
  adminUser: User,
  orgId: string,
  status: Organization['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      status,
      approvedByUid: adminUser.uid,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: adminUser.uid,
      actorEmail: adminUser.email || '',
      actorRole: 'OSR',
      action: `ORG_STATUS_${status.toUpperCase()}`,
      targetCollection: 'organizations',
      targetId: orgId,
      summary: `OSR changed organization ${orgId} status to ${status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `organizations/${orgId}`);
  }
}

export async function updateOrganizationProfile(
  actor: User,
  orgId: string,
  payload: { description: string; contactEmail: string }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      description: payload.description.trim().slice(0, 500),
      contactEmail: payload.contactEmail.trim().slice(0, 160),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email || '',
      actorRole: 'ORG_OFFICER',
      action: 'ORG_PROFILE_UPDATED',
      targetCollection: 'organizations',
      targetId: orgId,
      summary: `Updated profile details for organization ${orgId}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `organizations/${orgId}`);
  }
}

export async function upsertOrganizationMember(
  actor: User,
  org: Organization,
  member: {
    uid: string;
    fullName: string;
    roleTitle: string;
    status: 'active' | 'revoked';
    permissions: OrgPermissions;
  }
): Promise<void> {
  const cleanMemberUid = sanitizeId(member.uid);
  const memberRef = doc(db, 'organizations', org.id, 'members', cleanMemberUid);
  const orgRef = doc(db, 'organizations', org.id);

  try {
    const existingSnap = await getDoc(memberRef);
    const updatedOfficerUids = Array.from(
      new Set(
        member.status === 'active'
          ? [...org.officerUids, cleanMemberUid]
          : org.officerUids.filter((u) => u !== cleanMemberUid)
      )
    ).slice(0, 25);

    const orgAdminUids = Array.from(new Set([org.applicantUid, actor.uid])).slice(0, 10);

    if (!existingSnap.exists()) {
      await setDoc(memberRef, {
        uid: cleanMemberUid,
        orgId: org.id,
        fullName: member.fullName.trim().slice(0, 120),
        roleTitle: member.roleTitle.trim().slice(0, 80),
        status: member.status,
        permissions: member.permissions,
        orgAdminUids,
        grantedByUid: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(memberRef, {
        roleTitle: member.roleTitle.trim().slice(0, 80),
        status: member.status,
        permissions: member.permissions,
        orgAdminUids,
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(orgRef, {
      officerUids: updatedOfficerUids,
      updatedAt: serverTimestamp(),
    });

    await recordAuditLog({
      actorUid: actor.uid,
      actorEmail: actor.email || '',
      actorRole: 'ORG_OFFICER',
      action: 'ORG_MEMBER_PERMISSIONS_UPDATED',
      targetCollection: `organizations/${org.id}/members`,
      targetId: cleanMemberUid,
      summary: `Configured ${member.fullName} (${member.roleTitle}) permissions [${member.status}] in ${org.code}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `organizations/${org.id}/members/${cleanMemberUid}`);
  }
}

export async function createAcademicTerm(
  adminUser: User,
  payload: {
    code: string;
    name: string;
    status: AcademicTerm['status'];
    enrollmentStart: string;
    enrollmentEnd: string;
  }
): Promise<void> {
  const id = sanitizeId(payload.code);
  try {
    await setDoc(doc(db, 'academicTerms', id), {
      id,
      code: payload.code.trim().slice(0, 32),
      name: payload.name.trim().slice(0, 120),
      status: payload.status,
      enrollmentStart: payload.enrollmentStart,
      enrollmentEnd: payload.enrollmentEnd,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: adminUser.uid,
      actorEmail: adminUser.email || '',
      actorRole: 'OSR',
      action: 'TERM_CREATED',
      targetCollection: 'academicTerms',
      targetId: id,
      summary: `Created academic term ${payload.name} (${payload.status}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `academicTerms/${id}`);
  }
}

export async function updateAcademicTermStatus(
  adminUser: User,
  termId: string,
  status: AcademicTerm['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'academicTerms', termId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: adminUser.uid,
      actorEmail: adminUser.email || '',
      actorRole: 'OSR',
      action: 'TERM_STATUS_UPDATED',
      targetCollection: 'academicTerms',
      targetId: termId,
      summary: `Set term ${termId} status to ${status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `academicTerms/${termId}`);
  }
}

export async function createFeeAssessment(
  adminUser: User,
  payload: {
    termId: string;
    orgId: string;
    orgName: string;
    title: string;
    category: FeeAssessment['category'];
    amountCentavos: number;
    isMandatory: boolean;
    targetCollege: string;
    osrAuthorizationCode: string;
  }
): Promise<void> {
  const id = sanitizeId(`FEE_${payload.termId}_${payload.orgId}_${Date.now().toString(36).slice(-4)}`);
  try {
    await setDoc(doc(db, 'feeAssessments', id), {
      id,
      termId: payload.termId,
      orgId: payload.orgId,
      orgName: payload.orgName.slice(0, 120),
      title: payload.title.trim().slice(0, 120),
      category: payload.category,
      amountCentavos: Math.round(payload.amountCentavos),
      isMandatory: payload.isMandatory,
      targetCollege: payload.targetCollege.trim().slice(0, 120),
      osrAuthorizationCode: payload.osrAuthorizationCode.trim().slice(0, 64),
      status: 'authorized',
      authorizedByUid: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: adminUser.uid,
      actorEmail: adminUser.email || '',
      actorRole: 'OSR',
      action: 'FEE_ASSESSMENT_AUTHORIZED',
      targetCollection: 'feeAssessments',
      targetId: id,
      summary: `Authorized fee "${payload.title}" (${payload.osrAuthorizationCode}) for ${payload.orgName}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `feeAssessments/${id}`);
  }
}

export async function addRosterStudentRecord(
  adminUser: User,
  payload: {
    studentId: string;
    fullName: string;
    college: string;
    program: string;
    yearLevel: string;
  }
): Promise<void> {
  const cleanId = sanitizeId(payload.studentId);
  const pseudoUid = `STU_${cleanId}`;
  const qrPassCode = await buildQrPassPayload(cleanId, pseudoUid);
  try {
    await setDoc(doc(db, 'studentRoster', cleanId), {
      studentId: cleanId,
      studentUid: pseudoUid,
      fullName: payload.fullName.trim().slice(0, 120),
      college: payload.college.trim().slice(0, 120),
      program: payload.program.trim().slice(0, 120),
      yearLevel: payload.yearLevel.trim().slice(0, 32),
      qrPassCode,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
      updatedAt: serverTimestamp(),
    });
    await recordAuditLog({
      actorUid: adminUser.uid,
      actorEmail: adminUser.email || '',
      actorRole: 'OSR',
      action: 'ROSTER_STUDENT_ADDED',
      targetCollection: 'studentRoster',
      targetId: cleanId,
      summary: `Added student ${cleanId} (${payload.fullName}) to active enrollment roster.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `studentRoster/${cleanId}`);
  }
}

export async function resolveTransactionConflict(
  adminUser: User,
  conflict: TransactionConflict,
  resolution: 'RESOLVED_KEPT_FIRST' | 'RESOLVED_REVERSED_DUPLICATE',
  note: string
): Promise<void> {
  const conflictRef = doc(db, 'transactionConflicts', conflict.id);
  const duplicateTxRef = doc(db, 'transactions', conflict.txId);

  try {
    await runTransaction(db, async (tx) => {
      tx.update(conflictRef, {
        status: resolution,
        resolutionNote: note.trim().slice(0, 240),
        resolvedByUid: adminUser.uid,
        updatedAt: serverTimestamp(),
      });

      tx.update(duplicateTxRef, {
        status: resolution === 'RESOLVED_REVERSED_DUPLICATE' ? 'REVERSED' : 'PAID',
        reversalReason:
          resolution === 'RESOLVED_REVERSED_DUPLICATE'
            ? note.trim().slice(0, 240)
            : '',
        reversedByUid: adminUser.uid,
        updatedAt: serverTimestamp(),
      });

      const logId = sanitizeId(`LOG_CONF_${conflict.id}`);
      tx.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorUid: adminUser.uid,
        actorEmail: adminUser.email || '',
        actorRole: 'OSR',
        action: `CONFLICT_${resolution}`,
        targetCollection: 'transactionConflicts',
        targetId: conflict.id,
        summary: `Resolved conflict for ${conflict.studentId} (${conflict.feeTitle}): ${note}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `transactionConflicts/${conflict.id}`);
  }
}

export async function reverseConfirmedTransaction(
  adminUser: User,
  txRecord: PaymentTransaction,
  reason: string
): Promise<void> {
  const txRef = doc(db, 'transactions', txRecord.id);
  const clearanceId = sanitizeId(`${txRecord.termId}_${txRecord.studentId}_${txRecord.feeId}`);
  const clearanceRef = doc(db, 'studentClearances', clearanceId);

  try {
    await runTransaction(db, async (tx) => {
      const cSnap = await tx.get(clearanceRef);
      tx.update(txRef, {
        status: 'REVERSED',
        reversalReason: reason.trim().slice(0, 240),
        reversedByUid: adminUser.uid,
        updatedAt: serverTimestamp(),
      });

      if (cSnap.exists() && cSnap.data().txId === txRecord.id) {
        tx.update(clearanceRef, {
          status: 'UNPAID',
          txId: '',
          idempotencyKey: '',
          paidAt: '',
          updatedAt: serverTimestamp(),
        });
      }

      const logId = sanitizeId(`LOG_REV_${txRecord.id}_${Date.now().toString(36).slice(-4)}`);
      tx.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorUid: adminUser.uid,
        actorEmail: adminUser.email || '',
        actorRole: 'OSR',
        action: 'TRANSACTION_REVERSED',
        targetCollection: 'transactions',
        targetId: txRecord.id,
        summary: `Reversed payment ${txRecord.id} (${txRecord.studentId}, ${txRecord.feeTitle}). Reason: ${reason}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${txRecord.id}`);
  }
}

export async function postAnnouncement(
  actor: User,
  payload: {
    orgId: string;
    orgName: string;
    title: string;
    body: string;
    category: Announcement['category'];
    isPinned: boolean;
  }
): Promise<void> {
  const id = sanitizeId(`ANN_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
  try {
    await setDoc(doc(db, 'announcements', id), {
      id,
      orgId: payload.orgId,
      orgName: payload.orgName.slice(0, 120),
      title: payload.title.trim().slice(0, 140),
      body: payload.body.trim().slice(0, 1000),
      category: payload.category,
      authorUid: actor.uid,
      authorName: (actor.displayName || actor.email || 'Campus Officer').slice(0, 120),
      isPinned: payload.isPinned,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function removeAnnouncement(announcementId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'announcements', announcementId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `announcements/${announcementId}`);
  }
}

export async function submitStudentFeedback(
  user: User,
  student: { studentId: string; fullName: string },
  org: { id: string; name: string; officerUids: string[] },
  payload: {
    subject: string;
    message: string;
    category: StudentFeedback['category'];
  }
): Promise<void> {
  const id = sanitizeId(`FB_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
  try {
    await setDoc(doc(db, 'feedback', id), {
      id,
      studentUid: user.uid,
      studentId: student.studentId,
      studentName: student.fullName.slice(0, 120),
      orgId: org.id,
      orgName: org.name.slice(0, 120),
      subject: payload.subject.trim().slice(0, 140),
      message: payload.message.trim().slice(0, 1000),
      category: payload.category,
      status: 'open',
      orgViewerUids: org.officerUids.slice(0, 25),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `feedback/${id}`);
  }
}

export async function respondToFeedback(
  actor: User,
  feedbackId: string,
  status: StudentFeedback['status'],
  response: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'feedback', feedbackId), {
      status,
      response: response.trim().slice(0, 800),
      respondedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `feedback/${feedbackId}`);
  }
}

export async function fetchOrgMembers(orgId: string): Promise<OrganizationMember[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'organizations', orgId, 'members'), where('orgId', '==', orgId))
    );
    return snap.docs.map((d) => d.data() as OrganizationMember);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `organizations/${orgId}/members`);
  }
}

/**
 * Seeds realistic fictional MSU-TCTO December 2026 simulated enrollment data
 * (Second Semester A.Y. 2026–2027 UAT pilot) if the workspace is freshly provisioned.
 */
export async function seedSampleUniversityData(adminUser: User): Promise<void> {
  const adminUid = adminUser.uid;
  const termsRef = doc(db, 'academicTerms', '2026-2027-2S');
  const termSnap = await getDoc(termsRef);
  if (termSnap.exists()) {
    return; // Already seeded
  }

  const batch = writeBatch(db);

  // 1. Academic Terms (December 2026 preparation -> January 2027 2nd Semester Enrollment)
  batch.set(doc(db, 'academicTerms', '2026-2027-1S'), {
    id: '2026-2027-1S',
    code: '2026-2027-1S',
    name: '1st Semester, A.Y. 2026–2027',
    status: 'closed',
    enrollmentStart: '2026-08-03',
    enrollmentEnd: '2026-08-21',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(termsRef, {
    id: '2026-2027-2S',
    code: '2026-2027-2S',
    name: '2nd Semester, A.Y. 2026–2027',
    status: 'active',
    enrollmentStart: '2027-01-05',
    enrollmentEnd: '2027-01-23',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Approved & Pending Student Organizations
  const orgs: Array<{
    id: string;
    code: string;
    name: string;
    category: Organization['category'];
    collegeScope: string;
    description: string;
    contactEmail: string;
    status: Organization['status'];
  }> = [
    {
      id: 'ORG_SSC',
      code: 'SSC',
      name: 'Supreme Student Council (SSC)',
      category: 'university_wide',
      collegeScope: 'All Colleges (University-Wide)',
      description: 'Official apex student governing body of MSU-TCTO coordinating university-wide student welfare, sportsfest, and campus clearance.',
      contactEmail: 'ssc@msutcto-campus.edu.ph',
      status: 'approved',
    },
    {
      id: 'ORG_COF',
      code: 'COF-SC',
      name: 'College of Fisheries Student Council',
      category: 'college_council',
      collegeScope: 'College of Fisheries',
      description: 'Represents fisheries, aquaculture, and marine resource management students across Bongao campus.',
      contactEmail: 'cof.council@msutcto-campus.edu.ph',
      status: 'approved',
    },
    {
      id: 'ORG_CAS_IT',
      code: 'BITS',
      name: 'Bongao Information Technology Society',
      category: 'academic_society',
      collegeScope: 'College of Arts & Sciences',
      description: 'Academic organization for Computer Science & Information Technology majors organizing hackathons and lab maintenance.',
      contactEmail: 'bits@msutcto-campus.edu.ph',
      status: 'approved',
    },
    {
      id: 'ORG_OCEAN',
      code: 'ORC',
      name: 'Oceanography Research Circle',
      category: 'special_interest',
      collegeScope: 'Institute of Oceanography & Environmental Science',
      description: 'Student-led coastal conservation, reef monitoring, and marine research society.',
      contactEmail: 'orc@msutcto-campus.edu.ph',
      status: 'pending_approval',
    },
  ];

  for (const org of orgs) {
    batch.set(doc(db, 'organizations', org.id), {
      ...org,
      applicantUid: adminUid,
      officerUids: [adminUid],
      approvedByUid: org.status === 'approved' ? adminUid : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'organizations', org.id, 'members', adminUid), {
      uid: adminUid,
      orgId: org.id,
      fullName: adminUser.displayName || 'OSR Pilot Officer',
      roleTitle: 'Designated Oversight Officer',
      status: 'active',
      permissions: FULL_ADMIN_PERMISSIONS,
      orgAdminUids: [adminUid],
      grantedByUid: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Official OSR-Authorized Fee Assessments (Centavos fixed-precision)
  const fees: Array<{
    id: string;
    orgId: string;
    orgName: string;
    title: string;
    category: FeeAssessment['category'];
    amountCentavos: number;
    isMandatory: boolean;
    targetCollege: string;
    authCode: string;
  }> = [
    {
      id: 'FEE_SSC_SEM2',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      title: 'SSC Semestral Membership & Student Welfare Fee',
      category: 'org_dues',
      amountCentavos: 15000, // ₱150.00
      isMandatory: true,
      targetCollege: 'All Colleges',
      authCode: 'OSR-2026-001',
    },
    {
      id: 'FEE_SSC_PUB',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      title: 'Campus Publication & Cultural Fund',
      category: 'tuition_misc',
      amountCentavos: 10000, // ₱100.00
      isMandatory: true,
      targetCollege: 'All Colleges',
      authCode: 'OSR-2026-002',
    },
    {
      id: 'FEE_COF_LAB',
      orgId: 'ORG_COF',
      orgName: 'College of Fisheries Student Council',
      title: 'Marine Hatchery & Field Practicum Kit Fee',
      category: 'lab_fee',
      amountCentavos: 25000, // ₱250.00
      isMandatory: false,
      targetCollege: 'College of Fisheries',
      authCode: 'OSR-2026-003',
    },
    {
      id: 'FEE_BITS_DUES',
      orgId: 'ORG_CAS_IT',
      orgName: 'Bongao Information Technology Society',
      title: 'BITS Computing Lab & Seminar Dues',
      category: 'org_dues',
      amountCentavos: 12000, // ₱120.00
      isMandatory: false,
      targetCollege: 'College of Arts & Sciences',
      authCode: 'OSR-2026-004',
    },
  ];

  for (const fee of fees) {
    batch.set(doc(db, 'feeAssessments', fee.id), {
      id: fee.id,
      termId: '2026-2027-2S',
      orgId: fee.orgId,
      orgName: fee.orgName,
      title: fee.title,
      category: fee.category,
      amountCentavos: fee.amountCentavos,
      isMandatory: fee.isMandatory,
      targetCollege: fee.targetCollege,
      osrAuthorizationCode: fee.authCode,
      status: 'authorized',
      authorizedByUid: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 4. Fictional MSU-TCTO Student Roster + Admin's own Student Profile for multi-interface UAT
  const adminStudentId = '2024-01001';
  const adminQr = await buildQrPassPayload(adminStudentId, adminUid);

  batch.set(doc(db, 'students', adminUid), {
    uid: adminUid,
    studentId: adminStudentId,
    fullName: adminUser.displayName || 'Al-Rashid Aminulla',
    college: 'College of Arts & Sciences',
    program: 'BS Information Technology',
    yearLevel: '3rd Year',
    qrPassCode: adminQr,
    enrollmentStatus: 'enrolled',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'students', adminUid, 'private', 'info'), {
    uid: adminUid,
    email: adminUser.email || 'student@msutcto.edu.ph',
    phone: '+63 917 555 0142',
    address: 'Sanga-Sanga, Bongao, Tawi-Tawi',
    updatedAt: serverTimestamp(),
  });

  const sampleRoster = [
    {
      studentId: adminStudentId,
      studentUid: adminUid,
      fullName: adminUser.displayName || 'Al-Rashid Aminulla',
      college: 'College of Arts & Sciences',
      program: 'BS Information Technology',
      yearLevel: '3rd Year',
      qrPassCode: adminQr,
    },
    {
      studentId: '2024-01482',
      studentUid: 'STU_2024_01482',
      fullName: 'Nur-Aina Halim',
      college: 'College of Fisheries',
      program: 'BS Fisheries',
      yearLevel: '2nd Year',
      qrPassCode: await buildQrPassPayload('2024-01482', 'STU_2024_01482'),
    },
    {
      studentId: '2023-00894',
      studentUid: 'STU_2023_00894',
      fullName: 'Benhar Isnaji',
      college: 'College of Arts & Sciences',
      program: 'BS Computer Science',
      yearLevel: '4th Year',
      qrPassCode: await buildQrPassPayload('2023-00894', 'STU_2023_00894'),
    },
    {
      studentId: '2025-02119',
      studentUid: 'STU_2025_02119',
      fullName: 'Sitti Rahma Abdurahman',
      college: 'College of Education',
      program: 'BSEd Science',
      yearLevel: '1st Year',
      qrPassCode: await buildQrPassPayload('2025-02119', 'STU_2025_02119'),
    },
    {
      studentId: '2024-01775',
      studentUid: 'STU_2024_01775',
      fullName: 'Fauzan Julkipli',
      college: 'College of Fisheries',
      program: 'BS Marine Biology',
      yearLevel: '3rd Year',
      qrPassCode: await buildQrPassPayload('2024-01775', 'STU_2024_01775'),
    },
  ];

  for (const s of sampleRoster) {
    batch.set(doc(db, 'studentRoster', s.studentId), {
      ...s,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
      updatedAt: serverTimestamp(),
    });
  }

  // 5. Sample Confirmed Transactions + 1 Simulated Offline Duplicate Conflict (UAT)
  const tx1Id = 'TX_SEED_2026_001';
  const tx2Id = 'TX_SEED_2026_002';
  const txConflictId = 'TX_SEED_2026_003_DUP';

  batch.set(doc(db, 'transactions', tx1Id), {
    id: tx1Id,
    idempotencyKey: 'IDEM_SEED_001',
    termId: '2026-2027-2S',
    studentUid: adminUid,
    studentId: adminStudentId,
    studentName: adminUser.displayName || 'Al-Rashid Aminulla',
    orgId: 'ORG_SSC',
    orgName: 'Supreme Student Council (SSC)',
    feeId: 'FEE_SSC_SEM2',
    feeTitle: 'SSC Semestral Membership & Student Welfare Fee',
    amountCentavos: 15000,
    paymentMethod: 'PHYSICAL_CASH',
    status: 'PAID',
    collectedByUid: adminUid,
    collectedByName: 'SSC Counter Desk 1',
    orgViewerUids: [adminUid],
    deviceId: 'DEV-SSC-01',
    recordedOffline: false,
    clientRecordedAt: '2026-12-01T09:15:00.000Z',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'studentClearances', `2026-2027-2S_${adminStudentId}_FEE_SSC_SEM2`), {
    id: `2026-2027-2S_${adminStudentId}_FEE_SSC_SEM2`,
    termId: '2026-2027-2S',
    studentId: adminStudentId,
    studentUid: adminUid,
    orgId: 'ORG_SSC',
    feeId: 'FEE_SSC_SEM2',
    amountCentavos: 15000,
    status: 'PAID',
    txId: tx1Id,
    idempotencyKey: 'IDEM_SEED_001',
    orgViewerUids: [adminUid],
    paidAt: '2026-12-01T09:15:00.000Z',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'transactions', tx2Id), {
    id: tx2Id,
    idempotencyKey: 'IDEM_SEED_002',
    termId: '2026-2027-2S',
    studentUid: 'STU_2024_01482',
    studentId: '2024-01482',
    studentName: 'Nur-Aina Halim',
    orgId: 'ORG_COF',
    orgName: 'College of Fisheries Student Council',
    feeId: 'FEE_COF_LAB',
    feeTitle: 'Marine Hatchery & Field Practicum Kit Fee',
    amountCentavos: 25000,
    paymentMethod: 'PHYSICAL_CASH',
    status: 'PAID',
    collectedByUid: adminUid,
    collectedByName: 'COF Booth B',
    orgViewerUids: [adminUid],
    deviceId: 'DEV-COF-02',
    recordedOffline: true,
    clientRecordedAt: '2026-12-01T10:42:00.000Z',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'studentClearances', '2026-2027-2S_2024-01482_FEE_COF_LAB'), {
    id: '2026-2027-2S_2024-01482_FEE_COF_LAB',
    termId: '2026-2027-2S',
    studentId: '2024-01482',
    studentUid: 'STU_2024_01482',
    orgId: 'ORG_COF',
    feeId: 'FEE_COF_LAB',
    amountCentavos: 25000,
    status: 'PAID',
    txId: tx2Id,
    idempotencyKey: 'IDEM_SEED_002',
    orgViewerUids: [adminUid],
    paidAt: '2026-12-01T10:42:00.000Z',
    updatedAt: serverTimestamp(),
  });

  // Duplicate offline payment conflict sample for OSR Conflict Queue UAT
  const confId = 'CONF_SEED_003';
  batch.set(doc(db, 'transactions', txConflictId), {
    id: txConflictId,
    idempotencyKey: 'IDEM_SEED_003_DUP',
    termId: '2026-2027-2S',
    studentUid: 'STU_2024_01482',
    studentId: '2024-01482',
    studentName: 'Nur-Aina Halim',
    orgId: 'ORG_COF',
    orgName: 'College of Fisheries Student Council',
    feeId: 'FEE_COF_LAB',
    feeTitle: 'Marine Hatchery & Field Practicum Kit Fee',
    amountCentavos: 25000,
    paymentMethod: 'PHYSICAL_CASH',
    status: 'NEEDS REVIEW',
    collectedByUid: adminUid,
    collectedByName: 'COF Booth A (Offline)',
    orgViewerUids: [adminUid],
    deviceId: 'DEV-COF-01',
    recordedOffline: true,
    clientRecordedAt: '2026-12-01T10:49:00.000Z',
    conflictId: confId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'transactionConflicts', confId), {
    id: confId,
    txId: txConflictId,
    existingTxId: tx2Id,
    clearanceId: '2026-2027-2S_2024-01482_FEE_COF_LAB',
    termId: '2026-2027-2S',
    orgId: 'ORG_COF',
    studentId: '2024-01482',
    studentName: 'Nur-Aina Halim',
    feeId: 'FEE_COF_LAB',
    feeTitle: 'Marine Hatchery & Field Practicum Kit Fee',
    amountCentavos: 25000,
    reason: 'DUPLICATE_OFFLINE_PAYMENT',
    status: 'OPEN',
    orgViewerUids: [adminUid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 6. Official Announcements
  batch.set(doc(db, 'announcements', 'ANN_ENROLL_2027'), {
    id: 'ANN_ENROLL_2027',
    orgId: 'OSR',
    orgName: 'Office of Student Relations (OSR)',
    title: 'Second Semester A.Y. 2026–2027 Digital Clearance Schedule',
    body: 'Pre-enrollment fee verification runs December 2026 in preparation for the January 5–23, 2027 enrollment window. Present your MSU-TCTO QR Identification Pass at authorized organization cash desks. No paper receipts are issued; confirmed digital records serve as official clearance.',
    category: 'enrollment',
    authorUid: adminUid,
    authorName: 'OSR Director',
    isPinned: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'announcements', 'ANN_SSC_BOOTH'), {
    id: 'ANN_SSC_BOOTH',
    orgId: 'ORG_SSC',
    orgName: 'Supreme Student Council (SSC)',
    title: 'SSC Cash Collection Desks Open at Student Center',
    body: 'Physical cash collections for the Semestral Membership & Publication Funds are open Monday to Friday, 8:00 AM – 4:30 PM. Offline collection booths sync automatically every afternoon.',
    category: 'clearance',
    authorUid: adminUid,
    authorName: 'SSC Treasurer',
    isPinned: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 7. Initial Audit Log
  batch.set(doc(db, 'auditLogs', 'LOG_SEED_INIT'), {
    id: 'LOG_SEED_INIT',
    actorUid: adminUid,
    actorEmail: adminUser.email || '',
    actorRole: 'OSR',
    action: 'UAT_DATASET_INITIALIZED',
    targetCollection: 'academicTerms',
    targetId: '2026-2027-2S',
    summary: 'Initialized December 2026 simulated enrollment roster, authorized fees, and sample offline conflict scenario.',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedSampleUniversityData');
  }
}

export type {
  AcademicTerm,
  Announcement,
  AuditLog,
  FeeAssessment,
  Organization,
  OrganizationMember,
  PaymentTransaction,
  RosterStudent,
  StudentClearance,
  StudentFeedback,
  StudentPrivateInfo,
  StudentPublicProfile,
  TransactionConflict,
};
