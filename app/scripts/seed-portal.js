const { Pool } = require('pg');
const { hashPassword } = require('../portal/passwords');

async function seed(db,password) {
  const hash = await hashPassword(password);
  const client=await db.connect();
  try {
    await client.query('BEGIN');
    for (const [username,role,student,staff] of [
      ['resident-a','student',101,null],['resident-b','student',102,null],['resident-c','student',103,null],
      ['north-warden','warden',null,1],['south-warden','warden',null,2],['admin','admin',null,null]]) {
      // Restarts never reset existing passwords or re-enable disabled accounts.
      await client.query(`INSERT INTO hmc.account(username,password_hash,role,student_id,staff_id)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(username) DO NOTHING`,[username,hash,role,student,staff]);
    }
    await client.query('COMMIT');
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
if (require.main === module) {
  const db=new Pool({connectionString:process.env.DATABASE_URL});
  seed(db,process.env.HMC_DEMO_PASSWORD).catch(()=> { console.error('Demo account setup failed. Check database access and password length.'); process.exitCode=1; }).finally(()=>db.end());
}
module.exports={seed};
