# PARIKSHARTHI Firestore Security Specification

## 1. Data Invariants
1. **Owner & Role Integrity**: A user document under `/users/{userId}` can only be created or modified by `userId` (or an Administrator), and users cannot assign themselves `'admin'` privileges.
2. **PII Isolation**: Email addresses and personal preferences under `/users/{userId}/private/{docId}` are strictly readable and writable only by the owner (`userId`) or a verified Administrator.
3. **Exam & Question Ownership**: Examinations and questions require `ownerId == request.auth.uid` on creation, and `ownerId` is immutable after creation.
4. **Immutable Submissions**: Student exam submissions under `/submissions/{submissionId}` require `studentUid == request.auth.uid` and an existing `examId` under `/examinations/{examId}`, and enter terminal state `'submitted'` immediately on creation (no student post-submit tampering).
5. **Temporal Integrity & Bounded Payloads**: `createdAt`, `updatedAt`, and `submittedAt` must equal `request.time`; all string/array fields have explicit bounds; all document IDs match `^[a-zA-Z0-9_\-]+$` up to 128 characters.

## 2. The Dirty Dozen Adversarial Payloads
1. **Self-Assigned Admin Escalation**: Creating `/users/student1` with `role: "admin"`. -> `PERMISSION_DENIED`.
2. **Ghost / Shadow Field Injection**: Updating `/users/student1` with an extra `isVerified: true` field. -> `PERMISSION_DENIED`.
3. **Cross-User PII Snooping**: Student `student2` reading `/users/student1/private/info`. -> `PERMISSION_DENIED`.
4. **Identity Spoofing on Exam Create**: Creating `/examinations/exam1` with `ownerId: "teacher2"` while signed in as `teacher1`. -> `PERMISSION_DENIED`.
5. **Post-Submission Score Tampering**: Student `student1` updating `/submissions/sub1` to change `score` after `status: "submitted"`. -> `PERMISSION_DENIED`.
6. **Orphaned Exam Submission**: Creating `/submissions/sub_orphan` referencing a non-existent `examId`. -> `PERMISSION_DENIED`.
7. **Unverified Admin Email Spoof**: Accessing admin resources with admin email when `email_verified == false`. -> `PERMISSION_DENIED`.
8. **ID Poisoning Attack**: Writing to `/examinations/` with a 1KB document ID containing spaces or special characters. -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/examinations/exam1` with a backdated `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`.
10. **Immutable Owner Overwrite**: Updating `/questions/q1` to change `ownerId` to another UID. -> `PERMISSION_DENIED`.
11. **Unbounded Array Exhaustion**: Creating `/questions/q1` with 20 options instead of `<= 8`. -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Listing `/submissions` without filtering to `studentUid == request.auth.uid`. -> `PERMISSION_DENIED`.
