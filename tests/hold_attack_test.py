# Nov 30 fixes: holding the phone Attack button swings at the sword's real pace (full-strength combos, not 20 weak swings a second),
# and the Cygnus Blaster runs dry when held down (it only refills after you stop firing).
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from combat_places_test import world, DEVF
HOLD = """async (ms) => { const b = [...document.querySelectorAll('[data-k="a"]')].find(x => x.offsetParent) || document.querySelector('[data-k="a"]');
  if (!b) return null; const o = { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true };
  b.dispatchEvent(new PointerEvent('pointerdown', o)); await new Promise(r => setTimeout(r, ms)); b.dispatchEvent(new PointerEvent('pointerup', o)); return true; }"""
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await br.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg)
        await pg.evaluate(DEVF, "^Give: Cygnus set"); await pg.wait_for_timeout(500)
        await pg.evaluate("() => { const C = __sbx.cbt; C.clear(); C.wpn(7); __sbx.choose('weapon'); __W.p.face = 1; const i = C.spawn('wolf', 1.6, 'stalk'); C.raw(i).hp = C.raw(i).mx = 99999; C.raw(i).spd = 0; }")
        s0 = await pg.evaluate("() => __W.S.st.swings")
        r = await pg.evaluate(HOLD, 3000)
        s1 = await pg.evaluate("() => __W.S.st.swings")
        n = s1 - s0; cd = await pg.evaluate("() => __sbx.WEAPONS[7].cd")
        mx = 3.0 / (cd * 0.85) + 2
        check("holding Attack with the Cygnus Saber swings at its real pace", r and 2 <= n <= mx, "swings in 3 s: %d (max about %.0f)" % (n, mx))
        await pg.evaluate("() => { __sbx.cbt.clear(); __sbx.choose('bow'); }"); await pg.wait_for_timeout(300)
        s0 = await pg.evaluate("() => __W.S.st.shots")
        await pg.evaluate(HOLD, 6000)
        s1 = await pg.evaluate("() => __W.S.st.shots")
        check("holding fire empties the Cygnus Blaster (10 bolts, then it must recharge)", 9 <= s1 - s0 <= 11, "bolts in 6 s: %d" % (s1 - s0))
        await pg.wait_for_timeout(4500)
        s0 = await pg.evaluate("() => __W.S.st.shots"); await pg.evaluate(HOLD, 1500); s1 = await pg.evaluate("() => __W.S.st.shots")
        check("after a rest it is full again", s1 - s0 >= 5, "bolts: %d" % (s1 - s0))
        check("no page errors", not errs, "; ".join(errs[:3])); await ctx.close(); await br.close()
    if srv: srv.terminate()
    print("HOLD ATTACK", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
