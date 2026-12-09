# Reporting API reliability

All three reporting endpoints accept `limit` (default 50, maximum 200) and
`offset` (default 0, maximum 100000). Responses remain arrays; `X-Page-Limit`
and `X-Page-Offset` report the effective page. An empty array marks the end.
Example: `/api/complaints?limit=20&offset=20`.

Each report has deterministic ordering. Parameters are bound through PostgreSQL,
not interpolated SQL. Invalid, repeated or structured pagination values return
400 before executing a query. Offset pages can shift when underlying data changes;
this is a demo reporting interface, not snapshot pagination.

`/health/live` checks the process; `/health/ready` runs a database probe and returns
503 when it fails. The executable server limits statement execution to five seconds
and client query waiting to six seconds. Failed requests emit only a controlled
event, route template and SQLSTATE-shaped code. Responses contain no database details.

The HTML dashboard still renders all reports; dashboard pagination and authorization
are separate backlog items. Do not expose this unauthenticated demo publicly.

Run `cd app && node --test test/reliability.test.js` for isolated failure-path tests;
`npm test` additionally needs the installed PostgreSQL fixture for integration tests.
