# MSU-TCTO Student App — Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Identity & Email Verification**: Every write and protected read requires `request.auth != null` and `request.auth.token.email_verified == true`. OSR Admin privileges derive strictly from the bootstrapped OSR email (`dainghazrazeesadhan@gmail.com`) or an authoritative `/admins/{uid}` document — never from client-supplied claims.
2. **PII Isolation**: Personal student contact information (`email`, `phone`, `address`) resides exclusively in `/students/{uid}/private/info` and is readable/writable only by that student (`uid == request.auth.uid`) or OSR (`isAdmin()`). Organization collectors only access non-PII `/studentRoster/{studentId}`.
3. **Physical Cash Only & Authorized Fees**: Every transaction in `/transactions/{txId}` must enforce `paymentMethod == 'PHYSICAL_CASH'`, positive integer `amountCentavos > 0`, valid `feeId` (`exists(/databases/$(database)/documents/feeAssessments/$(incoming().feeId))`), and server-validated `createdAt == request.time`.
4. **Immutable Financial Ledger**: Confirmed `PAID` or `REVERSED` transactions cannot be altered or deleted by students or organization collectors; only OSR (`isAdmin()`) may execute an audited reversal or resolve `NEEDS REVIEW` conflicts.
5. **Organization Isolation & Master Gate**: Organization subcollection `/organizations/{orgId}/members/{memberUid}` checks the parent `/organizations/{orgId}` document via `get()` and ensures `status == 'approved'` before authorizing cash collection.
6. **Zero Query Delegation**: Every `allow list` rule enforces ownership, membership (`uid in resource.data.orgViewerUids`), or public status directly against `resource.data` without `get()` lookups.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return PERMISSION_DENIED)

1. **Unverified Email Spoof**: User with `email: "dainghazrazeesadhan@gmail.com"` and `email_verified: false` attempts to read `/auditLogs`.
2. **Self-Assigned Admin Escalation**: Student attempts `create` on `/admins/{ownUid}` to grant themselves OSR privileges.
3. **Shadow Field Injection on Student Profile**: Student sends `{ ...validProfile, isClearedAll: true }` on `/students/{uid}` create/update.
4. **Cross-Student PII Read**: Authenticated Student A attempts `get` on `/students/{studentB_Uid}/private/info`.
5. **Blanket Roster/Transaction Scrape**: Unfiltered `list` query on `/transactions` without `studentUid == uid` or org viewer membership.
6. **Client-Side Timestamp Forgery**: Collector creates `/transactions/{txId}` with backdated `createdAt` not equal to `request.time`.
7. **Unauthorized Fee Creation**: Non-OSR user attempts `create` on `/feeAssessments/{feeId}` to inject an unapproved fee.
8. **Online Payment Method Bypass**: Collector attempts to create a transaction with `paymentMethod: "GCASH"` instead of `"PHYSICAL_CASH"`.
9. **Negative/Zero Cash Amount Manipulation**: Collector sends `amountCentavos: -5000` on `/transactions/{txId}`.
10. **Collector Reversing Confirmed Payment**: Organization officer attempts to update a `PAID` transaction to `REVERSED` or delete `/transactions/{txId}`.
11. **Suspended Org Collection**: Officer of an organization with `status: "suspended"` attempts to create a transaction or record cash.
12. **Path Variable Poisoning**: Attacker sends a 2KB document ID on `/organizations/{2048-char-id}` or invalid characters (`../admin`).
