# Security Specification — CourtLens Firestore Rules

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every entity (`players`, `teams`, `customStats`, `games`, `games/{gameId}/events`) belongs to a single verified `ownerId` (`request.auth.uid`). Unauthenticated or unverified-email requests are unconditionally denied.
2. **PII Isolation**: `/users/{userId}` stores email and displayName and is strictly readable/writable only when `request.auth.uid == userId` (never listable).
3. **Parent Integrity (Master Gate)**: Events in `/games/{gameId}/events/{eventId}` can only be read, created, updated, or deleted if the parent `/games/{gameId}` document exists and has `ownerId == request.auth.uid`, AND `incoming().gameId == gameId`.
4. **Immutable Ownership & Temporal Integrity**: `ownerId`, `gameId`, and `createdAt` cannot be modified after creation. `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
5. **Bounded Sizes & Strict Keys**: Every document enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, string `.size()` bounds, numeric range bounds, and bounded list sizes (`<= 30` players, `<= 10` tags).
6. **Path ID Hardening**: Every single-document target checks `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Player Create**: `{ ownerId: "other_uid", name: "Fake", ... }` -> `PERMISSION_DENIED`.
2. **Unverified Email Bypass**: Valid `ownerId` with `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Ghost Field Shadow Write on Game Create**: Valid game payload + `{ isAdmin: true }` -> `PERMISSION_DENIED`.
4. **Ghost Field Shadow Update on Team**: Update `name` + `{ ghostField: "x" }` -> `PERMISSION_DENIED`.
5. **Orphaned Event Create**: Create `/games/nonexistent_game/events/e1` -> `PERMISSION_DENIED` (parent `exists()` / `get()` fails).
6. **Cross-Owner Event Injection**: User B creates event under User A's `/games/{gameId}/events/e2` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Create/update with `createdAt` or `updatedAt` set to client date instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: Update `ownerId` or `createdAt` on an existing player/game -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Write document with 200-char ID or invalid characters `../bad` -> `PERMISSION_DENIED`.
10. **Array Overflow / Denial of Wallet**: Team with 35 `playerIds` or Event with 15 `tags` -> `PERMISSION_DENIED`.
11. **Value Type Poisoning**: Update `GameEvent.timestampSec` to `"not_a_number"` or `-50` -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Query `collection(db, 'games')` without filtering by `ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
