# API reference (`/api/v1`)

All request/response types live in `src/shared` (copied to web/admin as `@/shared`).

**Envelope**
- Success: `{ "data": T }`. Paginated lists: `{ "data": T[], "meta": { "page", "pageSize", "total" } }`
- Error: `{ "error": { "code": ErrorCode, "message": string, "details"?: [{ "path", "message" }] } }`. `details[].message` values are i18n keys (`validation.*`).
- Pagination query: `page` (1-based, default 1), `pageSize` (default 12, max 50).

**Auth**
- Member endpoints: `Authorization: Bearer <accessToken>` (audience `member`).
- Admin endpoints: `Authorization: Bearer <adminAccessToken>` (audience `admin`, separate login).
- Cookie endpoints (`/auth/refresh`, `/auth/logout`, `/admin/auth/refresh`, `/admin/auth/logout`) need `X-Requested-With: XMLHttpRequest` and `credentials: 'include'`.
- 🔒V = also requires verified email + mobile and an ACTIVE account (otherwise 403 `EMAIL_NOT_VERIFIED` / `MOBILE_NOT_VERIFIED` / `ACCOUNT_DEACTIVATED`).

## Auth (member)
| Method | Path | Auth | Body / Query | Response `data` |
|---|---|---|---|---|
| POST | /auth/register | – | `registerSchema` | `AuthResponseDto` (+cookie) |
| POST | /auth/login | – | `loginSchema` | `AuthResponseDto` |
| POST | /auth/refresh | cookie | – | `AuthResponseDto` |
| POST | /auth/logout | cookie | – | 204 |
| POST | /auth/logout-all | Bearer | – | 204 |
| POST | /auth/verify-email | – | `{token}` | `{verified:true}` |
| POST | /auth/resend-verification-email | Bearer | – | `{sent:true}` |
| POST | /auth/verify-mobile | Bearer | `{firebaseIdToken}` | `{user: CurrentUserDto}` |
| POST | /auth/forgot-password | – | `{email}` | `{sent:true}` |
| POST | /auth/reset-password | – | `resetPasswordSchema` | `{reset:true}` |
| POST | /auth/change-password | Bearer | `changePasswordSchema` | `AuthResponseDto` |
| GET | /users/me | Bearer | – | `{user: CurrentUserDto}` |

## Account & privacy
| Method | Path | Auth | Body | Response |
|---|---|---|---|---|
| PATCH | /account | Bearer | `updateAccountSchema` (`preferredLanguage`) | `{user: CurrentUserDto}` |
| GET | /privacy | Bearer | – | `PrivacySettingsDto` |
| PUT | /privacy | Bearer | `privacySettingsSchema` | `PrivacySettingsDto` |
| POST | /account/deactivate | Bearer | `confirmPasswordSchema` | `{user}` — hidden from search, biodata access paused |
| POST | /account/reactivate | Bearer | – | `{user}` |
| DELETE | /account | Bearer | `confirmPasswordSchema` | 204 — PII and files purged, sessions revoked |

## Profile (own) — Phase 2
| Method | Path | Body | Response |
|---|---|---|---|
| GET | /profile/me | – | `MyProfileDto` |
| PUT | /profile/me/basic | `basicInfoSchema` | `MyProfileDto` |
| PUT | /profile/me/career | `careerSchema` | `MyProfileDto` |
| PUT | /profile/me/personal | `personalSchema` | `MyProfileDto` |
| PUT | /profile/me/preferences | `preferencesSchema` | `MyProfileDto` |
| POST | /profile/me/photos | multipart, field `file` (jpeg/png/webp ≤5 MB, max 6 photos) | `MyProfileDto` |
| PATCH | /profile/me/photos/:id | `updatePhotoSchema` (`{isPrimary:true}` or `{sortOrder}`) | `MyProfileDto` |
| DELETE | /profile/me/photos/:id | – | `MyProfileDto` |
| PUT | /profile/me/biodata | multipart, field `file` (PDF ≤10 MB), replaces existing | `MyProfileDto` |
| DELETE | /profile/me/biodata | – | `MyProfileDto` |
| GET | /profile/me/biodata/url?disposition=inline\|attachment | – | `SignedUrlDto` (owner preview) |

The `basic` step must be saved before the other steps (`BASIC_INFO_REQUIRED`). Uploaded photos are re-encoded server-side (EXIF and GPS stripped). The first photo becomes primary.

## Discovery — Phase 3 (🔒V)
| Method | Path | Query | Response |
|---|---|---|---|
| GET | /profiles | `searchProfilesSchema` | `ProfileCardDto[]` + meta |
| GET | /profiles/suggested | `limit` (≤20, default 8). Matches the viewer's partner preferences | `ProfileCardDto[]` |
| GET | /profiles/recent | `limit` (≤20, default 8) | `ProfileCardDto[]` |
| GET | /profiles/:userId | – | `PublicProfileDto` (404 `PROFILE_NOT_FOUND` if hidden/unavailable) |

Members only ever see profiles of the opposite gender. The viewer must have saved the basic step (`BASIC_INFO_REQUIRED`).

