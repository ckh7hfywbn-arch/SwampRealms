-- Run this ONLY on the swampverse-test database, never on the live swampverse database.
-- It marks the database as a test database. Preview links (SV_ENV = "preview") refuse to use any database without this mark,
-- so a preview can never read or write the live accounts and saves, even if it is pointed at the live database by mistake.
CREATE TABLE IF NOT EXISTS sv_env (k TEXT PRIMARY KEY, v TEXT NOT NULL);
INSERT OR REPLACE INTO sv_env (k, v) VALUES ('env', 'test');
