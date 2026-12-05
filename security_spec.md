# GUTO Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Hard Privacy Wall (Dupla vs Studio)**: Every `/duplas/{duoId}` document and its subcollections (`episodes`, `learnings`, `relations`) belong exclusively to `ownerUid == request.auth.uid` (verified email required). Coaches and Empresas MUST NEVER read or write private Duo chat, cognitive episodes, or personal learnings.
2. **Master Gate on Subcollections**: Access to `/duplas/{duoId}/episodes/{episodeId}`, `/learnings/{learningId}`, and `/relations/{relationId}` MUST verify the parent `/duplas/{duoId}` via `get()` and match `ownerUid == request.auth.uid`.
3. **Immutable Identity & Timestamps**: `ownerUid`, `duoId`, `createdAt`, and `orgId` cannot be changed after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **Strict Key & Size Boundaries**: Every write validates required + allowed keys (`hasAll` + `hasOnly`), update actions constrain `affectedKeys().hasOnly(...)`, every string enforces `.size()` limits matching `firebase-blueprint.json`, and every bounded array validates `.size()` + first-element type.
5. **No Self-Escalation**: Normal users cannot write `/admins/{uid}` or spoof `email_verified: false` to bypass admin checks.
6. **Zero Blanket List Queries**: Every `allow list` rule evaluates `resource.data` against `request.auth.uid` (or `isAdmin()`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Cross-User Duo Read**: User B (`uid-b`) reads `/duplas/uid-a` -> `PERMISSION_DENIED`.
2. **Coach Privacy Wall Breach**: Coach (`uid-coach`) reads `/duplas/uid-student/episodes/ep-1` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creates `/duplas/uid-a` with `ownerUid: "uid-b"` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field Update**: User A updates `/duplas/uid-a` adding `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: Auth token has `email_verified: false` attempting create on `/duplas/uid-a` -> `PERMISSION_DENIED`.
6. **Admin Email Spoofing**: Auth token has `email: "williangustavosantos@gmail.com"` with `email_verified: false` reading `/admins/any` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/duplas/uid-a/episodes/../../../evil-200-char-id...` -> `PERMISSION_DENIED` (`isValidId` rejects).
8. **Value Poisoning (Oversized String)**: Creating episode with `rawExcerpt` of 2,000 chars (`> 480`) -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/duplas/uid-a` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
10. **Immutable Owner Mutation**: Updating `/duplas/uid-a` changing `ownerUid` or `createdAt` -> `PERMISSION_DENIED`.
11. **Terminal State Violation**: Updating a `retracted` cognitive learning back to `consolidated` -> `PERMISSION_DENIED`.
12. **Orphaned Coach Creation**: Creating `/coaches/c-1` pointing to a non-existent `orgId` -> `PERMISSION_DENIED` (`exists()` fails).
