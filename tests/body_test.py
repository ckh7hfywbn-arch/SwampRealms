"""Request body limit in worker.js readJson() (1,200,000 bytes), against a LOCAL Worker only (wrangler dev on 127.0.0.1).

Uses raw sockets so it can send bodies with no Content-Length (chunked), a wrong Content-Length, and exact sizes.
POST /api/register is the probe: an unreadable body answers 400 "Bad request"; a readable JSON body with a bad name answers with a
name error instead, so the two are told apart without making any account.
Run: python3 tests/body_test.py [http://127.0.0.1:8787]"""
import json, socket, sys, time
from urllib.parse import urlparse

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8787"
U = urlparse(BASE)
if U.hostname not in ("127.0.0.1", "localhost"):
    sys.exit("refusing to run against " + BASE + " (local Worker only)")
MAX = 1200000
fails = 0


def send(body: bytes, mode="cl", cl=None, chunk=65536):
    s = socket.create_connection((U.hostname, U.port or 80), timeout=30)
    head = "POST /api/register HTTP/1.1\r\nHost: %s:%d\r\nContent-Type: application/json\r\nConnection: close\r\n" % (U.hostname, U.port or 80)
    if mode == "cl":
        head += "Content-Length: %d\r\n" % (len(body) if cl is None else cl)
    else:
        head += "Transfer-Encoding: chunked\r\n"
    s.sendall((head + "\r\n").encode())
    try:
        if mode == "cl":
            s.sendall(body)
        else:
            for i in range(0, len(body), chunk):
                part = body[i:i + chunk]
                s.sendall(b"%x\r\n" % len(part) + part + b"\r\n")
            s.sendall(b"0\r\n\r\n")
    except (BrokenPipeError, ConnectionResetError):
        pass   # the server may answer and close before the whole oversized body is sent
    data = b""
    try:
        while True:
            d = s.recv(65536)
            if not d:
                break
            data += d
    except (ConnectionResetError, socket.timeout):
        pass
    s.close()
    head, _, rest = data.partition(b"\r\n\r\n")
    status = int(head.split(b" ")[1]) if head else 0
    if b"transfer-encoding: chunked" in head.lower():   # de-chunk the reply
        out, r = b"", rest
        while r:
            ln, _, r = r.partition(b"\r\n")
            n = int(ln or b"0", 16)
            if n == 0:
                break
            out += r[:n]; r = r[n + 2:]
        rest = out
    try:
        j = json.loads(rest)
    except Exception:
        j = None
    return status, j


def padded(n):   # a JSON object of exactly n bytes, with a name the server will refuse (so no account is made)
    base = '{"name":"x","password":"short","pad":""}'
    return (base[:-2] + "a" * (n - len(base)) + '"}').encode()


def check(label, res, readable):
    global fails
    status, j = res
    err = (j or {}).get("error", "")
    got_readable = status != 400 or err != "Bad request"
    ok = got_readable == readable
    if not ok:
        fails += 1
    print(("ok  " if ok else "FAIL"), label, "->", status, err[:60])


check("normal small JSON", send(json.dumps({"name": "x", "password": "short"}).encode()), True)
check("normal JSON, no Content-Length (chunked)", send(json.dumps({"name": "x", "password": "short"}).encode(), mode="chunked"), True)
check("exactly 1,200,000 bytes", send(padded(MAX)), True)
check("exactly 1,200,000 bytes, chunked", send(padded(MAX), mode="chunked"), True)
check("1,200,001 bytes", send(padded(MAX + 1)), False)
check("1,200,001 bytes, chunked (no Content-Length)", send(padded(MAX + 1), mode="chunked"), False)
t = time.time()
check("5 MB, chunked (no Content-Length)", send(padded(5 * MAX), mode="chunked"), False)
print("     (answered in %.2fs)" % (time.time() - t))
check("5 MB with a correct Content-Length", send(padded(5 * MAX)), False)
check("malformed JSON", send(b'{"name": "x", '), False)
check("JSON that is not an object (a number)", send(b"5"), False)
check("JSON null", send(b"null"), False)
check("empty body", send(b""), False)
check("invalid bytes", send(b"\xff\xfe{\x00"), False)
print("BODY", "ok" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
