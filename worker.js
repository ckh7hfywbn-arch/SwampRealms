// ===== SwampRealms accounts API: Cloudflare Worker + D1 =====
// Handles only /api/* (see run_worker_first in wrangler.jsonc). Everything else is served as static files.
// Username + password sign in, a session cookie, and one cloud save per account.

import "./chatfilter.js";   // the chat word filter (SVFilter), shared with the game
const SVF = globalThis.SVFilter;

const enc = new TextEncoder();
const SESSION_DAYS = 30;
const ITER = 100000;          // Cloudflare Workers allows at most 100,000 PBKDF2 iterations
const MAX_SAVE = 200000;      // largest cloud save, in characters of JSON
const MAX_DELVE = 900000;     // largest Adventure world save, in characters (a heavily built world is ~100-300k)
const MAX_DELVE_WORLDS = 12;  // Adventure worlds kept in the cloud per account
const COOKIE = "sv_session";
const LOGIN_WINDOW = 15 * 60 * 1000;
// Wrong-password limits, all per 15 minutes:
//   8 per username from one IP  (a normal player who forgot their password)
//   40 per IP across all names  (stops one person trying passwords on many accounts)
//   60 per username from all IPs (stops a spread-out attack on one account, but is high enough that one stranger can't lock you out)
const LOGIN_MAX_NAME_IP = 8, LOGIN_MAX_IP = 40, LOGIN_MAX_NAME = 60;
const REG_MAX = 10, REG_WINDOW = 60 * 60 * 1000;      // 10 new accounts per IP per hour

// ---- itch.io (and other embedded copies of the game) ----
// The game on itch.io runs in an iframe on *.itch.zone, a different site from this Worker, so browsers won't send our cookie there.
// Instead those requests sign in with a token: login/register hand one back (when the request comes from an allowed outside origin),
// and the game sends it as "Authorization: Bearer <token>" (or ?t=<token> for the multiplayer WebSocket). Same sessions table as the cookie.
// The app builds (Steam desktop app and the iOS / Android apps, see apps/README.md) load the game from inside the app, so their pages
// have these fixed origins and sign in with a token the same way. Exact matches only.
const EXTERNAL = [/^https:\/\/([a-z0-9-]+\.)*itch\.zone$/i, /^https:\/\/([a-z0-9-]+\.)*itch\.io$/i,
  /^capacitor:\/\/localhost$/, /^https:\/\/localhost$/, /^app:\/\/swamprealms$/];
const externalOrigin = req => { const o = req.headers.get("origin") || ""; return o && EXTERNAL.some(r => r.test(o)) ? o : ""; };
const corsHeaders = origin => origin ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS", "access-control-max-age": "86400", "vary": "Origin" } : {};
function bearer(req, url) {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (m) return m[1];
  const t = url && url.searchParams.get("t");
  return t && /^[a-f0-9]{64}$/i.test(t) ? t : "";
}

const json = (o, status = 200, headers = {}) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", ...headers }
  });

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const toB64 = u8 => { let s = ""; u8.forEach(b => (s += String.fromCharCode(b))); return btoa(s); };
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha256 = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

