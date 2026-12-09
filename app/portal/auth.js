const { randomBytes } = require('node:crypto');
const { verifyPassword, tokenHash } = require('./passwords');
const { HttpError, text } = require('./errors');
// Valid dummy hash keeps unknown-user password verification on the same code path.
const dummyHash = 'scrypt$' + '0'.repeat(32) + '$' + '0'.repeat(128);
const cookieName = 'hmc_session';
function sessionToken(req) {
  const match = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='));
  const token = match?.slice(cookieName.length + 1);
  return /^[a-f0-9]{64}$/.test(token || '') ? token : null;
}
function auth(db, { secureCookies }) {
  const setCookie = (res, token, age) => res.setHeader('Set-Cookie',
    `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secureCookies ? '; Secure' : ''}`);
  async function load(req, _res, next) {
    const token = sessionToken(req);
    if (token) {
      const { rows } = await db.query(`SELECT a.account_id,a.username,a.role,a.student_id,a.staff_id,s.csrf_token
        FROM hmc.session s JOIN hmc.account a USING(account_id)
        WHERE s.token_hash=$1 AND s.expires_at>now() AND a.enabled`, [tokenHash(token)]);
      req.user = rows[0];
    }
    next();
  }
  async function login(req, res) {
    const username = text(req.body.username, 'Username', 100).toLowerCase();
    if (typeof req.body.password !== 'string' || req.body.password.length > 128)
      throw new HttpError(400, 'Invalid password length.');
    const { rows: attempts } = await db.query(`INSERT INTO hmc.login_attempt VALUES($1,1,now())
      ON CONFLICT(username) DO UPDATE SET
      attempts=CASE WHEN hmc.login_attempt.window_start < now()-interval '15 minutes' THEN 1 ELSE hmc.login_attempt.attempts+1 END,
      window_start=CASE WHEN hmc.login_attempt.window_start < now()-interval '15 minutes' THEN now() ELSE hmc.login_attempt.window_start END
      RETURNING attempts`, [username]);
    if (attempts[0].attempts > 10) throw new HttpError(429, 'Too many login attempts. Try again in 15 minutes.');
    const { rows } = await db.query('SELECT * FROM hmc.account WHERE username=$1', [username]);
    const account = rows[0];
    const valid = await verifyPassword(req.body.password, account?.password_hash || dummyHash);
    if (!valid || !account?.enabled) throw new HttpError(401, 'Invalid username or password.');
    const client = await db.connect();
    const token = randomBytes(32).toString('hex');
    try {
      await client.query('BEGIN');
      // Rotate the browser session on login; revoke the old token even when switching accounts.
      const old = sessionToken(req);
      if (old) await client.query('DELETE FROM hmc.session WHERE token_hash=$1', [tokenHash(old)]);
      await client.query(`INSERT INTO hmc.session VALUES($1,$2,$3,now()+interval '8 hours')`,
        [tokenHash(token), account.account_id, randomBytes(32).toString('hex')]);
      await client.query('DELETE FROM hmc.login_attempt WHERE username=$1', [username]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    setCookie(res, token, 8 * 3600);
    res.json({ username: account.username, role: account.role });
  }
  async function logout(req, res) {
    await db.query('DELETE FROM hmc.session WHERE token_hash=$1', [tokenHash(sessionToken(req))]);
    setCookie(res, '', 0);
    res.status(204).end();
  }
  return { load, login, logout };
}
function requireUser(req, _res, next) {
  if (!req.user) throw new HttpError(401, 'Sign in to continue.');
  next();
}
function csrf(req, _res, next) {
  if (!req.user || req.get('X-CSRF-Token') !== req.user.csrf_token)
    throw new HttpError(403, 'Invalid request token. Refresh and try again.');
  next();
}
module.exports = { auth, requireUser, csrf };
