# Sagpan (સગપણ) — System Architecture

> "Sagpan" is a placeholder brand name. It is defined once (`APP_NAME` / `VITE_APP_NAME`) and can be renamed at any time.

## 1. Requirements summary

| Area | Key requirement | Where handled |
|---|---|---|
| Languages | Gujarati (default) + English | `i18next` on web/admin; `preferredLanguage` on the user for emails |
| Auth | Email+password, email verification, mobile OTP, JWT access + refresh, forgot/reset | `api/modules/auth`, Firebase Phone Auth for OTP |
| Profiles | 5-step wizard, completion tracking | `api/modules/profiles` (Phase 2) |
| Discovery | Card listing, filters, pagination, **limited public fields only** | `api/modules/search` (Phase 3) |
| **Biodata access** | Request → approve/reject → per-user grant → revocable; backend-verified signed URLs | `api/modules/access-requests`, `api/modules/biodata` (Phase 4) |
| Notifications | In-app, read/unread, optional email | `api/modules/notifications` |
| Privacy | Visibility, photo visibility, contact consent, deactivate/delete | `api/modules/privacy` |
| Admin | Separate app, RBAC, moderation, stats, translations, settings | `matrimony-admin` + `api/modules/admin` (Phase 5) |

## 2. System architecture

```mermaid
flowchart LR
  subgraph Clients
    W[matrimony-web<br/>React + Vite<br/>Member app]
    A[matrimony-admin<br/>React + Vite<br/>Admin app]
  end

  subgraph Backend["matrimony-api — Node.js + Express (TypeScript)"]
    MW[Middleware<br/>helmet · cors · rate-limit · auth · RBAC · zod validation]
    MOD[Modules<br/>routes → controllers → services]
    REPO[Repository interfaces]
    FSI[Firestore repositories<br/>(today)]
    PGI[Postgres/Prisma repositories<br/>(later, drop-in)]
    INF[Infrastructure<br/>Mailer · Storage · PhoneVerifier · Logger]
  end

  subgraph Firebase["Firebase (Admin SDK only)"]
    FS[(Cloud Firestore<br/>rules: deny all clients)]
    ST[(Firebase Storage<br/>private objects)]
    FA[Firebase Auth<br/>phone OTP only]
  end

  SMTP[SMTP provider]

  W -- HTTPS JSON /api/v1 --> MW
  A -- HTTPS JSON /api/v1/admin --> MW
  W -. Phone OTP (reCAPTCHA) .-> FA
  MW --> MOD --> REPO
  REPO --> FSI --> FS
  REPO -.-> PGI
  MOD --> INF
  INF --> ST
  INF --> FA
  INF --> SMTP
```

**Principles**

1. **The backend is the only trust boundary.** Clients never talk to Firestore or Storage directly (security rules deny everything). Firebase Auth is used *only* to prove possession of a phone number; our own JWTs are the session.
2. **Layering:** `routes → controllers (HTTP only) → services (business rules) → repositories (persistence)`. Services depend on repository **interfaces**, so switching Firestore → PostgreSQL means writing new repository classes and changing the composition root (`container.ts`), nothing else.
3. **Shared contracts:** `matrimony-api/src/shared` holds zod schemas, enums, error codes and API types. It is copied into web and admin, so validation is identical on every side.
4. **Store codes, translate on display:** reference data (education, religion, profession…) is stored as stable codes (`BE_BTECH`, `HINDU`) and translated by i18n. Data stays language-neutral.

## 3. Data model

### 3.1 Firestore (current implementation)

Firestore has no foreign keys or unique constraints, so we:
- enforce **uniqueness** with deterministic "lock" documents created inside transactions, and
- split **public** and **private** profile data into separate documents, so a listing query *physically cannot* return private fields.

