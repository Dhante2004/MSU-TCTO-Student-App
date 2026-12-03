import type { User } from 'firebase/auth';
import { buildQrPassPayload } from './qrTools';
import { FULL_ADMIN_PERMISSIONS, DEFAULT_OFFICER_PERMISSIONS } from './firestoreService';
import type {
  AcademicTerm,
  Announcement,
  AuditLog,
  FeeAssessment,
  OfflinePendingTransaction,
  Organization,
  OrganizationMember,
  PaymentTransaction,
  RosterStudent,
  StudentClearance,
  StudentFeedback,
  StudentPrivateInfo,
  StudentPublicProfile,
  TransactionConflict,
  WorkspaceInterface,
} from '../types/app';

export type DemoAccountId =
  | 'student_nur'
  | 'org_officer_rashid'
  | 'org_cashier_fauzan'
  | 'osr_director';

export interface DemoAccountPreset {
  id: DemoAccountId;
  label: string;
  shortRole: string;
  description: string;
  defaultInterface: WorkspaceInterface;
  isOsrAdmin: boolean;
  user: User;
  studentProfile: StudentPublicProfile;
  studentPrivate: StudentPrivateInfo;
}

export interface DemoDataset {
  accounts: DemoAccountPreset[];
  terms: AcademicTerm[];
  organizations: Organization[];
  membersByOrg: Record<string, OrganizationMember[]>;
  roster: RosterStudent[];
  assessments: FeeAssessment[];
  clearances: StudentClearance[];
  transactions: PaymentTransaction[];
  pendingQueue: OfflinePendingTransaction[];
  conflicts: TransactionConflict[];
  auditLogs: AuditLog[];
  announcements: Announcement[];
  feedbackList: StudentFeedback[];
}

function makeDemoUser(uid: string, displayName: string, email: string): User {
  return {
    uid,
    displayName,
    email,
    emailVerified: true,
    isAnonymous: false,
    providerData: [],
    metadata: {},
    refreshToken: '',
    tenantId: null,
    phoneNumber: null,
    photoURL: null,
    providerId: 'demo',
    delete: async () => {},
    getIdToken: async () => 'demo-token',
    getIdTokenResult: async () => ({
      authTime: '',
      expirationTime: '',
      issuedAtTime: '',
      signInProvider: 'demo',
      signInSecondFactor: null,
      token: 'demo-token',
      claims: {},
    }),
    reload: async () => {},
    toJSON: () => ({ uid, displayName, email }),
  } as unknown as User;
}

