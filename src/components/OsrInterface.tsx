import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Megaphone,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {
  addRosterStudentRecord,
  createAcademicTerm,
  createFeeAssessment,
  postAnnouncement,
  resolveTransactionConflict,
  reverseConfirmedTransaction,
  updateAcademicTermStatus,
  updateOrganizationStatus,
} from '../lib/firestoreService';
import {
  exportTransactionsToCsv,
  exportTransactionsToExcel,
  exportTransactionsToPdf,
} from '../lib/reportExport';
import {
  formatPeso,
  type AcademicTerm,
  type Announcement,
  type AuditLog,
  type FeeAssessment,
  type Organization,
  type PaymentTransaction,
  type RosterStudent,
  type TransactionConflict,
} from '../types/app';
import { CollectionChart } from './CollectionChart';
import { PaymentStatusText } from './StatusText';

interface OsrDemoHandlers {
  onUpdateOrgStatus: (orgId: string, status: Organization['status']) => Promise<void>;
  onCreateTerm: (input: {
    code: string;
    name: string;
    status: AcademicTerm['status'];
    enrollmentStart: string;
    enrollmentEnd: string;
  }) => Promise<void>;
  onUpdateTermStatus: (termId: string, status: AcademicTerm['status']) => Promise<void>;
  onAddRosterStudent: (input: {
    studentId: string;
    fullName: string;
    college: string;
    program: string;
    yearLevel: string;
  }) => Promise<void>;
  onCreateFee: (input: {
    termId: string;
    orgId: string;
    orgName: string;
    title: string;
    category: FeeAssessment['category'];
    amountCentavos: number;
    isMandatory: boolean;
    targetCollege: string;
    osrAuthorizationCode: string;
  }) => Promise<void>;
  onResolveConflict: (
    conflict: TransactionConflict,
    resolution: 'RESOLVED_KEPT_FIRST' | 'RESOLVED_REVERSED_DUPLICATE',
    note: string
  ) => Promise<void>;
  onReverseTransaction: (tx: PaymentTransaction, reason: string) => Promise<void>;
  onPostAnnouncement: (input: {
    orgId: string;
    orgName: string;
    title: string;
    body: string;
    category: Announcement['category'];
    isPinned: boolean;
  }) => Promise<void>;
}

interface OsrInterfaceProps {
  user: User;
  terms: AcademicTerm[];
  activeTerm: AcademicTerm | null;
  organizations: Organization[];
  roster: RosterStudent[];
  assessments: FeeAssessment[];
  transactions: PaymentTransaction[];
  conflicts: TransactionConflict[];
  auditLogs: AuditLog[];
  announcements: Announcement[];
  isOnline: boolean;
  demoHandlers?: OsrDemoHandlers;
}

type OsrTab = 'overview' | 'orgs' | 'terms_fees' | 'conflicts' | 'audit';

