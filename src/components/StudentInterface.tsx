import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  Building2,
  Camera,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  HelpCircle,
  History,
  LoaderCircle,
  Megaphone,
  MessageSquarePlus,
  QrCode,
  ShieldCheck,
  UserCircle2,
  X,
} from 'lucide-react';
import { renderQrDataUrl } from '../lib/qrTools';
import {
  registerOrUpdateStudentProfile,
  submitStudentFeedback,
} from '../lib/firestoreService';
import { uploadProfilePicture } from '../lib/profilePicture';
import {
  formatPeso,
  type AcademicTerm,
  type Announcement,
  type FeeAssessment,
  type OfflinePendingTransaction,
  type Organization,
  type PaymentStatus,
  type PaymentTransaction,
  type StudentClearance,
  type StudentFeedback,
  type StudentPrivateInfo,
  type StudentPublicProfile,
} from '../types/app';
import { PaymentStatusText } from './StatusText';

interface StudentDemoHandlers {
  onSaveProfile: (input: {
    studentId: string;
    fullName: string;
    college: string;
    program: string;
    yearLevel: string;
    phone: string;
    address: string;
  }) => Promise<void>;
  onSubmitFeedback: (
    targetOrg: { id: string; name: string; officerUids: string[] },
    input: {
      subject: string;
      message: string;
      category: StudentFeedback['category'];
    }
  ) => Promise<void>;
}

interface StudentInterfaceProps {
  user: User;
  profile: StudentPublicProfile | null;
  privateInfo: StudentPrivateInfo | null;
  activeTerm: AcademicTerm | null;
  assessments: FeeAssessment[];
  clearances: StudentClearance[];
  transactions: PaymentTransaction[];
  pendingQueue: OfflinePendingTransaction[];
  organizations: Organization[];
  announcements: Announcement[];
  feedbackList: StudentFeedback[];
  isOnline: boolean;
  onRefresh: () => void;
  demoHandlers?: StudentDemoHandlers;
  onOpenAssistant?: () => void;
}

type StudentTab = 'wallet' | 'qr' | 'history' | 'campus' | 'profile';

