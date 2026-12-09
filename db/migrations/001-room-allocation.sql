\set ON_ERROR_STOP on
BEGIN;
-- Re-runnable, additive upgrade for an existing hmc database.
CREATE OR REPLACE FUNCTION hmc.assign_student_room(p_student bigint, p_wing integer, p_room integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, hmc AS $$
DECLARE resident hmc.student%ROWTYPE; destination hmc.rooms%ROWTYPE; occupied integer;
BEGIN
    -- The count after a waiting row lock must observe the preceding commit.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Allocation requires READ COMMITTED isolation' USING ERRCODE = '25000';
    END IF;
    SELECT * INTO resident FROM hmc.student WHERE student_id = p_student FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Student not found' USING ERRCODE = 'P0002'; END IF;
    IF resident.status <> 'Active' THEN
        RAISE EXCEPTION 'Only active students can be allocated' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO destination FROM hmc.rooms
      WHERE wing_id = p_wing AND room_no = p_room FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Room not found' USING ERRCODE = 'P0002'; END IF;
    -- A retry of an existing assignment is harmless, even after administrative closure.
    IF resident.resident_wing = p_wing AND resident.resident_room = p_room THEN RETURN; END IF;
    IF NOT destination.availability THEN
        RAISE EXCEPTION 'Room is closed for allocation' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO occupied FROM hmc.student
      WHERE resident_wing = p_wing AND resident_room = p_room AND status = 'Active';
    IF occupied >= destination.capacity THEN
        RAISE EXCEPTION 'Room has no vacant beds' USING ERRCODE = '23514';
    END IF;
    UPDATE hmc.student SET resident_wing = p_wing, resident_room = p_room WHERE student_id = p_student;
END;
$$;
-- This is an invoker-rights operation, not a public API or privilege escalation.
REVOKE EXECUTE ON FUNCTION hmc.assign_student_room(bigint, integer, integer) FROM PUBLIC;
COMMIT;