async function pbkdf2(password, salt, iters) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iters }, key, 256));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
function getCookie(req, name) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : "";
}
function setCookie(url, value, maxAge) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`;
}

// ---- simple rate limiting kept in D1 ----
async function blocked(db, key, max, windowMs) {
  const r = await db.prepare("SELECT n, first FROM limits WHERE k = ?").bind(key).first();
  return !!r && Date.now() - r.first < windowMs && r.n >= max;
}
async function hit(db, key, windowMs) {
  const now = Date.now();
  const r = await db.prepare("SELECT n, first FROM limits WHERE k = ?").bind(key).first();
  if (!r || now - r.first >= windowMs)
    await db.prepare("INSERT OR REPLACE INTO limits (k, n, first) VALUES (?, 1, ?)").bind(key, now).run();
  else
    await db.prepare("UPDATE limits SET n = n + 1 WHERE k = ?").bind(key).run();
}
const unhit = (db, key) => db.prepare("DELETE FROM limits WHERE k = ?").bind(key).run();

// ---- sessions ----
async function startSession(db, url, userId) {
  const token = hex(rand(32));
  const now = Date.now();
  await db.prepare("DELETE FROM sessions WHERE expires < ?").bind(now).run();
  await db.prepare("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)")
    .bind(await sha256(token), userId, now + SESSION_DAYS * 86400000).run();
  return { token, cookie: setCookie(url, token, SESSION_DAYS * 86400) };
}
async function auth(req, db, url) {
  const token = bearer(req, url) || getCookie(req, COOKIE);
  if (!token) return null;
  return (await db.prepare(
    "SELECT u.id AS id, u.display AS name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?"
  ).bind(await sha256(token), Date.now()).first()) || null;
}
async function cloudSave(db, userId) {
  const r = await db.prepare("SELECT data, rev, updated FROM saves WHERE user_id = ?").bind(userId).first();
  return r ? { data: JSON.parse(r.data), rev: r.rev, updated: r.updated } : null;
}

const MAX_BODY = 1200000;      // largest request body we read at all, in bytes (a full world save plus its JSON wrapping)
// SECURITY: the body is read as a stream and its real bytes are counted as they arrive. Reading stops (and the rest is cancelled)
// the moment it passes MAX_BODY, so an oversized body is never held in memory whole. Content-Length is only a quick early refusal:
// a missing or wrong one changes nothing, because the count is what decides. Anything that isn't a JSON object or array → null.
async function readJson(req) {
  if (!(req.headers.get("content-type") || "").includes("application/json")) return null;
  const cl = req.headers.get("content-length");
  if (cl !== null && (!/^\s*\d+\s*$/.test(cl) || +cl > MAX_BODY)) return null;
  if (!req.body) return null;
  const reader = req.body.getReader(), parts = []; let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) return null;
      n += value.byteLength;
      if (n > MAX_BODY) { try { await reader.cancel(); } catch (e) {} return null; }
      parts.push(value);
    }
  } catch (e) { try { await reader.cancel(); } catch (e2) {} return null; }
  const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.byteLength; }
  let v; try { v = JSON.parse(new TextDecoder().decode(buf)); } catch (e) { return null; }
  return v && typeof v === "object" ? v : null;
}

// PREVIEWS: a branch test link runs with SV_ENV = "preview" (set in wrangler.jsonc "previews"). It must never reach the live accounts
// and saves, so it only uses a database that carries the test marker (test-db-marker.sql, run on swampverse-test only). With no
// database, or a database without the marker (the live one), every API call and every room listing is refused. Production has no
// SV_ENV and is unchanged. Only a good answer is remembered, so the preview starts working as soon as the marker is added.
let dbTestOk = false;
async function dbOf(env) {
  if (!env || !env.DB) return null;
  if (env.SV_ENV !== "preview") return env.DB;
  if (!dbTestOk) { try { const r = await env.DB.prepare("SELECT v FROM sv_env WHERE k = 'env'").first(); dbTestOk = !!r && r.v === "test"; } catch (e) { dbTestOk = false; } }
  return dbTestOk ? env.DB : null;
}
const okName = s => typeof s === "string" && /^[A-Za-z0-9_]{3,20}$/.test(s);
const okPass = s => typeof s === "string" && s.length >= 8 && s.length <= 200;
const isObj = o => !!o && typeof o === "object" && !Array.isArray(o);

// ===== MODERATION (Dec 2026): reports, bans, ban appeals, account deletion =====
// Players report someone from the Play together window (the game also blocks them on that device). Reports, bans and appeals are
// reviewed on /admin.html by the accounts named in the ADMIN_USERS setting (a Worker variable set in the Cloudflare dashboard, never in
// this repo: Workers & Pages > swampverse > Settings > Variables, e.g. ADMIN_USERS = "stewey"). A ban stops hosting, joining worlds
// while signed in, sending reports and posting leaderboard scores; the player can still sign in, play alone, keep their cloud saves
// and send one appeal at a time. Bans end by themselves when `until` passes (0 = permanent).
const REPORT_REASONS = new Set(["chat", "grief", "cheat", "name", "other"]);
const REPORT_MAX_HOUR = 20, APPEAL_WAIT = 7 * 86400000;
let modReady = false;
async function modTables(db) {
  if (modReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id TEXT NOT NULL, reporter_name TEXT NOT NULL, target_id TEXT, target_name TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL, chat TEXT NOT NULL, room TEXT NOT NULL, created INTEGER NOT NULL, status TEXT NOT NULL, handled_by TEXT, handled_at INTEGER)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS reports_status ON reports (status, created)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS bans (user_id TEXT PRIMARY KEY, name TEXT NOT NULL, reason TEXT NOT NULL, until INTEGER NOT NULL, created INTEGER NOT NULL, by TEXT NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS appeals (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, status TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '', handled_by TEXT, handled_at INTEGER)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS appeals_user ON appeals (user_id, created)").run();
  modReady = true;
}
// the account's ban, or null. An expired ban is removed on the spot.
async function banOf(db, userId) {
  await modTables(db);
  const b = await db.prepare("SELECT reason, until, created FROM bans WHERE user_id = ?").bind(userId).first();
  if (!b) return null;
  if (b.until && b.until <= Date.now()) { await db.prepare("DELETE FROM bans WHERE user_id = ?").bind(userId).run(); return null; }
  return { reason: b.reason, until: b.until, created: b.created };
}
const banMsg = b => "Your account can't use multiplayer " + (b.until ? "until " + new Date(b.until).toUTCString().slice(0, 16) : "any more") + ". Reason: " + b.reason + ". You can appeal from Play together.";
// a short plain line of text from a player: a string, trimmed, at most n characters, with control characters removed
const line = (v, n) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n) : "";
const isAdmin = (env, u) => !!u && String((env && env.ADMIN_USERS) || "").toLowerCase().split(/[\s,]+/).filter(Boolean).indexOf(String(u.name).toLowerCase()) > -1;

async function api(req, env, url) {
  const db = await dbOf(env);
  if (!db) return json({ error: env.SV_ENV === "preview" ? "This test link has no test database yet, so accounts and saves are off here." : "Accounts are not set up yet." }, 503);
  const path = url.pathname, method = req.method, ext = externalOrigin(req);
  // From an outside origin (itch.io) there is no cookie: the session token travels in the JSON reply instead.
  const sess = (st, body) => ext ? json({ ...body, token: st.token }, 200) : json(body, 200, { "set-cookie": st.cookie });

  // Writes must come from this site: same origin, and JSON only (a plain cross-site form can't send JSON)
  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin && !ext) { let h = ""; try { h = new URL(origin).host; } catch (e) {} if (h !== url.host) return json({ error: "Not allowed" }, 403); }
  }

  if (path === "/api/me" && method === "GET") {
    const u = await auth(req, db, url);
    if (!u) return json({ error: "Not signed in" }, 401);
    return json({ user: { name: u.name }, save: await cloudSave(db, u.id), ban: await banOf(db, u.id) });
  }

  if (path === "/api/register" && method === "POST") {
    const b = await readJson(req);
    if (!b) return json({ error: "Bad request" }, 400);
    if (!okName(b.username)) return json({ error: "Username: 3 to 20 letters, numbers or underscores." }, 400);
    if (!okPass(b.password)) return json({ error: "Password must be at least 8 characters." }, 400);
    const ipKey = "reg:" + (req.headers.get("cf-connecting-ip") || "unknown");
    if (await blocked(db, ipKey, REG_MAX, REG_WINDOW)) return json({ error: "Too many new accounts from here. Try again later." }, 429);
    const name = b.username.toLowerCase();
    if (await db.prepare("SELECT 1 AS x FROM users WHERE name = ?").bind(name).first())
      return json({ error: "Username is occupied." }, 409);
    const id = crypto.randomUUID(), salt = rand(16), hash = await pbkdf2(b.password, salt, ITER);
    try {
      await db.prepare("INSERT INTO users (id, name, display, salt, hash, iters, created) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(id, name, b.username, toB64(salt), toB64(hash), ITER, Date.now()).run();
    } catch (e) { return json({ error: "Username is occupied." }, 409); }
    await hit(db, ipKey, REG_WINDOW);
    return sess(await startSession(db, url, id), { user: { name: b.username }, save: null });
  }

  if (path === "/api/login" && method === "POST") {
    const b = await readJson(req);
    if (!b || typeof b.username !== "string" || typeof b.password !== "string") return json({ error: "Bad request" }, 400);
    const name = b.username.toLowerCase().slice(0, 40), ip = req.headers.get("cf-connecting-ip") || "unknown";
    const kNameIp = "login:" + name + "@" + ip, kIp = "loginip:" + ip, kName = "login:" + name;
    if (await blocked(db, kNameIp, LOGIN_MAX_NAME_IP, LOGIN_WINDOW) || await blocked(db, kIp, LOGIN_MAX_IP, LOGIN_WINDOW) || await blocked(db, kName, LOGIN_MAX_NAME, LOGIN_WINDOW))
      return json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);
    const u = await db.prepare("SELECT id, display, salt, hash, iters FROM users WHERE name = ?").bind(name).first();
    // Do the same work whether or not the name exists, so timing doesn't reveal which names are taken
    const salt = u ? fromB64(u.salt) : rand(16);
    const got = await pbkdf2(b.password.slice(0, 200), salt, u ? u.iters : ITER);
    if (!u || !same(got, fromB64(u.hash))) {
      await hit(db, kNameIp, LOGIN_WINDOW); await hit(db, kIp, LOGIN_WINDOW); await hit(db, kName, LOGIN_WINDOW);
      return json({ error: "Wrong username or password." }, 401);
    }
    await unhit(db, kNameIp);
    return sess(await startSession(db, url, u.id), { user: { name: u.display }, save: await cloudSave(db, u.id) });
  }

  if (path === "/api/logout" && method === "POST") {
    const token = bearer(req, url) || getCookie(req, COOKIE);
    if (token) await db.prepare("DELETE FROM sessions WHERE token = ?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "set-cookie": setCookie(url, "", 0) });
  }

  if (path === "/api/save" && method === "PUT") {
    const u = await auth(req, db, url);
    if (!u) return json({ error: "Not signed in" }, 401);
    const b = await readJson(req);
    if (!b || !isObj(b.data) || !Number.isInteger(b.baseRev) || b.baseRev < 0) return json({ error: "Bad request" }, 400);
    for (const k of ["cards", "packs", "crystals"]) if (!isObj(b.data[k])) return json({ error: "Bad save data" }, 400);
    const data = JSON.stringify({ cards: b.data.cards, packs: b.data.packs, crystals: b.data.crystals });
    if (data.length > MAX_SAVE) return json({ error: "Save is too large" }, 413);
    const now = Date.now();
    const conflict = async () => { const c = await cloudSave(db, u.id); return json({ error: "conflict", ...c }, 409); };

    const cur = await db.prepare("SELECT rev FROM saves WHERE user_id = ?").bind(u.id).first();
    if (!cur) {
      const r = await db.prepare("INSERT OR IGNORE INTO saves (user_id, data, rev, updated) VALUES (?, ?, 1, ?)").bind(u.id, data, now).run();
      if (!r.meta || r.meta.changes !== 1) return conflict();
      return json({ rev: 1, updated: now });
    }
    if (cur.rev !== b.baseRev) return conflict();
    // compare-and-swap: only succeeds if nobody else saved in between
    const r = await db.prepare("UPDATE saves SET data = ?, rev = rev + 1, updated = ? WHERE user_id = ? AND rev = ?")
      .bind(data, now, u.id, b.baseRev).run();
    if (!r.meta || r.meta.changes !== 1) return conflict();
    return json({ rev: b.baseRev + 1, updated: now });
  }

  // ---- Adventure multiplayer rooms (see DelveRoom below). The host must be signed in; anyone can join with the code. ----
  //   POST /api/mp/host        {name, pub, pvp} -> {code}   (one open room per account; hosting again replaces it)
  //   GET  /api/mp/list        public rooms seen in the last 2 minutes
  //   GET  /api/mp/room/<code> one room's details, so the game can explain a bad code before connecting
  //   GET  /api/mp/ws/<code>?role=host|guest&name=...   the WebSocket, handed to that room's Durable Object
  if (path.startsWith("/api/mp/")) {
    if (!env.ROOMS) return json({ error: "Multiplayer is not set up on this server yet." }, 503);
    await mpTable(db);
    const now = Date.now();
    if (path === "/api/mp/host" && method === "POST") {
      const u = await auth(req, db, url); if (!u) return json({ error: "Sign in to host a world." }, 401);
      const ban = await banOf(db, u.id); if (ban) return json({ error: banMsg(ban), banned: ban }, 403);
      const b = (await readJson(req)) || {};
      const name = (typeof b.name === "string" ? b.name : "My Swamp").replace(/[^\w '!?.-]/g, "").trim().slice(0, 24) || "My Swamp";
      let code = "";
      for (let i = 0; i < 8 && !code; i++) { const c = mpCode(); if (!(await db.prepare("SELECT 1 AS x FROM mp_rooms WHERE code = ?").bind(c).first())) code = c; }
      if (!code) return json({ error: "Could not make a room code. Try again." }, 500);
      await db.prepare("DELETE FROM mp_rooms WHERE host_id = ?").bind(u.id).run();
      await db.prepare("INSERT INTO mp_rooms (code, host_id, host_name, name, pub, pvp, players, updated, site) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)")
        .bind(code, u.id, u.name, name, b.pub ? 1 : 0, b.pvp ? 1 : 0, now, url.host).run();
      return json({ code });
    }
    if (path === "/api/mp/list" && method === "GET") {
      const r = await db.prepare("SELECT code, host_name, name, players, pvp FROM mp_rooms WHERE pub = 1 AND updated > ? AND (site = ? OR site = '') ORDER BY updated DESC LIMIT 30").bind(now - 120000, url.host).all();
      return json({ rooms: r.results || [] });
    }
    const m = path.match(/^\/api\/mp\/(room|ws)\/([A-Z0-9]{6})$/);
    if (!m || method !== "GET") return json({ error: "Not found" }, 404);
    const room = await db.prepare("SELECT code, host_id, host_name, name, pub, pvp, players, updated, site FROM mp_rooms WHERE code = ?").bind(m[2]).first();
    if (room && room.site && room.site !== url.host) return json({ error: room.host_name + " is hosting on a different address of the site. Open Adventure at " + room.site + " and join from there.", site: room.site }, 409);
    if (m[1] === "room" && room && room.updated < now - 10 * 60000) return json({ error: "That world was closed. Ask your friend for a new code." }, 404);
    if (m[1] === "room") return room ? json({ code: room.code, name: room.name, host: room.host_name, players: room.players, pvp: !!room.pvp }) : json({ error: "No world with that code. Check the code with your friend." }, 404);
    if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return json({ error: "Expected a WebSocket" }, 426);
    const origin = req.headers.get("origin"); if (origin && !ext) { let h = ""; try { h = new URL(origin).host; } catch (e) {} if (h !== url.host) return json({ error: "Not allowed" }, 403); }
    if (!room) return json({ error: "No world with that code." }, 404);
    const role = url.searchParams.get("role") === "host" ? "host" : "guest", u = await auth(req, db, url);
    if (role === "host" && (!u || u.id !== room.host_id)) return json({ error: "Only the person who opened this room can host it." }, 403);
    if (u) { const ban = await banOf(db, u.id); if (ban) return json({ error: banMsg(ban), banned: ban }, 403); }
    let name = u ? u.name : SVF.clean(String(url.searchParams.get("name") || "").replace(/[^\w -]/g, "").trim().slice(0, 16));
    if (!name || name.length < 2 || /\*/.test(name)) name = "Guest";
    // a guest can't wear the name of an account (so nobody can pretend to be someone else, and reports name the right player)
    if (!u && name !== "Guest" && await db.prepare("SELECT 1 AS x FROM users WHERE name = ?").bind(name.toLowerCase()).first()) name = ("Guest " + name).slice(0, 22);
    // x-mp-uid is always set here (never taken from the player's own request): the room keeps it so a report names the right account.
    // It stays inside the room and is never sent to other players.
    const h = new Headers(req.headers); h.set("x-mp-role", role); h.set("x-mp-name", name); h.set("x-mp-code", room.code); h.set("x-mp-pvp", room.pvp ? "1" : "0"); h.set("x-mp-uid", u ? u.id : "");
    return env.ROOMS.get(env.ROOMS.idFromName(room.code)).fetch(new Request(req, { headers: h }));
  }

  // ---- Adventure worlds: one row per (account, world id). The table is created the first time it is used. ----
  //   GET    /api/delve          list: [{wid, name, rev, updated, size}]
  //   GET    /api/delve/<wid>    {wid, name, data, rev, updated}
  //   PUT    /api/delve/<wid>    {name, data, baseRev} -> {rev, updated}; 409 {error:"conflict", rev, updated} if the cloud copy changed since baseRev
  //   DELETE /api/delve/<wid>
  // ---- weekly leaderboards (the Pearl Dive Derby first): GET the top 10 and your place; POST a score (signed in) and your best this week is kept ----
  if (path.startsWith("/api/board/")) {
    const name = path.slice(11), B = BOARDS[name];
    if (!B) return json({ error: "Not found" }, 404);
    await boardTable(db);
    const u = await auth(req, db, url), week = weekNow();
    const reply = async () => {
      const top = await db.prepare("SELECT name, score FROM boards WHERE board = ? AND week = ? ORDER BY score DESC, updated ASC LIMIT 10").bind(name, week).all();
      let me = null;
      if (u) { const r = await db.prepare("SELECT score FROM boards WHERE board = ? AND week = ? AND user_id = ?").bind(name, week, u.id).first();
        if (r) { const k = await db.prepare("SELECT COUNT(*) AS n FROM boards WHERE board = ? AND week = ? AND score > ?").bind(name, week, r.score).first(); me = { score: r.score, rank: (k ? k.n : 0) + 1 }; } }
      return json({ week, top: top.results || [], me });
    };
    if (method === "GET") return reply();
    if (method === "POST") {
      if (!u) return json({ error: "Not signed in" }, 401);
      const ban = await banOf(db, u.id); if (ban) return json({ error: banMsg(ban), banned: ban }, 403);
      const b = await readJson(req);
      if (!b || !Number.isInteger(b.score) || b.score < 0 || b.score > B.max) return json({ error: "Bad score" }, 400);
      const key = "board:" + name + ":" + u.id;
      if (await blocked(db, key, B.perHour, 3600000)) return json({ error: "Too many scores. Try again later." }, 429);
      await hit(db, key, 3600000);
      const now = Date.now();
      await db.prepare("INSERT INTO boards (board, week, user_id, name, score, updated) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (board, week, user_id) DO UPDATE SET name = excluded.name, updated = CASE WHEN excluded.score > boards.score THEN excluded.updated ELSE boards.updated END, score = MAX(boards.score, excluded.score)")
        .bind(name, week, u.id, u.name, b.score, now).run();
      return reply();
    }
    return json({ error: "Not found" }, 404);
  }

  // ---- MODERATION: report a player, see your ban, appeal it, delete your account ----
  //   POST /api/report        {code, pid, reason, note, chat[]} (signed in, not banned, and in that room) -> {ok}
  //   GET  /api/ban           {ban, appeal}  your ban (or null) and your latest appeal
  //   POST /api/appeal        {text} -> {ok}  (only while banned; one open appeal at a time, a new one 7 days after a refusal)
  //   POST /api/account/delete {password} -> {ok}  deletes the account and everything stored with it
  if (path === "/api/report" && method === "POST") {
    const u = await auth(req, db, url); if (!u) return json({ error: "Sign in to send a report." }, 401);
    await modTables(db);
    const ban = await banOf(db, u.id); if (ban) return json({ error: banMsg(ban), banned: ban }, 403);
    const b = await readJson(req);
    if (!isObj(b) || typeof b.code !== "string" || !/^[A-Z0-9]{6}$/.test(b.code) || !Number.isInteger(b.pid) || b.pid < 1 || b.pid > 1e9 || !REPORT_REASONS.has(b.reason)) return json({ error: "Bad request" }, 400);
    const chat = (Array.isArray(b.chat) ? b.chat : []).slice(-12).map(c => line(c, 100)).filter(Boolean);
    const key = "report:" + u.id;
    if (await blocked(db, key, REPORT_MAX_HOUR, 3600000)) return json({ error: "You've sent a lot of reports. Try again later." }, 429);
    // the room says who that player really is (their account, if they were signed in) and that you are in it too
    if (!env.ROOMS) return json({ error: "Multiplayer is not set up on this server yet." }, 503);
    let who = null;
    try { const r = await env.ROOMS.get(env.ROOMS.idFromName(b.code)).fetch(new Request("https://room/who", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pid: b.pid, me: u.id }) })); if (r.ok) who = await r.json(); } catch (e) {}
    if (!who || !who.name) return json({ error: "That player isn't in your world any more, so the report couldn't be matched to them." }, 404);
    if (!who.meIn) return json({ error: "You can only report players in the world you're in." }, 403);
    if (who.uid && who.uid === u.id) return json({ error: "That's you." }, 400);
    await hit(db, key, 3600000);
    await db.prepare("INSERT INTO reports (reporter_id, reporter_name, target_id, target_name, reason, note, chat, room, created, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')")
      .bind(u.id, u.name, who.uid || null, line(who.name, 24), b.reason, line(b.note, 300), JSON.stringify(chat), b.code, Date.now()).run();
    return json({ ok: true });
  }
  if (path === "/api/ban" && method === "GET") {
    const u = await auth(req, db, url); if (!u) return json({ error: "Not signed in" }, 401);
    const ban = await banOf(db, u.id);
    const a = await db.prepare("SELECT text, created, status, reply FROM appeals WHERE user_id = ? ORDER BY created DESC LIMIT 1").bind(u.id).first();
    return json({ ban, appeal: a || null });
  }
  if (path === "/api/appeal" && method === "POST") {
    const u = await auth(req, db, url); if (!u) return json({ error: "Not signed in" }, 401);
    const ban = await banOf(db, u.id); if (!ban) return json({ error: "Your account isn't banned." }, 400);
    const b = await readJson(req), text = isObj(b) ? line(b.text, 1000) : "";
    if (text.length < 10) return json({ error: "Tell us a little more (at least 10 letters)." }, 400);
    const last = await db.prepare("SELECT status, created, handled_at FROM appeals WHERE user_id = ? ORDER BY created DESC LIMIT 1").bind(u.id).first();
    if (last && last.status === "open") return json({ error: "Your appeal is waiting to be read." }, 409);
    if (last && last.status === "denied" && Date.now() - (last.handled_at || last.created) < APPEAL_WAIT) return json({ error: "Your last appeal was refused. You can send a new one 7 days after that." }, 409);
    await db.prepare("INSERT INTO appeals (user_id, name, text, created, status) VALUES (?, ?, ?, ?, 'open')").bind(u.id, u.name, text, Date.now()).run();
    return json({ ok: true });
  }
  if (path === "/api/account/delete" && method === "POST") {
    const u = await auth(req, db, url); if (!u) return json({ error: "Not signed in" }, 401);
    const b = await readJson(req);
    if (!isObj(b) || typeof b.password !== "string") return json({ error: "Type your password to delete your account." }, 400);
    // the same wrong-password limits as signing in, so this can't be used to guess passwords
    const ip = req.headers.get("cf-connecting-ip") || "unknown", kDel = "del:" + u.id, kIp = "loginip:" + ip;
    if (await blocked(db, kDel, LOGIN_MAX_NAME_IP, LOGIN_WINDOW) || await blocked(db, kIp, LOGIN_MAX_IP, LOGIN_WINDOW)) return json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);
    const row = await db.prepare("SELECT salt, hash, iters FROM users WHERE id = ?").bind(u.id).first();
    if (!row || !same(await pbkdf2(b.password.slice(0, 200), fromB64(row.salt), row.iters), fromB64(row.hash))) { await hit(db, kDel, LOGIN_WINDOW); await hit(db, kIp, LOGIN_WINDOW); return json({ error: "Wrong password." }, 401); }
    await modTables(db); await delveTable(db); await boardTable(db); await mpTable(db);
    await db.batch([
      db.prepare("DELETE FROM saves WHERE user_id = ?").bind(u.id),
      db.prepare("DELETE FROM delve WHERE user_id = ?").bind(u.id),
      db.prepare("DELETE FROM boards WHERE user_id = ?").bind(u.id),
      db.prepare("DELETE FROM mp_rooms WHERE host_id = ?").bind(u.id),
      db.prepare("DELETE FROM appeals WHERE user_id = ?").bind(u.id),
      db.prepare("DELETE FROM bans WHERE user_id = ?").bind(u.id),
      db.prepare("DELETE FROM reports WHERE reporter_id = ?").bind(u.id),
      db.prepare("UPDATE reports SET target_id = NULL WHERE target_id = ?").bind(u.id),   // reports about them keep only the name they used
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id),
      db.prepare("DELETE FROM users WHERE id = ?").bind(u.id)
    ]);
    await unhit(db, kDel);
    return json({ ok: true }, 200, { "set-cookie": setCookie(url, "", 0) });
  }

  // ---- ADMIN (only on the site itself, never from the app or itch.io, and only for accounts named in ADMIN_USERS) ----
  //   GET  /api/admin/queue                        open reports (newest first), open appeals, active bans
  //   POST /api/admin/report   {id, action: "dismiss"|"ban", days, reason}
  //   POST /api/admin/appeal   {id, action: "accept"|"deny", reply}     accept lifts the ban
  //   POST /api/admin/ban      {name, days, reason}    ban an account by username (days 0 = permanent)
  //   POST /api/admin/unban    {name}
  if (path.startsWith("/api/admin/")) {
    if (ext) return json({ error: "Not found" }, 404);
    const u = await auth(req, db, url);
    if (!isAdmin(env, u)) return json({ error: "Not found" }, 404);
    await modTables(db);
    const now = Date.now(), days = d => Number.isInteger(d) && d >= 0 && d <= 3650 ? d : -1;
    const doBan = async (uid, name, d, reason) => {
      await db.prepare("INSERT INTO bans (user_id, name, reason, until, created, by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET reason = excluded.reason, until = excluded.until, created = excluded.created, by = excluded.by")
        .bind(uid, name, reason, d ? now + d * 86400000 : 0, now, u.name).run();
      await db.prepare("DELETE FROM mp_rooms WHERE host_id = ?").bind(uid).run();
    };
    if (path === "/api/admin/queue" && method === "GET") {
      const rep = await db.prepare("SELECT r.id, r.reporter_name, r.target_id, r.target_name, r.reason, r.note, r.chat, r.room, r.created, (SELECT COUNT(*) FROM reports x WHERE x.target_id = r.target_id AND r.target_id IS NOT NULL) AS total FROM reports r WHERE r.status = 'open' ORDER BY r.created DESC LIMIT 200").all();
      const app = await db.prepare("SELECT a.id, a.name, a.text, a.created, b.reason, b.until FROM appeals a LEFT JOIN bans b ON b.user_id = a.user_id WHERE a.status = 'open' ORDER BY a.created ASC LIMIT 200").all();
      const bans = await db.prepare("SELECT name, reason, until, created, by FROM bans WHERE until = 0 OR until > ? ORDER BY created DESC LIMIT 300").bind(now).all();
      return json({ reports: rep.results || [], appeals: app.results || [], bans: bans.results || [], me: u.name });
    }
    const b = await readJson(req); if (!isObj(b) || method !== "POST") return json({ error: "Bad request" }, 400);
    if (path === "/api/admin/report") {
      if (!Number.isInteger(b.id) || (b.action !== "dismiss" && b.action !== "ban")) return json({ error: "Bad request" }, 400);
      const r = await db.prepare("SELECT target_id, target_name, status FROM reports WHERE id = ?").bind(b.id).first();
      if (!r) return json({ error: "No such report" }, 404);
      if (b.action === "ban") {
        const d = days(b.days), reason = line(b.reason, 200);
        if (!r.target_id) return json({ error: "That player was a guest (not signed in), so there is no account to ban." }, 400);
        if (d < 0 || reason.length < 3) return json({ error: "Pick how long and write a reason." }, 400);
        await doBan(r.target_id, r.target_name, d, reason);
        // every open report about the same account is settled by the same ban
        await db.prepare("UPDATE reports SET status = 'actioned', handled_by = ?, handled_at = ? WHERE target_id = ? AND status = 'open'").bind(u.name, now, r.target_id).run();
      } else await db.prepare("UPDATE reports SET status = 'dismissed', handled_by = ?, handled_at = ? WHERE id = ?").bind(u.name, now, b.id).run();
      return json({ ok: true });
    }
    if (path === "/api/admin/appeal") {
      if (!Number.isInteger(b.id) || (b.action !== "accept" && b.action !== "deny")) return json({ error: "Bad request" }, 400);
      const a = await db.prepare("SELECT user_id FROM appeals WHERE id = ? AND status = 'open'").bind(b.id).first();
      if (!a) return json({ error: "No such open appeal" }, 404);
      await db.prepare("UPDATE appeals SET status = ?, reply = ?, handled_by = ?, handled_at = ? WHERE id = ?").bind(b.action === "accept" ? "accepted" : "denied", line(b.reply, 500), u.name, now, b.id).run();
      if (b.action === "accept") await db.prepare("DELETE FROM bans WHERE user_id = ?").bind(a.user_id).run();
      return json({ ok: true });
    }
    if (path === "/api/admin/ban" || path === "/api/admin/unban") {
      if (!okName(b.name)) return json({ error: "Type their username." }, 400);
      const t = await db.prepare("SELECT id, display FROM users WHERE name = ?").bind(b.name.toLowerCase()).first();
      if (!t) return json({ error: "No account with that name." }, 404);
      if (path === "/api/admin/unban") { await db.prepare("DELETE FROM bans WHERE user_id = ?").bind(t.id).run(); return json({ ok: true }); }
      const d = days(b.days), reason = line(b.reason, 200);
      if (d < 0 || reason.length < 3) return json({ error: "Pick how long and write a reason." }, 400);
      await doBan(t.id, t.display, d, reason);
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  }

  if (path === "/api/delve" || path.startsWith("/api/delve/")) {
    const u = await auth(req, db, url);
    if (!u) return json({ error: "Not signed in" }, 401);
    await delveTable(db);
    const wid = path.length > 11 ? decodeURIComponent(path.slice(11)) : "";
    if (!wid) {
      if (method !== "GET") return json({ error: "Not found" }, 404);
      const r = await db.prepare("SELECT wid, name, rev, updated, length(data) AS size FROM delve WHERE user_id = ? ORDER BY updated DESC").bind(u.id).all();
      return json({ worlds: r.results || [] });
    }
    if (!/^w[a-z0-9]{4,24}$/.test(wid)) return json({ error: "Bad world id" }, 400);
    if (method === "GET") {
      const r = await db.prepare("SELECT wid, name, data, rev, updated FROM delve WHERE user_id = ? AND wid = ?").bind(u.id, wid).first();
      return r ? json(r) : json({ error: "Not found" }, 404);
    }
    if (method === "DELETE") {
      await db.prepare("DELETE FROM delve WHERE user_id = ? AND wid = ?").bind(u.id, wid).run();
      return json({ ok: true });
    }
    if (method === "PUT") {
      const b = await readJson(req);
      if (!b || typeof b.data !== "string" || !Number.isInteger(b.baseRev) || b.baseRev < 0) return json({ error: "Bad request" }, 400);
      if (b.data.length > MAX_DELVE) return json({ error: "World is too large for the cloud" }, 413);
      let parsed = null; try { parsed = JSON.parse(b.data); } catch (e) {}
      if (!isObj(parsed) || !Number.isFinite(parsed.seed)) return json({ error: "Bad world data" }, 400);
      const name = (typeof b.name === "string" ? b.name : "World").trim().slice(0, 24) || "World", now = Date.now();
      const conflict = async () => { const c = await db.prepare("SELECT rev, updated FROM delve WHERE user_id = ? AND wid = ?").bind(u.id, wid).first(); return json({ error: "conflict", rev: c ? c.rev : 0, updated: c ? c.updated : 0 }, 409); };
      const cur = await db.prepare("SELECT rev FROM delve WHERE user_id = ? AND wid = ?").bind(u.id, wid).first();
      if (!cur) {
        if (b.baseRev !== 0) return conflict();
        const n = await db.prepare("SELECT COUNT(*) AS n FROM delve WHERE user_id = ?").bind(u.id).first();
        if (n && n.n >= MAX_DELVE_WORLDS) return json({ error: "You already have " + MAX_DELVE_WORLDS + " worlds in the cloud. Delete one first." }, 409);
        const r = await db.prepare("INSERT OR IGNORE INTO delve (user_id, wid, name, data, rev, updated) VALUES (?, ?, ?, ?, 1, ?)").bind(u.id, wid, name, b.data, now).run();
        if (!r.meta || r.meta.changes !== 1) return conflict();
        return json({ rev: 1, updated: now });
      }
      if (cur.rev !== b.baseRev) return conflict();
      const r = await db.prepare("UPDATE delve SET data = ?, name = ?, rev = rev + 1, updated = ? WHERE user_id = ? AND wid = ? AND rev = ?")
        .bind(b.data, name, now, u.id, wid, b.baseRev).run();
      if (!r.meta || r.meta.changes !== 1) return conflict();
      return json({ rev: b.baseRev + 1, updated: now });
    }
    return json({ error: "Not found" }, 404);
  }

  return json({ error: "Not found" }, 404);
}
let mpReady = false;
async function mpTable(db) {
  if (mpReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS mp_rooms (code TEXT PRIMARY KEY, host_id TEXT NOT NULL, host_name TEXT NOT NULL, name TEXT NOT NULL, pub INTEGER NOT NULL, pvp INTEGER NOT NULL, players INTEGER NOT NULL, updated INTEGER NOT NULL)").run();
  // site: the web address the room was opened on. Live connections only meet if both players use the same address (each deployed copy of the
  // Worker has its own rooms, even when they share this database), so a guest on another address is sent to the right one.
  try { await db.prepare("ALTER TABLE mp_rooms ADD COLUMN site TEXT NOT NULL DEFAULT ''").run(); } catch (e) {}
  mpReady = true;
}
const MP_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function mpCode() { const r = rand(6); let s = ""; for (const b of r) s += MP_CHARS[b % MP_CHARS.length]; return s; }

// ===== DelveRoom: one Durable Object per room code. It only relays messages; the host's game runs the world. =====
// Sockets use the hibernation API, so an idle room costs nothing. Each socket's attachment holds {id, role, name}.
//   Guest messages of the kinds in BCAST go to everyone else; other guest messages go to the host only.
//   Host messages go to every guest, or to one player when they carry {to}. Any message with {to} goes only to that player.
//   Host-only controls: {t:"kick", id}, {t:"meta", players, pub, pvp} (refreshes the lobby listing).
// SECURITY: these are Sets, so a message kind is only matched exactly (a kind like "constructor" or "__proto__" is never mistaken for
// an allowed one, as it would be with a plain-object lookup). The sender is always stamped by the relay (m.from = the socket's own id,
// whatever the message said), and a player's role comes only from how their socket was opened, so nobody can claim to be the host.
const MP_MAX = 4, MP_BCAST = new Set(["p", "set", "wall", "chat", "me", "fx"]);
const MP_PEER = new Set(["pvp"]);                                                                       // guest-to-guest direct messages
const MP_RELAY_ONLY = new Set(["hello", "join", "leave", "error", "kicked", "hostleft"]);   // sent by the relay, never relayed from a player
export class DelveRoom {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.rate = new Map();
    try { this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (e) {}   // keep-alive, answered without waking the room
  }
  metas() { return this.ctx.getWebSockets().map(w => ({ w, m: w.deserializeAttachment() })).filter(q => q.m); }
  send(w, o) { try { w.send(typeof o === "string" ? o : JSON.stringify(o)); } catch (e) {} }
  async listing(players) {
    const code = (this.metas()[0] || {}).m, db = await dbOf(this.env); if (!code || !db) return;
    try { await db.prepare("UPDATE mp_rooms SET players = ?, updated = ? WHERE code = ?").bind(players, Date.now(), code.code).run(); } catch (e) {}
  }
  async fetch(req) {
    // REPORTS: the Worker asks the room who player <pid> is (their account id, if they were signed in) and whether the reporter is in
    // the room too. Only the Worker can call this: players reach a room only through /api/mp/ws/<code>, which is always a WebSocket.
    if (new URL(req.url).pathname === "/who" && req.method === "POST" && (req.headers.get("upgrade") || "") === "") {
      let b = null; try { b = await req.json(); } catch (e) {}
      if (!b || !Number.isInteger(b.pid) || typeof b.me !== "string") return new Response("{}", { status: 400 });
      const all = this.metas(), q = all.find(q => q.m.id === b.pid);
      return new Response(JSON.stringify(q ? { name: q.m.name, uid: q.m.uid || "", meIn: all.some(x => x.m.uid && x.m.uid === b.me && !x.m.left) } : {}), { headers: { "content-type": "application/json" } });
    }
    if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const role = req.headers.get("x-mp-role") === "host" ? "host" : "guest", name = req.headers.get("x-mp-name") || "Guest", code = req.headers.get("x-mp-code") || "";
    const pair = new WebSocketPair(), [client, server] = Object.values(pair), others = this.metas();
    this.ctx.acceptWebSocket(server);
    const refuse = msg => { this.send(server, { t: "error", m: msg }); try { server.close(4000, msg.slice(0, 120)); } catch (e) {} return new Response(null, { status: 101, webSocket: client }); };
    if (role === "host") others.forEach(q => { if (q.m.role === "host") { this.send(q.w, { t: "error", m: "You opened this world somewhere else." }); try { q.w.close(4001, "replaced"); } catch (e) {} } });
    else {
      if (!others.some(q => q.m.role === "host" && !q.m.left)) return refuse("The host's world isn't open right now. Ask them to keep Adventure open (or reopen Play together), then try again in a few seconds.");
      if (others.length >= MP_MAX) return refuse("This world is full (" + MP_MAX + " players).");
    }
    const id = ((await this.ctx.storage.get("n")) || 0) + 1; await this.ctx.storage.put("n", id);
    const live = others.filter(q => !(role === "host" && q.m.role === "host"));
    server.serializeAttachment({ id, role, name, code, uid: req.headers.get("x-mp-uid") || "" });   // uid stays here: never sent to players
    this.send(server, { t: "hello", id, role, pvp: req.headers.get("x-mp-pvp") === "1", players: live.map(q => ({ id: q.m.id, name: q.m.name, role: q.m.role })) });
    live.forEach(q => this.send(q.w, { t: "join", id, name, role }));
    await this.listing(live.length + 1);
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, data) {
    const me = ws.deserializeAttachment(); if (!me || typeof data !== "string") return;
    if (data.length > (me.role === "host" ? 1500000 : 32000)) return;
    if (me.role !== "host") {   // a guest may send at most 60 messages a second
      const now = Date.now(), r = this.rate.get(me.id) || { t: now, n: 0 };
      if (now - r.t > 1000) { r.t = now; r.n = 0; } if (++r.n > 60) { this.rate.set(me.id, r); return; } this.rate.set(me.id, r);
    }
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m !== "object" || Array.isArray(m) || typeof m.t !== "string" || m.t.length > 16) return;
    if (MP_RELAY_ONLY.has(m.t)) return;   // only the relay itself sends these (a player can't fake a join, a leave or an error)
    delete m.from; m.from = me.id; const all = this.metas();
    // CHAT FILTER: every chat line and name is cleaned here too, so a changed copy of the game can't send bad words to others
    if (m.t === "chat") { m.m = SVF.clean(line(m.m, 80)); if (!m.m) return; }
    if (m.t === "me" && m.name !== undefined) m.name = SVF.clean(line(m.name, 16));
    if (me.role === "host" && m.t === "kick") { const q = all.find(q => q.m.id === m.id && q.m.role !== "host"); if (q) { this.send(q.w, { t: "kicked" }); try { q.w.close(4002, "kicked"); } catch (e) {} } return; }
    if (me.role === "host" && m.t === "meta") {
      const db = await dbOf(this.env);
      if (db) try { await db.prepare("UPDATE mp_rooms SET players = ?, pub = ?, pvp = ?, updated = ? WHERE code = ?").bind(all.length, m.pub ? 1 : 0, m.pvp ? 1 : 0, Date.now(), me.code).run(); } catch (e) {}
      return;
    }
    const out = JSON.stringify(m);
    if (m.to !== undefined && m.to !== null && m.to !== "") {
      // a direct message: the host may reach anyone; a guest may reach the host, or another guest only with a player-to-player kind
      // (so a guest can't send another guest a fake world, damage or kill as if it came from the host)
      const q = all.find(q => q.m.id === m.to && !q.m.left); if (!q) return;
      if (me.role === "host" || q.m.role === "host" || MP_BCAST.has(m.t) || MP_PEER.has(m.t)) this.send(q.w, out);
      return;
    }
    all.forEach(q => { if (q.w === ws) return; if (me.role === "host" || MP_BCAST.has(m.t) || q.m.role === "host") this.send(q.w, out); });
  }
  async webSocketClose(ws, code, reason) { await this.gone(ws, code === 1000); try { ws.close(code === 1005 ? 1000 : code, "bye"); } catch (e) {} }
  async webSocketError(ws) { await this.gone(ws, false); }
  async gone(ws, clean) {
    const me = ws.deserializeAttachment(); if (!me || me.left) return; me.left = true; try { ws.serializeAttachment(me); } catch (e) {}
    this.rate.delete(me.id);
    const rest = this.metas().filter(q => q.w !== ws && !q.m.left);
    if (me.role === "host" && !rest.some(q => q.m.role === "host" && !q.m.left)) {
      rest.forEach(q => { this.send(q.w, { t: "hostleft" }); try { q.w.close(4003, "host left"); } catch (e) {} });
      // closed on purpose: the room is gone. Dropped (phone asleep, network blip): keep the code for a few minutes so the host's game can reconnect to it.
      const db = await dbOf(this.env);
      if (db) try { if (clean) await db.prepare("DELETE FROM mp_rooms WHERE code = ?").bind(me.code).run(); else await db.prepare("UPDATE mp_rooms SET players = 0 WHERE code = ?").bind(me.code).run(); } catch (e) {}
      return;
    }
    rest.forEach(q => this.send(q.w, { t: "leave", id: me.id }));
    await this.listing(rest.length);
  }
}

// weekly leaderboards: one row per player per week per board, keeping their best. Weeks start on Monday (UTC).
const BOARDS = { derby: { max: 150, perHour: 40 } };
const weekNow = () => Math.floor((Date.now() / 86400000 + 3) / 7);
let boardReady = false;
async function boardTable(db) {
  if (boardReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS boards (board TEXT NOT NULL, week INTEGER NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (board, week, user_id))").run();
  boardReady = true;
}

let delveReady = false;
async function delveTable(db) {
  if (delveReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS delve (user_id TEXT NOT NULL, wid TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, wid))").run();
  delveReady = true;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/"))
      return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
    const cors = corsHeaders(externalOrigin(req));
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await api(req, env, url); }
    catch (e) { console.error(e); res = json({ error: "Server error" }, 500); }
    if (!cors["access-control-allow-origin"] || res.status === 101) return res;
    const out = new Response(res.body, res);
    for (const k in cors) out.headers.set(k, cors[k]);
    return out;
  }
};
