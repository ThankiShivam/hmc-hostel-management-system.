# Transactional room allocation

Apply `psql -X -f db/migrations/001-room-allocation.sql` after installing the fixture.
This additive script can be applied again without resetting records.

Run `SELECT hmc.assign_student_room(105, 1, 102);` as the database owner.
The operation locks the student and then the destination room. Competing allocations
wait on that room before counting its current active residents. READ COMMITTED is
required so the count sees the preceding transaction's commit. A failed transfer
preserves the prior assignment. Repeating the current assignment is a no-op.

Run `python3 tests/allocation.py` against the fictional fixture. The concurrency test
uses two database sessions and a dedicated temporary test wing; do not run it against
production data. CI has an outer timeout for unexpected database stalls.

This is a database workflow, not an authenticated web feature. Direct student updates,
status changes and capacity reductions can still bypass this operation. All allocation
writers must use this function; enforcing every administrative write is future work.
The function has invoker rights and no PUBLIC execute grant. An eventual authenticated
writer role will need explicit grants; the reporting role should remain read-only.
