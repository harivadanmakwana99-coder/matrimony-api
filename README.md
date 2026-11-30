# matrimony-api

REST API for the Gujarati matrimonial platform (placeholder brand **Sagpan / સગપણ**).
Node.js · Express 5 · TypeScript · Firestore (via repositories) · Firebase Storage · JWT.

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): architecture, data model (Firestore now, Postgres target), biodata-access workflow, security
- [docs/API.md](docs/API.md): every endpoint with request/response types (all phases)
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production setup, Firebase configuration, security checklist, scaling notes

| Phase | Status |
|---|---|
| 1 Foundation: auth, email + mobile OTP verification, sessions | ✅ |
| 2 Profiles: 5-step wizard, completion, photos (re-encoded), biodata PDF | ✅ |
| 3 Discovery: search/filters/sort/pagination, suggestions, limited public profile | ✅ |
| 4 Biodata access: request/approve/reject/cancel/revoke, protected view, signed URLs, notifications | ✅ |
| 5 Admin API: staff auth, stats, users, moderation, reports, settings, CMS, translations, audit | ✅ |
| 6 Tests (37 integration tests), Dockerfile, deployment guide | ✅ |

## Quick start

```bash
nvm use            # Node 22
npm install
cp .env.example .env   # then fill in the Firebase + JWT values (see below)
npm run dev            # http://localhost:4000  (health: /health)
npm test               # integration tests (in-memory repositories, no Firebase needed)
```

| Script | Purpose |
|---|---|
| `npm run dev` | watch mode (tsx) |
| `npm run build` / `npm start` | bundle to `dist/` and run |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | vitest + supertest (whole app on in-memory repositories) |
| `npm run admin:grant -- <email> <ROLE>` | grant MODERATOR / ADMIN / SUPER_ADMIN (or `USER` to remove) |

## Demo mode (no Firebase needed)

Try the whole platform locally with dummy 500 પાટણવાડા રોહિત સમાજ data:

```bash
npm run dev:demo                         # this repo  → API on :4000, seeded
cd ../matrimony-web   && npm run dev     # member app → http://localhost:5173
cd ../matrimony-admin && npm run dev     # admin app  → http://localhost:5174
```

| Account | Email | Password |
|---|---|---|
| Member (male, every request state) | `demo@sagpan.local` | `Demo@1234` |
| Member (female, owner's view) | `komal@sagpan.local` | `Demo@1234` |
| Admin (SUPER_ADMIN) | `admin@sagpan.local` | `Admin@1234` |
| Any other seeded member | `<firstname>@sagpan.local` (e.g. `nisha@`) | `Demo@1234` |
| 100 generated members (50 women, 50 men, surname Makwana) | `<firstname><nn>@sagpan.local` (e.g. `bhumi01@`, `ajay01@`) | `Demo@1234` |

Demo mode runs the real routes, services and rules on in-memory repositories. Photos are illustrations, and the biodata PDFs are generated. Files are served through HMAC-signed, expiring URLs, the same way Firebase signed URLs work. Data resets on restart. New sign-ups can't verify a mobile number without Firebase, so use the seeded accounts. Code: `src/demo/`. It refuses to start with `NODE_ENV=production`.

## Firebase setup (one-time)

1. Create a Firebase project. Enable **Firestore** (Native mode), **Storage**, and **Authentication → Phone** sign-in.
2. **Project settings → Service accounts → Generate new private key.** Put `client_email` / `private_key` into `.env` (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`), or point `GOOGLE_APPLICATION_CREDENTIALS` at the JSON. **Never commit it.**
3. Deploy the deny-all rules and the TTL config:
   ```bash
   npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage --project <id>
   ```
4. For signed URLs, the service account needs the **Service Account Token Creator** role (it is included by default for the Admin SDK key).

**Local emulators instead** (optional; requires Java): `npx firebase-tools emulators:start`, then set the `*_EMULATOR_HOST` vars from `.env.example`.

## Architecture in one paragraph

`routes → controllers (HTTP only) → services (business rules) → repository interfaces`. Firestore implementations live in `src/infrastructure/firestore/`. `firebase-admin` is imported **only** under `src/infrastructure/`. Moving to PostgreSQL means adding `createPostgresInfrastructure()` with the same `Infrastructure` shape (see `src/container.ts`). Services, routes and tests stay unchanged; the test suite already runs the whole app on in-memory repositories.

## Shared contracts

`src/shared/` (zod schemas, enums, error codes, DTO types) is the **source of truth**. Copies are kept in `matrimony-web/src/shared` and `matrimony-admin/src/shared`. After changing it:

```bash
cp -R src/shared/. ../matrimony-web/src/shared/
```

## Module map

| Module | Responsibility |
|---|---|
| `modules/auth` | register/login/refresh/verify/reset, member and admin sessions |
| `modules/profiles` | wizard steps, completion, public projection, photos, biodata upload, `CardBuilder` |
| `modules/discovery` | search, suggestions, recent, public profile |
| `modules/access` | request workflow (`access.rules.ts` = single source of truth for business rules), protected biodata (`biodata.service.ts`) |
| `modules/notifications` | in-app plus optional email notifications |
| `modules/account` | privacy, language, deactivate/reactivate, delete (PII purge) |
| `modules/admin` | admin API and services |
| `modules/settings` | admin-configurable rules, CMS pages, translation overrides |

## Auth model

- **Access token:** 15-minute HS256 JWT, kept in browser memory, sent as `Authorization: Bearer`.
- **Refresh token:** opaque random value, stored SHA-256-hashed, sent as an `httpOnly; SameSite=Strict; Path=/api/v1/auth` cookie. It rotates on every refresh, and **reuse detection** revokes the whole session family.
- Cookie endpoints require `X-Requested-With: XMLHttpRequest` (CSRF defence in depth).
- `authenticate` reloads the user on every request, so suspensions apply immediately.
- **Email verification / password reset:** single-use hashed tokens with expiry. Forgot-password never reveals whether an email exists.
- **Mobile OTP:** the web app runs Firebase Phone Auth and sends the ID token. The API verifies it (`checkRevoked`, `sign_in_provider=phone`, fresh `auth_time`) and requires `phone_number` to equal the registered number. Mobile uniqueness is reserved only on verification, which prevents number squatting.
