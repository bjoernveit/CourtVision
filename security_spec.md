# Security Specification — CourtLens Firestore Rules

## 1. Data Invariants
1. **Multi-Role RBAC (`admin`, `coach`, `player`)**:
   - **Admin** (`theveiter@gmail.com` bootstrapped verified email or active `playerAccess` grant with `role == 'admin'`): Global workspace governance—can create/delete Teams, assign Coaches/Players/Admins across all teams, and manage all games/players/stats.
   - **Coach** (active `playerAccess` grant with `role == 'coach'` and assigned `teamIds`): Team administrator—can manage players, custom stats, shot classifications, team rosters for their assigned `teamIds`, games involving their assigned `teamIds`, and `player`-role grants (including `canTrackStats`) scoped to their assigned `teamIds`. Cannot create/delete Teams globally or assign `admin`/`coach` roles.
   - **Player** (active `playerAccess` grant with `role == 'player'`): Default **read-only** access to all workspace games, teams, players, and statistics. Can ONLY write game events / stat entries on open games if explicitly granted `canTrackStats == true` in their active `playerAccess` doc.
2. **PII Isolation & Identity Verification**: `/users/{userId}` stores personal email/displayName/settings and is strictly readable/writable only when `request.auth.uid == userId` (never listable). `/playerAccess/{accessId}` is readable only by workspace Admins, workspace Coaches, or the matching signed-in invitee (`request.auth.token.email.lower() == resource.data.email`). All external email domains strictly require `email_verified == true`; only password-authenticated synthetic Quiz-App accounts (`^[^@\s]+@hoopiq\.local$`, which cannot receive verification mail) are accepted without `email_verified == true` and still require an explicit active `playerAccess` grant.
3. **Parent Integrity & Terminal State Locking (Master Gate)**: Events, manual box entries, and official timeline stats under `/games/{gameId}` can only be created, updated, or deleted if the parent `/games/{gameId}` exists, belongs to the workspace, is NOT locked (`completed != true`), and the caller has Admin, Coach-of-team, or `player.canTrackStats == true` permission. Once `games/{gameId}.completed == true`, game metadata and subcollections cannot be modified or deleted until an Admin or team Coach explicitly unlocks the game (`completed: false` only).
4. **Self-Claim & Privilege Escalation Guard**: A user can only create or update `/playerLinks/{request.auth.uid}` if a matching `active` `/playerAccess/{accessId}` document exists whose `email` strictly matches `request.auth.token.email.lower()`, and whose `coachId`, `playerId`, `role`, `teamIds`, and `canTrackStats` match the authoritative grant. Rule-side helpers read directly from the authoritative `/playerAccess/{accessId}` document.
5. **Immutable Ownership & Temporal Integrity**: `ownerId`, `coachId`, `gameId`, and `createdAt` cannot be modified after creation. `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
6. **Bounded Sizes & Strict Keys**: Every document enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, string `.size()` bounds, numeric range bounds, and bounded list sizes (`<= 30` players, `<= 20` teamIds, `<= 10` tags).
7. **Path ID Hardening**: Every single-document target checks `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. Adversarial Payloads
1. **Identity Spoofing on Player Create**: `{ ownerId: "other_uid", name: "Fake", ... }` -> `PERMISSION_DENIED`.
2. **Unverified External Email Bypass**: Valid `ownerId` or admin email (`@gmail.com`) with `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Ghost Field Shadow Write on Game Create**: Valid game payload + `{ isAdmin: true }` -> `PERMISSION_DENIED`.
4. **Ghost Field Shadow Update on Team**: Update `name` + `{ ghostField: "x" }` -> `PERMISSION_DENIED`.
5. **Orphaned Event Create**: Create `/games/nonexistent_game/events/e1` -> `PERMISSION_DENIED`.
6. **Unauthorized Player Stat Write**: Player with `canTrackStats: false` creates `/games/{gameId}/events/e2` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Create/update with `createdAt` or `updatedAt` set to client date instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: Update `ownerId` or `createdAt` on an existing player/game -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Write document with 200-char ID or invalid characters `../bad` -> `PERMISSION_DENIED`.
10. **Array Overflow / Denial of Wallet**: Team with 35 `playerIds` or Event with 15 `tags` -> `PERMISSION_DENIED`.
11. **Value Type Poisoning**: Update `GameEvent.timestampSec` to `"not_a_number"` or `-50` -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Query `collection(db, 'games')` or `collection(db, 'playerAccess')` without filtering -> `PERMISSION_DENIED`.
13. **Terminal State Lock Bypass (Completed Game)**: Update `title` or create event under a game with `completed: true` -> `PERMISSION_DENIED`.
14. **Self-Claim Privilege Escalation**: Player creates `/playerLinks/player_uid` claiming `role: 'admin'` or `canTrackStats: true` when `playerAccess` has `role: 'player'` and `canTrackStats: false` -> `PERMISSION_DENIED`.
15. **Coach Privilege Escalation**: Coach creates a `/playerAccess` grant with `role: 'coach'` or `role: 'admin'`, or creates a new Team -> `PERMISSION_DENIED`.
16. **Cross-Team Coach Write**: Coach assigned to `team_1` attempts to create/edit a Game for `team_2` -> `PERMISSION_DENIED`.
