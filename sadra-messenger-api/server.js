import 'express-async-errors';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { Server as SocketServer } from 'socket.io';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { installFeatures } from './features.js';

const { Pool } = pg;
const app = express();
const server = http.createServer(app);
const io = new SocketServer(server, { cors: { origin: true }, maxHttpBufferSize: 128 * 1024 });
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 8,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const JWT_SECRET = process.env.JWT_SECRET;
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing');
if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) throw new Error('JWT_SECRET must be at least 32 bytes');
const q = (sql, params=[]) => pool.query(sql, params);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const randomToken = () => crypto.randomBytes(48).toString('base64url');
const normalize = value => String(value ?? '').trim().toLowerCase();
const userSchema = z.string().regex(/^[a-z0-9_]{3,32}$/);
const publicUser = u => ({ id:u.id, username:u.username, displayName:u.display_name, isGuest:u.is_guest, createdAt:u.created_at });
const accessToken = (userId, sessionId) => jwt.sign({ sid:sessionId, typ:'access' }, JWT_SECRET, {
  subject:userId, expiresIn:'15m', issuer:'sadra-messenger', audience:'sadra-client'
});
async function sessionFor(user) {
  const refreshToken = randomToken();
  const expires = new Date(Date.now()+30*86400000);
  const s = await q('INSERT INTO sessions(user_id,refresh_hash,expires_at) VALUES($1,$2,$3) RETURNING id',[user.id,sha(refreshToken),expires]);
  return { user:publicUser(user), accessToken:accessToken(user.id,s.rows[0].id), refreshToken, tokenType:'Bearer', expiresIn:900 };
}
async function auth(req,res,next) {
  try {
    const [scheme,token] = String(req.headers.authorization||'').split(' ');
    if (scheme!=='Bearer'||!token) return res.status(401).json({error:'AUTH_REQUIRED'});
    const p = jwt.verify(token,JWT_SECRET,{issuer:'sadra-messenger',audience:'sadra-client'});
    if (p.typ!=='access'||!p.sid) return res.status(401).json({error:'INVALID_TOKEN'});
    const r = await q(`SELECT u.*,s.id AS session_id FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>NOW() AND u.disabled_at IS NULL`,[p.sid,p.sub]);
    if (!r.rows[0]) return res.status(401).json({error:'SESSION_EXPIRED'});
    req.user=r.rows[0]; req.sessionId=p.sid; next();
  } catch(e) { if (e.name==='JsonWebTokenError'||e.name==='TokenExpiredError') return res.status(401).json({error:'INVALID_OR_EXPIRED_TOKEN'}); next(e); }
}
async function isMember(conversationId,userId) {
  const r=await q('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2',[conversationId,userId]);
  return r.rowCount>0;
}
async function saveMessage(conversationId,senderId,body,clientMessageId) {
  const m=await q(`SELECT c.kind FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id
    WHERE c.id=$1 AND cm.user_id=$2`,[conversationId,senderId]);
  if(!m.rows[0]) { const e=new Error('NOT_A_MEMBER'); e.status=403; throw e; }
  if(m.rows[0].kind==='direct') {
    const b=await q(`SELECT 1 FROM conversation_members cm JOIN user_blocks b
      ON (b.blocker_id=$2 AND b.blocked_id=cm.user_id) OR (b.blocker_id=cm.user_id AND b.blocked_id=$2)
      WHERE cm.conversation_id=$1 AND cm.user_id<>$2 LIMIT 1`,[conversationId,senderId]);
    if(b.rowCount) { const e=new Error('USER_BLOCKED'); e.status=403; throw e; }
  }
  let r=await q(`INSERT INTO messages(conversation_id,sender_id,body,client_message_id)
    VALUES($1,$2,$3,$4) ON CONFLICT(conversation_id,sender_id,client_message_id) DO NOTHING
    RETURNING id,conversation_id,sender_id,body,created_at`,[conversationId,senderId,body,clientMessageId||null]);
  if(!r.rows[0]&&clientMessageId) r=await q('SELECT id,conversation_id,sender_id,body,created_at FROM messages WHERE conversation_id=$1 AND sender_id=$2 AND client_message_id=$3',[conversationId,senderId,clientMessageId]);
  const msg=r.rows[0];
  await q(`INSERT INTO message_receipts(message_id,user_id)
    SELECT $1,user_id FROM conversation_members WHERE conversation_id=$2 AND user_id<>$3 ON CONFLICT DO NOTHING`,[msg.id,conversationId,senderId]);
  const u=await q('SELECT username,display_name FROM users WHERE id=$1',[senderId]);
  return {...msg,sender:{username:u.rows[0].username,displayName:u.rows[0].display_name}};
}

