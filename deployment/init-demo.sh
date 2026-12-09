#!/bin/sh
set -eu
psql -X -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /hmc-db/install.sql
psql -X -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /hmc-db/migrations/002-portal.sql
psql -X -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE hmc_reporter LOGIN PASSWORD 'local-demo-report';
REVOKE ALL ON SCHEMA hmc FROM PUBLIC;
GRANT USAGE ON SCHEMA hmc TO hmc_reporter;
GRANT SELECT ON hmc.room_occupancy, hmc.complaint, hmc.payment,
                hmc.student_payment, hmc.visitor_payment TO hmc_reporter;
SQL
psql -X -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /hmc-db/portal-grants.sql
