-- SwampRealms accounts. Run this once in your D1 database (Console tab, or: wrangler d1 execute swampverse --remote --file=schema.sql)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,      -- lowercase, used for sign in
  display TEXT NOT NULL,          -- name as the person typed it
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  iters INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,         -- SHA-256 of the cookie value
  user_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
CREATE TABLE IF NOT EXISTS saves (
  user_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,             -- JSON: {cards, packs, crystals}
  rev INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS limits (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  first INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS delve (   -- Delve worlds backed up to the account (worker.js also creates this on first use)
  user_id TEXT NOT NULL,
  wid TEXT NOT NULL,              -- the world's id on the device that made it
  name TEXT NOT NULL,
  data TEXT NOT NULL,             -- the world save, as JSON text
  rev INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (user_id, wid)
);
CREATE TABLE IF NOT EXISTS mp_rooms (   -- open Delve multiplayer rooms (worker.js also creates this on first use)
  code TEXT PRIMARY KEY, host_id TEXT NOT NULL, host_name TEXT NOT NULL, name TEXT NOT NULL,
  pub INTEGER NOT NULL, pvp INTEGER NOT NULL, players INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS boards (   -- weekly leaderboards, e.g. the Pearl Dive Derby (worker.js also creates this on first use)
  board TEXT NOT NULL, week INTEGER NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, updated INTEGER NOT NULL,
  PRIMARY KEY (board, week, user_id)
);
-- MODERATION (worker.js also creates these on first use). Reviewed on /admin.html by the accounts listed in the ADMIN_USERS setting.
CREATE TABLE IF NOT EXISTS reports (   -- a player reported from the Play together window
  id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id TEXT NOT NULL, reporter_name TEXT NOT NULL,
  target_id TEXT,                 -- their account, or NULL if they were a guest (or deleted their account)
  target_name TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL,
  chat TEXT NOT NULL,             -- JSON list of their last chat lines, as the reporter saw them
  room TEXT NOT NULL, created INTEGER NOT NULL,
  status TEXT NOT NULL,           -- open, actioned (they were banned) or dismissed
  handled_by TEXT, handled_at INTEGER
);
CREATE INDEX IF NOT EXISTS reports_status ON reports (status, created);
CREATE TABLE IF NOT EXISTS bans (
  user_id TEXT PRIMARY KEY, name TEXT NOT NULL, reason TEXT NOT NULL,
  until INTEGER NOT NULL,         -- when it ends (ms); 0 = permanent
  created INTEGER NOT NULL, by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS appeals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL,
  status TEXT NOT NULL,           -- open, accepted (ban lifted) or denied
  reply TEXT NOT NULL DEFAULT '', handled_by TEXT, handled_at INTEGER
);
CREATE INDEX IF NOT EXISTS appeals_user ON appeals (user_id, created);
