-- LAND VIEW isolated authentication staging schema.
-- No password hashes, tokens or user records are included in this repository.
-- Apply only to landview-auth-staging, not the business database.
CREATE TABLE IF NOT EXISTS auth_credentials (
 user_key TEXT PRIMARY KEY NOT NULL,
 auth_user_id TEXT UNIQUE NOT NULL,
 normalized_username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL CHECK(length(password_hash)=60),
 role TEXT NOT NULL CHECK(role IN ('admin','manager','employee','client')),
 full_name TEXT NOT NULL,
 employee_code TEXT,
 project_ids TEXT,
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 must_change_password INTEGER NOT NULL CHECK(must_change_password IN (0,1)),
 confirmed INTEGER NOT NULL CHECK(confirmed IN (0,1)),
 credential_version INTEGER NOT NULL DEFAULT 1 CHECK(credential_version>0)
);
CREATE TABLE IF NOT EXISTS auth_sessions (
 id TEXT PRIMARY KEY NOT NULL,
 user_key TEXT NOT NULL REFERENCES auth_credentials(user_key),
 access_token_hash TEXT UNIQUE NOT NULL CHECK(length(access_token_hash)=64),
 refresh_token_hash TEXT UNIQUE NOT NULL CHECK(length(refresh_token_hash)=64),
 credential_version INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 refresh_expires_at INTEGER NOT NULL CHECK(refresh_expires_at>=expires_at),
 revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS auth_sessions_user_idx
 ON auth_sessions(user_key, revoked_at, expires_at);
CREATE TABLE IF NOT EXISTS auth_login_throttle (
 bucket_hash TEXT PRIMARY KEY NOT NULL CHECK(length(bucket_hash)=64),
 failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK(failed_attempts>=0),
 window_started_at INTEGER NOT NULL,
 locked_until INTEGER
);
-- Do not expose credential hashes to the billing worker or browser.
-- Before connecting an auth worker, implement and test bcrypt verification,
-- rate limiting, atomic rotating refresh tokens, session revocation, role
-- and project authorization, password changes/recovery, and legacy login parity.

CREATE TABLE auth_request_nonces (nonce TEXT PRIMARY KEY NOT NULL CHECK(length(nonce)=32), expires_at INTEGER NOT NULL);
CREATE INDEX auth_request_nonces_expiry ON auth_request_nonces(expires_at);
