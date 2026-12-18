import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';

const PHONE_RE = /^\+989\d{9}$/;
const KEY_RE = /^[A-Za-z0-9+/=_-]{80,1024}$/;
const normalizePhone = (value) => {
  let phone = String(value ?? '').trim()
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\s()-]/g, '');
  if (phone.startsWith('0098')) phone = '+98' + phone.slice(4);
  else if (phone.startsWith('98')) phone = '+' + phone;
  else if (phone.startsWith('09') && phone.length === 11) phone = '+98' + phone.slice(1);
  else if (phone.startsWith('9') && phone.length === 10) phone = '+98' + phone;
  return PHONE_RE.test(phone) ? phone : '';
};

async function initFirebase() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const serviceAccount = JSON.parse(raw);
    const [{ initializeApp, cert, getApps }, { getMessaging }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/messaging')
    ]);
    const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount) });
    return getMessaging(app);
  } catch (error) {
    console.error('FCM initialization failed:', error.message);
    return null;
  }
}

export function installFeatures({ app, io, q, auth, authLimit, sessionFor }) {
  const messagingPromise = initFirebase();
  const kavenegarConfigured = Boolean(process.env.KAVENEGAR_API_KEY && process.env.KAVENEGAR_VERIFY_TEMPLATE);

  const otpHash = (phone, code) => crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(phone + ':' + code).digest('hex');

  async function sendKavenegarOtp(phone, code) {
    const key = process.env.KAVENEGAR_API_KEY;
    const template = process.env.KAVENEGAR_VERIFY_TEMPLATE;
    const receptor = '0' + phone.slice(3);
    const query = new URLSearchParams({ receptor, token: code, template });
    const url = 'https://api.kavenegar.com/v1/' + encodeURIComponent(key) +
      '/verify/lookup.json?' + query.toString();
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.return?.status !== 200) {
      const error = new Error('KAVENEGAR_ERROR');
      error.providerCode = data.return?.status || response.status;
      throw error;
    }
    return data;
  }

  app.post('/v1/auth/phone/start', authLimit, async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    if (!PHONE_RE.test(phone)) return res.status(400).json({ error: 'PHONE_MUST_BE_E164' });
    if (!kavenegarConfigured) return res.status(503).json({ error: 'PHONE_OTP_NOT_CONFIGURED', provider: 'kavenegar' });
    try {
      const previous = await q('SELECT last_sent_at FROM phone_otps WHERE phone_e164=$1', [phone]);
      if (previous.rows[0] && Date.now() - new Date(previous.rows[0].last_sent_at).getTime() < 60000) {
        return res.status(429).json({ error: 'OTP_COOLDOWN' });
      }
      const code = String(crypto.randomInt(100000, 1000000));
      await sendKavenegarOtp(phone, code);
      await q(
        'INSERT INTO phone_otps(phone_e164,code_hash,attempts,expires_at,last_sent_at) ' +
        "VALUES($1,$2,0,NOW()+INTERVAL '5 minutes',NOW()) " +
        'ON CONFLICT(phone_e164) DO UPDATE SET code_hash=EXCLUDED.code_hash,attempts=0, ' +
        'expires_at=EXCLUDED.expires_at,last_sent_at=EXCLUDED.last_sent_at',
        [phone, otpHash(phone, code)]
      );
      return res.status(202).json({ status: 'pending', channel: 'sms', maskedPhone: phone.slice(0, 5) + '******' + phone.slice(-2) });
    } catch (error) {
      console.error('Kavenegar OTP send failed:', error.providerCode || error.message);
      return res.status(502).json({ error: 'OTP_SEND_FAILED' });
    }
  });

  app.post('/v1/auth/phone/verify', authLimit, async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const code = String(req.body?.code ?? '').trim();
    if (!PHONE_RE.test(phone) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'INVALID_PHONE_OR_CODE' });
    }
    if (!kavenegarConfigured) return res.status(503).json({ error: 'PHONE_OTP_NOT_CONFIGURED', provider: 'kavenegar' });
    const saved = await q('SELECT code_hash,attempts,expires_at FROM phone_otps WHERE phone_e164=$1', [phone]);
    if (!saved.rows[0] || new Date(saved.rows[0].expires_at).getTime() <= Date.now()) {
      return res.status(401).json({ error: 'OTP_EXPIRED' });
    }
    if (saved.rows[0].attempts >= 5) return res.status(429).json({ error: 'OTP_TOO_MANY_ATTEMPTS' });
    const expected = Buffer.from(saved.rows[0].code_hash, 'hex');
    const supplied = Buffer.from(otpHash(phone, code), 'hex');
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
      await q('UPDATE phone_otps SET attempts=attempts+1 WHERE phone_e164=$1', [phone]);
      return res.status(401).json({ error: 'OTP_NOT_APPROVED' });
    }
    await q('DELETE FROM phone_otps WHERE phone_e164=$1', [phone]);
    try {
      const username = 'phone_' + crypto.createHash('sha256').update(phone).digest('hex').slice(0, 20);
      const user = await q(
        'INSERT INTO users(username,display_name,phone_e164,phone_verified_at) VALUES($1,$2,$3,NOW()) ' +
        'ON CONFLICT (phone_e164) WHERE phone_e164 IS NOT NULL DO UPDATE SET phone_verified_at=NOW() RETURNING *',
        [username, 'کاربر ' + phone.slice(-4), phone]
      );
      return res.json(await sessionFor(user.rows[0]));
    } catch (error) {
      console.error('OTP account creation failed:', error.message);
      return res.status(500).json({ error: 'OTP_ACCOUNT_FAILED' });
    }
  });

  app.post('/v1/contacts/lookup', auth, async (req, res) => {
    const raw = Array.isArray(req.body?.numbers) ? req.body.numbers : null;
    if (!raw || raw.length > 300) return res.status(400).json({ error: 'INVALID_CONTACT_LIST' });
    const numbers = [...new Set(raw.map(normalizePhone))];
    if (numbers.some(number => !PHONE_RE.test(number))) return res.status(400).json({ error: 'ALL_NUMBERS_MUST_BE_E164' });
    if (numbers.length === 0) return res.json({ users: [] });
    const result = await q(`SELECT u.id,u.username,u.display_name,u.phone_e164
      FROM users u WHERE u.phone_e164=ANY($1::text[]) AND u.phone_verified_at IS NOT NULL
      AND u.disabled_at IS NULL AND u.id<>$2
      AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
        (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$2))
      ORDER BY u.display_name LIMIT 300`, [numbers, req.user.id]);
    return res.json({ users: result.rows.map(user => ({
      id: user.id, username: user.username, displayName: user.display_name, phone: user.phone_e164
    })) });
  });

  app.put('/v1/me/e2ee-key', auth, async (req, res) => {
    const publicKey = String(req.body?.publicKey ?? '');
    if (!KEY_RE.test(publicKey)) return res.status(400).json({ error: 'INVALID_PUBLIC_KEY' });
    await q('UPDATE users SET identity_public_key=$1 WHERE id=$2', [publicKey, req.user.id]);
    return res.json({ ok: true, keyPublished: true });
  });

  app.get('/v1/conversations/:id/members', auth, async (req, res) => {
    const member = await q('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2', [req.params.id, req.user.id]);
    if (!member.rowCount) return res.status(404).json({ error: 'CONVERSATION_NOT_FOUND' });
    const result = await q(`SELECT u.id,u.username,u.display_name,u.identity_public_key
      FROM conversation_members cm JOIN users u ON u.id=cm.user_id
      WHERE cm.conversation_id=$1 ORDER BY u.created_at`, [req.params.id]);
    return res.json({ members: result.rows.map(user => ({
      id: user.id, username: user.username, displayName: user.display_name,
      identityPublicKey: user.identity_public_key
    })) });
  });

  app.post('/v1/me/push-token', auth, async (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    if (token.length < 20 || token.length > 4096) return res.status(400).json({ error: 'INVALID_PUSH_TOKEN' });
    await q(`INSERT INTO push_tokens(user_id,token,platform) VALUES($1,$2,'android')
      ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,updated_at=NOW()`, [req.user.id, token]);
    return res.status(204).end();
  });

  app.delete('/v1/me/push-token', auth, async (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    if (!token) return res.status(400).json({ error: 'INVALID_PUSH_TOKEN' });
    await q('DELETE FROM push_tokens WHERE user_id=$1 AND token=$2', [req.user.id, token]);
    return res.status(204).end();
  });

  app.get('/v1/calls/pending', auth, async (req, res) => {
    const result = await q(`SELECT cs.id,cs.conversation_id,cs.caller_id,cs.offer,cs.caller_candidates,
      u.username AS caller_username FROM call_sessions cs JOIN users u ON u.id=cs.caller_id
      WHERE cs.callee_id=$1 AND cs.status='ringing' AND cs.expires_at>NOW()
      ORDER BY cs.created_at DESC LIMIT 10`, [req.user.id]);
    return res.json({ calls: result.rows.map(row => ({
      callId: row.id, conversationId: row.conversation_id, fromUserId: row.caller_id,
      fromUsername: row.caller_username, description: row.offer, candidates: row.caller_candidates || []
    })) });
  });

  app.get('/v1/calls/:id', auth, async (req, res) => {
    const result = await q(`SELECT cs.* FROM call_sessions cs
      WHERE cs.id=$1 AND (cs.caller_id=$2 OR cs.callee_id=$2)`, [req.params.id, req.user.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'CALL_NOT_FOUND' });
    const row = result.rows[0];
    return res.json({ call: {
      callId: row.id, conversationId: row.conversation_id, callerId: row.caller_id,
      calleeId: row.callee_id, description: row.offer, answer: row.answer,
      callerCandidates: row.caller_candidates, calleeCandidates: row.callee_candidates,
      status: row.status, expiresAt: row.expires_at
    } });
  });

  app.get('/v1/rtc-config', auth, (_req, res) => {
    const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
      iceServers.push({
        urls: process.env.TURN_URL.split(',').map(value => value.trim()).filter(Boolean),
        username: process.env.TURN_USERNAME,
        credential: process.env.TURN_CREDENTIAL
      });
    }
    res.json({ iceServers, turnConfigured: iceServers.length > 1 });
  });

  async function sendPushToUsers(userIds, title, body, data = {}) {
    if (userIds.length === 0) return;
    const messaging = await messagingPromise;
    if (!messaging) return;
    const tokens = await q('SELECT token FROM push_tokens WHERE user_id=ANY($1::uuid[])', [userIds]);
    for (let offset = 0; offset < tokens.rows.length; offset += 500) {
      const batch = tokens.rows.slice(offset, offset + 500).map(row => row.token);
      try {
        const result = await messaging.sendEachForMulticast({
          tokens: batch,
          data: Object.fromEntries(Object.entries({ ...data, title, body }).map(([key, value]) => [key, String(value)])),
          android: { priority: 'high', notification: { channelId: 'sadra_messages' } }
        });
        const invalid = result.responses.map((item, index) => ({ item, token: batch[index] }))
          .filter(({ item }) => !item.success && ['messaging/invalid-registration-token', 'messaging/registration-token-not-registered'].includes(item.error?.code))
          .map(({ token }) => token);
        if (invalid.length) await q('DELETE FROM push_tokens WHERE token=ANY($1::text[])', [invalid]);
      } catch (error) { console.error('FCM send failed:', error.message); }
    }
  }

  async function notifyConversationMessage(conversationId, senderId, message) {
    const members = await q('SELECT user_id FROM conversation_members WHERE conversation_id=$1 AND user_id<>$2', [conversationId, senderId]);
    await sendPushToUsers(members.rows.map(row => row.user_id), 'پیام جدید در نوا', 'برای مشاهده پیام وارد نوا شوید', {
      conversationId, messageId: message.id, type: 'message'
    });
  }

  const callEvents = ['call:offer', 'call:answer', 'call:ice', 'call:end', 'call:reject'];
  io.on('connection', socket => {
    const self = socket.data.user;
    socket.join(`user:${self.id}`);
    for (const eventName of callEvents) {
      socket.on(eventName, async (payload = {}, callback = () => {}) => {
        try {
          const conversationId = String(payload.conversationId || '');
          const recipientId = String(payload.recipientId || '');
          const callId = String(payload.callId || '');
          if (!conversationId || !recipientId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId)) return callback({ ok: false, error: 'INVALID_CALL_SIGNAL' });
          const members = await q(`SELECT user_id FROM conversation_members
            WHERE conversation_id=$1 AND user_id=ANY($2::uuid[])`, [conversationId, [self.id, recipientId]]);
          if (members.rowCount !== 2) return callback({ ok: false, error: 'CALL_NOT_ALLOWED' });
          const relay = { ...payload, conversationId, callId, fromUserId: self.id, fromUsername: self.username };
          delete relay.recipientId;
          if (eventName === 'call:offer') {
            if (self.id === recipientId || !payload.description?.sdp || payload.description.sdp.length > 20000) return callback({ ok: false, error: 'INVALID_CALL_OFFER' });
            await q(`INSERT INTO call_sessions(id,conversation_id,caller_id,callee_id,offer,status,expires_at)
              VALUES($1,$2,$3,$4,$5::jsonb,'ringing',NOW()+INTERVAL '2 minutes')
              ON CONFLICT(id) DO UPDATE SET offer=EXCLUDED.offer,updated_at=NOW(),status='ringing',expires_at=NOW()+INTERVAL '2 minutes'
              WHERE call_sessions.caller_id=EXCLUDED.caller_id AND call_sessions.callee_id=EXCLUDED.callee_id`,
              [callId, conversationId, self.id, recipientId, JSON.stringify(payload.description)]);
          } else if (eventName === 'call:answer') {
            if (!payload.description?.sdp || payload.description.sdp.length > 20000) return callback({ ok: false, error: 'INVALID_CALL_ANSWER' });
            await q(`UPDATE call_sessions SET answer=$2::jsonb,status='active',updated_at=NOW()
              WHERE id=$1 AND callee_id=$3 AND caller_id=$4 AND status='ringing'`,
              [callId, JSON.stringify(payload.description), self.id, recipientId]);
          } else if (eventName === 'call:ice') {
            const candidate = payload.candidate;
            if (!candidate?.sdp || candidate.sdp.length > 4096) return callback({ ok: false, error: 'INVALID_ICE_CANDIDATE' });
            const call = await q('SELECT caller_id,callee_id FROM call_sessions WHERE id=$1 AND conversation_id=$2',[callId,conversationId]);
            if (!call.rows[0] || ![call.rows[0].caller_id,call.rows[0].callee_id].includes(self.id)) return callback({ ok: false, error: 'CALL_NOT_ALLOWED' });
            const column = self.id === call.rows[0].caller_id ? 'caller_candidates' : 'callee_candidates';
            await q(`UPDATE call_sessions SET ${column}=${column} || $2::jsonb,updated_at=NOW() WHERE id=$1`, [callId, JSON.stringify([candidate])]);
          } else if (eventName === 'call:end' || eventName === 'call:reject') {
            await q(`UPDATE call_sessions SET status=$2,updated_at=NOW()
              WHERE id=$1 AND conversation_id=$3 AND (caller_id=$4 OR callee_id=$4)`,
              [callId, eventName === 'call:end' ? 'ended' : 'rejected', conversationId, self.id]);
          }
          io.to(`user:${recipientId}`).emit(eventName, relay);
          callback({ ok: true });
          if (eventName === 'call:offer') {
            await sendPushToUsers([recipientId], 'تماس ورودی نوا', 'برای پاسخ‌دادن نوا را باز کنید', {
              type: 'incoming_call', conversationId, callId, fromUserId: self.id
            });
          }
        } catch (error) {
          console.error('Call relay failed:', error.message);
          callback({ ok: false, error: 'CALL_RELAY_FAILED' });
        }
      });
    }
  });


  // Public, name-based live rooms (messages are stored in Postgres).
  const roomsReady = q(
    "CREATE TABLE IF NOT EXISTS public_rooms (" +
    "id UUID PRIMARY KEY DEFAULT gen_random_uuid(), " +
    "room_name VARCHAR(48) NOT NULL, room_key VARCHAR(100) NOT NULL UNIQUE, " +
    "created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, " +
    "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); " +
    "CREATE TABLE IF NOT EXISTS public_room_members (" +
    "room_id UUID NOT NULL REFERENCES public_rooms(id) ON DELETE CASCADE, " +
    "user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, " +
    "display_name VARCHAR(24) NOT NULL, joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), " +
    "PRIMARY KEY(room_id,user_id)); " +
    "CREATE TABLE IF NOT EXISTS public_room_messages (" +
    "id UUID PRIMARY KEY DEFAULT gen_random_uuid(), " +
    "room_id UUID NOT NULL REFERENCES public_rooms(id) ON DELETE CASCADE, " +
    "sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, " +
    "sender_name VARCHAR(24) NOT NULL, body VARCHAR(2000) NOT NULL CHECK(length(trim(body))>0), " +
    "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); " +
    "CREATE INDEX IF NOT EXISTS public_room_messages_page_idx ON public_room_messages(room_id,created_at DESC); " +
    "CREATE INDEX IF NOT EXISTS public_room_members_user_idx ON public_room_members(user_id,room_id)"
  ).then(() => true).catch(error => {
    console.error('Public room database setup failed:', error.message);
    return false;
  });

  const cleanRoomName = value => {
    const name = String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ');
    if ([...name].length < 2 || [...name].length > 48 || !/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(name)) return null;
    return { name, key: name.toLowerCase() };
  };
  const cleanRoomDisplayName = value => {
    const name = String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ');
    if ([...name].length < 2 || [...name].length > 24 || !/^[\p{L}\p{N}_ .-]+$/u.test(name)) return null;
    return name;
  };
  const roomIdIsValid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));

  app.get('/rooms', async (_req, res, next) => {
    try {
      const nonce = crypto.randomBytes(18).toString('base64');
      const html = await readFile(new URL('./room-chat.html', import.meta.url), 'utf8');
      res.setHeader('Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'nonce-" + nonce +
        "'; style-src 'self' 'nonce-" + nonce +
        "'; connect-src 'self' ws: wss:; img-src 'self' data:; font-src 'self' data:; " +
        "object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
      res.type('html').send(html.replaceAll('__NONCE__', nonce));
    } catch (error) { next(error); }
  });

  app.post('/v1/rooms', auth, async (req, res) => {
    if (!await roomsReady) return res.status(503).json({ error: 'ROOMS_UNAVAILABLE' });
    const room = cleanRoomName(req.body?.roomName);
    const displayName = cleanRoomDisplayName(req.body?.displayName);
    if (!room || !displayName) return res.status(400).json({ error: 'INVALID_ROOM_OR_NAME' });
    try {
      const created = await q(
        'INSERT INTO public_rooms(room_name,room_key,created_by) VALUES($1,$2,$3) RETURNING id,room_name AS name,created_at',
        [room.name, room.key, req.user.id]
      );
      await q(
        'INSERT INTO public_room_members(room_id,user_id,display_name) VALUES($1,$2,$3)',
        [created.rows[0].id, req.user.id, displayName]
      );
      return res.status(201).json({ room: created.rows[0] });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'ROOM_EXISTS' });
      throw error;
    }
  });

  app.post('/v1/rooms/join', auth, async (req, res) => {
    if (!await roomsReady) return res.status(503).json({ error: 'ROOMS_UNAVAILABLE' });
    const room = cleanRoomName(req.body?.roomName);
    const displayName = cleanRoomDisplayName(req.body?.displayName);
    if (!room || !displayName) return res.status(400).json({ error: 'INVALID_ROOM_OR_NAME' });
    const found = await q(
      'SELECT id,room_name AS name,created_at FROM public_rooms WHERE room_key=$1',
      [room.key]
    );
    if (!found.rows[0]) return res.status(404).json({ error: 'ROOM_NOT_FOUND' });
    const member = await q(
      'SELECT 1 FROM public_room_members WHERE room_id=$1 AND user_id=$2',
      [found.rows[0].id, req.user.id]
    );
    if (!member.rowCount) {
      const count = await q('SELECT COUNT(*)::int AS count FROM public_room_members WHERE room_id=$1', [found.rows[0].id]);
      if (count.rows[0].count >= 100) return res.status(409).json({ error: 'ROOM_FULL' });
    }
    await q(
      'INSERT INTO public_room_members(room_id,user_id,display_name) VALUES($1,$2,$3) ' +
      'ON CONFLICT(room_id,user_id) DO UPDATE SET display_name=EXCLUDED.display_name,joined_at=NOW()',
      [found.rows[0].id, req.user.id, displayName]
    );
    return res.json({ room: found.rows[0] });
  });

  app.get('/v1/rooms/:id/messages', auth, async (req, res) => {
    if (!await roomsReady) return res.status(503).json({ error: 'ROOMS_UNAVAILABLE' });
    if (!roomIdIsValid(req.params.id)) return res.status(400).json({ error: 'INVALID_ROOM' });
    const member = await q(
      'SELECT 1 FROM public_room_members WHERE room_id=$1 AND user_id=$2',
      [req.params.id, req.user.id]
    );
    if (!member.rowCount) return res.status(403).json({ error: 'NOT_A_ROOM_MEMBER' });
    const result = await q(
      'SELECT id,sender_id AS "senderId",sender_name AS "senderName",body,created_at AS "createdAt" ' +
      'FROM public_room_messages WHERE room_id=$1 ORDER BY created_at DESC LIMIT 60',
      [req.params.id]
    );
    return res.json({ messages: result.rows.reverse() });
  });

  io.on('connection', socket => {
    socket.data.publicRoomWindow = Date.now();
    socket.data.publicRoomCount = 0;
    socket.on('public-room:join', async (payload = {}, callback = () => {}) => {
      const reply = typeof callback === 'function' ? callback : () => {};
      try {
        if (!await roomsReady) return reply({ ok: false, error: 'ROOMS_UNAVAILABLE' });
        const roomId = String(payload?.roomId || '');
        if (!roomIdIsValid(roomId)) return reply({ ok: false, error: 'INVALID_ROOM' });
        const member = await q(
          'SELECT 1 FROM public_room_members WHERE room_id=$1 AND user_id=$2',
          [roomId, socket.data.user.id]
        );
        if (!member.rowCount) return reply({ ok: false, error: 'NOT_A_ROOM_MEMBER' });
        const channel = 'public-room:' + roomId;
        await socket.join(channel);
        reply({ ok: true });
        const count = io.sockets.adapter.rooms.get(channel)?.size || 1;
        io.to(channel).emit('public-room:presence', { count });
      } catch (error) {
        console.error('Public room join failed:', error.message);
        reply({ ok: false, error: 'SERVER_ERROR' });
      }
    });
    socket.on('public-room:message', async (payload = {}, callback = () => {}) => {
      const reply = typeof callback === 'function' ? callback : () => {};
      try {
        if (!await roomsReady) return reply({ ok: false, error: 'ROOMS_UNAVAILABLE' });
        const roomId = String(payload?.roomId || '');
        if (!roomIdIsValid(roomId)) return reply({ ok: false, error: 'INVALID_ROOM' });
        const channel = 'public-room:' + roomId;
        if (!socket.rooms.has(channel)) return reply({ ok: false, error: 'NOT_IN_ROOM' });
        const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
        if (!body || body.length > 2000) return reply({ ok: false, error: 'INVALID_MESSAGE' });
        if (Date.now() - socket.data.publicRoomWindow > 60000) {
          socket.data.publicRoomWindow = Date.now();
          socket.data.publicRoomCount = 0;
        }
        if (++socket.data.publicRoomCount > 20) return reply({ ok: false, error: 'RATE_LIMITED' });
        const inserted = await q(
          'INSERT INTO public_room_messages(room_id,sender_id,sender_name,body) ' +
          'SELECT $1,$2,display_name,$3 FROM public_room_members WHERE room_id=$1 AND user_id=$2 ' +
          'RETURNING id,sender_name AS "senderName",body,created_at AS "createdAt"',
          [roomId, socket.data.user.id, body]
        );
        if (!inserted.rows[0]) return reply({ ok: false, error: 'NOT_A_ROOM_MEMBER' });
        const message = { ...inserted.rows[0], senderId: socket.data.user.id };
        io.to(channel).emit('public-room:message', message);
        reply({ ok: true });
      } catch (error) {
        console.error('Public room message failed:', error.message);
        reply({ ok: false, error: 'SERVER_ERROR' });
      }
    });
    socket.on('disconnecting', () => {
      for (const channel of socket.rooms) {
        if (!channel.startsWith('public-room:')) continue;
        const count = Math.max(0, (io.sockets.adapter.rooms.get(channel)?.size || 1) - 1);
        socket.to(channel).emit('public-room:presence', { count });
      }
    });
  });

  return { notifyConversationMessage, isPushConfigured: async () => Boolean(await messagingPromise), isOtpConfigured: () => kavenegarConfigured };
}