| Collection / doc id | Purpose | Key fields |
|---|---|---|
| `users/{userId}` | Account | `email`, `mobile` (E.164), `passwordHash`, `fullName`, `roles[]`, `status`, `emailVerifiedAt`, `mobileVerifiedAt`, `preferredLanguage`, `lastLoginAt`, timestamps |
| `uniqueKeys/{kind}:{sha256(value)}` | Unique constraint emulation | `userId` — kinds: `email`, `mobile` (mobile reserved on **verification**, not registration, to prevent number squatting) |
| `refreshTokens/{sha256(token)}` | Rotating refresh tokens | `userId`, `familyId`, `expiresAt`, `revokedAt`, `replacedBy`, `userAgent`, `ip` |
| `verificationTokens/{sha256(token)}` | Email verify / password reset | `userId`, `type`, `expiresAt`, `usedAt` |
| `profiles/{userId}` | **Public card** (searchable) | `displayName`, `gender`, `dateOfBirth`, `heightCm`, `maritalStatus`, `city`, `state`, `country`, `religion`, `community`, `motherTongue`, `highestEducation`, `profession`, `shortIntro`, `primaryPhotoPath`, `isSearchable`, `completionPercent` |
| `profileDetails/{userId}` | **Private** full profile | education, career, family, about, partner preferences & goals |
| `privacySettings/{userId}` | Privacy | `profileVisibility`, `photoVisibility`, `mobileVisibility`, `emailVisibility`, `allowAccessRequests` |
| `photos/{photoId}` | Photo metadata | `userId`, `storagePath`, `isPrimary`, `sortOrder`, `moderationStatus` |
| `documents/{docId}` | Biodata metadata | `userId`, `storagePath`, `contentType`, `sizeBytes`, `sha256`, `isActive`, `moderationStatus` |
| `accessRequests/{requestId}` | Request history | `requesterId`, `ownerId`, `status`, `message`, `createdAt`, `respondedAt`, `cancelledAt`, `revokedAt`, `actedBy` |
| `pendingRequestLocks/{requesterId}_{ownerId}` | Blocks duplicate PENDING requests | `requestId` |
| `accessPermissions/{ownerId}_{granteeId}` | **Active grant** (deterministic id ⇒ at most one) | `requestId`, `grantedAt`, `grantedBy`, `revokedAt`, `revokedBy` |
| `users/{userId}/notifications/{id}` | In-app notifications | `type`, `actorId`, `entityType`, `entityId`, `data`, `readAt`, `createdAt` |
| `reports/{id}` | Reported profiles | `reporterId`, `reportedUserId`, `reason`, `status`, `reviewedBy` |
| `auditLogs/{id}` | Append-only audit | `actorId`, `action`, `entityType`, `entityId`, `targetUserId`, `metadata`, `ip`, `createdAt` |
| `appSettings/{key}` | Admin-configurable settings | e.g. `accessRequests` → `{ cooldownDaysAfterRejection: 30, maxAttemptsPerTarget: 3, dailySendLimit: 20 }` |

### 3.2 PostgreSQL target schema (for the later migration)

The Firestore model above maps 1:1 onto this normalized schema. Uniqueness that Firestore emulates with lock documents becomes **partial unique indexes**.

```mermaid
erDiagram
  users ||--o{ user_roles : has
  users ||--|| user_profiles : has
  users ||--o| user_education : has
  users ||--o| user_career : has
  users ||--o| user_family_details : has
  users ||--o| partner_preferences : has
  users ||--o{ user_photos : uploads
  users ||--o{ user_documents : uploads
  users ||--|| user_privacy_settings : has
  users ||--o{ biodata_access_requests : "sends (requester_id)"
  users ||--o{ biodata_access_requests : "receives (owner_id)"
  biodata_access_requests ||--o| biodata_access_permissions : "results in"
  users ||--o{ notifications : receives
  users ||--o{ reported_profiles : "reports / is reported"
  users ||--o{ audit_logs : "acts in"
  users ||--o{ refresh_tokens : has
  users ||--o{ verification_tokens : has

  users {
    uuid id PK
    citext email UK
    varchar mobile "UK where mobile_verified_at not null"
    text password_hash
    varchar full_name
    account_status status
    varchar preferred_language
    timestamptz email_verified_at
    timestamptz mobile_verified_at
    timestamptz last_login_at
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  user_roles {
    uuid user_id PK,FK
    role_name role PK
    uuid granted_by FK
    timestamptz created_at
  }
  user_profiles {
    uuid user_id PK,FK
    varchar display_name
    gender gender
    date date_of_birth
    smallint height_cm
    marital_status marital_status
    varchar city
    varchar state
    varchar country
    profile_created_by created_by
    varchar religion
    varchar community
    varchar mother_tongue
    text_arr languages_known
    text about_me
    boolean is_admin_verified
    smallint completion_percent
  }
  biodata_access_requests {
    uuid id PK
    uuid requester_id FK
    uuid owner_id FK
    access_status status
    text message
    uuid acted_by FK
    timestamptz responded_at
    timestamptz cancelled_at
    timestamptz revoked_at
    timestamptz created_at
  }
  biodata_access_permissions {
    uuid id PK
    uuid owner_id FK
    uuid grantee_id FK
    uuid request_id FK
    uuid granted_by FK
    timestamptz granted_at
    uuid revoked_by FK
    timestamptz revoked_at
  }
  user_documents {
    uuid id PK
    uuid user_id FK
    varchar storage_path "never a public URL"
    varchar content_type
    int size_bytes
    char sha256
    boolean is_active
    moderation_status moderation_status
  }
```

