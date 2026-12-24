# Security Specification — Firestore Rules (AbsensiQR MA BAITULHIK)

## Data Invariants
1. No WhatsApp gateway tokens, password hashes, session tokens, or parent phone numbers are ever stored in Firestore.
2. Only verified Google users (`request.auth.token.email_verified == true`) can create or modify documents.
3. Self-registered `/userProfiles/{userId}` documents must have `role == 'member'` and `uid == request.auth.uid`; users cannot escalate their own role to `admin`, `petugas`, or `wali_kelas`.
4. Only verified admins (`isAdmin()`, checking `/admins/{uid}` or verified runtime admin email `hasimfajari@gmail.com`) can modify `/schoolSettings/{settingId}`, manage `/admins`, or overwrite/delete `/attendanceSnapshots/{recordId}`.
5. Every `createdAt` / `updatedAt` timestamp must strictly equal `request.time`.
6. Every document ID path variable must pass `isValidId()` (`^[a-zA-Z0-9_\-]+$`, length <= 128).
7. Every `allow list` rule enforces ownership or admin scope directly on `resource.data`.

## Dirty Dozen Adversarial Payloads (all MUST return PERMISSION_DENIED)
1. Unauthenticated write to `/schoolSettings/main`.
2. Non-admin verified user writing `waToken: "leaked"` ghost field to `/schoolSettings/main`.
3. Spoofed admin email with `email_verified: false` attempting `/schoolSettings/main` write.
4. User creating `/userProfiles/{otherUid}` with mismatched `uid`.
5. User self-assigning `role: "admin"` during `/userProfiles/{selfUid}` creation.
6. User updating their own `/userProfiles/{selfUid}` to change `role` from `member` to `admin`.
7. Client attempting to write directly to `/admins/{selfUid}`.
8. Creating `/attendanceSnapshots/{id}` with a 2KB poisoned document ID.
9. Creating `/attendanceSnapshots/{id}` with client-forged `createdAt` timestamp instead of `request.time`.
10. Non-owner reading another user's `/userProfiles/{otherUid}` (PII isolation).
11. Non-admin listing `/attendanceSnapshots` without `where('recordedByUid', '==', uid)`.
12. Mutating an immutable `/auditLogs/{logId}` entry as non-admin.
