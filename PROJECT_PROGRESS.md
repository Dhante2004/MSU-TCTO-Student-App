# MSU-TCTO Student App — Project Progress

## Architecture Decision & Platform Adaptation
- **Runtime**: React 19 + TypeScript + Vite + Tailwind CSS v4 web application running on port 3000 with mobile-first ergonomics for Students and responsive desktop/tablet workflows for Organizations & OSR.
- **Backend & Database Pivot**: Initial Cloud SQL eligibility check returned `DEVELOPER_EDITION_QUOTA_PER_PROJECT_EXHAUSTED` on project `positive-airport-hdw25`. Per platform policy, the project pivoted to **Firebase Firestore (Enterprise Edition)** and **Firebase Google Auth**, provisioned on `positive-airport-hdw25` (`ai-studio-d6e90647-9690-4db7-8ac1-76717ae97a84`).
- **Offline Storage & Sync Engine**: Persistent IndexedDB (`idb`) caches preloaded campus rosters, authorized fee assessments, clearances, organizations, announcements, and a durable offline `pendingQueue` with unique transaction IDs, device IDs, and idempotency keys.

## Completed Features
- [x] **Foundation & Branding**: MSU Magenta (`#61063B`), TCTO Blue (`#03045E`), Light/Dark theme (`@custom-variant dark`), `Philosopher` + `Plus Jakarta Sans` + `JetBrains Mono` tabular numerals, custom MSU-TCTO campus & seal assets.
- [x] **Authentication & Security Rules**: Firebase Auth (Google Sign-In), `firebase-blueprint.json`, `security_spec.md`, ESLint security rules check (`@firebase/eslint-plugin-security-rules`), hardened `firestore.rules` with PII isolation (`/students/{uid}/private/info`), immutable financial ledger, and deployed rules to `positive-airport-hdw25`.
- [x] **Student Interface**: Personal fee dashboard, Digital Payment Clearance progress, verified QR Identification Pass (`qrcode`), official Digital Proof of Payment modal (no physical receipts), transaction ledger, organization directory, announcements, feedback submissions, and offline cache persistence.
- [x] **Profile Pictures & Loading Feedback**: Signed-in students can upload and update optimized profile photos stored in Firebase Storage; upload and save actions show animated progress.
- [x] **Student Organization Interface**: Organization account application, configurable 8-permission officer assignment, camera QR scanner (`jsQR` + `getUserMedia`) + preloaded offline roster quick-lookup, online/offline physical cash recording, IndexedDB sync queue, paid/unpaid roster filtering, PDF/Excel/CSV report exports, org profile & feedback responses.
- [x] **Office of Student Relations (OSR) Interface**: Organization approval/rejection/suspension, academic term management, student roster enrollment, authorized fee assessment configuration (integer centavos), duplicate offline conflict resolution (`NEEDS REVIEW`), authorized transaction reversals, university-wide PDF/Excel/CSV exports, and immutable audit logs.
- [x] **December 2026 UAT Seed**: Automatic initialization of 2nd Semester A.Y. 2026–2027 terms, sample organizations, authorized fees, fictional MSU-TCTO students, confirmed payments, and a sample offline duplicate conflict.

## Pending / Future Milestones (January 2027 Operational Pilot)
- [ ] On-campus UAT training with SSC and College Student Council treasurers in Bongao, Tawi-Tawi.
- [ ] Enable Firebase Storage for the configured project and deploy `storage.rules` before using profile photo uploads outside local development.
- [ ] Optional Firestore Emulator integration test run for automated CI verification of `security_spec.md`.
