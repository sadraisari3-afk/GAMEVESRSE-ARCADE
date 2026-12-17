import crypto from 'node:crypto';

const PHONE_RE = /^\\+[1-9]\\d{7,14}$/;
const KEY_RE = /^[A-Za-z0-9+/=_-]{80,1024}$/;
const normalizePhone = (value) => String(value ?? '').replace(/[\\s()-]/g, '');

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
  const twilioConfigured = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_VERIFY_SERVICE_SID
  );

  async function twilioVerify(path, fields) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const service = process.env.TWILIO_VERIFY_SERVICE_SID;
    const basic = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const response = await fetch(`https://verify.twilio.com/v2/Services/${service}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error('SMS_PROVIDER_ERROR');
      error.providerCode = data.code || response.status;
      throw error;
    }
    return data;
  }

  app.post('/v1/auth/phone/start', authLimit, async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    if (!PHONE_RE.test(phone)) return res.status(400).json({ error: 'PHONE_MUST_BE_E164' });
    if (!twilioConfigured) return res.status(503).json({ error: 'PHONE_OTP_NOT_CONFIGURED' });
    try {
      const result = await twilioVerify('Verifications', { To: phone, Channel: 'sms' });
      return res.status(202).json({ status: result.status, channel: result.channel || 'sms' });
    } catch (error) {
      console.error('OTP start failed:', error.providerCode || error.message);
      return res.status(502).json({ error: 'OTP_SEND_FAILED' });
    }
  });

  app.post('/v1/auth/phone/verify', authLimit, async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const code = String(req.body?.code ?? '').trim();
    if (!PHONE_RE.test(phone) || !/^\\d{4,10}$/.test(code)) {
      return res.status(400).json({ error: 'INVALID_PHONE_OR_CODE' });
    }
    if (!twilioConfigured) return res.status(503).json({ error: 'PHONE_OTP_NOT_CONFIGURED' });
    try {
      const result = await twilioVerify('VerificationCheck', { To: phone, Code: code });
      if (result.status !== 'approved') return res.status(401).json({ error: 'OTP_NOT_APPROVED' });
      const username = `phone_${crypto.createHash('sha256').update(phone).digest('hex').slice(0, 20)}`;
      const user = await q(`INSERT INTO users(username,display_name,phone_e164,phone_verified_at)
        VALUES($1,$2,$3,NOW())
        ON CONFLICT (phone_e164) WHERE phone_e164 IS NOT NULL
        DO UPDATE SET phone_verified_at=NOW()
        RETURNING *`, [username, `کاربر ${phone.slice(-4)}`, phone]);
      return res.json(await sessionFor(user.rows[0]));
    } catch (error) {
      console.error('OTP verify failed:', error.providerCode || error.message);
      return res.status(502).json({ error: 'OTP_VERIFY_FAILED' });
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
    await sendPushToUsers(members.rows.map(row => row.user_id), 'پیام جدید در صدرا', 'برای مشاهده پیام وارد صدرا شوید', {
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
            await sendPushToUsers([recipientId], 'تماس ورودی صدرا', 'برای پاسخ‌دادن صدرا را باز کنید', {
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

  return { notifyConversationMessage, isPushConfigured: async () => Boolean(await messagingPromise), isOtpConfigured: () => twilioConfigured };
}