app.disable('x-powered-by');
app.set('trust proxy',1);
app.use(helmet());
const allowed = new Set([
  ...(process.env.CORS_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean),
  process.env.RENDER_EXTERNAL_URL,
  'https://sadra-messenger-api.onrender.com'
].filter(Boolean));
app.use(cors({ origin(origin,cb) { if(!origin||allowed.has(origin)) return cb(null,true); return cb(new Error('ORIGIN_NOT_ALLOWED')); }, methods:['GET','POST','PUT','DELETE','OPTIONS'], allowedHeaders:['Authorization','Content-Type'] }));
app.use(express.json({limit:'128kb'}));
app.use(rateLimit({windowMs:60000,limit:120,standardHeaders:true,legacyHeaders:false}));
const authLimit=rateLimit({windowMs:900000,limit:12,standardHeaders:true,legacyHeaders:false});
const featureServices = installFeatures({ app, io, q, auth, authLimit, sessionFor });
app.get('/healthz',async(_req,res)=>{ try { await q('SELECT 1'); res.json({ok:true,service:'sadra-messenger-api',database:'connected'}); } catch { res.status(503).json({ok:false,database:'unavailable'}); } });
app.get('/v1',(_req,res)=>res.json({name:'NAVA MESSENGER API',version:'1.3.0',realtime:'/socket.io'}));

