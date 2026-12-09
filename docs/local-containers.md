# Local container demo

The resident services upgrade changes the app entry point to an authenticated portal
and adds a one-shot account setup service. Use [the portal guide](portal.md) for current
startup commands, demo identities, existing-volume upgrades and runtime permissions.
The reporting role below remains separately verified; the portal uses hmc_app to perform
its scoped complaint/session writes. The original reporting dashboard is admin-only.

Requires Docker with Compose v2. From the repository root:

```sh
export HMC_DEMO_PASSWORD='Choose-a-local-demo-password'
docker compose up --build -d --wait
```

Open http://127.0.0.1:3000. The database is not published to a host port.
The app port is published only on loopback. These are fixed fictional demo credentials,
not a production secret-management recipe. Do not publish this unauthenticated demo.

PostgreSQL installs the fixture on the first startup of an empty named volume.
It then creates `hmc_reporter`, which can read the five objects queried by the app,
but cannot modify data or read the student table's personal fields. The app image runs
as the unprivileged Node user. It never receives the schema owner's credentials.

```sh
docker compose exec -T db psql -X -U hmc_owner -d hostel < deployment/check-permissions.sql
docker compose logs app
docker compose down
```

`down` preserves the named volume and records. Initialization scripts do not rerun
against an existing volume; future upgrades require migrations. For a deliberate fresh
demo reset only, `docker compose down -v` deletes the project's database volume.
Do not use that reset command for data you want to retain.

The reporting role is least privilege at the table level, not per-user authorization.
Complaint descriptions remain visible to it because the API reads that table. A public
application still needs authentication, scoped projections and authorization policies.

The container CI workflow builds this same image, starts the fixture, tests permissions
and requests the dashboard plus every report. An app startup failure causes the smoke
check to fail; database readiness is checked before the app starts.
