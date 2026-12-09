\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE hmc_reporter;
SELECT * FROM hmc.room_occupancy;
SELECT * FROM hmc.complaint;
SELECT * FROM hmc.payment;
SELECT * FROM hmc.student_payment;
SELECT * FROM hmc.visitor_payment;
DO $$ BEGIN
  BEGIN
    UPDATE hmc.complaint SET description = 'must not write' WHERE comp_id = 1;
    RAISE EXCEPTION 'Reporting role can write';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM * FROM hmc.student;
    RAISE EXCEPTION 'Reporting role can read student personal fields';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    CREATE TABLE hmc.must_not_exist(id integer);
    RAISE EXCEPTION 'Reporting role can create tables';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
BEGIN;
SET LOCAL ROLE hmc_app;
SELECT student_id,status,resident_wing FROM hmc.student LIMIT 1;
DO $$ BEGIN
  BEGIN UPDATE hmc.complaint_event SET note='tampered';
    RAISE EXCEPTION 'App role can rewrite audit';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN DELETE FROM hmc.complaint_event;
    RAISE EXCEPTION 'App role can erase audit';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE hmc.account SET role='admin';
    RAISE EXCEPTION 'App role can escalate accounts';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM health_details FROM hmc.student;
    RAISE EXCEPTION 'App role can read health details';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
