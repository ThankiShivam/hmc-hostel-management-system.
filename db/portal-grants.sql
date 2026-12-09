\set ON_ERROR_STOP on
-- Local demo runtime role. Bootstrap credentials stay in the one-shot setup service.
CREATE ROLE hmc_app LOGIN PASSWORD 'local-demo-app';
GRANT USAGE ON SCHEMA hmc TO hmc_app;
GRANT SELECT ON hmc.schema_migration, hmc.account, hmc.warden,
 hmc.complaint, hmc.complaint_event, hmc.room_occupancy, hmc.payment,
 hmc.student_payment, hmc.visitor_payment TO hmc_app;
GRANT SELECT(student_id,status,resident_wing) ON hmc.student TO hmc_app;
GRANT SELECT(staff_id,name,role) ON hmc.staff TO hmc_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON hmc.session,hmc.login_attempt TO hmc_app;
GRANT INSERT,UPDATE ON hmc.complaint TO hmc_app;
GRANT INSERT ON hmc.complaint_event TO hmc_app;
GRANT USAGE,SELECT ON SEQUENCE hmc.complaint_id_seq,hmc.complaint_event_event_id_seq TO hmc_app;