app.post('/v1/auth/guest',authLimit,async(req,res)=>{ const username='guest_'+crypto.randomBytes(8).toString('hex'); const r=await q('INSERT INTO users(username,display_name,is_guest) VALUES($1,$2,TRUE) RETURNING *',[username,'Guest '+username.slice(-4)]); res.status(201).json(await sessionFor(r.rows[0])); });
app.post('/v1/auth/register',authLimit,async(req,res)=>{ const s=z.object({username:z.string().transform(normalize).pipe(userSchema),password:z.string().min(12).max(72),displayName:z.string().trim().min(1).max(48).optional()}).safeParse(req.body); if(!s.success)return res.status(400).json({error:'INVALID_INPUT'}); const hash=await bcrypt.hash(s.data.password,12); try { const r=await q('INSERT INTO users(username,display_name,password_hash) VALUES($1,$2,$3) RETURNING *',[s.data.username,s.data.displayName||s.data.username,hash]); res.status(201).json(await sessionFor(r.rows[0])); } catch(e){if(e.code==='23505')return res.status(409).json({error:'USERNAME_TAKEN'});throw e;} });
app.post('/v1/auth/login',authLimit,async(req,res)=>{ const s=z.object({username:z.string().transform(normalize),password:z.string().min(1).max(72)}).safeParse(req.body); if(!s.success)return res.status(400).json({error:'INVALID_INPUT'}); const r=await q('SELECT * FROM users WHERE username=$1 AND disabled_at IS NULL',[s.data.username]); if(!r.rows[0]?.password_hash||!await bcrypt.compare(s.data.password,r.rows[0].password_hash))return res.status(401).json({error:'INVALID_CREDENTIALS'}); res.json(await sessionFor(r.rows[0])); });
app.post('/v1/auth/upgrade',auth,async(req,res)=>{ const s=z.object({username:z.string().transform(normalize).pipe(userSchema),password:z.string().min(12).max(72),displayName:z.string().trim().min(1).max(48).optional()}).safeParse(req.body); if(!s.success)return res.status(400).json({error:'INVALID_INPUT'}); if(!req.user.is_guest)return res.status(409).json({error:'NOT_GUEST'}); try { const r=await q('UPDATE users SET username=$1,display_name=$2,password_hash=$3,is_guest=FALSE WHERE id=$4 AND is_guest=TRUE RETURNING *',[s.data.username,s.data.displayName||s.data.username,await bcrypt.hash(s.data.password,12),req.user.id]); if(!r.rows[0])return res.status(409).json({error:'NOT_GUEST'}); res.json({user:publicUser(r.rows[0])}); } catch(e){if(e.code==='23505')return res.status(409).json({error:'USERNAME_TAKEN'});throw e;} });
app.post('/v1/auth/refresh',async(req,res)=>{ const token=z.string().min(40).max(200).safeParse(req.body?.refreshToken); if(!token.success)return res.status(400).json({error:'INVALID_REFRESH_TOKEN'}); const next=randomToken(); const r=await q(`UPDATE sessions SET refresh_hash=$1,expires_at=NOW()+INTERVAL '30 days'
  WHERE refresh_hash=$2 AND revoked_at IS NULL AND expires_at>NOW()
  RETURNING id,user_id`,[sha(next),sha(token.data)]); if(!r.rows[0])return res.status(401).json({error:'REFRESH_EXPIRED_OR_REVOKED'}); const u=await q('SELECT * FROM users WHERE id=$1 AND disabled_at IS NULL',[r.rows[0].user_id]); if(!u.rows[0])return res.status(401).json({error:'USER_DISABLED'}); res.json({user:publicUser(u.rows[0]),accessToken:accessToken(u.rows[0].id,r.rows[0].id),refreshToken:next,tokenType:'Bearer',expiresIn:900}); });
app.post('/v1/auth/logout',auth,async(req,res)=>{await q('UPDATE sessions SET revoked_at=NOW() WHERE id=$1',[req.sessionId]);res.status(204).end();});
app.get('/v1/me',auth,(req,res)=>res.json({user:publicUser(req.user)}));

