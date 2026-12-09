const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { Pool } = require('pg');
const { createPortal } = require('../portal-server');
const { seed } = require('../scripts/seed-portal');

test('real database: sessions, scope, lifecycle, conflicts, audit and rollback', async () => {
  const owner=new Pool({connectionString:process.env.DATABASE_URL});
  const runtime=new Pool({connectionString:process.env.TEST_APP_DATABASE_URL||process.env.DATABASE_URL});
  const password='Integration-demo-password!';
  const ids=[];let server;
  const origin='http://portal.test';
  async function request(route,session,method='GET',body,headers={}) {
    const response=await fetch(root+route,{method,headers:{Origin:origin,'Content-Type':'application/json',...(session?{Cookie:session.cookie,'X-CSRF-Token':session.csrf}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
    const data=response.status===204?null:await response.json();return {response,data};
  }
  async function login(username) {
    const {response}=await request('/api/auth/login',null,'POST',{username,password});
    assert.equal(response.status,200);
    assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
    const cookie=response.headers.get('set-cookie').split(';')[0];
    const me=await request('/api/auth/me',{cookie,csrf:''});
    return {cookie,csrf:me.data.csrfToken};
  }
  let root;
  try {
    await seed(owner,password);
    server=createPortal(runtime,{origin,secureCookies:false,logger:{error(){}}}).listen(0,'127.0.0.1');
    await once(server,'listening');root='http://127.0.0.1:'+server.address().port;
    assert.equal((await request('/api/portal/complaints')).response.status,401);
    assert.equal((await request('/reports/api/complaints')).response.status,401);
    assert.equal((await request('/api/auth/login',null,'POST',{username:'resident-a',password},{Origin:'http://evil.test'})).response.status,403);
    const a=await login('resident-a'),b=await login('resident-b'),south=await login('resident-c');
    const northWarden=await login('north-warden'),southWarden=await login('south-warden'),admin=await login('admin');
    assert.equal((await request('/reports/api/complaints',a)).response.status,403);
    assert.equal((await request('/reports/api/complaints',admin)).response.status,200);
    assert.equal((await request('/api/portal/complaints',a,'POST',{type:'Other',description:'no csrf'},{'X-CSRF-Token':'wrong'})).response.status,403);
    const created=await request('/api/portal/complaints',a,'POST',{type:'Plumbing',description:'<script>not executable</script> leaking tap'});
    assert.equal(created.response.status,201);const id=created.data.comp_id;ids.push(id);
    const path=`/api/portal/complaints/${id}`;
    for(const session of [b,south,southWarden])assert.equal((await request(path,session)).response.status,404);
    const wrongList=await request('/api/portal/complaints',southWarden);
    assert.ok(wrongList.data.items.every(row=>row.comp_id!==id));
    assert.equal((await request('/api/portal/complaints?limit=0',a)).response.status,400);
    assert.equal((await request(path+'/actions',a,'POST',{action:'assign',version:1,note:'Unauthorized',assignedTo:4})).response.status,403);
    const assign=await request(path+'/actions',northWarden,'POST',{action:'assign',version:1,note:'Plumber assigned',assignedTo:4});
    assert.equal(assign.response.status,200);assert.equal(assign.data.status,'In Progress');
    assert.equal((await request(path+'/actions',northWarden,'POST',{action:'resolve',version:1,note:'Stale'})).response.status,409);
    // Two editors using revision 2: exactly one succeeds, and one audit event is added.
    const race=await Promise.all([1,2].map(n=>request(path+'/actions',northWarden,'POST',{action:'resolve',version:2,note:'Resolved '+n})));
    assert.deepEqual(race.map(r=>r.response.status).sort(),[200,409]);
    assert.equal((await request(path+'/actions',a,'POST',{action:'close',version:3,note:'Confirmed fixed'})).response.status,200);
    assert.equal((await request(path+'/actions',a,'POST',{action:'reopen',version:4,note:'Leak returned'})).response.status,200);
    const detail=await request(path,a);
    assert.deepEqual(detail.data.events.map(e=>e.action),['create','assign','resolve','close','reopen']);
    assert.equal(detail.data.complaint.resolved_on,null);
    assert.equal(detail.data.complaint.assigned_to,null);
    // Imported resolved complaints have a solver but no new assigned_to field.
    const legacy=await owner.query(`INSERT INTO hmc.complaint(type,status,description,reporting_date,
      student_id,owner_wing,solved_by,resolved_on) VALUES('Other','Resolved','Imported record',
      CURRENT_DATE,101,1,4,CURRENT_DATE) RETURNING comp_id`);
    const legacyId=legacy.rows[0].comp_id;ids.push(legacyId);
    assert.equal((await request(`/api/portal/complaints/${legacyId}/actions`,a,'POST',
      {action:'close',version:1,note:'Confirm imported repair'})).response.status,200);
    assert.equal((await owner.query('SELECT solved_by FROM hmc.complaint WHERE comp_id=$1',[legacyId])).rows[0].solved_by,4);
    // Simulate audit insertion failure. Status and revision must roll back with it.
    await owner.query("ALTER TABLE hmc.complaint_event ADD CONSTRAINT test_reject_note CHECK(note<>'FORCE_ROLLBACK')");
    try {
      assert.equal((await request(path+'/actions',northWarden,'POST',{action:'assign',version:5,note:'FORCE_ROLLBACK',assignedTo:4})).response.status,503);
      assert.equal((await request(path,a)).data.complaint.version,5);
    } finally { await owner.query('ALTER TABLE hmc.complaint_event DROP CONSTRAINT test_reject_note'); }
    await owner.query("UPDATE hmc.session SET expires_at=now()-interval '1 second' WHERE account_id=(SELECT account_id FROM hmc.account WHERE username='resident-b')");
    assert.equal((await request('/api/auth/me',b)).response.status,401);
    assert.equal((await request('/api/auth/logout',a,'POST',{})).response.status,204);
    assert.equal((await request('/api/auth/me',a)).response.status,401);
    await owner.query("UPDATE hmc.account SET enabled=false WHERE username='resident-c'");
    assert.equal((await request('/api/auth/me',south)).response.status,401);
    const limited='not-a-real-user';
    for(let i=0;i<10;i++)assert.equal((await request('/api/auth/login',null,'POST',{username:limited,password:'incorrect-password'})).response.status,401);
    assert.equal((await request('/api/auth/login',null,'POST',{username:limited,password:'incorrect-password'})).response.status,429);
    const persisted=await owner.query('SELECT token_hash FROM hmc.session LIMIT 1');
    assert.ok(persisted.rows[0].token_hash.length===64);
    assert.notEqual(persisted.rows[0].token_hash,admin.cookie.split('=')[1]);
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    await owner.query('DELETE FROM hmc.complaint_event WHERE comp_id=ANY($1::int[])',[ids]);
    await owner.query('DELETE FROM hmc.complaint WHERE comp_id=ANY($1::int[])',[ids]);
    await owner.query("UPDATE hmc.account SET enabled=true WHERE username='resident-c'");
    await owner.query('DELETE FROM hmc.session');await owner.query('DELETE FROM hmc.login_attempt');
    await runtime.end();await owner.end();
  }
});
