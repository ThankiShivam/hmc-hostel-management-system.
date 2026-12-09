const { HttpError, text, id } = require('./errors');

function scope(user, alias = 'c') {
  if (user.role === 'admin') return { sql: 'true', params: [] };
  if (user.role === 'student') return { sql: `${alias}.student_id=$1`, params: [user.student_id] };
  return { sql: `${alias}.owner_wing IN (SELECT assigned_wing FROM hmc.warden WHERE staff_id=$1)`, params: [user.staff_id] };
}
async function transaction(db, work) {
  const client = await db.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function event(client, row, user, action, before, note) {
  await client.query(`INSERT INTO hmc.complaint_event(comp_id,actor_id,action,from_status,to_status,note,version)
    VALUES($1,$2,$3,$4,$5,$6,$7)`, [row.comp_id,user.account_id,action,before,row.status,note,row.version]);
}
function complaints(db) {
  async function find(client, user, complaintId, lock = false) {
    const filter = scope(user);
    const { rows } = await client.query(`SELECT c.comp_id,c.type,c.description,c.status,c.student_id,
      c.owner_wing,c.assigned_to,c.version,c.reporting_date::text,c.resolved_on::text
      FROM hmc.complaint c WHERE ${filter.sql} AND c.comp_id=$${filter.params.length+1}
      ${lock ? 'FOR UPDATE OF c' : ''}`, [...filter.params, id(complaintId)]);
    if (!rows.length) throw new HttpError(404, 'Complaint not found.');
    return rows[0];
  }
  async function list(user, query) {
    const filter = scope(user);
    const limit = query.limit === undefined ? 20 : id(query.limit);
    const offset = query.offset === undefined || query.offset === '0' ? 0 : id(query.offset);
    if (limit > 100 || offset > 100000 || Object.keys(query).some(k => !['limit','offset'].includes(k)))
      throw new HttpError(400, 'Invalid page.');
    const p = filter.params.length;
    const { rows } = await db.query(`SELECT c.comp_id,c.type,c.description,c.status,c.assigned_to,c.version,
      c.reporting_date::text,c.resolved_on::text FROM hmc.complaint c WHERE ${filter.sql}
      ORDER BY c.comp_id DESC LIMIT $${p+1} OFFSET $${p+2}`, [...filter.params,limit+1,offset]);
    return { items: rows.slice(0,limit), hasMore: rows.length > limit, limit, offset };
  }
  async function create(user, body) {
    if (user.role !== 'student') throw new HttpError(403, 'Only students can file a complaint.');
    const type = text(body.type,'Category',50);
    if (!['Plumbing','Electrical','Carpentry','Cleaning','Other'].includes(type)) throw new HttpError(400,'Unknown category.');
    const description = text(body.description,'Description');
    return transaction(db, async client => {
      const { rows: students } = await client.query(`SELECT resident_wing FROM hmc.student WHERE student_id=$1 AND status='Active'`, [user.student_id]);
      if (!students[0]?.resident_wing) throw new HttpError(409,'An active hostel assignment is required.');
      const { rows } = await client.query(`INSERT INTO hmc.complaint(type,description,reporting_date,student_id,owner_wing)
        VALUES($1,$2,CURRENT_DATE,$3,$4) RETURNING comp_id,status,version`, [type,description,user.student_id,students[0].resident_wing]);
      await event(client,rows[0],user,'create',null,'Complaint submitted');
      return rows[0];
    });
  }
  async function update(user, complaintId, body) {
    const version = id(body.version);
    const action = text(body.action,'Action',20);
    const note = text(body.note,'Note',1000);
    return transaction(db, async client => {
      const row = await find(client,user,complaintId,true);
      if (row.version !== version) throw new HttpError(409,'Complaint changed. Refresh before trying again.');
      const manager = ['warden','admin'].includes(user.role);
      if ((['assign','resolve'].includes(action) && !manager) ||
          (['close','reopen'].includes(action) && user.role==='warden'))
        throw new HttpError(403,'Your role cannot perform this action.');
      let status, assigned = row.assigned_to;
      if (action === 'assign' && manager && ['Open','In Progress'].includes(row.status)) {
        assigned = id(body.assignedTo);
        const staff = await client.query('SELECT staff_id FROM hmc.staff WHERE staff_id=$1',[assigned]);
        if (!staff.rows.length) throw new HttpError(400,'Staff member not found.');
        status = 'In Progress';
      } else if (action === 'resolve' && manager && row.status === 'In Progress') status = 'Resolved';
      else if (action === 'close' && (user.role === 'student' || user.role === 'admin') && row.status === 'Resolved') status = 'Closed';
      else if (action === 'reopen' && (user.role === 'student' || user.role === 'admin') && ['Resolved','Closed'].includes(row.status)) {
        status = 'Open'; assigned = null;
      } else throw new HttpError(409,'Action is not permitted for this role and current status.');
      const { rows } = await client.query(`UPDATE hmc.complaint SET status=$1::text,assigned_to=$2::integer,
        resolved_on=CASE WHEN $1 IN ('Resolved','Closed') THEN coalesce(resolved_on,CURRENT_DATE) ELSE NULL END,
        solved_by=CASE WHEN $1='Resolved' THEN $2::integer WHEN $1='Closed' THEN solved_by ELSE NULL END,
        version=version+1 WHERE comp_id=$3 RETURNING comp_id,status,version`, [status,assigned,row.comp_id]);
      await event(client,rows[0],user,action,row.status,note);
      return rows[0];
    });
  }
  async function detail(user, complaintId) {
    // Permission and events are read in one transaction so scope is checked first.
    return transaction(db, async client => {
      const complaint = await find(client,user,complaintId);
      const { rows } = await client.query(`SELECT e.event_id,e.action,e.from_status,e.to_status,e.note,e.version,
        e.occurred_at,a.username AS actor FROM hmc.complaint_event e JOIN hmc.account a ON a.account_id=e.actor_id
        WHERE e.comp_id=$1 ORDER BY e.version`, [complaint.comp_id]);
      return { complaint, events: rows };
    });
  }
  return { list, create, update, detail };
}
module.exports = { complaints };