export async function createInitialDemoDataset(): Promise<DemoDataset> {
  const nurUid = 'DEMO_STU_2024_01482';
  const rashidUid = 'DEMO_ORG_RASHID';
  const fauzanUid = 'DEMO_CASHIER_FAUZAN';
  const osrUid = 'DEMO_OSR_DIRECTOR';

  const qrRashid = await buildQrPassPayload('2024-01001', rashidUid);
  const qrNur = await buildQrPassPayload('2024-01482', nurUid);
  const qrBenhar = await buildQrPassPayload('2023-00894', 'DEMO_STU_2023_00894');
  const qrSitti = await buildQrPassPayload('2025-02119', 'DEMO_STU_2025_02119');
  const qrFauzan = await buildQrPassPayload('2024-01775', fauzanUid);
  const qrAmina = await buildQrPassPayload('2025-02340', 'DEMO_STU_2025_02340');
  const qrOmar = await buildQrPassPayload('2022-00418', 'DEMO_STU_2022_00418');
  const qrZaynab = await buildQrPassPayload('2026-03005', 'DEMO_STU_2026_03005');
  const qrOsrDemo = await buildQrPassPayload('2024-01999', osrUid);

  const accounts: DemoAccountPreset[] = [
    {
      id: 'student_nur',
      label: 'Nur-Aina Halim',
      shortRole: 'Student',
      description: 'BS Fisheries · Paid Lab Fee + Pending Sync + Unpaid SSC Dues',
      defaultInterface: 'student',
      isOsrAdmin: false,
      user: makeDemoUser(nurUid, 'Nur-Aina Halim', 'nuraina.halim@msutcto.edu.ph'),
      studentProfile: {
        uid: nurUid,
        studentId: '2024-01482',
        fullName: 'Nur-Aina Halim',
        college: 'College of Fisheries',
        program: 'BS Fisheries',
        yearLevel: '2nd Year',
        qrPassCode: qrNur,
        enrollmentStatus: 'enrolled',
      },
      studentPrivate: {
        uid: nurUid,
        email: 'nuraina.halim@msutcto.edu.ph',
        phone: '+63 917 812 4409',
        address: 'Tubig Tanah, Bongao, Tawi-Tawi',
      },
    },
    {
      id: 'org_officer_rashid',
      label: 'Al-Rashid Aminulla',
      shortRole: 'Org Treasurer',
      description: 'SSC & BITS Lead Officer · Full collection, team & report access',
      defaultInterface: 'organization',
      isOsrAdmin: false,
      user: makeDemoUser(rashidUid, 'Al-Rashid Aminulla', 'alrashid.aminulla@msutcto.edu.ph'),
      studentProfile: {
        uid: rashidUid,
        studentId: '2024-01001',
        fullName: 'Al-Rashid Aminulla',
        college: 'College of Arts & Sciences',
        program: 'BS Information Technology',
        yearLevel: '3rd Year',
        qrPassCode: qrRashid,
        enrollmentStatus: 'enrolled',
      },
      studentPrivate: {
        uid: rashidUid,
        email: 'alrashid.aminulla@msutcto.edu.ph',
        phone: '+63 917 555 0142',
        address: 'Sanga-Sanga, Bongao, Tawi-Tawi',
      },
    },
    {
      id: 'org_cashier_fauzan',
      label: 'Fauzan Julkipli',
      shortRole: 'Booth Cashier',
      description: 'COF-SC Collector · Scoped permissions (QR Scan & Cash only)',
      defaultInterface: 'organization',
      isOsrAdmin: false,
      user: makeDemoUser(fauzanUid, 'Fauzan Julkipli', 'fauzan.julkipli@msutcto.edu.ph'),
      studentProfile: {
        uid: fauzanUid,
        studentId: '2024-01775',
        fullName: 'Fauzan Julkipli',
        college: 'College of Fisheries',
        program: 'BS Marine Biology',
        yearLevel: '3rd Year',
        qrPassCode: qrFauzan,
        enrollmentStatus: 'enrolled',
      },
      studentPrivate: {
        uid: fauzanUid,
        email: 'fauzan.julkipli@msutcto.edu.ph',
        phone: '+63 918 331 0912',
        address: 'Pahut, Bongao, Tawi-Tawi',
      },
    },
    {
      id: 'osr_director',
      label: 'Dr. Fatima Sali',
      shortRole: 'OSR Director',
      description: 'OSR Super Admin · Approve orgs, resolve conflicts & audit trail',
      defaultInterface: 'osr',
      isOsrAdmin: true,
      user: makeDemoUser(osrUid, 'Dr. Fatima Sali (OSR)', 'osr.director@msutcto.edu.ph'),
      studentProfile: {
        uid: osrUid,
        studentId: '2024-01999',
        fullName: 'Dr. Fatima Sali',
        college: 'Office of Student Relations',
        program: 'University Administration',
        yearLevel: 'Faculty / OSR',
        qrPassCode: qrOsrDemo,
        enrollmentStatus: 'enrolled',
      },
      studentPrivate: {
        uid: osrUid,
        email: 'osr.director@msutcto.edu.ph',
        phone: '+63 917 900 1969',
        address: 'MSU-TCTO Campus, Sanga-Sanga, Bongao, Tawi-Tawi',
      },
    },
  ];

  const terms: AcademicTerm[] = [
    {
      id: '2026-2027-1S',
      code: '2026-2027-1S',
      name: '1st Semester, A.Y. 2026–2027',
      status: 'closed',
      enrollmentStart: '2026-08-03',
      enrollmentEnd: '2026-08-21',
    },
    {
      id: '2026-2027-2S',
      code: '2026-2027-2S',
      name: '2nd Semester, A.Y. 2026–2027',
      status: 'active',
      enrollmentStart: '2027-01-05',
      enrollmentEnd: '2027-01-23',
    },
  ];

  const organizations: Organization[] = [
    {
      id: 'ORG_SSC',
      code: 'SSC',
      name: 'Supreme Student Council (SSC)',
      category: 'university_wide',
      collegeScope: 'All Colleges (University-Wide)',
      description:
        'Official apex student governing body of MSU-TCTO coordinating university-wide student welfare, sportsfest, and campus clearance.',
      contactEmail: 'ssc@msutcto.edu.ph',
      status: 'approved',
      applicantUid: rashidUid,
      officerUids: [rashidUid, osrUid],
      approvedByUid: osrUid,
    },
    {
      id: 'ORG_COF',
      code: 'COF-SC',
      name: 'College of Fisheries Student Council',
      category: 'college_council',
      collegeScope: 'College of Fisheries',
      description:
        'Represents fisheries, aquaculture, and marine resource management students across the Sanga-Sanga campus.',
      contactEmail: 'cof.council@msutcto.edu.ph',
      status: 'approved',
      applicantUid: rashidUid,
      officerUids: [rashidUid, fauzanUid, osrUid],
      approvedByUid: osrUid,
    },
    {
      id: 'ORG_CAS_IT',
      code: 'BITS',
      name: 'Bongao Information Technology Society',
      category: 'academic_society',
      collegeScope: 'College of Arts & Sciences',
      description:
        'Academic organization for Computer Science & Information Technology majors organizing campus tech workshops and lab upkeep.',
      contactEmail: 'bits@msutcto.edu.ph',
      status: 'approved',
      applicantUid: rashidUid,
      officerUids: [rashidUid, osrUid],
      approvedByUid: osrUid,
    },
    {
      id: 'ORG_OCEAN',
      code: 'ORC',
      name: 'Oceanography Research Circle',
      category: 'special_interest',
      collegeScope: 'Institute of Oceanography & Environmental Science',
      description:
        'Student-led coastal conservation, coral reef monitoring, and marine research circle awaiting OSR accreditation.',
      contactEmail: 'orc@msutcto.edu.ph',
      status: 'pending_approval',
      applicantUid: rashidUid,
      officerUids: [rashidUid, osrUid],
    },
  ];

  const membersByOrg: Record<string, OrganizationMember[]> = {
    ORG_SSC: [
      {
        uid: rashidUid,
        orgId: 'ORG_SSC',
        fullName: 'Al-Rashid Aminulla',
        roleTitle: 'SSC Treasurer',
        status: 'active',
        permissions: { ...FULL_ADMIN_PERMISSIONS },
        orgAdminUids: [rashidUid, osrUid],
        grantedByUid: osrUid,
      },
      {
        uid: fauzanUid,
        orgId: 'ORG_SSC',
        fullName: 'Fauzan Julkipli',
        roleTitle: 'Booth B Collector',
        status: 'active',
        permissions: { ...DEFAULT_OFFICER_PERMISSIONS, canManageFeedback: false },
        orgAdminUids: [rashidUid, osrUid],
        grantedByUid: rashidUid,
      },
    ],
    ORG_COF: [
      {
        uid: rashidUid,
        orgId: 'ORG_COF',
        fullName: 'Al-Rashid Aminulla',
        roleTitle: 'Acting Auditor',
        status: 'active',
        permissions: { ...FULL_ADMIN_PERMISSIONS },
        orgAdminUids: [rashidUid, osrUid],
        grantedByUid: osrUid,
      },
      {
        uid: fauzanUid,
        orgId: 'ORG_COF',
        fullName: 'Fauzan Julkipli',
        roleTitle: 'Authorized Cash Collector',
        status: 'active',
        permissions: {
          canScanQr: true,
          canRecordCash: true,
          canSyncTransactions: true,
          canManageMembers: false,
          canExportReports: true,
          canPostAnnouncements: false,
          canManageFeedback: false,
          canManageProfile: false,
        },
        orgAdminUids: [rashidUid, osrUid],
        grantedByUid: rashidUid,
      },
    ],
    ORG_CAS_IT: [
      {
        uid: rashidUid,
        orgId: 'ORG_CAS_IT',
        fullName: 'Al-Rashid Aminulla',
        roleTitle: 'BITS President',
        status: 'active',
        permissions: { ...FULL_ADMIN_PERMISSIONS },
        orgAdminUids: [rashidUid, osrUid],
        grantedByUid: osrUid,
      },
    ],
    ORG_OCEAN: [
      {
        uid: rashidUid,
        orgId: 'ORG_OCEAN',
        fullName: 'Al-Rashid Aminulla',
        roleTitle: 'Founding Representative',
        status: 'active',
        permissions: { ...FULL_ADMIN_PERMISSIONS },
        orgAdminUids: [rashidUid, osrUid],
        grantedByUid: rashidUid,
      },
    ],
  };

  const roster: RosterStudent[] = [
    {
      studentId: '2024-01482',
      studentUid: nurUid,
      fullName: 'Nur-Aina Halim',
      college: 'College of Fisheries',
      program: 'BS Fisheries',
      yearLevel: '2nd Year',
      qrPassCode: qrNur,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2024-01001',
      studentUid: rashidUid,
      fullName: 'Al-Rashid Aminulla',
      college: 'College of Arts & Sciences',
      program: 'BS Information Technology',
      yearLevel: '3rd Year',
      qrPassCode: qrRashid,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2023-00894',
      studentUid: 'DEMO_STU_2023_00894',
      fullName: 'Benhar Isnaji',
      college: 'College of Arts & Sciences',
      program: 'BS Computer Science',
      yearLevel: '4th Year',
      qrPassCode: qrBenhar,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2025-02119',
      studentUid: 'DEMO_STU_2025_02119',
      fullName: 'Sitti Rahma Abdurahman',
      college: 'College of Education',
      program: 'BSEd Science',
      yearLevel: '1st Year',
      qrPassCode: qrSitti,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2024-01775',
      studentUid: fauzanUid,
      fullName: 'Fauzan Julkipli',
      college: 'College of Fisheries',
      program: 'BS Marine Biology',
      yearLevel: '3rd Year',
      qrPassCode: qrFauzan,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2025-02340',
      studentUid: 'DEMO_STU_2025_02340',
      fullName: 'Amina Jikiri',
      college: 'College of Islamic & Arabic Studies',
      program: 'BA Islamic Studies',
      yearLevel: '2nd Year',
      qrPassCode: qrAmina,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2022-00418',
      studentUid: 'DEMO_STU_2022_00418',
      fullName: 'Omar Tangkusan',
      college: 'Institute of Oceanography & Environmental Science',
      program: 'BS Marine Science',
      yearLevel: '4th Year',
      qrPassCode: qrOmar,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
    {
      studentId: '2026-03005',
      studentUid: 'DEMO_STU_2026_03005',
      fullName: 'Zaynab Hadjirul',
      college: 'College of Education',
      program: 'BEEd General Education',
      yearLevel: '1st Year',
      qrPassCode: qrZaynab,
      enrollmentStatus: 'enrolled',
      isCollectionActive: true,
    },
  ];

  const assessments: FeeAssessment[] = [
    {
      id: 'FEE_SSC_SEM2',
      termId: '2026-2027-2S',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      title: 'SSC Semestral Membership & Student Welfare Fee',
      category: 'org_dues',
      amountCentavos: 15000,
      isMandatory: true,
      targetCollege: 'All Colleges',
      osrAuthorizationCode: 'OSR-2026-001',
      status: 'authorized',
      authorizedByUid: osrUid,
    },
    {
      id: 'FEE_SSC_PUB',
      termId: '2026-2027-2S',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      title: 'Campus Publication & Cultural Fund',
      category: 'tuition_misc',
      amountCentavos: 10000,
      isMandatory: true,
      targetCollege: 'All Colleges',
      osrAuthorizationCode: 'OSR-2026-002',
      status: 'authorized',
      authorizedByUid: osrUid,
    },
    {
      id: 'FEE_COF_LAB',
      termId: '2026-2027-2S',
      orgId: 'ORG_COF',
      orgName: 'College of Fisheries Student Council',
      title: 'Marine Hatchery & Field Practicum Kit Fee',
      category: 'lab_fee',
      amountCentavos: 25000,
      isMandatory: false,
      targetCollege: 'College of Fisheries',
      osrAuthorizationCode: 'OSR-2026-003',
      status: 'authorized',
      authorizedByUid: osrUid,
    },
    {
      id: 'FEE_BITS_DUES',
      termId: '2026-2027-2S',
      orgId: 'ORG_CAS_IT',
      orgName: 'Bongao Information Technology Society',
      title: 'BITS Computing Lab & Seminar Dues',
      category: 'org_dues',
      amountCentavos: 12000,
      isMandatory: false,
      targetCollege: 'College of Arts & Sciences',
      osrAuthorizationCode: 'OSR-2026-004',
      status: 'authorized',
      authorizedByUid: osrUid,
    },
  ];

  const transactions: PaymentTransaction[] = [
    {
      id: 'TX_DEMO_001',
      idempotencyKey: 'IDEM_DEMO_001',
      termId: '2026-2027-2S',
      studentUid: rashidUid,
      studentId: '2024-01001',
      studentName: 'Al-Rashid Aminulla',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      feeId: 'FEE_SSC_SEM2',
      feeTitle: 'SSC Semestral Membership & Student Welfare Fee',
      amountCentavos: 15000,
      paymentMethod: 'PHYSICAL_CASH',
      status: 'PAID',
      collectedByUid: rashidUid,
      collectedByName: 'SSC Counter Desk 1',
      orgViewerUids: [rashidUid, osrUid],
      deviceId: 'DEV-SSC-01',
      recordedOffline: false,
      clientRecordedAt: '2026-12-01T09:15:00.000Z',
    },
    {
      id: 'TX_DEMO_002',
      idempotencyKey: 'IDEM_DEMO_002',
      termId: '2026-2027-2S',
      studentUid: nurUid,
      studentId: '2024-01482',
      studentName: 'Nur-Aina Halim',
      orgId: 'ORG_COF',
      orgName: 'College of Fisheries Student Council',
      feeId: 'FEE_COF_LAB',
      feeTitle: 'Marine Hatchery & Field Practicum Kit Fee',
      amountCentavos: 25000,
      paymentMethod: 'PHYSICAL_CASH',
      status: 'PAID',
      collectedByUid: fauzanUid,
      collectedByName: 'Fauzan Julkipli (COF Booth B)',
      orgViewerUids: [rashidUid, fauzanUid, osrUid],
      deviceId: 'DEV-COF-02',
      recordedOffline: true,
      clientRecordedAt: '2026-12-01T10:42:00.000Z',
    },
    {
      id: 'TX_DEMO_003_DUP',
      idempotencyKey: 'IDEM_DEMO_003_DUP',
      termId: '2026-2027-2S',
      studentUid: nurUid,
      studentId: '2024-01482',
      studentName: 'Nur-Aina Halim',
      orgId: 'ORG_COF',
      orgName: 'College of Fisheries Student Council',
      feeId: 'FEE_COF_LAB',
      feeTitle: 'Marine Hatchery & Field Practicum Kit Fee',
      amountCentavos: 25000,
      paymentMethod: 'PHYSICAL_CASH',
      status: 'NEEDS REVIEW',
      collectedByUid: rashidUid,
      collectedByName: 'COF Booth A (Offline)',
      orgViewerUids: [rashidUid, fauzanUid, osrUid],
      deviceId: 'DEV-COF-01',
      recordedOffline: true,
      clientRecordedAt: '2026-12-01T10:49:00.000Z',
      conflictId: 'CONF_DEMO_003',
    },
    {
      id: 'TX_DEMO_004',
      idempotencyKey: 'IDEM_DEMO_004',
      termId: '2026-2027-2S',
      studentUid: 'DEMO_STU_2023_00894',
      studentId: '2023-00894',
      studentName: 'Benhar Isnaji',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      feeId: 'FEE_SSC_SEM2',
      feeTitle: 'SSC Semestral Membership & Student Welfare Fee',
      amountCentavos: 15000,
      paymentMethod: 'PHYSICAL_CASH',
      status: 'PAID',
      collectedByUid: rashidUid,
      collectedByName: 'SSC Counter Desk 1',
      orgViewerUids: [rashidUid, osrUid],
      deviceId: 'DEV-SSC-01',
      recordedOffline: false,
      clientRecordedAt: '2026-12-02T13:20:00.000Z',
    },
    {
      id: 'TX_DEMO_005',
      idempotencyKey: 'IDEM_DEMO_005',
      termId: '2026-2027-2S',
      studentUid: 'DEMO_STU_2023_00894',
      studentId: '2023-00894',
      studentName: 'Benhar Isnaji',
      orgId: 'ORG_CAS_IT',
      orgName: 'Bongao Information Technology Society',
      feeId: 'FEE_BITS_DUES',
      feeTitle: 'BITS Computing Lab & Seminar Dues',
      amountCentavos: 12000,
      paymentMethod: 'PHYSICAL_CASH',
      status: 'PAID',
      collectedByUid: rashidUid,
      collectedByName: 'Al-Rashid Aminulla',
      orgViewerUids: [rashidUid, osrUid],
      deviceId: 'DEV-BITS-01',
      recordedOffline: false,
      clientRecordedAt: '2026-12-02T14:05:00.000Z',
    },
  ];

  const clearances: StudentClearance[] = [
    {
      id: '2026-2027-2S_2024-01001_FEE_SSC_SEM2',
      termId: '2026-2027-2S',
      studentId: '2024-01001',
      studentUid: rashidUid,
      orgId: 'ORG_SSC',
      feeId: 'FEE_SSC_SEM2',
      amountCentavos: 15000,
      status: 'PAID',
      txId: 'TX_DEMO_001',
      idempotencyKey: 'IDEM_DEMO_001',
      orgViewerUids: [rashidUid, osrUid],
      paidAt: '2026-12-01T09:15:00.000Z',
    },
    {
      id: '2026-2027-2S_2024-01482_FEE_COF_LAB',
      termId: '2026-2027-2S',
      studentId: '2024-01482',
      studentUid: nurUid,
      orgId: 'ORG_COF',
      feeId: 'FEE_COF_LAB',
      amountCentavos: 25000,
      status: 'PAID',
      txId: 'TX_DEMO_002',
      idempotencyKey: 'IDEM_DEMO_002',
      orgViewerUids: [rashidUid, fauzanUid, osrUid],
      paidAt: '2026-12-01T10:42:00.000Z',
    },
    {
      id: '2026-2027-2S_2023-00894_FEE_SSC_SEM2',
      termId: '2026-2027-2S',
      studentId: '2023-00894',
      studentUid: 'DEMO_STU_2023_00894',
      orgId: 'ORG_SSC',
      feeId: 'FEE_SSC_SEM2',
      amountCentavos: 15000,
      status: 'PAID',
      txId: 'TX_DEMO_004',
      idempotencyKey: 'IDEM_DEMO_004',
      orgViewerUids: [rashidUid, osrUid],
      paidAt: '2026-12-02T13:20:00.000Z',
    },
    {
      id: '2026-2027-2S_2023-00894_FEE_BITS_DUES',
      termId: '2026-2027-2S',
      studentId: '2023-00894',
      studentUid: 'DEMO_STU_2023_00894',
      orgId: 'ORG_CAS_IT',
      feeId: 'FEE_BITS_DUES',
      amountCentavos: 12000,
      status: 'PAID',
      txId: 'TX_DEMO_005',
      idempotencyKey: 'IDEM_DEMO_005',
      orgViewerUids: [rashidUid, osrUid],
      paidAt: '2026-12-02T14:05:00.000Z',
    },
  ];

  const pendingQueue: OfflinePendingTransaction[] = [
    {
      id: 'TX_OFFLINE_DEMO_099',
      idempotencyKey: 'IDEM_2026-2027-2S_2024-01482_FEE_SSC_PUB_DEMO',
      termId: '2026-2027-2S',
      studentUid: nurUid,
      studentId: '2024-01482',
      studentName: 'Nur-Aina Halim',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      feeId: 'FEE_SSC_PUB',
      feeTitle: 'Campus Publication & Cultural Fund',
      amountCentavos: 10000,
      paymentMethod: 'PHYSICAL_CASH',
      status: 'PENDING SYNC',
      collectedByUid: rashidUid,
      collectedByName: 'Al-Rashid Aminulla',
      orgViewerUids: [rashidUid, osrUid],
      deviceId: 'DEV-SSC-BOOTH2',
      recordedOffline: true,
      clientRecordedAt: '2026-12-02T16:10:00.000Z',
      retryCount: 0,
    },
  ];

  const conflicts: TransactionConflict[] = [
    {
      id: 'CONF_DEMO_003',
      txId: 'TX_DEMO_003_DUP',
      existingTxId: 'TX_DEMO_002',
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
      orgViewerUids: [rashidUid, fauzanUid, osrUid],
    },
  ];

  const announcements: Announcement[] = [
    {
      id: 'ANN_ENROLL_2027',
      orgId: 'OSR',
      orgName: 'Office of Student Relations (OSR)',
      title: '2nd Semester A.Y. 2026–2027 Digital Clearance Window',
      body: 'Pre-enrollment fee verification is open across the Sanga-Sanga campus. Present your single MSU-TCTO QR Identification Pass at authorized organization cash counters. No paper receipts are issued—confirmed digital records inside the app serve as official clearance.',
      category: 'enrollment',
      authorUid: osrUid,
      authorName: 'Dr. Fatima Sali',
      isPinned: true,
    },
    {
      id: 'ANN_SSC_BOOTH',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      title: 'SSC Cash Collection Booths at Sanga-Sanga Student Center',
      body: 'Physical cash payments for Semestral Membership & Publication Funds run Monday to Friday, 8:00 AM – 4:30 PM. Offline booth collections automatically sync at 5:00 PM.',
      category: 'clearance',
      authorUid: rashidUid,
      authorName: 'Al-Rashid Aminulla',
      isPinned: false,
    },
    {
      id: 'ANN_COF_PRACTICUM',
      orgId: 'ORG_COF',
      orgName: 'College of Fisheries Student Council',
      title: 'Marine Hatchery Practicum Kit Distribution',
      body: 'Students with PAID digital status for the Marine Hatchery & Field Practicum Kit Fee may claim field kits at the Fisheries Pavilion.',
      category: 'organization',
      authorUid: fauzanUid,
      authorName: 'Fauzan Julkipli',
      isPinned: false,
    },
  ];

  const feedbackList: StudentFeedback[] = [
    {
      id: 'FB_DEMO_001',
      studentUid: nurUid,
      studentId: '2024-01482',
      studentName: 'Nur-Aina Halim',
      orgId: 'ORG_COF',
      orgName: 'College of Fisheries Student Council',
      subject: 'Marine Hatchery Fee Confirmation',
      message: 'My offline booth payment at Booth B showed up immediately after sync—thank you!',
      category: 'payment_inquiry',
      status: 'resolved',
      orgViewerUids: [rashidUid, fauzanUid],
      response: 'Verified! Your Marine Hatchery fee clearance is confirmed PAID in our roster.',
      respondedByUid: fauzanUid,
    },
    {
      id: 'FB_DEMO_002',
      studentUid: nurUid,
      studentId: '2024-01482',
      studentName: 'Nur-Aina Halim',
      orgId: 'ORG_SSC',
      orgName: 'Supreme Student Council (SSC)',
      subject: 'Booth 2 Afternoon Schedule Question',
      message: 'Will the Student Center booth stay open past 4:30 PM during enrollment week?',
      category: 'org_service',
      status: 'open',
      orgViewerUids: [rashidUid],
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'LOG_DEMO_001',
      actorUid: osrUid,
      actorEmail: 'osr.director@msutcto.edu.ph',
      actorRole: 'OSR',
      action: 'UAT_DATASET_INITIALIZED',
      targetCollection: 'academicTerms',
      targetId: '2026-2027-2S',
      summary: 'Initialized 2nd Semester A.Y. 2026–2027 roster, authorized fees, and organization permissions.',
    },
    {
      id: 'LOG_DEMO_002',
      actorUid: fauzanUid,
      actorEmail: 'fauzan.julkipli@msutcto.edu.ph',
      actorRole: 'ORG_OFFICER',
      action: 'OFFLINE_PAYMENT_SYNCED',
      targetCollection: 'transactions',
      targetId: 'TX_DEMO_002',
      summary: 'Validated offline cash payment for 2024-01482 (Marine Hatchery & Field Practicum Kit Fee) from DEV-COF-02.',
    },
    {
      id: 'LOG_DEMO_003',
      actorUid: rashidUid,
      actorEmail: 'alrashid.aminulla@msutcto.edu.ph',
      actorRole: 'ORG_OFFICER',
      action: 'CONFLICT_FLAGGED_NEEDS_REVIEW',
      targetCollection: 'transactionConflicts',
      targetId: 'CONF_DEMO_003',
      summary: 'Flagged duplicate offline cash entry TX_DEMO_003_DUP for 2024-01482 as NEEDS REVIEW for OSR resolution.',
    },
  ];

  return {
    accounts,
    terms,
    organizations,
    membersByOrg,
    roster,
    assessments,
    clearances,
    transactions,
    pendingQueue,
    conflicts,
    auditLogs,
    announcements,
    feedbackList,
  };
}
