#!/usr/bin/env python3
"""Hostile multiplayer messages, delivered straight into the game (no server), local only.

The game's own test harness (__decoT.mp.fake / recv) makes this page a host or a guest; then it receives messages a bad guest could
send through the relay, and checks they change nothing they shouldn't, while the normal versions still work.
  python3 tests/mp_guard.py         # the current files
  python3 tests/mp_guard.py --old   # sandbox.js and delve-decor.js from the previous commit (shows what the fix changed)
Prints MPGUARD ok or the failures."""
import asyncio, json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright

OLD = "--old" in sys.argv
fails = []


def check(label, cond, extra=""):
    print(("  ok  " if cond else "  FAIL"), label, extra)
    if not cond:
        fails.append(label)


async def main():
    srv = smoke.start_server()
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await smoke.new_ctx(br, "desk")
        if OLD:
            import tempfile
            tmp = tempfile.mkdtemp()
            for f in ("sandbox.js", "delve-decor.js"):
                with open(os.path.join(tmp, f), "wb") as fh:
                    fh.write(subprocess.run(["git", "show", "HEAD:" + f], cwd=smoke.ROOT, capture_output=True).stdout)
                def mk(path):
                    async def h(route, request=None):
                        await route.fulfill(status=200, content_type="application/javascript", path=path)
                    return h
                h = mk(os.path.join(tmp, f))
                await ctx.route(re.compile(r"/" + re.escape(f) + r"(\?.*)?$"), h)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('MP Guard')"); await pg.wait_for_timeout(6000)

        print("As the host, messages from guest 2:")
        await pg.evaluate("""() => { __decoT.mp.fake(1, 'host', 'Hosty'); __decoT.mp.recv({ t: 'join', id: 2, name: 'Ann', role: 'guest' }); __decoT.mp.flush(); }""")
        r = await pg.evaluate("""() => { const R = (m) => { try { __decoT.mp.recv(Object.assign({ from: 2 }, m)); return ''; } catch (e) { return String(e); } };
          const S = __W.S, T = __W.T, out = {};
          out.e1 = R({ t: 'water', k: '__proto__' });
          out.w = ({}).w;
          out.e2 = R({ t: 'farm', k: '__proto__', c: 'constructor' }) + R({ t: 'farm', k: 'constructor', c: 'constructor' }) + R({ t: 'farm', k: '7,7', c: 'toString' });
          out.farmJunk = ['constructor', '7,7'].filter(k => Object.prototype.hasOwnProperty.call(S.farm, k));
          const crop = Object.keys(SbxExtra.CROPS)[0]; R({ t: 'farm', k: '9,9', c: crop }); out.farmOk = !!(S.farm['9,9'] && S.farm['9,9'].c === crop);
          R({ t: 'water', k: '9,9' }); out.waterOk = S.farm['9,9'] && S.farm['9,9'].w > 0;
          out.e3 = R({ t: 'deco', op: 'upd', id: '__proto__', f: { f: 5, v: 3, st: 2, oy: 1 } });
          out.f = ({}).f; out.v = ({}).v;
          out.e4 = R({ t: 'deco', op: 'add', r: { id: '__proto__', k: 'x', p: 'g:1,1', s: 'a', o: 0 } });
          out.protoChanged = Object.getPrototypeOf(S.deco && S.deco.o || {}) !== Object.prototype;
          // a chest next to the player: put an inherited "item" in it, then a real one
          const x = Math.floor(__W.p2.x) + 2, y = Math.floor(__W.p2.y); __W.setT(x, y, T.CHEST); const k = x + ',' + y;
          out.e5 = R({ t: 'chm', k, item: 'constructor', n: 5, dir: 'put', rid: 1 }) + R({ t: 'chm', k, item: 'hasOwnProperty', n: 5, dir: 'put', rid: 2 }) + R({ t: 'chm', k, item: 'toString', n: 3, dir: 'take', rid: 3 });
          const c = S.chests[k] || S.chests[Object.keys(S.chests).find(q => q.endsWith(k)) || ''] || {};
          out.chestJunk = ['constructor', 'hasOwnProperty', 'toString'].filter(q => Object.prototype.hasOwnProperty.call(c, q));
          const item = Object.keys(__W.S.inv).concat(['stick', 'pebble', 'fiber']).find(q => SbxWorld.ITEMS[q] && !SbxWorld.ITEMS[q].tool);
          R({ t: 'chm', k, item, n: 4, dir: 'put', rid: 4 }); out.chestOk = c[item] === 4 ? item : JSON.stringify(c);
          return out; }""")
        check("water '__proto__' does not touch every object", r["w"] is None and not r["e1"], r["e1"])
        check("farm with inherited crop or key adds nothing", r["farmJunk"] == [] and not r["e2"], str(r["farmJunk"]) + r["e2"])
        check("a real farm message from a guest still plants", r["farmOk"])
        check("a real water message from a guest still waters", bool(r["waterOk"]))
        check("decoration update '__proto__' does not touch every object", r["f"] is None and r["v"] is None and not r["e3"], r["e3"])
        check("decoration record '__proto__' does not change the store", not r["protoChanged"] and not r["e4"], r["e4"])
        check("chest put/take of inherited names adds nothing", r["chestJunk"] == [] and not r["e5"], str(r["chestJunk"]) + r["e5"])
        check("a real chest put from a guest still works", r["chestOk"] not in (None, "{}") and not r["chestOk"].startswith("{"), str(r["chestOk"]))

        print("As a guest (host is 1, another guest is 2):")
        await pg.reload(wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('MP Guard 2')"); await pg.wait_for_timeout(6000)
        r = await pg.evaluate("""async () => { __decoT.mp.fake(5, 'guest', 'Bo');
          __decoT.mp.recv({ t: 'hello', id: 5, role: 'guest', players: [{ id: 1, name: 'Hosty', role: 'host' }, { id: 2, name: 'Ann', role: 'guest' }] });
          const S = __W.S, out = {}, d0 = S.days | 0, env = (from, d) => __decoT.mp.recv(Object.assign({ t: 'env', time: S.time, days: d }, from === undefined ? {} : { from }));
          env(2, d0 + 11); out.fromGuest = S.days;
          env('1', d0 + 12); out.fromString = S.days;
          env(undefined, d0 + 13); out.noFrom = S.days;
          __decoT.mp.recv({ t: 'chgive', L: { constructor: 5, toString: 2 }, from: 1 });
          out.invJunk = ['constructor', 'toString'].filter(q => Object.prototype.hasOwnProperty.call(S.inv, q));
          env(1, d0 + 14); out.fromHost = S.days; out.d0 = d0;
          return out; }""")
        check("host-only world message 'from' another guest is ignored", r["fromGuest"] == r["d0"], str(r))
        check("... with the host's id as text is ignored", r["fromString"] == r["d0"])
        check("... with no sender is ignored", r["noFrom"] == r["d0"])
        check("host gift of inherited names adds nothing", r["invJunk"] == [], str(r["invJunk"]))
        check("the real message from the host still applies", r["fromHost"] == r["d0"] + 14, str(r))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    print("MPGUARD", ("(old files) " if OLD else "") + ("ok" if not fails else "%d FAILED" % len(fails)))
    sys.exit(1 if fails else 0)

asyncio.run(main())
