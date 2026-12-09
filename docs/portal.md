# Resident services portal

This feature is a complete internship-scale vertical slice: a student files a complaint,
a warden assigns and resolves it, and the student confirms closure or reopens it.
An admin can oversee every wing and access the original reporting dashboard.

## Run the isolated demo

```sh
export HMC_DEMO_PASSWORD='Choose-a-local-demo-password'
docker compose up --build -d --wait
```

Open http://127.0.0.1:3000 and sign in using that password with one of:

| Username | Role | Scope |
| --- | --- | --- |
| resident-a | Student | Student 101's complaints |
| resident-b | Student | Student 102's complaints |
| resident-c | Student | Student 103's complaints |
| north-warden | Warden | North wing |
| south-warden | Warden | South wing |
| admin | Admin | Every wing and `/reports/` |

The account setup service runs once per startup and inserts only absent accounts.
It never resets passwords. Changing HMC_DEMO_PASSWORD does not change existing accounts.
These shared-password accounts are fictional demo identities, not a provisioning system.
Database initialization runs only on an empty volume. See the upgrade procedure below
if you already ran the earlier Compose demo. Normal `docker compose down` preserves data.

## Permissions and workflow

| Operation | Student | Warden | Admin |
| --- | --- | --- | --- |
| File a complaint | Own active resident identity | No | No |
| Read complaint/history | Own complaints | Assigned wing | All |
| Assign/reassign staff | No | Assigned wing | All |
| Resolve an in-progress complaint | No | Assigned wing | All |
| Close or reopen | Own resolved/closed complaint | No | All |
| Read operations reports | No | No | Yes |

Creation captures the student's current wing as the complaint's service area. A later
room transfer does not move the existing complaint to another warden. Legacy complaints
without a wing remain admin-only unless owned by the requesting student.

Transitions are Open → In Progress (assign), In Progress → Resolved, Resolved → Closed,
and Resolved/Closed → Open (reopen). Reassignment is allowed during In Progress.
Each action requires the revision last read. A row lock plus revision comparison rejects
the second of two stale editors with HTTP 409. Status, assignment and audit insertion commit
in one transaction. Audit failure rolls back the whole action. Each event has actor,
timestamp, prior/new status, note and revision. Existing imported history is not invented.
Runtime grants allow event inserts but deny updates/deletes. The database owner remains
trusted and can alter data; this is not a tamper-proof external audit ledger.

## Structure and API

`app/portal-server.js` owns HTTP composition. `portal/auth.js` manages sessions and login;
`portal/passwords.js` implements asynchronous scrypt; `portal/complaints.js` owns scoped
queries and transactions. `portal-public/` is a small dependency-free accessible UI using
DOM text nodes for user content. The original React reporting app is mounted at `/reports/`
behind admin authorization. `npm start` now starts the authenticated portal. Running the
legacy `node server.js` explicitly still starts the local reporting-only development tool.

| Endpoint | Purpose |
| --- | --- |
| POST /api/auth/login | Verify password and rotate browser session |
| GET /api/auth/me | Current identity and CSRF token |
| POST /api/auth/logout | Revoke server-side session |
| GET, POST /api/portal/complaints | Scoped pages; create own complaint |
| GET /api/portal/complaints/:id | Scoped detail and ordered history |
| POST /api/portal/complaints/:id/actions | Apply action with version and note |
| GET /api/portal/staff | Staff choices for wardens/admin |

POST requests require an exact Origin matching APP_ORIGIN and a JSON body. Authenticated
mutations also require the X-CSRF-Token returned by `/api/auth/me`. Session cookies are
HttpOnly, SameSite=Strict and Secure by default; Compose explicitly disables Secure for
loopback HTTP. Opaque random tokens are stored only as SHA-256 hashes in PostgreSQL.
Sessions expire after eight hours and disabled accounts immediately lose access. Failed
logins are counted atomically per username, across processes, with a 10-attempt/15-minute
window. This does not replace edge/IP rate limiting or prevent username-based denial of
service. Account recovery, SSO/MFA and distributed abuse controls are future work.

## Existing-database upgrade

Back up the existing database first. The schema script is additive and records version
002-portal. Reapplication is tested, but run migrations with writers stopped because
complaint sequence alignment and backfill require a maintenance boundary.

```sh
psql -X -v ON_ERROR_STOP=1 -f db/migrations/002-portal.sql
psql -X -v ON_ERROR_STOP=1 -f db/portal-grants.sql
cd app
HMC_DEMO_PASSWORD='Choose-a-local-demo-password' npm run seed:portal
```

Use the schema owner for these commands; `portal-grants.sql` creates a local-demo role
and is a one-time setup script, not a re-runnable migration. Supply DATABASE_URL or PG*
variables for your own database. Runtime uses hmc_app, never owner credentials.
Production must use separately managed passwords, HTTPS and a deliberate account
provisioning process. The one-shot demo setup container receives owner credentials;
do not reuse it as a production administration mechanism.

## Validation

`npm test` preserves the original reporting regression tests. After applying migration
002 and seeding an isolated fixture, `npm run test:portal` tests actual PostgreSQL-backed
HTTP requests with the restricted runtime role. It covers cross-student/wing isolation,
admin boundaries, CSRF/Origin, expiry/logout/disabled accounts, login throttling,
concurrent revision conflicts and atomic rollback when an audit write fails.

Container CI runs `tests/portal_browser.py` with Chromium through student → warden →
student closure, checking activity history and browser errors. Desktop/mobile screenshots
are uploaded as `portal-browser-evidence`. The permission probe checks runtime inability
to rewrite audit history, escalate roles or access student health details.

Remaining production work includes recovery, backups/restore drills, HTTPS/secret
management, monitoring, load tests, account provisioning, retention policies and a
versioned migration runner. This PR demonstrates an operational feature; it does not
claim production readiness.