app.get('/v1/users/:username',auth,async(req,res)=>{const r=await q('SELECT id,username,display_name,is_guest,created_at FROM users WHERE username=$1 AND disabled_at IS NULL',[normalize(req.params.username)]);if(!r.rows[0])return res.status(404).json({error:'USER_NOT_FOUND'});res.json({user:publicUser(r.rows[0])});});
app.post('/v1/users/lookup',auth,async(req,res)=>{const s=z.object({usernames:z.array(z.string().transform(normalize).pipe(userSchema)).max(100)}).safeParse(req.body);if(!s.success)return res.status(400).json({error:'INVALID_INPUT'});const names=[...new Set(s.data.usernames)];const r=await q('SELECT id,username,display_name,is_guest FROM users WHERE username=ANY($1::text[]) AND disabled_at IS NULL',[names]);res.json({users:r.rows.map(publicUser)});});
app.post('/v1/users/:id/block',auth,async(req,res)=>{if(req.params.id===req.user.id)return res.status(400).json({error:'CANNOT_BLOCK_SELF'});await q('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.user.id,req.params.id]);res.status(204).end();});
app.delete('/v1/users/:id/block',auth,async(req,res)=>{await q('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2',[req.user.id,req.params.id]);res.status(204).end();});
app.post('/v1/users/:id/report',auth,async(req,res)=>{const s=z.object({details:z.string().trim().min(10).max(1200)}).safeParse(req.body);if(!s.success||req.params.id===req.user.id)return res.status(400).json({error:'INVALID_REPORT'});const r=await q('INSERT INTO user_reports(reporter_id,reported_user_id,details) VALUES($1,$2,$3) RETURNING id,created_at',[req.user.id,req.params.id,s.data.details]);res.status(201).json({reportId:r.rows[0].id,createdAt:r.rows[0].created_at});});

app.get('/v1/conversations',auth,async(req,res)=>{const r=await q(`SELECT c.id,c.kind,c.title,c.created_at,
 (SELECT u.display_name FROM conversation_members cm2 JOIN users u ON u.id=cm2.user_id WHERE cm2.conversation_id=c.id AND cm2.user_id<>$1 ORDER BY u.display_name LIMIT 1) AS peer_name,
 (SELECT row_to_json(m) FROM (SELECT id,sender_id,body,created_at FROM messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1)m) AS last_message
 FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE cm.user_id=$1
 ORDER BY c.created_at DESC LIMIT 100`,[req.user.id]);res.json({conversations:r.rows});});
app.post('/v1/conversations/direct',auth,async(req,res)=>{const s=z.object({username:z.string().transform(normalize).pipe(userSchema)}).safeParse(req.body);if(!s.success)return res.status(400).json({error:'INVALID_INPUT'});const t=await q('SELECT id FROM users WHERE username=$1 AND disabled_at IS NULL',[s.data.username]);if(!t.rows[0])return res.status(404).json({error:'USER_NOT_FOUND'});const other=t.rows[0].id;if(other===req.user.id)return res.status(400).json({error:'CANNOT_MESSAGE_SELF'});const b=await q('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[req.user.id,other]);if(b.rowCount)return res.status(403).json({error:'USER_BLOCKED'});const [a,c]=[req.user.id,other].sort();const key=a+':'+c;const r=await q(`INSERT INTO conversations(kind,direct_key,created_by) VALUES('direct',$1,$2)
 ON CONFLICT(direct_key) DO UPDATE SET direct_key=EXCLUDED.direct_key RETURNING *`,[key,req.user.id]);await q(`INSERT INTO conversation_members(conversation_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member') ON CONFLICT DO NOTHING`,[r.rows[0].id,req.user.id,other]);res.json({conversation:r.rows[0]});});
app.post('/v1/conversations/group',auth,async(req,res)=>{const s=z.object({title:z.string().trim().min(1).max(80),usernames:z.array(z.string().transform(normalize).pipe(userSchema)).min(1).max(99)}).safeParse(req.body);if(!s.success)return res.status(400).json({error:'INVALID_INPUT'});const names=[...new Set(s.data.usernames)];const f=await q('SELECT id FROM users WHERE username=ANY($1::text[]) AND disabled_at IS NULL',[names]);if(f.rowCount!==names.length)return res.status(400).json({error:'ONE_OR_MORE_USERS_NOT_FOUND'});const c=await pool.connect();try{await c.query('BEGIN');const r=await c.query("INSERT INTO conversations(kind,title,created_by) VALUES('group',$1,$2) RETURNING *",[s.data.title,req.user.id]);for(const id of new Set([req.user.id,...f.rows.map(x=>x.id)]))await c.query('INSERT INTO conversation_members(conversation_id,user_id,role) VALUES($1,$2,$3)',[r.rows[0].id,id,id===req.user.id?'owner':'member']);await c.query('COMMIT');res.status(201).json({conversation:r.rows[0]});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}});
app.get('/v1/conversations/:id/messages',auth,async(req,res)=>{if(!await isMember(req.params.id,req.user.id))return res.status(404).json({error:'CONVERSATION_NOT_FOUND'});const limit=Math.min(Math.max(Number(req.query.limit)||50,1),100);const r=await q(`SELECT m.id,m.conversation_id,m.sender_id,m.body,m.created_at,u.username AS sender_username,u.display_name AS sender_display_name
 FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=$1 ORDER BY m.created_at DESC LIMIT $2`,[req.params.id,limit]);res.json({messages:r.rows.reverse()});});
app.post('/v1/conversations/:id/messages',auth,async(req,res)=>{const s=z.object({body:z.string().trim().min(1).max(32000),clientMessageId:z.string().uuid().optional()}).safeParse(req.body);if(!s.success)return res.status(400).json({error:'INVALID_MESSAGE'});try{const m=await saveMessage(req.params.id,req.user.id,s.data.body,s.data.clientMessageId);io.to(req.params.id).emit('message:new',m);featureServices.notifyConversationMessage(req.params.id,req.user.id,m).catch(()=>{});res.status(201).json({message:m});}catch(e){if(e.status===403)return res.status(403).json({error:e.message});throw e;}});
app.post('/v1/conversations/:id/read',auth,async(req,res)=>{if(!await isMember(req.params.id,req.user.id))return res.status(404).json({error:'CONVERSATION_NOT_FOUND'});const r=await q(`UPDATE message_receipts mr SET read_at=COALESCE(read_at,NOW()),delivered_at=COALESCE(delivered_at,NOW())
 FROM messages m WHERE mr.message_id=m.id AND m.conversation_id=$1 AND mr.user_id=$2 AND mr.read_at IS NULL`,[req.params.id,req.user.id]);io.to(req.params.id).emit('receipt:read',{conversationId:req.params.id,userId:req.user.id});res.json({updated:r.rowCount});});

io.use(async(socket,next)=>{try{const token=socket.handshake.auth?.token;if(typeof token!=='string')return next(new Error('AUTH_REQUIRED'));const p=jwt.verify(token,JWT_SECRET,{issuer:'sadra-messenger',audience:'sadra-client'});if(p.typ!=='access')return next(new Error('INVALID_TOKEN'));const r=await q('SELECT u.id,u.username,u.display_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>NOW()',[p.sid,p.sub]);if(!r.rows[0])return next(new Error('SESSION_EXPIRED'));socket.data.user=r.rows[0];next();}catch{next(new Error('INVALID_TOKEN'));}});
io.on('connection',socket=>{socket.data.window=Date.now();socket.data.count=0;socket.on('conversation:join',async({conversationId}={},cb=()=>{})=>{if(await isMember(conversationId,socket.data.user.id)){socket.join(conversationId);cb({ok:true});}else cb({ok:false,error:'NOT_A_MEMBER'});});socket.on('message:send',async(p={},cb=()=>{})=>{try{if(Date.now()-socket.data.window>60000){socket.data.window=Date.now();socket.data.count=0;}if(++socket.data.count>30)return cb({ok:false,error:'RATE_LIMITED'});const body=typeof p.body==='string'?p.body.trim():'';if(!body||body.length>32000)return cb({ok:false,error:'INVALID_MESSAGE'});const m=await saveMessage(p.conversationId,socket.data.user.id,body,p.clientMessageId);io.to(p.conversationId).emit('message:new',m);featureServices.notifyConversationMessage(p.conversationId,socket.data.user.id,m).catch(()=>{});cb({ok:true,message:m});}catch(e){cb({ok:false,error:e.status===403?e.message:'SERVER_ERROR'});}});for(const ev of ['typing:start','typing:stop'])socket.on(ev,async({conversationId}={})=>{if(await isMember(conversationId,socket.data.user.id))socket.to(conversationId).emit('typing:update',{conversationId,userId:socket.data.user.id,username:socket.data.user.username,typing:ev==='typing:start'});});});

app.use((err,req,res,next)=>{if(res.headersSent)return next(err);if(err.message==='ORIGIN_NOT_ALLOWED')return res.status(403).json({error:'ORIGIN_NOT_ALLOWED'});console.error(err.message);res.status(500).json({error:'INTERNAL_SERVER_ERROR'});});
const port=Number(process.env.PORT||10000);
server.listen(port,'0.0.0.0',()=>console.log('NAVA MESSENGER API listening on '+port));
process.on('SIGTERM',()=>server.close(()=>pool.end(()=>process.exit(0))));