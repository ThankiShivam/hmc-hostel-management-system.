# HMC · Hostel Management System

A hostel management application with authenticated resident services, role-based access, transactional complaint workflows, and PostgreSQL-backed operations reporting.

Students can report problems and track their resolution. Wardens manage complaints within their assigned wing, while administrators oversee hostel activity and access occupancy, complaint, and fee reports.

## Features

### Resident services

- Student complaint submission with category and description.
- Wing-scoped complaint management for wardens.
- Staff assignment, reassignment, and resolution.
- Student confirmation of repairs or reopening of unresolved problems.
- Paginated complaint lists and individual activity histories.

### Authentication and authorization

- Password hashing using asynchronous scrypt.
- PostgreSQL-backed sessions with expiry, rotation, and logout.
- Random session tokens stored as hashes.
- HttpOnly and SameSite cookies, with Secure enabled by default.
- CSRF tokens and exact-Origin validation for authenticated mutations.
- Database-backed login throttling.
- Server-side ownership, wing, and role checks.

### Data integrity and concurrency

- Atomic complaint updates and audit-event insertion.
- Revision checks that reject stale edits with HTTP 409.
- Row locking for concurrent complaint updates.
- A separate transactional room-allocation operation that checks active occupancy and room availability.
- Composite room identifiers that distinguish identical room numbers across wings.

### Operations reporting

- Room capacity, resident occupancy, vacant beds, and allocation availability.
- Complaint status and resolution dates.
- Monthly fee collections by payer type.
- A catalog of 29 SQL reports.
- Validated reporting API pagination.
- Process liveness and database readiness endpoints.

## Technology

| Layer | Implementation |
| --- | --- |
| Backend | Node.js and Express |
| Resident portal | HTML, CSS, and browser JavaScript |
| Reporting dashboard | Server-rendered React |
| Database | PostgreSQL |
| Local deployment | Docker Compose |
| Testing | Node.js test runner, Python unittest, SQL checks, and Playwright |
| Continuous integration | GitHub Actions |

## Quick start

Install Docker with Compose v2, then run these commands from the repository root:

```sh
export HMC_DEMO_PASSWORD='Choose-a-local-demo-password'
docker compose up --build -d --wait
```

Use a demo password containing 12–128 characters.

Open **http://127.0.0.1:3000**.

The stack starts PostgreSQL, initializes fictional hostel records, provisions demo accounts, and starts the application.

### Demo accounts

All newly created demo accounts use the password supplied through `HMC_DEMO_PASSWORD`.

| Username | Role | Access |
| --- | --- | --- |
| `resident-a` | Student | Student 101’s complaints |
| `resident-b` | Student | Student 102’s complaints |
| `resident-c` | Student | Student 103’s complaints |
| `north-warden` | Warden | North-wing complaints |
| `south-warden` | Warden | South-wing complaints |
| `admin` | Administrator | All complaints and operations reports |

Existing passwords are preserved across restarts. Changing `HMC_DEMO_PASSWORD` does not reset existing accounts.

### Stop the application

```sh
docker compose down
```

This preserves the database volume.

For a deliberate fresh demo reset:

```sh
docker compose down -v
```

**The `-v` option deletes the demo database volume and its records.**

Existing installations require the upgrade steps in the [portal guide](docs/portal.md); initialization scripts run only against an empty volume.

## Complaint workflow

1. A student submits a complaint.
2. A warden assigns a staff member, moving it to **In Progress**.
3. The warden records the repair and marks it **Resolved**.
4. The student confirms the repair and marks it **Closed**, or reopens it.

Reopening returns the complaint to **Open** and clears its assignment and resolution fields.

Each action records the actor, timestamp, previous status, resulting status, note, and revision. The complaint update and its audit event commit in the same transaction. If either fails, both roll back.

Concurrent updates must supply the latest revision. A stale request is rejected instead of overwriting another user’s work.

## Access model

| Operation | Student | Warden | Administrator |
| --- | --- | --- | --- |
| Submit a complaint | Own active resident identity | — | — |
| Read complaints and history | Own complaints | Assigned wing | All |
| Assign or resolve | — | Assigned wing | All |
| Close or reopen | Own eligible complaints | — | All |
| View operations reports | — | — | Yes |

A complaint retains the wing recorded when it was created, even if the student later changes rooms.

