\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE IF NOT EXISTS hmc.schema_migration(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS hmc.account (
  account_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text UNIQUE NOT NULL CHECK (username = lower(username)),
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('student','warden','admin')),
  student_id bigint UNIQUE REFERENCES hmc.student,
  staff_id integer UNIQUE REFERENCES hmc.warden,
  enabled boolean NOT NULL DEFAULT true,
  CHECK ((role='student' AND student_id IS NOT NULL AND staff_id IS NULL)
      OR (role='warden' AND staff_id IS NOT NULL AND student_id IS NULL)
      OR (role='admin' AND staff_id IS NULL AND student_id IS NULL))
);
CREATE TABLE IF NOT EXISTS hmc.session (
  token_hash text PRIMARY KEY, account_id bigint NOT NULL REFERENCES hmc.account ON DELETE CASCADE,
  csrf_token text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON hmc.session(expires_at);
CREATE TABLE IF NOT EXISTS hmc.login_attempt (
  username text PRIMARY KEY, attempts integer NOT NULL, window_start timestamptz NOT NULL
);
ALTER TABLE hmc.complaint ADD COLUMN IF NOT EXISTS owner_wing integer REFERENCES hmc.wing;
ALTER TABLE hmc.complaint ADD COLUMN IF NOT EXISTS assigned_to integer REFERENCES hmc.staff;
ALTER TABLE hmc.complaint ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
UPDATE hmc.complaint c SET owner_wing=s.resident_wing FROM hmc.student s
 WHERE c.student_id=s.student_id AND c.owner_wing IS NULL;
CREATE SEQUENCE IF NOT EXISTS hmc.complaint_id_seq;
-- Do not rewind the sequence when the migration is reapplied.
SELECT setval('hmc.complaint_id_seq', greatest((SELECT coalesce(max(comp_id),0)+1 FROM hmc.complaint),
 (SELECT last_value FROM hmc.complaint_id_seq)), false);
ALTER TABLE hmc.complaint ALTER COLUMN comp_id SET DEFAULT nextval('hmc.complaint_id_seq');
CREATE TABLE IF NOT EXISTS hmc.complaint_event (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comp_id integer NOT NULL REFERENCES hmc.complaint,
  actor_id bigint NOT NULL REFERENCES hmc.account,
  action text NOT NULL CHECK(action IN ('create','assign','resolve','close','reopen')),
  from_status text, to_status text NOT NULL, note text NOT NULL DEFAULT '',
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL, UNIQUE(comp_id,version)
);
CREATE INDEX IF NOT EXISTS complaint_scope ON hmc.complaint(owner_wing,comp_id DESC);
CREATE INDEX IF NOT EXISTS complaint_student ON hmc.complaint(student_id,comp_id DESC);
INSERT INTO hmc.schema_migration(version) VALUES ('002-portal') ON CONFLICT DO NOTHING;
COMMIT;
