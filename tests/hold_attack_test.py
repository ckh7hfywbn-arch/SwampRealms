# Nov 30 controls (phone): the big button always jumps (it no longer turns into Attack with a sword); you attack by tapping the screen.
# Holding a finger down with a sword charges a heavy swing (no swing spam), and holding with the Cygnus Blaster fires until it is empty,
# then it only refills once you let go.
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from combat_places_test import world, DEVF
TID = [1]
async def touch(cdp, typ, x, y):   # each new touch gets its own id, like a real finger
    if typ == "touchStart": TID[0] += 1
    await cdp.send("Input.dispatchTouchEvent", {"type": typ, "touchPoints": [] if typ == "touchEnd" else [{"x": x, "y": y, "id": TID[0]}]})
async def hold(pg, cdp, x, y, ms):
    await touch(cdp, "touchStart", x, y); await pg.wait_for_timeout(ms); await touch(cdp, "touchEnd", x, y)
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await br.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        cdp = await ctx.new_cdp_session(pg)
        await world(pg)
        await pg.evaluate(DEVF, "^Give: Cygnus set"); await pg.wait_for_timeout(500)
        await pg.evaluate("() => { const C = __sbx.cbt; C.clear(); C.wpn(7); __sbx.choose('weapon'); __W.p.face = -1; }"); await pg.wait_for_timeout(400)
        b = await pg.evaluate("() => { const b = document.querySelector('#sbxPad .jump'); return { k: b.getAttribute('data-k'), atk: b.classList.contains('atk'), lab: b.getAttribute('aria-label') }; }")
        check("holding a sword, the big button is still Jump", b["k"] == "j" and not b["atk"] and b["lab"] == "Jump", str(b))
        jb = await pg.evaluate("() => { const r = document.querySelector('#sbxPad .jump').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }")
        y0 = await pg.evaluate("() => __W.p.y"); await touch(cdp, "touchStart", jb["x"], jb["y"]); await pg.wait_for_timeout(300); y1 = await pg.evaluate("() => __W.p.y"); await touch(cdp, "touchEnd", jb["x"], jb["y"])
        check("and pressing it jumps", y1 < y0 - 0.3, "y %.2f -> %.2f" % (y0, y1))
        await pg.wait_for_timeout(900)
        AIR = "() => { __W.p.face = -1; const v = __sbx.view(); return { x: v.ox + (__W.p.x - 3.5) * v.ts, y: v.oy + (__W.p.y - 3.2) * v.ts }; }"; air = await pg.evaluate(AIR)
        s0 = await pg.evaluate("() => __W.S.st.swings"); await pg.touchscreen.tap(air["x"], air["y"]); await pg.wait_for_timeout(400); s1 = await pg.evaluate("() => __W.S.st.swings")
        check("tapping the screen in front swings the sword", s1 == s0 + 1, "swings %d -> %d" % (s0, s1))
        await pg.wait_for_timeout(600); air = await pg.evaluate(AIR); s0 = await pg.evaluate("() => __W.S.st.swings")
        await hold(pg, cdp, air["x"], air["y"], 3000); s1 = await pg.evaluate("() => __W.S.st.swings")
        check("holding a finger down charges a heavy swing (no swing spam)", 1 <= s1 - s0 <= 4, "swings in 3 s: %d" % (s1 - s0))
        await pg.evaluate("() => { __sbx.choose('bow'); }"); await pg.wait_for_timeout(800); air = await pg.evaluate(AIR)
        s0 = await pg.evaluate("() => __W.S.st.shots"); await hold(pg, cdp, air["x"], air["y"], 6000); s1 = await pg.evaluate("() => __W.S.st.shots")
        check("holding fire empties the Cygnus Blaster (10 bolts, no refill while held)", 9 <= s1 - s0 <= 11, "bolts in 6 s: %d" % (s1 - s0))
        await pg.wait_for_timeout(4500); air = await pg.evaluate(AIR)
        s0 = await pg.evaluate("() => __W.S.st.shots"); await hold(pg, cdp, air["x"], air["y"], 1500); s1 = await pg.evaluate("() => __W.S.st.shots")
        check("after a rest it is full again", s1 - s0 >= 5, "bolts: %d" % (s1 - s0))
        b = await pg.evaluate("() => document.querySelector('#sbxPad .jump').getAttribute('data-k')")
        check("holding the blaster, the big button is still Jump", b == "j", b)
        await pg.screenshot(path="/tmp/cbt/controls.png")
        check("no page errors", not errs, "; ".join(errs[:3])); await ctx.close(); await br.close()
    if srv: srv.terminate()
    print("TAP CONTROLS", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
