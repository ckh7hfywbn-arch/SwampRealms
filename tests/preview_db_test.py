"""Preview database guard in worker.js, against a LOCAL Worker started as a preview:
  npx wrangler dev --local --port 8788 --var SV_ENV:preview --persist-to .prevstate

  python3 tests/preview_db_test.py closed   # its database has no test marker (stands in for the live one): every route must refuse
  python3 tests/preview_db_test.py open     # after test-db-marker.sql was run on it: accounts work again
Never point this at a real site."""
import json, sys, urllib.request, urllib.error

want = sys.argv[1] if len(sys.argv) > 1 else "closed"
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://127.0.0.1:8788"
if not BASE.startswith(("http://127.0.0.1", "http://localhost")):
    sys.exit("local Worker only")
fails = 0


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method, headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=20) as res:
            return res.status, json.loads(res.read() or b"null")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"null")
        except Exception:
            return e.code, None


import random
NEW = "prev%d" % random.randint(10000, 99999)   # open: made first, then signed in to, so the check needs no account already there
routes = [("GET", "/api/me", None), ("POST", "/api/register", {"username": NEW, "password": "password123"}),
          ("POST", "/api/login", {"username": NEW, "password": "password123"}), ("GET", "/api/delve", None),
          ("GET", "/api/mp/list", None), ("GET", "/api/mp/room/ABCDEF", None), ("POST", "/api/save", {"data": {}})]
for m, p, b in routes:
    s, j = call(m, p, b)
    if want == "closed":
        ok = s == 503
    else:
        ok = s != 503 and not (p == "/api/login" and s != 200)
    if not ok:
        fails += 1
    print(("ok  " if ok else "FAIL"), m, p, "->", s, ((j or {}).get("error") or "")[:70])
print("PREVIEW", want, "ok" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