export function StudentInterface({
  user,
  profile,
  privateInfo,
  activeTerm,
  assessments,
  clearances,
  transactions,
  pendingQueue,
  organizations,
  announcements,
  feedbackList,
  isOnline,
  onRefresh,
  demoHandlers,
  onOpenAssistant,
}: StudentInterfaceProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>('wallet');
  const [showGuide, setShowGuide] = useState(true);
  const [qrImageUrl, setQrImageUrl] = useState<string>('');
  const [selectedProofTx, setSelectedProofTx] = useState<PaymentTransaction | null>(null);
  const [orgCategoryFilter, setOrgCategoryFilter] = useState<string>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');

  // Profile form state
  const [studentIdInput, setStudentIdInput] = useState(profile?.studentId || '2026-00101');
  const [fullNameInput, setFullNameInput] = useState(
    profile?.fullName || user.displayName || 'MSU-TCTO Student'
  );
  const [collegeInput, setCollegeInput] = useState(
    profile?.college || 'College of Arts & Sciences'
  );
  const [programInput, setProgramInput] = useState(
    profile?.program || 'BS Information Technology'
  );
  const [yearLevelInput, setYearLevelInput] = useState(profile?.yearLevel || '2nd Year');
  const [phoneInput, setPhoneInput] = useState(privateInfo?.phone || '+63 917 000 0000');
  const [addressInput, setAddressInput] = useState(
    privateInfo?.address || 'Bongao, Tawi-Tawi'
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(user.photoURL || '');
  const [uploadingProfilePhoto, setUploadingProfilePhoto] = useState(false);
  const [profilePhotoFeedback, setProfilePhotoFeedback] = useState<string | null>(null);
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Feedback form state
  const [fbOrgId, setFbOrgId] = useState<string>('OSR');
  const [fbCategory, setFbCategory] = useState<StudentFeedback['category']>('payment_inquiry');
  const [fbSubject, setFbSubject] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [submittingFb, setSubmittingFb] = useState(false);
  const [fbNotice, setFbNotice] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setStudentIdInput(profile.studentId);
      setFullNameInput(profile.fullName);
      setCollegeInput(profile.college);
      setProgramInput(profile.program);
      setYearLevelInput(profile.yearLevel);
    } else {
      setStudentIdInput('2026-00101');
      setFullNameInput(user.displayName || 'MSU-TCTO Student');
    }
    if (privateInfo) {
      setPhoneInput(privateInfo.phone);
      setAddressInput(privateInfo.address);
    }
    setProfileFeedback(null);
    setFbNotice(null);
    setSelectedProofTx(null);
  }, [user.uid, user.displayName, profile, privateInfo]);

  useEffect(() => {
    setProfilePhotoUrl(user.photoURL || '');
  }, [user.uid, user.photoURL]);

  useEffect(() => {
    let active = true;
    const payload = profile?.qrPassCode || `MSUTCTO-ID|v1|${studentIdInput}|PENDING`;
    renderQrDataUrl(payload)
      .then((url) => {
        if (active) setQrImageUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [profile?.qrPassCode, studentIdInput]);

  // Compute fee ledger combining server clearances + local PENDING SYNC queue
  const feeLedger = useMemo(() => {
    const myStudentId = profile?.studentId || studentIdInput;
    return assessments
      .filter((f) => f.status === 'authorized' && (!activeTerm || f.termId === activeTerm.id))
      .map((fee) => {
        const pendingItem = pendingQueue.find(
          (q) => q.feeId === fee.id && q.studentId === myStudentId
        );
        const clearance = clearances.find(
          (c) => c.feeId === fee.id && c.studentId === myStudentId
        );
        const matchingTx = transactions.find(
          (t) => t.feeId === fee.id && t.studentId === myStudentId && t.status !== 'REVERSED'
        );

        let status: PaymentStatus = 'UNPAID';
        if (pendingItem) {
          status = 'PENDING SYNC';
        } else if (clearance?.status === 'NEEDS REVIEW' || matchingTx?.status === 'NEEDS REVIEW') {
          status = 'NEEDS REVIEW';
        } else if (clearance?.status === 'PAID' || matchingTx?.status === 'PAID') {
          status = 'PAID';
        }

        return {
          fee,
          status,
          clearance,
          matchingTx,
          pendingItem,
        };
      });
  }, [assessments, activeTerm, pendingQueue, clearances, transactions, profile?.studentId, studentIdInput]);

  const summary = useMemo(() => {
    const totalAssessed = feeLedger.reduce((sum, item) => sum + item.fee.amountCentavos, 0);
    const totalPaid = feeLedger
      .filter((item) => item.status === 'PAID')
      .reduce((sum, item) => sum + item.fee.amountCentavos, 0);
    const pendingSyncTotal = feeLedger
      .filter((item) => item.status === 'PENDING SYNC')
      .reduce((sum, item) => sum + item.fee.amountCentavos, 0);
    const balanceDue = Math.max(0, totalAssessed - totalPaid);
    const mandatoryTotal = feeLedger.filter((item) => item.fee.isMandatory).length;
    const mandatoryPaid = feeLedger.filter(
      (item) => item.fee.isMandatory && item.status === 'PAID'
    ).length;
    const isCleared = mandatoryTotal > 0 && mandatoryPaid === mandatoryTotal;
    const pct = totalAssessed > 0 ? Math.round((totalPaid / totalAssessed) * 100) : 100;
    return {
      totalAssessed,
      totalPaid,
      pendingSyncTotal,
      balanceDue,
      mandatoryTotal,
      mandatoryPaid,
      isCleared,
      pct,
    };
  }, [feeLedger]);

  const myTransactions = useMemo(() => {
    const myStudentId = profile?.studentId || studentIdInput;
    const combined: Array<PaymentTransaction | OfflinePendingTransaction> = [
      ...pendingQueue.filter((q) => q.studentId === myStudentId),
      ...transactions.filter((t) => t.studentId === myStudentId || t.studentUid === user.uid),
    ];
    return combined
      .filter((t) => txStatusFilter === 'all' || t.status === txStatusFilter)
      .sort((a, b) => b.clientRecordedAt.localeCompare(a.clientRecordedAt));
  }, [pendingQueue, transactions, profile?.studentId, studentIdInput, user.uid, txStatusFilter]);

  const approvedOrgs = useMemo(
    () =>
      organizations.filter(
        (o) =>
          o.status === 'approved' &&
          (orgCategoryFilter === 'all' || o.category === orgCategoryFilter)
      ),
    [organizations, orgCategoryFilter]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setProfileFeedback('Profile updates require an active connection to sync with university records.');
      return;
    }
    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const payload = {
        studentId: studentIdInput,
        fullName: fullNameInput,
        college: collegeInput,
        program: programInput,
        yearLevel: yearLevelInput,
        phone: phoneInput,
        address: addressInput,
      };
      if (demoHandlers) {
        await demoHandlers.onSaveProfile(payload);
      } else {
        await registerOrUpdateStudentProfile(user, payload);
      }
      setProfileFeedback('Student profile and Digital QR Identification Pass saved.');
      onRefresh();
    } catch (err) {
      setProfileFeedback(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleProfilePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (demoHandlers) {
      setProfilePhotoFeedback('Sign in with Google to upload a profile picture.');
      return;
    }
    if (!isOnline) {
      setProfilePhotoFeedback('Connect to the internet to upload a profile picture.');
      return;
    }

    setUploadingProfilePhoto(true);
    setProfilePhotoFeedback(null);
    try {
      const photoUrl = await uploadProfilePicture(user, file);
      setProfilePhotoUrl(photoUrl);
      setProfilePhotoFeedback('Profile picture updated.');
    } catch (error) {
      setProfilePhotoFeedback(
        error instanceof Error ? error.message : 'Unable to update profile picture.'
      );
    } finally {
      setUploadingProfilePhoto(false);
    }
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setFbNotice('Submitting new feedback requires an online connection.');
      return;
    }
    if (!fbSubject.trim() || !fbMessage.trim()) return;
    setSubmittingFb(true);
    setFbNotice(null);
    try {
      const targetOrg = organizations.find((o) => o.id === fbOrgId);
      const resolvedOrg = targetOrg
        ? { id: targetOrg.id, name: targetOrg.name, officerUids: targetOrg.officerUids }
        : { id: 'OSR', name: 'Office of Student Relations (OSR)', officerUids: [] };
      const feedbackPayload = {
        subject: fbSubject,
        message: fbMessage,
        category: fbCategory,
      };
      if (demoHandlers) {
        await demoHandlers.onSubmitFeedback(resolvedOrg, feedbackPayload);
      } else {
        await submitStudentFeedback(
          user,
          {
            studentId: profile?.studentId || studentIdInput,
            fullName: profile?.fullName || fullNameInput,
          },
          resolvedOrg,
          feedbackPayload
        );
      }
      setFbSubject('');
      setFbMessage('');
      setFbNotice('Your inquiry has been submitted to the selected office.');
    } catch (err) {
      setFbNotice(err instanceof Error ? err.message : 'Could not submit feedback.');
    } finally {
      setSubmittingFb(false);
    }
  };

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto py-4 sm:py-8 px-1 sm:px-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-8 space-y-5 sm:space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#61063B] dark:text-pink-300">
              Student Onboarding · {activeTerm?.name || 'A.Y. 2026–2027'}
            </p>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Activate Your MSU-TCTO Digital Pass
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Link your university Student ID to access assessed fees, your QR Identification Pass, and digital clearance.
            </p>
          </div>
          <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Student ID</span>
              <input
                required
                value={studentIdInput}
                onChange={(e) => setStudentIdInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                placeholder="2024-01482"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Full Name</span>
              <input
                required
                value={fullNameInput}
                onChange={(e) => setFullNameInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">College</span>
              <select
                value={collegeInput}
                onChange={(e) => setCollegeInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option>College of Arts &amp; Sciences</option>
                <option>College of Fisheries</option>
                <option>College of Education</option>
                <option>College of Islamic &amp; Arabic Studies</option>
                <option>Institute of Oceanography &amp; Environmental Science</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Degree Program</span>
              <input
                required
                value={programInput}
                onChange={(e) => setProgramInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Year Level</span>
              <select
                value={yearLevelInput}
                onChange={(e) => setYearLevelInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option>1st Year</option>
                <option>2nd Year</option>
                <option>3rd Year</option>
                <option>4th Year</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Mobile Number (Private)</span>
              <input
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Home Address (Private)</span>
              <input
                required
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            {profileFeedback && (
              <p className="sm:col-span-2 text-xs text-[#61063B] dark:text-pink-300">{profileFeedback}</p>
            )}
            <div className="sm:col-span-2 pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl bg-[#61063B] text-white text-sm font-semibold hover:bg-[#4c052e] active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {savingProfile ? 'Generating Digital Pass...' : 'Register & Generate QR Pass'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Sub-navigation + Quick Help Toggle */}
      <div className="flex items-center justify-between gap-3">
        <div className="hidden md:flex items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
          {(
            [
              { id: 'wallet', label: 'Fees & Clearance', icon: CreditCard },
              { id: 'qr', label: 'QR ID Pass', icon: QrCode },
              { id: 'history', label: 'Transactions', icon: History },
              { id: 'campus', label: 'Orgs & Notices', icon: Megaphone },
              { id: 'profile', label: 'Student Profile', icon: UserCircle2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="student-desktop-tab"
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

        <div className="flex items-center gap-3 ml-auto">
          {!showGuide && activeTab === 'wallet' && (
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#03045E] dark:text-blue-300 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              How to use this app
            </button>
          )}
          {onOpenAssistant && (
            <button
              type="button"
              onClick={onOpenAssistant}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#61063B] dark:text-pink-300 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Ask Tee Cee &amp; Tee Oh
            </button>
          )}
        </div>
      </div>

      {/* Simple 3-Step Student Walkthrough Banner */}
      <AnimatePresence>
        {showGuide && activeTab === 'wallet' && (
          <motion.section
            initial={{ opacity: 0, y: -8, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#03045E] dark:text-white">
                  How Fee Payment Works in 3 Easy Steps
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Quick guide for MSU-TCTO students—no online card or paper receipt needed.
                </p>
              </div>
              <button
                type="button"
                aria-label="Hide student guide"
                onClick={() => setShowGuide(false)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-[#61063B] dark:text-pink-300">
                  1. Check Your Fees
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  See exact amounts below so you know how much cash to bring before lining up.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-[#03045E] dark:text-blue-300">
                  2. Show QR Pass &amp; Pay Cash
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tap <strong className="text-slate-800 dark:text-white">Show QR to Pay</strong> and let the organization booth scan your pass when paying cash.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                  3. Proof Saves Automatically
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Your fee turns <strong className="text-slate-800 dark:text-white">PAID</strong> right here (or <strong className="text-slate-800 dark:text-white">PENDING SYNC</strong> while an offline booth reconnects).
                </p>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
      {/* WALLET / FEES & CLEARANCE TAB */}
      {activeTab === 'wallet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Primary Visual Anchor: Digital Clearance & Wallet Card */}
          <div className="lg:col-span-5 space-y-4 sm:space-y-6">
            <motion.div
              whileHover={{ y: -2 }}
              transition={{ duration: 0.2 }}
              className="rounded-2xl bg-gradient-to-br from-[#03045E] via-[#2a054d] to-[#61063B] text-white p-5 sm:p-6 space-y-4 sm:space-y-5 shadow-md"
            >
              <div className="flex items-start justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                  <p className="text-xs text-white/75 truncate">
                    {activeTerm?.name || '2nd Semester, A.Y. 2026–2027'}
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold mt-1 truncate">
                    {profile.fullName}
                  </h2>
                  <p className="text-xs text-white/80 mt-0.5 truncate">
                    <span className="font-mono-num">{profile.studentId}</span>
                    <span className="mx-1.5">·</span>
                    <span>{profile.program}</span>
                  </p>
                </div>
                <img
                  src={
                    profilePhotoUrl ||
                    '/src/assets/images/student_avatar_sample_1796273708182.jpg'
                  }
                  alt={profile.fullName}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl object-cover border border-white/25 shrink-0"
                  onError={(event) => {
                    event.currentTarget.src =
                      '/src/assets/images/student_avatar_sample_1796273708182.jpg';
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-white/15">
                <div>
                  <p className="text-xs text-white/70">Confirmed Paid</p>
                  <p className="font-mono-num text-xl sm:text-2xl font-bold mt-0.5">
                    {formatPeso(summary.totalPaid)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-white/70">Remaining Balance</p>
                  <p className="font-mono-num text-xl sm:text-2xl font-bold mt-0.5">
                    {formatPeso(summary.balanceDue)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-white/85">
                  <span>Mandatory Clearance Progress</span>
                  <span className="font-mono-num">
                    {summary.mandatoryPaid}/{summary.mandatoryTotal} fees ({summary.pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: summary.pct / 100 }}
                    transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                    style={{ originX: 0 }}
                    className="h-full w-full bg-white rounded-full"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/15">
                <div className="flex items-center gap-2 text-xs font-medium min-w-0">
                  <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span className="leading-snug">
                    {summary.isCleared
                      ? 'Digital Clearance: CLEARED'
                      : 'Pending Mandatory Cash Fees'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  className="hidden sm:inline-flex min-h-[42px] px-3.5 py-1.5 rounded-xl bg-white text-[#03045E] text-xs font-semibold hover:bg-slate-100 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 items-center"
                >
                  Show QR Pass
                </button>
              </div>
            </motion.div>

            {/* Mobile Thumb-Zone Quick Actions */}
            <div className="md:hidden grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setActiveTab('qr')}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#03045E] text-white text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <QrCode className="w-4 h-4" />
                Open QR ID Pass
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <History className="w-4 h-4 text-[#61063B] dark:text-pink-300" />
                Payment Ledger
              </button>
            </div>

            {/* Pinned Announcements Preview */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Latest Campus Bulletins
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('campus')}
                  className="min-h-[36px] px-2 text-xs font-semibold text-[#61063B] dark:text-pink-300 hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {announcements.slice(0, 2).map((ann) => (
                  <div key={ann.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {ann.orgName} · {ann.category}
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {ann.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {ann.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Assessed Fees Ledger */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Assessed Fees &amp; Digital Clearance
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Physical cash at authorized counters only. Confirmed records serve as official proof.
                </p>
              </div>
              {summary.pendingSyncTotal > 0 && (
                <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                  Pending Sync: <span className="font-mono-num">{formatPeso(summary.pendingSyncTotal)}</span>
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {feeLedger.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No fee assessments published for this term yet.
                </div>
              ) : (
                feeLedger.map(({ fee, status, matchingTx }) => {
                  const helperText =
                    status === 'PAID'
                      ? 'Official digital proof recorded—no paper receipt needed.'
                      : status === 'PENDING SYNC'
                      ? 'Cash received at an offline booth—uploading automatically soon.'
                      : status === 'NEEDS REVIEW'
                      ? 'Duplicate booth scan under OSR review.'
                      : `Pay ${formatPeso(fee.amountCentavos)} cash at the ${fee.orgName} counter.`;

                  return (
                    <div
                      key={fee.id}
                      className="py-3.5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span>{fee.orgName}</span>
                          <span className="mx-1.5">·</span>
                          <span>{fee.isMandatory ? 'Required for clearance' : 'Optional'}</span>
                          <span className="mx-1.5">·</span>
                          <span className="font-mono-num">{fee.osrAuthorizationCode}</span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {fee.title}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {helperText}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0">
                        <div className="text-left sm:text-right">
                          <div className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                            {formatPeso(fee.amountCentavos)}
                          </div>
                          <PaymentStatusText status={status} />
                        </div>
                        {matchingTx && status === 'PAID' && (
                          <button
                            type="button"
                            onClick={() => setSelectedProofTx(matchingTx)}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                          >
                            View Proof
                          </button>
                        )}
                        {status === 'UNPAID' && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('qr')}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#03045E] text-white text-xs font-semibold hover:bg-[#020346] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                          >
                            Show QR to Pay
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Status guide: <strong className="text-slate-700 dark:text-slate-300">UNPAID</strong> pay cash at booth ·{' '}
              <strong className="text-amber-700 dark:text-amber-400">PENDING SYNC</strong> paid offline, waiting upload ·{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">PAID</strong> verified digital proof.
            </div>
          </div>
        </div>
      )}

      {/* QR IDENTIFICATION PASS TAB */}
      {activeTab === 'qr' && (
        <div className="max-w-xl mx-auto space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#03045E] to-[#61063B] px-5 sm:px-6 py-4 sm:py-5 text-white flex items-center justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <p className="text-xs text-white/75">MSU-TCTO Official Student Pass</p>
                <h3 className="font-display text-lg sm:text-xl font-bold mt-0.5 truncate">{profile.fullName}</h3>
              </div>
              <img
                src="/src/assets/images/msu_tcto_seal_crest_1796273707572.jpg"
                alt="MSU-TCTO Seal"
                referrerPolicy="no-referrer"
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white p-0.5 object-contain shrink-0"
              />
            </div>

            <div className="p-5 sm:p-8 flex flex-col items-center text-center space-y-4 sm:space-y-5">
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 26 }}
                className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-sm"
              >
                {qrImageUrl ? (
                  <img
                    src={qrImageUrl}
                    alt={`QR Pass for ${profile.studentId}`}
                    className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                  />
                ) : (
                  <div className="w-56 h-56 sm:w-64 sm:h-64 bg-slate-100 animate-pulse rounded-xl" />
                )}
              </motion.div>

              <div className="space-y-1">
                <div className="font-mono-num text-lg font-bold text-[#03045E] dark:text-white">
                  {profile.studentId}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {profile.college} · {profile.program} · {profile.yearLevel}
                </p>
                <p className="font-mono-num text-[11px] text-slate-400 break-all pt-1 max-w-xs mx-auto">
                  {profile.qrPassCode}
                </p>
              </div>

              <div className="w-full pt-4 border-t border-slate-200 dark:border-slate-800 text-left space-y-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="font-semibold text-slate-900 dark:text-white">
                  At the Organization Booth:
                </div>
                <p>1. Show this QR code to the cashier (works even with no signal).</p>
                <p>2. Hand over your physical cash payment for your chosen fee.</p>
                <p>3. Check your Fees tab right after—your digital proof saves automatically.</p>
              </div>

              <div className="w-full flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('wallet')}
                  className="flex-1 min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Back to My Fees
                </button>
                {onOpenAssistant && (
                  <button
                    type="button"
                    onClick={onOpenAssistant}
                    className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#61063B] text-white text-xs font-semibold hover:bg-[#4c052e]"
                  >
                    Ask Tee Cee &amp; Tee Oh
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TRANSACTIONS HISTORY TAB */}
      {activeTab === 'history' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Payment Ledger &amp; Digital Proof
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Previously synchronized records remain viewable offline.
              </p>
            </div>
            <div className="w-full sm:w-auto overflow-x-auto no-scrollbar">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {['all', 'PAID', 'PENDING SYNC', 'NEEDS REVIEW', 'REVERSED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTxStatusFilter(st)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      txStatusFilter === st
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {st === 'all' ? 'All' : st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {myTransactions.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No payment records match this filter.
            </div>
          ) : (
            <>
              {/* Mobile Native Card List */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {myTransactions.map((tx) => (
                  <div key={tx.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {tx.feeTitle}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {tx.orgName} · Physical Cash
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
                          {formatPeso(tx.amountCentavos)}
                        </div>
                        <PaymentStatusText status={tx.status} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                      <div className="min-w-0 truncate">
                        <span className="font-mono-num text-slate-700 dark:text-slate-300">{tx.id}</span>
                        <span className="mx-1.5">·</span>
                        <span>{tx.collectedByName}</span>
                      </div>
                      <span className="shrink-0">
                        {new Date(tx.clientRecordedAt).toLocaleString('en-PH', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {tx.status === 'PAID' && (
                      <button
                        type="button"
                        onClick={() => setSelectedProofTx(tx as PaymentTransaction)}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#61063B] dark:text-pink-300 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-[0.98] transition-all"
                      >
                        View Digital Proof of Payment
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Ledger Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Reference</th>
                      <th className="py-2.5 pr-4 font-medium">Organization / Fee</th>
                      <th className="py-2.5 pr-4 font-medium">Collector</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 font-medium text-right">Digital Proof</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {myTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 pr-4">
                          <div className="font-mono-num text-xs font-medium text-slate-900 dark:text-slate-100">
                            {tx.id}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {new Date(tx.clientRecordedAt).toLocaleString('en-PH', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {tx.feeTitle}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {tx.orgName} · Physical Cash
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                          {tx.collectedByName}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                          {formatPeso(tx.amountCentavos)}
                        </td>
                        <td className="py-3 pr-4">
                          <PaymentStatusText status={tx.status} />
                        </td>
                        <td className="py-3 text-right">
                          {tx.status === 'PAID' ? (
                            <button
                              type="button"
                              onClick={() => setSelectedProofTx(tx as PaymentTransaction)}
                              className="text-xs font-semibold text-[#61063B] dark:text-pink-300 hover:underline whitespace-nowrap"
                            >
                              View Record
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* CAMPUS DIRECTORY, ANNOUNCEMENTS & FEEDBACK TAB */}
      {activeTab === 'campus' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Organization Directory */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#03045E] dark:text-blue-300" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Authorized Organization Directory
                  </h3>
                </div>
                <select
                  value={orgCategoryFilter}
                  onChange={(e) => setOrgCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">All Categories</option>
                  <option value="university_wide">University-Wide</option>
                  <option value="college_council">College Council</option>
                  <option value="academic_society">Academic Society</option>
                  <option value="special_interest">Special Interest</option>
                </select>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {approvedOrgs.map((org) => (
                  <div key={org.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {org.code} · {org.collegeScope} · {org.contactEmail}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {org.name}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {org.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Announcements */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Announcements &amp; Advisories
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {announcements.map((ann) => (
                  <div key={ann.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {ann.orgName} · {ann.category}
                      {ann.isPinned ? ' · Pinned' : ''}
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {ann.title}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {ann.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Feedback Submission & Status */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-[#61063B] dark:text-pink-300" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Submit Feedback or Inquiry
                </h3>
              </div>
              <form onSubmit={handleFeedbackSubmit} className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Recipient Office</span>
                  <select
                    value={fbOrgId}
                    onChange={(e) => setFbOrgId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="OSR">Office of Student Relations (OSR)</option>
                    {organizations
                      .filter((o) => o.status === 'approved')
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Topic</span>
                  <select
                    value={fbCategory}
                    onChange={(e) => setFbCategory(e.target.value as StudentFeedback['category'])}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="payment_inquiry">Payment Inquiry</option>
                    <option value="org_service">Organization Service</option>
                    <option value="technical">Technical Support</option>
                    <option value="suggestion">Suggestion</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Subject</span>
                  <input
                    required
                    maxLength={140}
                    value={fbSubject}
                    onChange={(e) => setFbSubject(e.target.value)}
                    placeholder="e.g. Clarification on SSC cash desk schedule"
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Message</span>
                  <textarea
                    required
                    rows={3}
                    maxLength={1000}
                    value={fbMessage}
                    onChange={(e) => setFbMessage(e.target.value)}
                    placeholder="Describe your question or concern..."
                    className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </label>
                {fbNotice && (
                  <p className="text-xs text-[#61063B] dark:text-pink-300">{fbNotice}</p>
                )}
                <button
                  type="submit"
                  disabled={submittingFb || !isOnline}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#61063B] text-white text-sm font-semibold hover:bg-[#4e0530] disabled:opacity-50 transition-colors"
                >
                  {submittingFb ? 'Sending...' : 'Send Feedback'}
                </button>
              </form>

              {feedbackList.length > 0 && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Your Submitted Inquiries
                  </h4>
                  <div className="space-y-3">
                    {feedbackList
                      .filter((f) => f.studentUid === user.uid)
                      .map((f) => (
                        <div
                          key={f.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-1"
                        >
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {f.orgName} · Status: <span className="font-semibold">{f.status}</span>
                          </div>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {f.subject}
                          </div>
                          {f.response && (
                            <p className="text-xs text-emerald-700 dark:text-emerald-300 pt-1">
                              Response: {f.response}
                            </p>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STUDENT PROFILE TAB */}
      {activeTab === 'profile' && (
        <div className="max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Student Record &amp; Private Contact Info
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Personal contact details are isolated from organization collection rosters and visible only to you and OSR.
            </p>
          </div>
          <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 flex items-center gap-4 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <img
                src={
                  profilePhotoUrl ||
                  '/src/assets/images/student_avatar_sample_1796273708182.jpg'
                }
                alt={`${profile.fullName} profile`}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                onError={(event) => {
                  event.currentTarget.src =
                    '/src/assets/images/student_avatar_sample_1796273708182.jpg';
                }}
              />
              <div className="min-w-0 space-y-1.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Profile picture
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  JPG, PNG, or WebP. Images are optimized before upload.
                </p>
                <input
                  ref={profilePhotoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={handleProfilePhotoChange}
                  disabled={uploadingProfilePhoto || Boolean(demoHandlers) || !isOnline}
                />
                <button
                  type="button"
                  onClick={() => profilePhotoInputRef.current?.click()}
                  disabled={uploadingProfilePhoto || Boolean(demoHandlers) || !isOnline}
                  aria-busy={uploadingProfilePhoto}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#03045E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#020346] disabled:opacity-50"
                >
                  {uploadingProfilePhoto ? (
                    <>
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                      Uploading picture...
                    </>
                  ) : (
                    <>
                      <Camera className="h-4 w-4" />
                      {profilePhotoUrl ? 'Update picture' : 'Upload picture'}
                    </>
                  )}
                </button>
                <p
                  role="status"
                  aria-live="polite"
                  className="min-h-4 text-xs text-[#61063B] dark:text-pink-300"
                >
                  {profilePhotoFeedback ||
                    (demoHandlers
                      ? 'Profile picture uploads require a signed-in account.'
                      : !isOnline
                      ? 'Connect to upload a profile picture.'
                      : '')}
                </p>
              </div>
            </div>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Student ID</span>
              <input
                disabled
                value={profile.studentId}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-sm font-mono-num"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Full Name</span>
              <input
                required
                value={fullNameInput}
                onChange={(e) => setFullNameInput(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">College</span>
              <input
                required
                value={collegeInput}
                onChange={(e) => setCollegeInput(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Program</span>
              <input
                required
                value={programInput}
                onChange={(e) => setProgramInput(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Year Level</span>
              <select
                value={yearLevelInput}
                onChange={(e) => setYearLevelInput(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option>1st Year</option>
                <option>2nd Year</option>
                <option>3rd Year</option>
                <option>4th Year</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Phone (Private)</span>
              <input
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Home Address (Private)</span>
              <input
                required
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </label>
            {profileFeedback && (
              <p className="sm:col-span-2 text-xs text-[#61063B] dark:text-pink-300">{profileFeedback}</p>
            )}
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={savingProfile || !isOnline}
                aria-busy={savingProfile}
                className="w-full sm:w-auto min-h-[48px] sm:min-h-[44px] px-5 py-2.5 rounded-xl bg-[#03045E] text-white text-sm font-semibold hover:bg-[#020346] active:scale-[0.98] disabled:opacity-50 transition-all"
              >
                {savingProfile ? (
                  <span className="inline-flex items-center gap-2">
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                    Saving...
                  </span>
                ) : (
                  'Save Profile Changes'
                )}
              </button>
            </div>
          </form>
        </div>
      )}
        </motion.div>
      </AnimatePresence>

      {/* MOBILE BOTTOM TAB BAR (<=15% viewport height cap) */}
      <nav
        aria-label="Student mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'wallet', label: 'Fees', icon: CreditCard },
            { id: 'qr', label: 'QR Pass', icon: QrCode },
            { id: 'history', label: 'Ledger', icon: History },
            { id: 'campus', label: 'Campus', icon: Megaphone },
            { id: 'profile', label: 'Profile', icon: UserCircle2 },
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
                  layoutId="student-mobile-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-[#61063B] dark:bg-pink-300"
                />
              )}
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* DIGITAL PROOF OF PAYMENT BOTTOM SHEET / MODAL (No physical receipt) */}
      <AnimatePresence>
        {selectedProofTx && (
          <motion.div
            key="proof-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setSelectedProofTx(null)}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl overflow-hidden max-h-[90vh] overflow-y-auto"
            >
              <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-[#03045E]">
                <div className="w-10 h-1 rounded-full bg-white/30" />
              </div>
              <div className="bg-[#03045E] text-white px-5 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-5 h-5" />
                  <h4 className="text-sm font-semibold">Official Digital Payment Record</h4>
                </div>
                <span className="text-xs text-emerald-300 font-semibold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  PAID
                </span>
              </div>
              <div className="p-5 sm:p-6 pb-safe space-y-4 text-sm">
                <div className="text-center pb-4 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Validated Cash Amount</p>
                  <p className="font-mono-num text-3xl font-bold text-slate-900 dark:text-white mt-1">
                    {formatPeso(selectedProofTx.amountCentavos)}
                  </p>
                </div>
                <dl className="space-y-2.5 text-xs">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Transaction ID</dt>
                    <dd className="font-mono-num font-medium text-slate-900 dark:text-slate-100 text-right break-all">
                      {selectedProofTx.id}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Student</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right">
                      {selectedProofTx.studentName} ({selectedProofTx.studentId})
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Authorized Fee</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 text-right">
                      {selectedProofTx.feeTitle}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Collection Desk</dt>
                    <dd className="text-slate-900 dark:text-slate-100 text-right">
                      {selectedProofTx.orgName} · {selectedProofTx.collectedByName}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500 dark:text-slate-400 shrink-0">Recorded At</dt>
                    <dd className="font-mono-num text-slate-900 dark:text-slate-100 text-right">
                      {new Date(selectedProofTx.clientRecordedAt).toLocaleString('en-PH')}
                    </dd>
                  </div>
                </dl>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800 leading-relaxed">
                  This server-validated record serves as in-app proof of physical cash payment subject to MSU-TCTO OSR authorization. No physical paper receipt is required.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedProofTx(null)}
                  className="w-full min-h-[48px] py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold active:scale-[0.98] transition-transform"
                >
                  Close Record
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