## Biodata access — Phase 4 (🔒V)
| Method | Path | Body / Query | Response |
|---|---|---|---|
| POST | /access-requests | `createAccessRequestSchema` | `AccessRequestDto` (201) |
| GET | /access-requests/sent | `listAccessRequestsSchema` | `AccessRequestDto[]` + meta |
| GET | /access-requests/received | `listAccessRequestsSchema` | `AccessRequestDto[]` + meta |
| POST | /access-requests/:id/cancel | – | `AccessRequestDto` (requester; PENDING→CANCELLED) |
| POST | /access-requests/:id/approve | – | `AccessRequestDto` (owner; PENDING→APPROVED, grant created) |
| POST | /access-requests/:id/reject | – | `AccessRequestDto` (owner; PENDING→REJECTED) |
| POST | /access-requests/:id/revoke | – | `AccessRequestDto` (owner; APPROVED→REVOKED, grant revoked) |
| GET | /biodata/:ownerId | – | `BiodataViewDto` (403 `ACCESS_DENIED` without an active grant) |
| GET | /biodata/:ownerId/document-url | `disposition=inline\|attachment` | `SignedUrlDto` (5-minute URL, audited) |

Request errors: `CANNOT_REQUEST_SELF`, `TARGET_UNAVAILABLE`, `REQUESTS_DISABLED`, `NO_BIODATA`, `REQUEST_ALREADY_PENDING`, `ACCESS_ALREADY_GRANTED`, `REQUEST_COOLDOWN`, `REQUEST_LIMIT_REACHED`, `DAILY_LIMIT_REACHED`, `REQUEST_NOT_FOUND`, `INVALID_REQUEST_STATE`.

## Notifications, dashboard, reports, content
| Method | Path | Auth | Body / Query | Response |
|---|---|---|---|---|
| GET | /notifications | Bearer | `listNotificationsSchema` | `NotificationDto[]` + meta |
| GET | /notifications/unread-count | Bearer | – | `{count}` |
| POST | /notifications/:id/read | Bearer | – | 204 |
| POST | /notifications/read-all | Bearer | – | 204 |
| GET | /dashboard | Bearer | – | `DashboardSummaryDto` (suggested/recent are empty until the basic step is saved and the account is verified) |
| POST | /reports | 🔒V | `createReportSchema` | `{id}` (201). `ALREADY_REPORTED` if an open report exists |
| GET | /content/:slug | – | – | `ContentPageDto` (public) |
| GET | /i18n/:locale | – | – | `TranslationOverridesDto` (public; merge over bundled translations) |

## Admin — Phase 5
Roles: **M** = MODERATOR+, **A** = ADMIN+, **S** = SUPER_ADMIN.

| Method | Path | Role | Body / Query | Response |
|---|---|---|---|---|
| POST | /admin/auth/login | – | `loginSchema` | `AuthResponseDto` (cookie `mrg_art`, path `/api/v1/admin/auth`). 403 `NOT_STAFF` for non-staff |
| POST | /admin/auth/refresh | cookie | – | `AuthResponseDto` |
| POST | /admin/auth/logout | cookie | – | 204 |
| GET | /admin/auth/me | M | – | `{user: CurrentUserDto}` |
| GET | /admin/stats | M | – | `AdminStatsDto` |
| GET | /admin/users | M | `adminListUsersSchema` | `AdminUserListItemDto[]` + meta |
| GET | /admin/users/:id | M | – | `AdminUserDetailDto` |
| PATCH | /admin/users/:id/status | A | `adminSetStatusSchema` | `AdminUserListItemDto` |
| POST | /admin/users/:id/verify | A | `adminVerifyProfileSchema` | `AdminUserListItemDto` |
| PUT | /admin/users/:id/roles | S | `adminSetRolesSchema` | `AdminUserListItemDto` |
| GET | /admin/moderation/photos | M | `adminListModerationSchema` | `AdminPhotoItemDto[]` + meta |
| PATCH | /admin/moderation/photos/:id | M | `adminModerateSchema` | `AdminPhotoItemDto` |
| GET | /admin/moderation/documents | M | `adminListModerationSchema` | `AdminDocumentItemDto[]` + meta |
| GET | /admin/moderation/documents/:id/url | M | – | `SignedUrlDto` (audited) |
| PATCH | /admin/moderation/documents/:id | M | `adminModerateSchema` | `AdminDocumentItemDto` |
| GET | /admin/reports | M | `adminListReportsSchema` | `AdminReportDto[]` + meta |
| PATCH | /admin/reports/:id | M | `adminResolveReportSchema` | `AdminReportDto` |
| GET | /admin/settings/access-requests | A | – | `AccessRequestSettings` |
| PUT | /admin/settings/access-requests | A | `accessRequestSettingsSchema` | `AccessRequestSettings` |
| GET | /admin/content/:slug | A | – | `ContentPageDto` |
| PUT | /admin/content/:slug | A | `contentPageSchema` | `ContentPageDto` |
| GET | /admin/translations/:locale | A | – | `TranslationOverridesDto` |
| PUT | /admin/translations/:locale | A | `translationOverridesSchema` | `TranslationOverridesDto` (replaces all overrides) |
| GET | /admin/audit-logs | A | `adminAuditQuerySchema` | `AuditLogDto[]` + meta |

The first admin is created with the CLI: `npm run admin:grant -- someone@example.com SUPER_ADMIN`.
