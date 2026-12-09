const express = require('express');
const path = require('node:path');
const { Pool } = require('pg');
const { auth, requireUser, csrf } = require('./portal/auth');
const { complaints } = require('./portal/complaints');
const { HttpError } = require('./portal/errors');
const { createApp: reportingApp } = require('./server');

function createPortal(db, { origin = 'http://127.0.0.1:3000', secureCookies = true, logger = console } = {}) {
  const app = express();
  const expectedOrigin = new URL(origin).origin;
  const identity = auth(db,{secureCookies});
  const service = complaints(db);
  app.disable('x-powered-by');
  app.use((_req,res,next) => {
    res.set('Cache-Control','no-store');
    res.set('X-Content-Type-Options','nosniff');
    res.set('Referrer-Policy','no-referrer');
    res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    next();
  });
  app.use(express.json({ limit: '8kb', strict: true }));
  app.use((req,_res,next) => {
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('Origin') !== expectedOrigin)
      throw new HttpError(403,'Request origin is not allowed.');
    if (req.method==='POST' && (!req.is('application/json') || !req.body || Array.isArray(req.body)))
      throw new HttpError(400,'A JSON object is required.');
    next();
  });
  app.get('/health/live',(_req,res)=>res.json({status:'alive'}));
  app.get('/health/ready',async (_req,res)=> {
    await db.query("SELECT version FROM hmc.schema_migration WHERE version='002-portal'").then(r=> {
      if (!r.rows.length) throw new Error('Migration missing');
    });
    res.json({status:'ready'});
  });
  app.use('/portal-assets',express.static(path.join(__dirname,'portal-public')));
  app.get('/',(_req,res)=>res.sendFile(path.join(__dirname,'portal-public/index.html')));
  app.use(identity.load);
  app.post('/api/auth/login',identity.login);
  app.get('/api/auth/me',requireUser,(req,res)=>res.json({username:req.user.username,role:req.user.role,csrfToken:req.user.csrf_token}));
  app.post('/api/auth/logout',requireUser,csrf,identity.logout);
  app.get('/api/portal/complaints',requireUser,async (req,res)=>res.json(await service.list(req.user,req.query)));
  app.post('/api/portal/complaints',requireUser,csrf,async (req,res)=>res.status(201).json(await service.create(req.user,req.body)));
  app.get('/api/portal/complaints/:id',requireUser,async (req,res)=>res.json(await service.detail(req.user,req.params.id)));
  app.post('/api/portal/complaints/:id/actions',requireUser,csrf,async (req,res)=>res.json(await service.update(req.user,req.params.id,req.body)));
  app.get('/api/portal/staff',requireUser,async (req,res)=> {
    if (req.user.role==='student') throw new HttpError(403,'Staff access required.');
    res.json((await db.query('SELECT staff_id,name,role FROM hmc.staff ORDER BY staff_id LIMIT 200')).rows);
  });
  // The original reporting app is available only inside an authenticated admin boundary.
  app.use('/reports',requireUser,(req,_res,next)=> {
    if (req.user.role!=='admin') throw new HttpError(403,'Administrator access required.');
    next();
  }, reportingApp(db));
  app.use((_req,_res,next)=>next(new HttpError(404,'Route not found.')));
  app.use((error,_req,res,_next)=> {
    const status = error instanceof HttpError ? error.status : error.type==='entity.too.large' ? 413 : error.type==='entity.parse.failed' ? 400 : 503;
    if (status===503) logger.error({event:'portal_request_failed',code:/^[A-Z0-9]{5}$/.test(error.code||'')?error.code:'UNKNOWN'});
    res.status(status).json({error: error instanceof HttpError ? error.message : status===400?'Invalid JSON.':status===413?'Request too large.':'Service temporarily unavailable.'});
  });
  return app;
}
if (require.main === module) {
  const db = new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:5000,query_timeout:6000});
  db.on('error',()=>console.error({event:'database_connection_failed'}));
  const server = createPortal(db,{origin:process.env.APP_ORIGIN,secureCookies:process.env.COOKIE_SECURE!=='false'})
    .listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1');
  const stop=()=> { server.close(()=>db.end()); setTimeout(()=>process.exit(1),10000).unref(); };
  process.once('SIGTERM',stop); process.once('SIGINT',stop);
}
module.exports = { createPortal };
