// Reports, bans, appeals, the admin queue and account deletion, against a LOCAL Worker (never the live site):
//   npx wrangler d1 execute swampverse --local --file=schema.sql
//   npx wrangler dev --local --port 8787 --var ADMIN_USERS:t_admin_x
//   node tests/mod_test.mjs [http://127.0.0.1:8787]
// The admin account t_admin_x is made on the first run (re-runs sign in to it). Each run makes 3 more test accounts.
const BASE = (process.argv[2] || "http://127.0.0.1:8787").replace(/\/$/, "");
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(BASE + "/")) { console.log("mod_test only runs against a local Worker"); process.exit(1); }
const APP = "https://localhost";   // an app origin: sign-in hands back a token instead of a cookie
let fails = 0;
const ok = (name, cond, info) => { console.log((cond ? "  ok   " : "  FAIL ") + name + (cond ? "" : "  " + JSON.stringify(info || "").slice(0, 200))); if (!cond) fails++; };
async function call(method, path, body, o = {}) {
  const h = { ...(o.headers || {}) };
  if (body !== undefined) h["content-type"] = "application/json";
  if (o.token) h.authorization = "Bearer " + o.token;
  if (o.cookie) h.cookie = o.cookie;
  if (o.origin) h.origin = o.origin;
  const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { s: r.status, j, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
const rnd = () => "t_" + Math.random().toString(36).slice(2, 12);
async function account(name, pw = "correct horse 1") {
  let r = await call("POST", "/api/register", { username: name, password: pw }, { origin: APP });
  if (r.s === 409) r = await call("POST", "/api/login", { username: name, password: pw }, { origin: APP });
  if (!r.j || !r.j.token) throw new Error("could not make " + name + ": " + JSON.stringify(r.j));
  return { name, pw, token: r.j.token };
}
function socket(code, role, tok, name) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(BASE.replace(/^http/, "ws") + "/api/mp/ws/" + code + "?role=" + role + (tok ? "&t=" + tok : "") + (name ? "&name=" + encodeURIComponent(name) : ""));
    const got = []; ws.got = got;
    ws.onmessage = ev => { if (ev.data === "pong") return; const m = JSON.parse(ev.data); got.push(m); if (m.t === "hello") res(ws); if (m.t === "error") rej(new Error(m.m)); };
    ws.onerror = () => rej(new Error("socket error")); setTimeout(() => rej(new Error("timeout")), 8000);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

console.log("Accounts");
const admin = await account("t_admin_x"), A = await account(rnd()), B = await account(rnd()), C = await account(rnd());
const adminCookie = (await call("POST", "/api/login", { username: admin.name, password: admin.pw })).cookie;
ok("the admin signs in on the site with a cookie", /^sv_session=/.test(adminCookie));

console.log("Rooms and the chat filter");
const host = await call("POST", "/api/mp/host", { name: "Mod Test", pub: false, pvp: false }, { token: A.token });
ok("A hosts a world", host.s === 200 && host.j.code, host.j);
const code = host.j.code, hs = await socket(code, "host", A.token), bs = await socket(code, "guest", B.token);
const bId = bs.got[0].id; await wait(300);
const joinMsg = hs.got.find(m => m.t === "join");
ok("the host hears B join, without any account id", joinMsg && joinMsg.name === B.name && !JSON.stringify(hs.got).includes("-"), hs.got);
bs.send(JSON.stringify({ t: "chat", m: "you are a fucking noob" })); await wait(400);
const heard = hs.got.find(m => m.t === "chat");
ok("bad words in chat are starred out by the server", heard && heard.m === "you are a ******* noob", heard);
const gs = await socket(code, "guest", "", A.name); await wait(300);
ok("a guest can't wear an account's name", gs.got[0] && hs.got.some(m => m.t === "join" && m.name === "Guest " + A.name), hs.got.filter(m => m.t === "join"));
gs.close();

console.log("Reports");
let r = await call("POST", "/api/report", { code, pid: bId, reason: "chat", note: "<script>alert(1)</script> swore at me", chat: ["you are a ******* noob"] });
ok("a report needs a sign-in", r.s === 401);
r = await call("POST", "/api/report", { code, pid: bId, reason: "chat", note: "x" }, { token: A.token, origin: "https://evil.example" });
ok("a report from another website is refused", r.s === 403);
r = await call("POST", "/api/report", { code, pid: bId, reason: "dance", note: "x" }, { token: A.token });
ok("an unknown reason is refused", r.s === 400);
r = await call("POST", "/api/report", { code, pid: bId, reason: "chat", note: "x" }, { token: C.token });
ok("someone not in the world can't report its players", r.s === 403, r.j);
r = await call("POST", "/api/report", { code, pid: hs.got[0].id, reason: "chat", note: "x" }, { token: A.token });
ok("you can't report yourself", r.s === 400, r.j);
r = await call("POST", "/api/report", { code, pid: bId, reason: "chat", note: "<script>alert(1)</script> swore at me", chat: ["you are a ******* noob", 5, "x".repeat(500)] }, { token: A.token });
ok("A reports B", r.s === 200, r.j);

console.log("Admin");
r = await call("GET", "/api/admin/queue", undefined, { token: A.token });
ok("a player can't see the admin queue", r.s === 404);
r = await call("GET", "/api/admin/queue", undefined, { token: admin.token, origin: APP });
ok("the admin queue is closed to the app and itch.io", r.s === 404);
r = await call("GET", "/api/admin/queue", undefined, { cookie: adminCookie });
const rep = r.j && r.j.reports.find(x => x.target_name === B.name);
ok("the admin sees the report on the site", r.s === 200 && rep, r.j);
ok("the report keeps the note as plain text and B's account", rep && rep.note.startsWith("<script>") && rep.target_id && JSON.parse(rep.chat).length === 2, rep);
r = await call("POST", "/api/admin/report", { id: rep.id, action: "ban", days: 7, reason: "Bad words in chat" }, { cookie: adminCookie, origin: "https://evil.example" });
ok("an admin action from another website is refused", r.s === 403 || r.s === 404, r);
r = await call("POST", "/api/admin/report", { id: rep.id, action: "ban", days: 7, reason: "Bad words in chat" }, { cookie: adminCookie });
ok("the admin bans B for 7 days from the report", r.s === 200, r.j);

console.log("What a ban does");
r = await call("GET", "/api/me", undefined, { token: B.token });
ok("B can still sign in, and sees the ban", r.s === 200 && r.j.ban && r.j.ban.reason === "Bad words in chat" && r.j.ban.until > Date.now(), r.j);
r = await call("POST", "/api/mp/host", { name: "x" }, { token: B.token });
ok("B can't host", r.s === 403 && r.j.banned, r.j);
let refused = false; try { await socket(code, "guest", B.token); } catch (e) { refused = true; }
ok("B can't join a world while signed in", refused);
r = await call("POST", "/api/board/derby", { score: 10 }, { token: B.token });
ok("B can't post leaderboard scores", r.s === 403);
r = await call("POST", "/api/report", { code, pid: 1, reason: "chat" }, { token: B.token });
ok("B can't send reports", r.s === 403);
r = await call("GET", "/api/delve", undefined, { token: B.token });
ok("B's cloud saves still work", r.s === 200);

console.log("Appeals");
r = await call("POST", "/api/appeal", { text: "sorry" }, { token: B.token });
ok("a too-short appeal is refused", r.s === 400);
r = await call("POST", "/api/appeal", { text: "I'm sorry, I was angry. I won't do it again." }, { token: A.token });
ok("someone who isn't banned can't appeal", r.s === 400);
r = await call("POST", "/api/appeal", { text: "I'm sorry, I was angry. I won't do it again." }, { token: B.token });
ok("B appeals", r.s === 200, r.j);
r = await call("POST", "/api/appeal", { text: "Please please please read this." }, { token: B.token });
ok("only one open appeal at a time", r.s === 409);
r = await call("GET", "/api/admin/queue", undefined, { cookie: adminCookie });
const ap = r.j.appeals.find(x => x.name === B.name);
ok("the admin sees the appeal with the ban reason", ap && ap.reason === "Bad words in chat", r.j.appeals);
r = await call("POST", "/api/admin/appeal", { id: ap.id, action: "accept", reply: "Okay, be kind." }, { cookie: adminCookie });
ok("the admin accepts it", r.s === 200);
r = await call("GET", "/api/ban", undefined, { token: B.token });
ok("B's ban is lifted and B sees the reply", r.j && !r.j.ban && r.j.appeal.status === "accepted" && r.j.appeal.reply === "Okay, be kind.", r.j);
r = await call("POST", "/api/admin/ban", { name: B.name, days: 0, reason: "Testing a permanent ban" }, { cookie: adminCookie });
ok("the admin bans by username", r.s === 200);
r = await call("GET", "/api/me", undefined, { token: B.token });
ok("a permanent ban has no end", r.j.ban && r.j.ban.until === 0, r.j);
r = await call("POST", "/api/admin/unban", { name: B.name }, { cookie: adminCookie });
ok("and unbans", r.s === 200 && !(await call("GET", "/api/me", undefined, { token: B.token })).j.ban);

console.log("Deleting an account");
r = await call("POST", "/api/account/delete", { password: "wrong password" }, { token: B.token });
ok("the wrong password is refused", r.s === 401);
r = await call("PUT", "/api/delve/wtest1", { name: "W", data: JSON.stringify({ seed: 1 }), baseRev: 0 }, { token: B.token });
r = await call("POST", "/api/account/delete", { password: B.pw }, { token: B.token });
ok("B deletes the account", r.s === 200, r.j);
r = await call("GET", "/api/me", undefined, { token: B.token });
ok("B's session is gone", r.s === 401);
r = await call("POST", "/api/login", { username: B.name, password: B.pw }, { origin: APP });
ok("B can't sign in any more", r.s === 401);
r = await call("POST", "/api/register", { username: B.name, password: "another pass 2" }, { origin: APP });
ok("the name is free again", r.s === 200);
r = await call("GET", "/api/delve", undefined, { token: r.j.token });
ok("nothing of the old account came back", r.s === 200 && r.j.worlds.length === 0, r.j);
r = await call("GET", "/api/admin/queue", undefined, { cookie: adminCookie });
hs.close(); bs.close();

console.log(fails ? "MOD TEST: " + fails + " FAILED" : "MOD TEST: all checks passed");
process.exit(fails ? 1 : 0);