Key constraints and indexes (Postgres phase):

```sql
-- one pending request per (requester, owner)
CREATE UNIQUE INDEX ux_req_pending ON biodata_access_requests (requester_id, owner_id) WHERE status = 'PENDING';
-- one active grant per (owner, grantee)
CREATE UNIQUE INDEX ux_perm_active ON biodata_access_permissions (owner_id, grantee_id) WHERE revoked_at IS NULL;
-- one active biodata / one primary photo per user
CREATE UNIQUE INDEX ux_doc_active ON user_documents (user_id) WHERE is_active;
CREATE UNIQUE INDEX ux_photo_primary ON user_photos (user_id) WHERE is_primary;
ALTER TABLE biodata_access_requests ADD CONSTRAINT ck_not_self CHECK (requester_id <> owner_id);
-- search
CREATE INDEX ix_profiles_search ON user_profiles (gender, date_of_birth, height_cm);
CREATE INDEX ix_notifications_user ON notifications (user_id, read_at, created_at DESC);
```

Other tables: `user_education`, `user_career`, `user_family_details`, `partner_preferences`, `user_photos`, `user_privacy_settings`, `reported_profiles`, `audit_logs`, `refresh_tokens`, `verification_tokens`, `app_settings`, `translations`, `cms_pages`. They follow the same fields as the Firestore documents.

## 4. API endpoints (`/api/v1`)

Envelope: success → `{ "data": ... }` (lists add `"meta": { page, pageSize, total }`); error → `{ "error": { "code": "AUTH_INVALID_CREDENTIALS", "message": "...", "details"?: [...] } }`. Error `code`s are stable and translated by the frontend.

### Auth — Phase 1
| Method | Path | Auth | Body → Response |
|---|---|---|---|
| POST | `/auth/register` | – | `{fullName,email,mobile,password,confirmPassword,preferredLanguage}` → `{user, accessToken}` + refresh cookie |
| POST | `/auth/login` | – | `{email,password}` → `{user, accessToken}` + refresh cookie |
| POST | `/auth/refresh` | cookie | → `{user, accessToken}` (rotates refresh token) |
| POST | `/auth/logout` | cookie | revokes current refresh token |
| POST | `/auth/logout-all` | Bearer | revokes all sessions |
| POST | `/auth/verify-email` | – | `{token}` |
| POST | `/auth/resend-verification-email` | Bearer | – |
| POST | `/auth/verify-mobile` | Bearer | `{firebaseIdToken}` → `{user}` |
| POST | `/auth/forgot-password` | – | `{email}` → always 200 (no enumeration) |
| POST | `/auth/reset-password` | – | `{token,password,confirmPassword}` |
| POST | `/auth/change-password` | Bearer | `{currentPassword,password,confirmPassword}` |
| GET | `/users/me` | Bearer | → `{user}` (own account only) |

### Profiles — Phase 2
`GET/PUT /profile/me/basic`, `/profile/me/education-career`, `/profile/me/personal`, `/profile/me/preferences` · `GET /profile/me` (full own profile + completion) · `POST /profile/me/photos` (multipart) · `PATCH /profile/me/photos/:id` (primary/order) · `DELETE /profile/me/photos/:id` · `PUT /profile/me/biodata` (multipart PDF, replace) · `DELETE /profile/me/biodata` · `GET /profile/me/biodata/url` (own preview, signed URL)

### Discovery — Phase 3
`GET /profiles?ageMin&ageMax&heightMin&heightMax&state&city&education&profession&maritalStatus&motherTongue&religion&community&sort=newest|age&page&pageSize` → public cards only · `GET /profiles/:userId` → public profile + `accessStatus` for the viewer · `GET /profiles/suggested` · `GET /profiles/recent`