The application runs with restricted database credentials. Runtime permissions prevent account-role changes, audit-event updates or deletion, and access to student health details.

## API overview

### Authentication and resident services

| Endpoint | Purpose |
| --- | --- |
| `POST /api/auth/login` | Sign in and rotate the browser session |
| `GET /api/auth/me` | Retrieve identity and CSRF token |
| `POST /api/auth/logout` | Revoke the current session |
| `GET /api/portal/complaints` | Retrieve a scoped complaint page |
| `POST /api/portal/complaints` | Submit a complaint |
| `GET /api/portal/complaints/:id` | Retrieve complaint details and history |
| `POST /api/portal/complaints/:id/actions` | Apply an authorized workflow action |
| `GET /api/portal/staff` | Retrieve staff choices for managers |

### Administrator reports

The reporting dashboard is available at `/reports/`.

| Endpoint | Returns |
| --- | --- |
| `GET /reports/api/occupancy` | Room occupancy and allocation availability |
| `GET /reports/api/complaints` | Complaint reporting fields |
| `GET /reports/api/payments` | Monthly fee aggregates |

Reporting endpoints accept `limit` and `offset`. The default page size is 50, with a maximum of 200.

### Health checks

- `GET /health/live` checks whether the application is running.
- `GET /health/ready` checks database access and the required portal migration.

## Code organization

| Location | Responsibility |
| --- | --- |
| `app/portal-server.js` | Portal HTTP routes, middleware, and application startup |
| `app/portal/auth.js` | Authentication, session handling, and CSRF checks |
| `app/portal/passwords.js` | Password hashing and token hashing |
| `app/portal/complaints.js` | Scoped queries, transitions, and transactions |
| `app/portal-public/` | Resident portal interface |
| `app/server.js` | Reporting application |
| `app/dashboard.js` | React reporting dashboard |
| `db/` | Schema, fictional records, reports, and migrations |
| `deployment/` | Demo initialization and permission checks |
| `app/test/` | Reporting and password tests |
| `app/integration/` | PostgreSQL-backed portal tests |
| `tests/` | SQL, report, allocation, and browser checks |
| `.github/workflows/` | Automated validation |

`npm start` launches the authenticated portal. The legacy reporting-only development entry point remains available through `node server.js`.

## Testing

GitHub Actions validates:

- Schema installation, integrity, and report results.
- Migration reapplication.
- Concurrent allocation requests competing for the final bed.
- Complaint ownership and wing isolation.
- Authentication, session expiry, logout, and disabled accounts.
- CSRF, Origin checks, and login throttling.
- Stale-edit conflicts and rollback after audit-write failure.
- Runtime database permissions.
- Container startup and HTTP endpoints.
- The student → warden → student workflow in Chromium.
- Mobile overflow and browser errors.

Browser runs upload desktop and mobile screenshots as the `portal-browser-evidence` artifact.

For local commands and database prerequisites, see the [portal guide](docs/portal.md), [allocation guide](docs/room-allocation.md), and [reporting API guide](docs/reporting-api.md).

## Database design and documentation

The database models hostel residents, wings, rooms, staff, guests, payments, complaints, parcels, leave, and attendance, alongside portal accounts, sessions, and complaint events.

- [Database schema](db/schema.sql)
- [Fictional demo records](db/seed.sql)
- [29 SQL reports](db/reports.sql)
- [Printable report catalog](docs/report-catalog.pdf)
- [Entity–relationship diagram](docs/er-diagram.pdf)
- [Relational diagram](docs/relational-diagram.pdf)
- [Normalization proofs](docs/normalization-proofs.pdf)
- [Executable schema notes](docs/source-notes.md)
- [Portal architecture and setup](docs/portal.md)
- [Transactional room allocation](docs/room-allocation.md)

## Scope

The repository provides a working local application with automated integration and browser tests. Some database capabilities, including room allocation, are exposed as SQL operations rather than portal screens.

The Compose configuration uses fictional demo credentials and publishes the application only on loopback. Public deployment requires HTTPS, managed credentials, account provisioning and recovery, backups, monitoring, and additional abuse controls.

Audit events are append-only for the runtime role; the database owner remains trusted.

## License

MIT. See [LICENSE](LICENSE).

Maintained by **Shivam Thanki**.
