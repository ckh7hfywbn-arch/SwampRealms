#!/usr/bin/env python3
"""Accounts, cloud saves and leaderboard checks against a LOCAL copy of the Worker (never the live site).

Start a local Worker with its own empty local database first, for example:
    npx wrangler d1 execute <db name> --local --file=schema.sql
    npx wrangler dev --local --port 8787
then run:   python3 tests/api_test.py [http://127.0.0.1:8787]
Each run makes new random test accounts. The script refuses any address that is not on this computer.
"""
import json, sys, random, string, urllib.request, urllib.error

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8787").rstrip("/")
if not BASE.startswith(("http://127.0.0.1", "http://localhost")):
    raise SystemExit("api_test.py only runs against a local Worker")
urllib.request.install_opener(urllib.request.build_opener(urllib.request.ProxyHandler({})))
fails = []

def call(method, path, body=None, cookie="", headers=None, raw=None):
    h = {"content-type": "application/json"} if body is not None or raw is not None else {}
    if cookie: h["cookie"] = cookie
    h.update(headers or {})
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        r = urllib.request.urlopen(req, timeout=30); code, txt, hdr = r.status, r.read().decode(), r.headers
    except urllib.error.HTTPError as e:
        code, txt, hdr = e.code, e.read().decode(), e.headers
    try: j = json.loads(txt)
    except Exception: j = None
    return code, j, hdr

def check(name, ok, info=""):
    print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else "  " + str(info)[:200]))
    if not ok: fails.append(name)

def user():
    return "t_" + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(10))

def register(name, pw="correct horse 1"):
    c, j, h = call("POST", "/api/register", {"username": name, "password": pw})
    ck = (h.get("set-cookie") or "").split(";")[0]
    return c, j, ck

print("Accounts")
a, b = user(), user()
c, j, ca = register(a); check("register a new account", c == 200 and ca.startswith("sv_session="), (c, j))
h = call("POST", "/api/register", {"username": a, "password": "correct horse 1"})[0]; check("the same name can't be taken twice", h == 409, h)
check("a short password is refused", call("POST", "/api/register", {"username": user(), "password": "short"})[0] == 400)
check("a bad username is refused", call("POST", "/api/register", {"username": "<b>x</b>", "password": "correct horse 1"})[0] == 400)
check("register without JSON is refused", call("POST", "/api/register", raw=b"username=x", headers={"content-type": "application/x-www-form-urlencoded"})[0] == 400)
c, j, cb = register(b)
c, j, _ = call("GET", "/api/me", cookie=ca); check("signed in: /api/me knows who you are", c == 200 and j["user"]["name"] == a, (c, j))
check("signed out: /api/me says so", call("GET", "/api/me")[0] == 401)
check("a made-up session is refused", call("GET", "/api/me", cookie="sv_session=" + "a" * 64)[0] == 401)
check("a wrong password is refused", call("POST", "/api/login", {"username": a, "password": "wrong password"})[0] == 401)
c, j, h = call("POST", "/api/login", {"username": a.upper(), "password": "correct horse 1"}); check("sign in works (name in any case)", c == 200, (c, j))
check("writes from another website are refused", call("PUT", "/api/save", {"data": {}, "baseRev": 0}, cookie=ca, headers={"origin": "https://evil.example"})[0] == 403)

print("Card, coin and crystal save")
d1 = {"cards": {"c1": 1}, "packs": {"coins": 5}, "crystals": {"c": 3}}
c, j, _ = call("PUT", "/api/save", {"data": d1, "baseRev": 0}, cookie=ca); check("first save", c == 200 and j["rev"] == 1, (c, j))
c, j, _ = call("PUT", "/api/save", {"data": d1, "baseRev": 0}, cookie=ca); check("a save based on an old copy is a conflict, not an overwrite", c == 409 and j.get("rev") == 1, (c, j))
c, j, _ = call("PUT", "/api/save", {"data": {"cards": {}}, "baseRev": 1}, cookie=ca); check("a save missing parts is refused", c == 400, (c, j))
check("saving needs a sign-in", call("PUT", "/api/save", {"data": d1, "baseRev": 1})[0] == 401)
c, j, _ = call("GET", "/api/me", cookie=cb); check("another account can't see this save", c == 200 and j["save"] is None, (c, j))

print("Adventure worlds")
w = json.dumps({"seed": 42, "inv": {"wood": 3}})
c, j, _ = call("PUT", "/api/delve/wtest1234", {"name": "Mine", "data": w, "baseRev": 0}, cookie=ca); check("back up a world", c == 200 and j["rev"] == 1, (c, j))
c, j, _ = call("PUT", "/api/delve/wtest1234", {"name": "Mine", "data": w, "baseRev": 0}, cookie=ca); check("an old copy can't overwrite a newer backup", c == 409, (c, j))
check("another account can't read it", call("GET", "/api/delve/wtest1234", cookie=cb)[0] == 404)
call("DELETE", "/api/delve/wtest1234", cookie=cb)
check("another account can't delete it", call("GET", "/api/delve/wtest1234", cookie=ca)[0] == 200)
check("a world without a seed is refused", call("PUT", "/api/delve/wtest9999", {"name": "x", "data": "{}", "baseRev": 0}, cookie=ca)[0] == 400)
check("a bad world id is refused", call("GET", "/api/delve/..%2Fx", cookie=ca)[0] == 400)
big = json.dumps({"name": "x", "data": json.dumps({"seed": 1, "pad": "x" * 1300000}), "baseRev": 0}).encode()
check("an oversized upload is refused", call("PUT", "/api/delve/wtest5555", raw=big, cookie=ca)[0] in (400, 413))

print("Leaderboard and multiplayer")
check("a score needs a sign-in", call("POST", "/api/board/derby", {"score": 5})[0] == 401)
check("an impossible score is refused", call("POST", "/api/board/derby", {"score": 999999}, cookie=ca)[0] == 400)
c, j, _ = call("POST", "/api/board/derby", {"score": 12}, cookie=ca); check("a real score is kept", c == 200 and j["me"]["score"] == 12, (c, j))
check("hosting a world needs a sign-in", call("POST", "/api/mp/host", {"name": "x"})[0] == 401)
c, j, _ = call("POST", "/api/mp/host", {"name": "<img src=x>Swamp", "pub": 0}, cookie=ca); check("host a room", c == 200 and len(j.get("code", "")) == 6, (c, j))
c, j2, _ = call("GET", "/api/mp/room/" + j["code"]); check("room names are cleaned", c == 200 and "<" not in j2["name"], (c, j2))

print("Wrong-password limit")
for i in range(8): call("POST", "/api/login", {"username": b, "password": "nope nope"})
check("too many wrong passwords are slowed down", call("POST", "/api/login", {"username": b, "password": "correct horse 1"})[0] == 429)

print("Sign out")
call("POST", "/api/logout", {}, cookie=ca)
check("the old session stops working", call("GET", "/api/me", cookie=ca)[0] == 401)

print("ERRORS", len(fails))
sys.exit(1 if fails else 0)
