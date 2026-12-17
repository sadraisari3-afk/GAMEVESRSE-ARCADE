CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 username VARCHAR(32) NOT NULL UNIQUE,
 display_name VARCHAR(48) NOT NULL,
 password_hash TEXT,
 is_guest BOOLEAN NOT NULL DEFAULT FALSE,
 disabled_at TIMESTAMPTZ,
 phone_e164 VARCHAR(16),
 phone_verified_at TIMESTAMPTZ,
 identity_public_key TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_e164 VARCHAR(16);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS identity_public_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_e164_unique ON users(phone_e164) WHERE phone_e164 IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 refresh_hash CHAR(64) NOT NULL UNIQUE,
 expires_at TIMESTAMPTZ NOT NULL,
 revoked_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS conversations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 kind TEXT NOT NULL CHECK(kind IN ('direct','group')),
 title VARCHAR(80),
 direct_key TEXT UNIQUE,
 created_by UUID NOT NULL REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversation_members (
 conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL DEFAULT 'member',
 PRIMARY KEY(conversation_id,user_id)
);
CREATE INDEX IF NOT EXISTS conversation_members_user_idx ON conversation_members(user_id,conversation_id);

CREATE TABLE IF NOT EXISTS messages (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 sender_id UUID NOT NULL REFERENCES users(id),
 client_message_id UUID,
 body VARCHAR(32000) NOT NULL CHECK(length(trim(body))>0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(conversation_id,sender_id,client_message_id)
);
ALTER TABLE messages ALTER COLUMN body TYPE VARCHAR(32000);
CREATE INDEX IF NOT EXISTS messages_page_idx ON messages(conversation_id,created_at DESC);

CREATE TABLE IF NOT EXISTS message_receipts (
 message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 delivered_at TIMESTAMPTZ,
 read_at TIMESTAMPTZ,
 PRIMARY KEY(message_id,user_id)
);

CREATE TABLE IF NOT EXISTS user_blocks (
 blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(blocker_id,blocked_id),
 CHECK(blocker_id<>blocked_id)
);
CREATE TABLE IF NOT EXISTS user_reports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 reported_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 details VARCHAR(1200) NOT NULL,
 status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewing','closed')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(reporter_id<>reported_user_id)
);

CREATE TABLE IF NOT EXISTS push_tokens (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE,
 platform TEXT NOT NULL DEFAULT 'android',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens(user_id);

CREATE TABLE IF NOT EXISTS call_sessions (
 id UUID PRIMARY KEY,
 conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 caller_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 callee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 offer JSONB NOT NULL,
 answer JSONB,
 caller_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
 callee_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
 status TEXT NOT NULL DEFAULT 'ringing' CHECK(status IN ('ringing','active','rejected','ended','expired')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '2 minutes',
 CHECK(caller_id<>callee_id)
);
CREATE INDEX IF NOT EXISTS call_sessions_callee_idx ON call_sessions(callee_id,status,expires_at);


CREATE TABLE IF NOT EXISTS phone_otps (
 phone_e164 VARCHAR(16) PRIMARY KEY,
 code_hash CHAR(64) NOT NULL,
 attempts SMALLINT NOT NULL DEFAULT 0,
 expires_at TIMESTAMPTZ NOT NULL,
 last_sent_at TIMESTAMPTZ NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
