import type { Timestamp } from 'firebase/firestore';

export type WorkspaceInterface = 'student' | 'organization' | 'osr';

export type PaymentStatus = 'UNPAID' | 'PENDING SYNC' | 'PAID' | 'NEEDS REVIEW' | 'REVERSED';

export type OrgCategory = 'university_wide' | 'college_council' | 'academic_society' | 'special_interest';
export type OrgStatus = 'pending_approval' | 'approved' | 'suspended' | 'rejected';

export interface OrgPermissions {
  canScanQr: boolean;
  canRecordCash: boolean;
  canSyncTransactions: boolean;
  canManageMembers: boolean;
  canExportReports: boolean;
  canPostAnnouncements: boolean;
  canManageFeedback: boolean;
  canManageProfile: boolean;
}

export interface AcademicTerm {
  id: string;
  code: string;
  name: string;
  status: 'upcoming' | 'active' | 'closed';
  enrollmentStart: string;
  enrollmentEnd: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface StudentPublicProfile {
  uid: string;
  studentId: string;
  fullName: string;
  college: string;
  program: string;
  yearLevel: string;
  qrPassCode: string;
  enrollmentStatus: 'enrolled' | 'pending' | 'graduated';
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface StudentPrivateInfo {
  uid: string;
  email: string;
  phone: string;
  address: string;
  updatedAt?: Timestamp | string;
}

export interface RosterStudent {
  studentId: string;
  studentUid: string;
  fullName: string;
  college: string;
  program: string;
  yearLevel: string;
  qrPassCode: string;
  enrollmentStatus: 'enrolled' | 'pending' | 'graduated';
  isCollectionActive: boolean;
  updatedAt?: Timestamp | string;
}

export interface Organization {
  id: string;
  code: string;
  name: string;
  category: OrgCategory;
  collegeScope: string;
  description: string;
  contactEmail: string;
  status: OrgStatus;
  applicantUid: string;
  officerUids: string[];
  approvedByUid?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface OrganizationMember {
  uid: string;
  orgId: string;
  fullName: string;
  roleTitle: string;
  status: 'active' | 'revoked';
  permissions: OrgPermissions;
  orgAdminUids: string[];
  grantedByUid: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface FeeAssessment {
  id: string;
  termId: string;
  orgId: string;
  orgName: string;
  title: string;
  category: 'tuition_misc' | 'org_dues' | 'event_fee' | 'lab_fee';
  amountCentavos: number;
  isMandatory: boolean;
  targetCollege: string;
  osrAuthorizationCode: string;
  status: 'authorized' | 'archived';
  authorizedByUid: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface StudentClearance {
  id: string;
  termId: string;
  studentId: string;
  studentUid: string;
  orgId: string;
  feeId: string;
  amountCentavos: number;
  status: 'UNPAID' | 'PAID' | 'NEEDS REVIEW';
  txId: string;
  idempotencyKey: string;
  orgViewerUids: string[];
  paidAt?: string;
  updatedAt?: Timestamp | string;
}

export interface PaymentTransaction {
  id: string;
  idempotencyKey: string;
  termId: string;
  studentUid: string;
  studentId: string;
  studentName: string;
  orgId: string;
  orgName: string;
  feeId: string;
  feeTitle: string;
  amountCentavos: number;
  paymentMethod: 'PHYSICAL_CASH';
  status: 'PAID' | 'NEEDS REVIEW' | 'REVERSED';
  collectedByUid: string;
  collectedByName: string;
  orgViewerUids: string[];
  deviceId: string;
  recordedOffline: boolean;
  clientRecordedAt: string;
  conflictId?: string;
  reversalReason?: string;
  reversedByUid?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface OfflinePendingTransaction {
  id: string;
  idempotencyKey: string;
  termId: string;
  studentUid: string;
  studentId: string;
  studentName: string;
  orgId: string;
  orgName: string;
  feeId: string;
  feeTitle: string;
  amountCentavos: number;
  paymentMethod: 'PHYSICAL_CASH';
  status: 'PENDING SYNC';
  collectedByUid: string;
  collectedByName: string;
  orgViewerUids: string[];
  deviceId: string;
  recordedOffline: true;
  clientRecordedAt: string;
  retryCount: number;
  lastError?: string;
}

export interface TransactionConflict {
  id: string;
  txId: string;
  existingTxId: string;
  clearanceId: string;
  termId: string;
  orgId: string;
  studentId: string;
  studentName: string;
  feeId: string;
  feeTitle: string;
  amountCentavos: number;
  reason: 'DUPLICATE_OFFLINE_PAYMENT' | 'AMOUNT_MISMATCH' | 'UNAUTHORIZED_FEE';
  status: 'OPEN' | 'RESOLVED_KEPT_FIRST' | 'RESOLVED_REVERSED_DUPLICATE';
  orgViewerUids: string[];
  resolutionNote?: string;
  resolvedByUid?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'OSR' | 'ORG_OFFICER' | 'STUDENT';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: Timestamp | string;
}

export interface Announcement {
  id: string;
  orgId: string;
  orgName: string;
  title: string;
  body: string;
  category: 'enrollment' | 'clearance' | 'organization' | 'general';
  authorUid: string;
  authorName: string;
  isPinned: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface StudentFeedback {
  id: string;
  studentUid: string;
  studentId: string;
  studentName: string;
  orgId: string;
  orgName: string;
  subject: string;
  message: string;
  category: 'payment_inquiry' | 'org_service' | 'technical' | 'suggestion';
  status: 'open' | 'in_review' | 'resolved';
  orgViewerUids: string[];
  response?: string;
  respondedByUid?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// Validation boundaries synced verbatim with firebase-blueprint.json
export const FIELD_LIMITS = {
  idRegex: /^[a-zA-Z0-9_\-]+$/,
  maxName: 120,
  maxCode: 32,
  maxTitle: 140,
  maxDescription: 500,
  maxMessage: 1000,
  maxReason: 240,
  maxAmountCentavos: 10000000,
} as const;

export const SUPER_ADMIN_EMAIL = 'dainghazrazeesadhan@gmail.com';

export function formatPeso(centavos: number): string {
  const pesos = centavos / 100;
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pesos);
}

export function sanitizeId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
}
