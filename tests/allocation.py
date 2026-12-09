"""Run against the fictional fixture; isolate concurrency data in a dedicated wing."""
import subprocess
import time
import unittest


def sql(query, check=True):
    return subprocess.run(['psql', '-XAt', '-v', 'ON_ERROR_STOP=1'], input=query,
                          text=True, capture_output=True, check=check)


class AllocationTests(unittest.TestCase):
    def test_rules_and_atomic_transfer(self):
        result = sql('''BEGIN;
        SELECT hmc.assign_student_room(105, 1, 102);
        SELECT hmc.assign_student_room(105, 1, 102);
        SELECT hmc.assign_student_room(105, 2, 101);
        DO $$ BEGIN
          BEGIN PERFORM hmc.assign_student_room(105, 1, 101);
            RAISE EXCEPTION 'accepted full room';
          EXCEPTION WHEN check_violation THEN NULL; END;
          BEGIN PERFORM hmc.assign_student_room(105, 1, 103);
            RAISE EXCEPTION 'accepted closed room';
          EXCEPTION WHEN check_violation THEN NULL; END;
          BEGIN PERFORM hmc.assign_student_room(104, 1, 102);
            RAISE EXCEPTION 'accepted inactive student';
          EXCEPTION WHEN check_violation THEN NULL; END;
          BEGIN PERFORM hmc.assign_student_room(-1, 1, 102);
            RAISE EXCEPTION 'accepted missing student';
          EXCEPTION WHEN no_data_found THEN NULL; END;
          BEGIN PERFORM hmc.assign_student_room(105, -1, -1);
            RAISE EXCEPTION 'accepted missing room';
          EXCEPTION WHEN no_data_found THEN NULL; END;
          IF NOT EXISTS (SELECT 1 FROM hmc.student WHERE student_id=105
                         AND resident_wing=2 AND resident_room=101) THEN
            RAISE EXCEPTION 'failed transfer changed assignment'; END IF;
        END $$;
        ROLLBACK;''')
        self.assertEqual(result.returncode, 0)

    def test_rejects_stale_snapshot_isolation(self):
        result = sql('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT hmc.assign_student_room(105,1,102);', False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('READ COMMITTED', result.stderr)

    def test_two_sessions_compete_for_final_bed(self):
        sql("""INSERT INTO hmc.wing VALUES (99001,'Allocation test',NULL,1);
        INSERT INTO hmc.rooms VALUES (99001,1,1,true);
        INSERT INTO hmc.student(student_id,name) VALUES (99001,'Test A'),(99002,'Test B');""")
        first = second = None
        try:
            first = subprocess.Popen(['psql','-XAt','-v','ON_ERROR_STOP=1'],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            first.stdin.write('BEGIN; SELECT hmc.assign_student_room(99001,99001,1);\n\\echo LOCKED\n')
            first.stdin.flush()
            while True:
                line = first.stdout.readline()
                if line.strip() == 'LOCKED': break
                if not line: self.fail('first allocation session failed')
            second = subprocess.Popen(['psql','-XAt','-v','ON_ERROR_STOP=1'],
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            second.stdin.write("SET application_name='hmc_allocation_contender'; SET lock_timeout='10s'; SELECT hmc.assign_student_room(99002,99001,1);\n")
            second.stdin.close()
            deadline = time.monotonic() + 5
            while sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='hmc_allocation_contender' AND wait_event_type='Lock';").stdout.strip() != '1':
                if time.monotonic() > deadline: self.fail('contender did not block on the room lock')
                time.sleep(0.02)
            first.stdin.write('COMMIT;\n'); first.stdin.close()
            self.assertEqual(first.wait(timeout=10), 0)
            self.assertNotEqual(second.wait(timeout=10), 0)
            self.assertIn('no vacant beds', second.stderr.read())
            self.assertEqual(sql('SELECT count(*) FROM hmc.student WHERE resident_wing=99001;').stdout.strip(),'1')
        finally:
            if first and first.poll() is None: first.kill(); first.wait()
            if second and second.poll() is None: second.kill(); second.wait()
            sql('DELETE FROM hmc.student WHERE student_id IN (99001,99002); DELETE FROM hmc.rooms WHERE wing_id=99001; DELETE FROM hmc.wing WHERE wing_id=99001;')


if __name__ == '__main__': unittest.main()
