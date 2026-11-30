# Production deployment and security checklist

## Recommended topology

```
https://example.com          → matrimony-web   (static, Firebase Hosting / Vercel / Netlify)
https://example.com/api/*    → matrimony-api   (Cloud Run / any Node 22 host, behind the same site)
https://admin.example.com    → matrimony-admin (static, separate domain, optionally IP-restricted)
https://admin.example.com/api/* → matrimony-api (same service)
```

Serve the API **on the same site** as each frontend (a path rewrite or proxy). The refresh cookies are `SameSite=Strict`, so a cross-site API domain would break session restore. Firebase Hosting rewrites to Cloud Run work out of the box:

```json
// firebase.json (web hosting project)
{ "hosting": { "public": "dist", "rewrites": [
  { "source": "/api/**", "run": { "serviceId": "matrimony-api", "region": "asia-south1" } },
  { "source": "**", "destination": "/index.html" } ] } }
```

Use region `asia-south1` (Mumbai) for the API, Firestore and Storage, since most users are in Gujarat.

## API configuration (production)
| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (secure cookies, no console mailer) |
| `TRUST_PROXY` | `1` behind Cloud Run / a load balancer (correct client IPs for rate limits and audit) |
| `JWT_ACCESS_SECRET` | 48+ random bytes, from Secret Manager. Rotating it signs everyone out of their 15-minute access tokens only |
| `CORS_ORIGINS` | exact production origins of web + admin |
| `WEB_APP_URL` | `https://example.com` (used in email links) |
| Firebase credentials | On Cloud Run, prefer the **service's own service account** (ADC) over a key file. It needs *Cloud Datastore User*, *Storage Object Admin* (bucket-scoped), *Firebase Authentication Viewer*, and *Service Account Token Creator* on itself (for V4 signed URLs) |
| `MAIL_TRANSPORT` | `smtp` with a transactional provider (Amazon SES / Brevo / Postmark). Set up SPF, DKIM and DMARC for the sending domain |

Build and run: `docker build -t matrimony-api . && docker run -p 4000:4000 --env-file .env matrimony-api`

## One-time Firebase setup
1. Enable Firestore (Native), Storage, and Auth → **Phone** provider. Add the production domains to **Authorized domains** and turn on **App Check** for Auth (reCAPTCHA Enterprise) to curb SMS abuse.
2. Set **SMS region policy** to allow only the countries you serve (India plus diaspora countries). This prevents SMS pumping fraud.
3. Deploy the rules and indexes from this repo:
   `npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage --project <id>`
   The rules deny **all** client access, and the indexes include TTL policies for expired tokens.
4. Create the first admin: register in the member app, then `npm run admin:grant -- you@example.com SUPER_ADMIN`.

## Security checklist
- [x] Argon2id password hashing (OWASP parameters), timing-safe login for unknown emails
- [x] 15-minute in-memory access JWT plus rotating, hashed, httpOnly SameSite=Strict refresh cookie with reuse detection
- [x] Separate member and admin sessions (token audience, cookie name and path). Staff role re-checked on every admin request
- [x] Rate limits: global, login, register, sensitive actions, uploads, access requests, signed-URL issuance (use a shared store such as Redis when running more than one instance)
- [x] Strict CSP (`default-src 'none'`), HSTS, frame-deny, no `x-powered-by`, CORS allow-list
- [x] zod validation on every body and query. Unknown keys are stripped. JSON body limit 100 KB
- [x] Uploads: magic-byte sniffing, size limits, images re-encoded with sharp (EXIF/GPS stripped), random object names, private bucket
- [x] Biodata: permission re-checked on every view/download; 5-minute signed URLs; every access audited
- [x] Contact details are never exposed unless the owner opts in, and then only to approved members
- [x] Listings read only the public projection collection. Responses use explicit allow-list DTO mappers
- [x] IDOR-safe: "not found" and "not yours" return the same error
- [x] Account deletion purges PII and files and closes all grants. Audit log is kept (IDs only)
- [ ] Put the admin app behind an IP allow-list or Cloudflare Access / IAP (recommended)
- [ ] Turn on Cloud Armor / WAF in front of the API (recommended)
- [ ] **Follow-up:** upgrade `zod` 3 → 4 in all three repos. GHSA-mrhx-c7xc-m3w5 (memory exhaustion on oversized collections) is mitigated today by the 100 KB body limit and `.max()` on every array, but zod 4 is a breaking API change

## Scaling notes (Firestore)
- **Search** narrows by `gender + isSearchable` in Firestore and filters the rest in memory, scanning at most the newest 3,000 profiles per gender. That's fine for launch-scale data. Beyond that, move search to PostgreSQL (planned, via the repository layer) or add Algolia/Typesense.
- **Admin lists** use offset pagination with `count()` aggregations, which is fine for admin volumes.
- **Moving to PostgreSQL:** implement the interfaces in `src/modules/**/**.types.ts` and `*.repository.ts`, add `createPostgresInfrastructure()`, and switch it in `server.ts`. The schema is in `ARCHITECTURE.md`. The test suite (in-memory repositories) is the behavioural contract to keep green.