export function OsrInterface({
  user,
  terms,
  activeTerm,
  organizations,
  roster,
  assessments,
  transactions,
  conflicts,
  auditLogs,
  announcements,
  isOnline,
  demoHandlers,
}: OsrInterfaceProps) {
  const [activeTab, setActiveTab] = useState<OsrTab>('overview');
  const [osrNotice, setOsrNotice] = useState<string | null>(null);

  // Term creation state
  const [termCode, setTermCode] = useState('2027-2028-1S');
  const [termName, setTermName] = useState('1st Semester, A.Y. 2027–2028');
  const [termStart, setTermStart] = useState('2027-08-02');
  const [termEnd, setTermEnd] = useState('2027-08-20');

  // Fee assessment creation state
  const [feeOrgId, setFeeOrgId] = useState(
    organizations.find((o) => o.status === 'approved')?.id || ''
  );
  const [feeTitle, setFeeTitle] = useState('');
  const [feeCategory, setFeeCategory] = useState<FeeAssessment['category']>('org_dues');
  const [feePesos, setFeePesos] = useState('150.00');
  const [feeTargetCollege, setFeeTargetCollege] = useState('All Colleges');
  const [feeAuthCode, setFeeAuthCode] = useState('OSR-2027-010');
  const [feeMandatory, setFeeMandatory] = useState(true);

  // Roster enrollment state
  const [newStuId, setNewStuId] = useState('');
  const [newStuName, setNewStuName] = useState('');
  const [newStuCollege, setNewStuCollege] = useState('College of Fisheries');
  const [newStuProgram, setNewStuProgram] = useState('BS Fisheries');
  const [newStuYear, setNewStuYear] = useState('1st Year');

  // Reversal & Conflict modal state
  const [reversalTarget, setReversalTarget] = useState<PaymentTransaction | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [conflictNotes, setConflictNotes] = useState<Record<string, string>>({});

  // OSR Announcement state
  const [osrAnnTitle, setOsrAnnTitle] = useState('');
  const [osrAnnBody, setOsrAnnBody] = useState('');

  useEffect(() => {
    const approved = organizations.filter((o) => o.status === 'approved');
    if (approved.length > 0 && !approved.some((o) => o.id === feeOrgId)) {
      setFeeOrgId(approved[0].id);
    }
  }, [organizations, feeOrgId]);

  const metrics = useMemo(() => {
    const paidTx = transactions.filter((t) => t.status === 'PAID');
    const totalCollectedCentavos = paidTx.reduce((s, t) => s + t.amountCentavos, 0);
    const openConflicts = conflicts.filter((c) => c.status === 'OPEN').length;
    const pendingOrgs = organizations.filter((o) => o.status === 'pending_approval').length;
    const approvedOrgs = organizations.filter((o) => o.status === 'approved').length;

    const orgBreakdown = organizations
      .filter((o) => o.status === 'approved')
      .map((org) => {
        const orgPaid = paidTx.filter((t) => t.orgId === org.id);
        const orgFeeTotal = assessments
          .filter((f) => f.orgId === org.id && f.status === 'authorized')
          .reduce((s, f) => s + f.amountCentavos, 0);
        return {
          orgName: org.name,
          collectedCentavos: orgPaid.reduce((s, t) => s + t.amountCentavos, 0),
          expectedCentavos: orgFeeTotal * Math.max(1, roster.length),
          paidCount: orgPaid.length,
        };
      });

    return {
      totalCollectedCentavos,
      paidTxCount: paidTx.length,
      openConflicts,
      pendingOrgs,
      approvedOrgs,
      orgBreakdown,
    };
  }, [transactions, conflicts, organizations, assessments, roster.length]);

  const handleAdminExport = (kind: 'pdf' | 'xlsx' | 'csv') => {
    const meta = {
      title: 'OSR University-Wide Cash Collection Ledger',
      subtitle: `All Approved Organizations · ${roster.length} Enrolled Students`,
      termName: activeTerm?.name || 'A.Y. 2026–2027',
      generatedBy: user.displayName || user.email || 'OSR Administrator',
    };
    if (kind === 'csv') {
      exportTransactionsToCsv(transactions, meta);
    } else if (kind === 'pdf') {
      exportTransactionsToPdf(transactions, meta);
    } else {
      const rosterSummary = roster.map((s) => {
        const stPaid = transactions.filter(
          (t) => t.studentId === s.studentId && t.status === 'PAID'
        );
        return {
          studentId: s.studentId,
          fullName: s.fullName,
          college: s.college,
          program: s.program,
          paidCount: stPaid.length,
          unpaidCount: Math.max(0, assessments.filter((a) => a.isMandatory).length - stPaid.length),
          totalPaidCentavos: stPaid.reduce((sum, t) => sum + t.amountCentavos, 0),
        };
      });
      exportTransactionsToExcel(transactions, rosterSummary, meta);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* OSR Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">University-Wide Collections</p>
          <p className="font-mono-num text-xl sm:text-2xl font-bold text-[#03045E] dark:text-white mt-1">
            {formatPeso(metrics.totalCollectedCentavos)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span className="font-mono-num">{metrics.paidTxCount}</span> server-validated records
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Enrolled Roster</p>
          <p className="font-mono-num text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {roster.length}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
            {activeTerm?.code || 'No active term'}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Organizations</p>
          <p className="font-mono-num text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {metrics.approvedOrgs}
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
            {metrics.pendingOrgs} pending OSR review
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Open Sync Conflicts</p>
          <p className="font-mono-num text-xl sm:text-2xl font-bold text-[#61063B] dark:text-pink-300 mt-1">
            {metrics.openConflicts}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Requires OSR resolution
          </p>
        </div>
      </div>

      {/* OSR Navigation Tabs & Report Exports */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="hidden md:flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
          {(
            [
              { id: 'overview', label: 'Oversight & Reports', icon: Wallet },
              { id: 'orgs', label: `Organizations (${metrics.pendingOrgs})`, icon: Building2 },
              { id: 'terms_fees', label: 'Terms, Roster & Fees', icon: Calendar },
              { id: 'conflicts', label: `Conflicts (${metrics.openConflicts})`, icon: ShieldAlert },
              { id: 'audit', label: 'Audit Logs & Notices', icon: ScrollText },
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
                    layoutId="osr-desktop-tab"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[#61063B]"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 sm:flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleAdminExport('pdf')}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg bg-[#03045E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#020346] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Admin PDF
          </button>
          <button
            type="button"
            onClick={() => handleAdminExport('xlsx')}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => handleAdminExport('csv')}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {osrNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          {osrNotice}
        </div>
      )}

      {/* TAB 1: OVERVIEW & COLLECTIONS LEDGER */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Collection Progress by Organization
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real-time confirmed cash receipts vs. target roster assessment.
              </p>
            </div>
            <CollectionChart items={metrics.orgBreakdown} />
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Master Transaction Ledger &amp; Authorized Reversals
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Corrections and reversals require OSR authorization and generate immutable audit logs.
              </p>
            </div>

            {/* Mobile Master Ledger Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.map((tx) => (
                <div key={tx.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tx.studentName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        <span className="font-mono-num">{tx.studentId}</span>
                        <span className="mx-1.5">·</span>
                        <span>{tx.orgName}</span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                        {tx.feeTitle}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
                        {formatPeso(tx.amountCentavos)}
                      </div>
                      <PaymentStatusText status={tx.status} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {tx.id}
                    </span>
                    {tx.status === 'PAID' && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          setReversalTarget(tx);
                          setReversalReason('');
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/60 text-xs font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 active:scale-[0.98] disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reverse
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Master Ledger Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-medium">Tx ID</th>
                    <th className="py-2.5 pr-3 font-medium">Student</th>
                    <th className="py-2.5 pr-3 font-medium">Org / Fee</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 pr-3 font-medium">Status</th>
                    <th className="py-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-3 pr-3 font-mono-num font-medium text-slate-900 dark:text-slate-100">
                        {tx.id}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {tx.studentName}
                        </div>
                        <div className="font-mono-num text-slate-500 dark:text-slate-400">
                          {tx.studentId}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="text-slate-900 dark:text-slate-100">{tx.orgName}</div>
                        <div className="text-slate-500 dark:text-slate-400">{tx.feeTitle}</div>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                        {formatPeso(tx.amountCentavos)}
                      </td>
                      <td className="py-3 pr-3">
                        <PaymentStatusText status={tx.status} />
                      </td>
                      <td className="py-3 text-right">
                        {tx.status === 'PAID' ? (
                          <button
                            type="button"
                            disabled={!isOnline}
                            onClick={() => {
                              setReversalTarget(tx);
                              setReversalReason('');
                            }}
                            className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold hover:underline disabled:opacity-40 whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reverse
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ORGANIZATION GOVERNANCE */}
      {activeTab === 'orgs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Student Organization Account Governance
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Approve pending organization applications, suspend unauthorized counters, or reactivate verified organizations.
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {organizations.map((org) => (
              <div
                key={org.id}
                className="py-4 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono-num font-semibold">{org.code}</span>
                    <span className="mx-1.5">·</span>
                    <span>{org.collegeScope}</span>
                    <span className="mx-1.5">·</span>
                    <span
                      className={`font-semibold ${
                        org.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : org.status === 'pending_approval'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {org.status.replace('_', ' ').toUpperCase()}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {org.name}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
                    {org.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {org.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={async () => {
                        if (demoHandlers) {
                          await demoHandlers.onUpdateOrgStatus(org.id, 'approved');
                        } else {
                          await updateOrganizationStatus(user, org.id, 'approved');
                        }
                        setOsrNotice(`Approved ${org.name}.`);
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-40"
                    >
                      Approve
                    </button>
                  )}
                  {org.status === 'pending_approval' && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={async () => {
                        if (demoHandlers) {
                          await demoHandlers.onUpdateOrgStatus(org.id, 'rejected');
                        } else {
                          await updateOrganizationStatus(user, org.id, 'rejected');
                        }
                        setOsrNotice(`Rejected ${org.name}.`);
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
                    >
                      Reject
                    </button>
                  )}
                  {org.status === 'approved' && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={async () => {
                        if (demoHandlers) {
                          await demoHandlers.onUpdateOrgStatus(org.id, 'suspended');
                        } else {
                          await updateOrganizationStatus(user, org.id, 'suspended');
                        }
                        setOsrNotice(`Suspended ${org.name}. Cash collections blocked.`);
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-semibold hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40"
                    >
                      Suspend
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ACADEMIC TERMS, STUDENT ROSTER & AUTHORIZED FEES */}
      {activeTab === 'terms_fees' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Academic Terms + Enroll Student */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Academic Terms
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {terms.map((t) => (
                  <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {t.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        {t.code} · {t.enrollmentStart} to {t.enrollmentEnd} · {t.status.toUpperCase()}
                      </div>
                    </div>
                    {t.status !== 'active' && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={async () => {
                          if (demoHandlers) {
                            await demoHandlers.onUpdateTermStatus(t.id, 'active');
                          } else {
                            await updateAcademicTermStatus(user, t.id, 'active');
                          }
                          setOsrNotice(`Activated academic term ${t.name}.`);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#03045E] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-40"
                      >
                        Set Active
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const termPayload = {
                    code: termCode,
                    name: termName,
                    status: 'upcoming' as const,
                    enrollmentStart: termStart,
                    enrollmentEnd: termEnd,
                  };
                  if (demoHandlers) {
                    await demoHandlers.onCreateTerm(termPayload);
                  } else {
                    await createAcademicTerm(user, termPayload);
                  }
                  setOsrNotice(`Created academic term ${termName}.`);
                }}
                className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5"
              >
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Add Academic Term
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={termCode}
                    onChange={(e) => setTermCode(e.target.value)}
                    placeholder="Code (2027-2028-1S)"
                    className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                  />
                  <input
                    required
                    value={termName}
                    onChange={(e) => setTermName(e.target.value)}
                    placeholder="Term Name"
                    className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                  />
                  <input
                    required
                    type="date"
                    value={termStart}
                    onChange={(e) => setTermStart(e.target.value)}
                    className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                  />
                  <input
                    required
                    type="date"
                    value={termEnd}
                    onChange={(e) => setTermEnd(e.target.value)}
                    className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!isOnline}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl sm:rounded-lg bg-[#61063B] text-white text-xs font-semibold disabled:opacity-40"
                >
                  Create Term
                </button>
              </form>
            </div>

            {/* Enroll Student into Roster */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#03045E] dark:text-blue-300" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Add Student to Preloaded Roster
                </h3>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const studentPayload = {
                    studentId: newStuId,
                    fullName: newStuName,
                    college: newStuCollege,
                    program: newStuProgram,
                    yearLevel: newStuYear,
                  };
                  if (demoHandlers) {
                    await demoHandlers.onAddRosterStudent(studentPayload);
                  } else {
                    await addRosterStudentRecord(user, studentPayload);
                  }
                  setOsrNotice(`Enrolled ${newStuId} (${newStuName}) into active collection roster.`);
                  setNewStuId('');
                  setNewStuName('');
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              >
                <input
                  required
                  value={newStuId}
                  onChange={(e) => setNewStuId(e.target.value)}
                  placeholder="Student ID (2026-03012)"
                  className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs font-mono-num"
                />
                <input
                  required
                  value={newStuName}
                  onChange={(e) => setNewStuName(e.target.value)}
                  placeholder="Full Name"
                  className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                />
                <input
                  required
                  value={newStuCollege}
                  onChange={(e) => setNewStuCollege(e.target.value)}
                  placeholder="College"
                  className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                />
                <input
                  required
                  value={newStuProgram}
                  onChange={(e) => setNewStuProgram(e.target.value)}
                  placeholder="Program"
                  className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                />
                <select
                  value={newStuYear}
                  onChange={(e) => setNewStuYear(e.target.value)}
                  className="sm:col-span-2 min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm sm:text-xs"
                >
                  <option>1st Year</option>
                  <option>2nd Year</option>
                  <option>3rd Year</option>
                  <option>4th Year</option>
                </select>
                <button
                  type="submit"
                  disabled={!isOnline}
                  className="sm:col-span-2 min-h-[46px] sm:min-h-[42px] px-4 py-2 rounded-xl bg-[#03045E] text-white text-xs font-semibold disabled:opacity-40"
                >
                  Enroll Student &amp; Generate QR Pass
                </button>
              </form>
            </div>
          </div>

          {/* Authorized Fee Assessments */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Authorized Fee Assessments
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only OSR-authorized fees can be collected at physical cash desks.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!activeTerm) return;
                const org = organizations.find((o) => o.id === feeOrgId);
                if (!org) return;
                const centavos = Math.round(Number(feePesos) * 100);
                if (!Number.isFinite(centavos) || centavos <= 0) return;

                const feePayload = {
                  termId: activeTerm.id,
                  orgId: org.id,
                  orgName: org.name,
                  title: feeTitle,
                  category: feeCategory,
                  amountCentavos: centavos,
                  isMandatory: feeMandatory,
                  targetCollege: feeTargetCollege,
                  osrAuthorizationCode: feeAuthCode,
                };
                if (demoHandlers) {
                  await demoHandlers.onCreateFee(feePayload);
                } else {
                  await createFeeAssessment(user, feePayload);
                }
                setFeeTitle('');
                setOsrNotice(`Authorized fee "${feeTitle}" (${formatPeso(centavos)}) for ${org.code}.`);
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-5 border-b border-slate-100 dark:border-slate-800"
            >
              <select
                required
                value={feeOrgId}
                onChange={(e) => setFeeOrgId(e.target.value)}
                className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Select Approved Organization</option>
                {organizations
                  .filter((o) => o.status === 'approved')
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </select>
              <input
                required
                value={feeTitle}
                onChange={(e) => setFeeTitle(e.target.value)}
                placeholder="Fee Title (e.g. Student Council Semestral Dues)"
                className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <select
                value={feeCategory}
                onChange={(e) => setFeeCategory(e.target.value as FeeAssessment['category'])}
                className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="org_dues">Organization Dues</option>
                <option value="tuition_misc">University Miscellaneous</option>
                <option value="lab_fee">Laboratory / Field Fee</option>
                <option value="event_fee">Approved Event Fee</option>
              </select>
              <input
                required
                type="number"
                step="0.01"
                min="1"
                value={feePesos}
                onChange={(e) => setFeePesos(e.target.value)}
                placeholder="Amount in PHP (e.g. 150.00)"
                className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
              />
              <input
                required
                value={feeTargetCollege}
                onChange={(e) => setFeeTargetCollege(e.target.value)}
                placeholder="Target College"
                className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                required
                value={feeAuthCode}
                onChange={(e) => setFeeAuthCode(e.target.value)}
                placeholder="OSR Authorization Code"
                className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={feeMandatory}
                  onChange={(e) => setFeeMandatory(e.target.checked)}
                />
                Mandatory for Semestral Clearance
              </label>
              <button
                type="submit"
                disabled={!isOnline || !feeOrgId}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#61063B] text-white text-xs font-semibold disabled:opacity-40"
              >
                Authorize Fee Assessment
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {assessments.map((fee) => (
                <div key={fee.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {fee.orgName} · <span className="font-mono-num">{fee.osrAuthorizationCode}</span> ·{' '}
                      {fee.isMandatory ? 'Mandatory' : 'Optional'}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {fee.title}
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-bold text-[#03045E] dark:text-white shrink-0">
                    {formatPeso(fee.amountCentavos)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: TRANSACTION CONFLICTS QUEUE */}
      {activeTab === 'conflicts' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Offline Sync Conflicts &amp; Duplicate Prevention Queue
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When independent offline collectors record conflicting cash payments for the same fee, the sync engine isolates the second record as NEEDS REVIEW for OSR resolution.
            </p>
          </div>
          {conflicts.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Zero synchronization conflicts detected.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {conflicts.map((conf) => (
                <div key={conf.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {conf.reason.replace(/_/g, ' ')} · {conf.status}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {conf.studentName} ({conf.studentId}) — {conf.feeTitle}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        Duplicate Tx: {conf.txId} · Prior Confirmed Tx: {conf.existingTxId}
                      </div>
                    </div>
                    <div className="font-mono-num text-base font-bold text-slate-900 dark:text-white">
                      {formatPeso(conf.amountCentavos)}
                    </div>
                  </div>

                  {conf.status === 'OPEN' ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        value={conflictNotes[conf.id] || ''}
                        onChange={(e) =>
                          setConflictNotes((prev) => ({ ...prev, [conf.id]: e.target.value }))
                        }
                        placeholder="OSR audit resolution note (e.g. Refunded cash from Booth A duplicate)"
                        className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={async () => {
                          const note =
                            conflictNotes[conf.id] ||
                            'Confirmed original payment and reversed duplicate offline entry.';
                          if (demoHandlers) {
                            await demoHandlers.onResolveConflict(
                              conf,
                              'RESOLVED_REVERSED_DUPLICATE',
                              note
                            );
                          } else {
                            await resolveTransactionConflict(
                              user,
                              conf,
                              'RESOLVED_REVERSED_DUPLICATE',
                              note
                            );
                          }
                          setOsrNotice(`Resolved conflict ${conf.id}: duplicate reversed.`);
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-lg bg-[#61063B] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-40"
                      >
                        Keep First &amp; Reverse Duplicate
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      Resolution Note: {conf.resolutionNote}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: AUDIT LOGS & OFFICIAL OSR ANNOUNCEMENTS */}
      {activeTab === 'audit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Immutable Administrative &amp; Financial Audit Trail
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                    <span className="font-mono-num font-semibold text-[#03045E] dark:text-blue-300">
                      {log.action}
                    </span>
                    <span>
                      {log.actorRole} · {log.actorEmail}
                    </span>
                  </div>
                  <p className="text-slate-800 dark:text-slate-200">{log.summary}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#61063B] dark:text-pink-300" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Broadcast OSR University Notice
              </h3>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const annPayload = {
                  orgId: 'OSR',
                  orgName: 'Office of Student Relations (OSR)',
                  title: osrAnnTitle,
                  body: osrAnnBody,
                  category: 'enrollment' as const,
                  isPinned: true,
                };
                if (demoHandlers) {
                  await demoHandlers.onPostAnnouncement(annPayload);
                } else {
                  await postAnnouncement(user, annPayload);
                }
                setOsrAnnTitle('');
                setOsrAnnBody('');
                setOsrNotice('Official OSR university announcement published.');
              }}
              className="space-y-3"
            >
              <input
                required
                value={osrAnnTitle}
                onChange={(e) => setOsrAnnTitle(e.target.value)}
                placeholder="Official OSR Advisory Title"
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <textarea
                required
                rows={3}
                value={osrAnnBody}
                onChange={(e) => setOsrAnnBody(e.target.value)}
                placeholder="Enrollment guidelines, fee deadlines, or clearance updates..."
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <button
                type="submit"
                disabled={!isOnline}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#03045E] text-white text-xs font-semibold disabled:opacity-40"
              >
                Publish Pinned OSR Notice
              </button>
            </form>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              {announcements
                .filter((a) => a.orgId === 'OSR')
                .map((a) => (
                  <div key={a.id} className="text-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{a.title}</div>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">{a.body}</p>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
        </motion.div>
      </AnimatePresence>

      {/* MOBILE BOTTOM TAB BAR */}
      <nav
        aria-label="OSR mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'overview', label: 'Overview', icon: Wallet },
            { id: 'orgs', label: `Orgs (${metrics.pendingOrgs})`, icon: Building2 },
            { id: 'terms_fees', label: 'Terms', icon: Calendar },
            { id: 'conflicts', label: `Issues (${metrics.openConflicts})`, icon: ShieldAlert },
            { id: 'audit', label: 'Audit', icon: ScrollText },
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
                  ? 'text-[#61063B] dark:text-pink-300 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="osr-mobile-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-[#61063B] dark:bg-pink-300"
                />
              )}
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full px-1">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* AUTHORIZED TRANSACTION REVERSAL BOTTOM SHEET / MODAL */}
      <AnimatePresence>
        {reversalTarget && (
          <motion.div
            key="reversal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setReversalTarget(null)}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 pb-safe space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="sm:hidden flex justify-center -mt-1 pb-1">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>
              <h4 className="text-base font-semibold text-slate-900 dark:text-white">
                Authorize Financial Reversal
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Reversing <strong className="font-mono-num">{reversalTarget.id}</strong> ({formatPeso(reversalTarget.amountCentavos)} for {reversalTarget.studentName}) will revert the student&apos;s clearance status to UNPAID and log an immutable OSR audit entry.
              </p>
              <textarea
                required
                rows={3}
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                placeholder="Enter mandatory OSR audit justification..."
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
              />
              <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setReversalTarget(null)}
                  className="min-h-[46px] sm:min-h-[40px] px-4 py-2 rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold active:scale-[0.98] transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!reversalReason.trim()}
                  onClick={async () => {
                    if (demoHandlers) {
                      await demoHandlers.onReverseTransaction(reversalTarget, reversalReason);
                    } else {
                      await reverseConfirmedTransaction(user, reversalTarget, reversalReason);
                    }
                    setOsrNotice(`Reversed transaction ${reversalTarget.id}.`);
                    setReversalTarget(null);
                  }}
                  className="min-h-[46px] sm:min-h-[40px] px-4 py-2 rounded-xl sm:rounded-lg bg-red-600 text-white text-xs font-semibold active:scale-[0.98] disabled:opacity-40 transition-all"
                >
                  Confirm Reversal
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