### Biodata access — Phase 4
| Method | Path | Who | Effect |
|---|---|---|---|
| POST | `/access-requests` | requester | `{ownerId, message?}` → PENDING |
| GET | `/access-requests/sent?status=` | requester | history |
| GET | `/access-requests/received?status=` | owner | history (requester's **public** card only) |
| POST | `/access-requests/:id/cancel` | requester | PENDING → CANCELLED |
| POST | `/access-requests/:id/approve` | owner | PENDING → APPROVED + grant |
| POST | `/access-requests/:id/reject` | owner | PENDING → REJECTED |
| POST | `/access-requests/:id/revoke` | owner | APPROVED → REVOKED + grant revoked |
| GET | `/biodata/:ownerId` | grantee | full private profile (permission checked) |
| GET | `/biodata/:ownerId/document-url?disposition=inline\|attachment` | grantee | 5-minute signed URL (permission checked, audited) |

### Notifications, privacy, reports
`GET /notifications?unreadOnly&page` · `GET /notifications/unread-count` · `POST /notifications/:id/read` · `POST /notifications/read-all` · `GET/PUT /privacy` · `POST /account/deactivate` · `POST /account/reactivate` · `DELETE /account` (password re-auth) · `POST /reports`

### Admin — Phase 5 (`/admin/*`, separate JWT audience, RBAC)
`GET /admin/stats` · `GET /admin/users` · `PATCH /admin/users/:id/status` · `POST /admin/users/:id/verify` · `GET /admin/reports` · `PATCH /admin/reports/:id` · `GET /admin/moderation/photos|documents` · `PATCH /admin/moderation/:kind/:id` · `GET /admin/access-requests/stats` · `GET/PUT /admin/settings/:key` · `GET/PUT /admin/translations/:locale/:ns` · `GET/PUT /admin/content/:slug`

## 5. Biodata access workflow (core feature)

### 5.1 State machine

```mermaid
stateDiagram-v2
  [*] --> PENDING: requester sends (rules pass)
  PENDING --> APPROVED: owner approves (grant created in same transaction)
  PENDING --> REJECTED: owner rejects
  PENDING --> CANCELLED: requester cancels
  APPROVED --> REVOKED: owner revokes (grant revoked in same transaction)
  REJECTED --> [*]
  CANCELLED --> [*]
  REVOKED --> [*]
```

Terminal states are never reopened. Asking again always creates a **new** request row, so the full history is preserved.

### 5.2 Sequence

```mermaid
sequenceDiagram
  participant A as User A (requester)
  participant API
  participant DB as Firestore
  participant B as User B (owner)
  participant ST as Storage

  A->>API: POST /access-requests {ownerId: B}
  API->>API: validate: not self, both ACTIVE+verified, B allows requests,<br/>B has biodata, no active grant, rules (cooldown/attempts/daily limit)
  API->>DB: TX: create pendingRequestLock(A_B) [fails if exists] + request PENDING
  API->>DB: notification → B ; audit
  API-->>A: 201 PENDING
  B->>API: GET /access-requests/received
  B->>API: POST /access-requests/:id/approve
  API->>DB: TX: re-read request (must be PENDING, owner == B)<br/>→ APPROVED, delete lock, upsert accessPermissions/B_A (grantedBy=B)
  API->>DB: notification → A ; audit ACCESS_GRANTED
  A->>API: GET /biodata/B/document-url
  API->>DB: read accessPermissions/B_A (active?) + B status + document
  API->>ST: getSignedUrl(path, expires=5min, disposition)
  API->>DB: audit BIODATA_VIEWED
  API-->>A: {url, expiresAt}
  B->>API: POST /access-requests/:id/revoke
  API->>DB: TX: request → REVOKED, permission.revokedAt/revokedBy
  Note over A,API: Next document-url call → 403. Already-issued URL expires within 5 min.
```

### 5.3 Business rules (configurable in `appSettings/accessRequests`)

- No self-requests. No requests to/from DEACTIVATED/SUSPENDED/DELETED accounts.
- At most **one PENDING** request per (A, B), guaranteed by the transactional lock document.
- No new request while an active grant exists.
- After **REJECTED**: a new request is allowed only after `cooldownDaysAfterRejection` (default 30).
- After **CANCELLED**: allowed immediately (anti-spam is covered by the daily limit).
- After **REVOKED**: allowed only after the cooldown (the owner deliberately removed access).
- `maxAttemptsPerTarget` (default 3) total requests per (A, B). `dailySendLimit` (default 20) per requester.
- Owner can toggle `allowAccessRequests = false` → new requests are refused; existing grants are unaffected.
- Deactivating or deleting the owner account blocks all biodata reads immediately, because the owner's status is checked at read time.
- Every transition records `actedBy` and a timestamp, and writes an audit log entry.

## 6. Repositories and folder structure

There are three **independent repositories**, each with its own git history, dependencies, CI and deployment:

| Repo | Purpose | Deploy target (suggested) |
|---|---|---|
| `matrimony-api` | Express REST API, Firebase Admin, docs, Firebase rules | Cloud Run / any Node host |
| `matrimony-web` | Member app (React + Vite) | Firebase Hosting / Vercel / Netlify |
| `matrimony-admin` | Admin app (React + Vite), Phase 5 | separate domain, e.g. `admin.example.com` |

**Shared contracts** (zod schemas, enums, error codes, API types) live in `matrimony-api/src/shared/` as the **source of truth**. They are copied into `matrimony-web/src/shared/` and `matrimony-admin/src/shared/`, and each copied file carries a header saying where it came from. If drift becomes a problem, publish it as a private npm package (`@org/matrimony-contracts`).

```
matrimony-api/
├── docs/                        # architecture, API docs
├── firebase/                    # firestore.rules, storage.rules (deny-all), indexes
├── src/
│   ├── config/                  # env validation (zod)
│   ├── lib/                     # errors, logger, jwt, password, crypto helpers
│   ├── middleware/              # authenticate, authorize, validate, rate limits, csrf, error handler
│   ├── infrastructure/
│   │   ├── firebase/            # admin SDK init (only place it is imported)
│   │   ├── firestore/           # repository implementations
│   │   ├── mail/                # Mailer interface, SMTP + console impls, gu/en templates
│   │   ├── storage/             # FileStorage interface, Firebase Storage impl (signed URLs)
│   │   └── phone/               # PhoneVerifier (Firebase ID token)
│   ├── modules/
│   │   ├── auth/                # routes, controller, service, token service
│   │   ├── users/               # repository interface, routes
│   │   └── audit/
│   ├── shared/                  # contracts (source of truth)
│   ├── container.ts             # composition root
│   ├── app.ts                   # express app factory
│   └── server.ts                # bootstrap
└── test/                        # vitest + in-memory repositories

matrimony-web/
└── src/
    ├── components/{ui,layout}/
    ├── features/{auth,profile,dashboard,...}/
    ├── i18n/locales/{gu,en}/
    ├── lib/                     # apiClient, firebase (phone auth only), queryClient
    ├── pages/
    ├── shared/                  # copied contracts
    └── router.tsx

matrimony-admin/                 # same layout as web (Phase 5)
```

## 7. Security risks and mitigations

| Risk | Mitigation |
|---|---|
| **Biodata URL leakage / IDOR** | Objects are private (Storage rules deny all). There are no stored download URLs, only `storagePath`. Every view/download calls `/biodata/:ownerId/document-url`, which re-checks the **active permission** for *this* viewer, the owner's account status and the document state, then issues a **5-minute V4 signed URL**. Each issue is audited. |
| Revoked user keeps an old URL | URLs expire in 5 minutes. Optionally, the object can be renamed on revoke for instant invalidation. |
| Private data in listings | Listings read only the `profiles` (public card) collection. Private data lives in a separate `profileDetails` collection. Responses go through explicit DTO mappers (allow-list, never spreading DB objects). |
| Contact info exposure | `mobileVisibility`/`emailVisibility` default to `HIDDEN`. Contact details are returned only to grantees *and* only if the owner opted in. |
| Client bypassing backend | Firestore/Storage security rules deny all client access. The Admin SDK credentials exist only on the server (env var / secret manager). |
| Credential stuffing / brute force | Argon2id hashing. Per-IP and per-email rate limits on login/register/forgot. Generic error messages. Dummy hash verification on unknown emails (timing). |
| Account enumeration | Forgot-password always returns 200. Registration conflicts return a generic `EMAIL_TAKEN` (an acceptable product trade-off). |
| Token theft | Short-lived access JWT (15 min) kept in memory only. Refresh token is an opaque random value, stored **hashed**, in an `httpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth`. It rotates on each use, and **reuse detection** revokes the whole token family. |
| CSRF | SameSite=Strict cookie, path-scoped, and a custom `X-Requested-With` header is required on cookie-authenticated endpoints. |
| Deactivated/suspended users with valid JWT | `authenticate` reloads the user on every request and rejects non-ACTIVE accounts immediately. |
| XSS | React escaping, no `dangerouslySetInnerHTML`, strict CSP via helmet, input trimmed/validated with zod, free text stored as plain text. |
| Injection | Firestore SDK (no query strings). The future Postgres layer uses Prisma's parameterized queries. |
| Malicious uploads | MIME allow-list, **magic-byte sniffing**, size limits (photos 5 MB, PDF 10 MB), randomized object names, images re-encoded (sharp), `Content-Disposition` set on signed URLs, admin moderation queue. |
| Phone number squatting | Mobile uniqueness is reserved only once a number is OTP-verified via Firebase. The backend checks that the token's `phone_number` matches the user's number. |
| Privilege escalation | Roles live server-side only and are checked by `requireRoles()`. Admin JWTs use a separate audience, and the admin app is separate. |
| Missing audit trail | `auditLogs` for login, password reset, grant/revoke, biodata view/download, admin actions. |
| Secrets | `.env` is git-ignored, env is validated at boot, and the logger redacts password/token/cookie/authorization. |
