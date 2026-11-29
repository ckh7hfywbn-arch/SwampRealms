# Boss moments for Cap'n Gillbeard (the sea) and the Corrupted Hearts (Malcruor).
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
DEV = """(re) => { const A = __sbx.dev.A; let n = 0; Object.keys(A).forEach(k => (A[k] || []).forEach(a => { if (new RegExp(re).test(a[0])) { a[1](); n++; } })); return n; }"""
OUT = os.environ.get("SHOTS", "/tmp/cyg")
async def clear(pg):
    for i in range(4):
        for lab in ("Let's begin", "Resume", "Close", "Got it", "OK", "Enter"):
            b = pg.get_by_text(lab, exact=True)
            if await b.count() and await b.first.is_visible():
                try: await b.first.click(timeout=1500)
                except Exception: pass
        await pg.wait_for_timeout(300)
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS); ctx = await smoke.new_ctx(br, "desk")
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "401" not in m.text and "ERR_" not in m.text else None)
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('Sea QA')"); await pg.wait_for_timeout(7000); await clear(pg)
        # --- the sea Captain ---
        await pg.evaluate(DEV, "^Croaker's Pier$"); await pg.wait_for_timeout(4000); await clear(pg)
        await pg.evaluate(DEV, "^Every dive item"); await pg.evaluate("() => __sbx.life.dive()"); await pg.wait_for_timeout(3500); await clear(pg)
        c = await pg.evaluate("() => __sbx.life.seaCap()"); check("Cap'n Gillbeard spawned at sea", bool(c), str(c))
        if c:
            await pg.wait_for_timeout(300); await pg.screenshot(path=OUT + "/sea_0.png")
            await pg.evaluate("() => { const c = __sbx.life.seaCap(); return __sbx.life.seaHit(Math.ceil(c.hp - c.hpm * 0.45)); }")
            await pg.wait_for_timeout(200); r = await pg.evaluate("() => ({ c: __sbx.life.seaCap(), cine: __sbx.life.cine() })"); await pg.screenshot(path=OUT + "/sea_1.png")
            check("half health: he reels and the bars come in", r["c"]["ph2"] == 1 and r["cine"]["c"] > 0, str(r))
            await pg.wait_for_timeout(1500)
            await pg.evaluate("() => __sbx.life.seaHit(99999)"); await pg.wait_for_timeout(450); await pg.screenshot(path=OUT + "/sea_2.png")
            await pg.wait_for_timeout(700); r = await pg.evaluate("() => __sbx.life.cine()"); await pg.screenshot(path=OUT + "/sea_3.png")
            check("defeat: a victory beam", r["v"] > 0, str(r))
            await pg.wait_for_timeout(2500)
        # --- a Corrupted Heart ---
        await pg.evaluate(DEV, "^Croaker's Pier$")  # toggles nothing if not on pier; leave the sea via reload instead
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000); await pg.get_by_text("Continue", exact=True).first.click(); await pg.wait_for_timeout(6000); await clear(pg)
        await pg.evaluate("() => { __W.S.molt = 'tree'; }")   # skip the Swamp Awakening, which gates Malcruor
        await pg.evaluate(DEV, "^Malcruor \\(the corrupt world\\)$"); await pg.wait_for_timeout(3000); await clear(pg)
        await pg.keyboard.press("f"); await pg.wait_for_timeout(9000); await clear(pg)
        await pg.evaluate(DEV, "^Malcruor: nearest Corrupted Heart$"); await pg.wait_for_timeout(3500); await clear(pg)
        await pg.screenshot(path=OUT + "/heart_pre.png"); print("   inMC", await pg.evaluate("() => ({ hearts: (window.__sbx && __sbx.life.heart && 1), x: __W && __W.p && Math.round(__W.p.x) })"))
        h = await pg.evaluate("() => __sbx.life.heart()"); check("found a Corrupted Heart", bool(h), str(h))
        if h:
            await pg.evaluate("() => __sbx.life.heart(99999)"); await pg.wait_for_timeout(500); await pg.screenshot(path=OUT + "/heart_0.png")
            r = await pg.evaluate("() => __sbx.life.cine()"); check("heart broken: bars and a golden beam", r["v"] > 0 and r["c"] > 0, str(r))
            await pg.wait_for_timeout(4000)
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    print("SEABOSS", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
