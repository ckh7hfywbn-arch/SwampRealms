import asyncio, sys
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from PIL import Image
DEV = """(re) => { const A = __sbx.dev.A; let n = 0; Object.keys(A).forEach(k => (A[k] || []).forEach(a => { if (new RegExp(re).test(a[0])) { a[1](); n++; } })); return n; }"""
async def main():
    srv = smoke.start_server(); fails = []; shots = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS); ctx = await smoke.new_ctx(br, "desk")
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "401" not in m.text and "ERR_" not in m.text else None)
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('Cap QA')"); await pg.wait_for_timeout(7000)
        for i in range(5):
            for lab in ("Let's begin", "Resume"):
                b = pg.get_by_text(lab, exact=True)
                if await b.count() and await b.first.is_visible():
                    try: await b.first.click(timeout=2000)
                    except Exception: pass
            await pg.wait_for_timeout(400)
        print("   dev", await pg.evaluate(DEV, "Sunken Hollow"))
        await pg.wait_for_timeout(4500)
        for i in range(4):
            for lab in ("Resume", "Close", "Got it", "OK"):
                b = pg.get_by_text(lab, exact=True)
                if await b.count() and await b.first.is_visible():
                    try: await b.first.click(timeout=1500)
                    except Exception: pass
            await pg.wait_for_timeout(300)
        c = await pg.evaluate("() => __sbx.life.cap() && { x: __sbx.life.cap().x, hp: __sbx.life.cap().hp }")
        check("found Captain Saltjaw in his lair", bool(c), str(c))
        if c:
            async def snap(l):
                pth = "/tmp/cyg/cap_%d.png" % len(shots); await pg.screenshot(path=pth); shots.append((pth, l))
            await snap("lair")
            r = await pg.evaluate("() => { const m = __sbx.life.cap(); m.awake = true; m.st = 'chase'; return __sbx.life.hitCap(Math.ceil(m.hp - m.mx * 0.48)); }")
            await pg.wait_for_timeout(250); r = await pg.evaluate("() => ({ st: __sbx.life.cap().st, crew: !!__sbx.life.cap().crew, cine: __sbx.life.cine() })")
            check("crew call: he staggers, bars in", r["crew"] and (r["st"] == "stag" or r["cine"]["c"] > 0), str(r)); await snap("crew call")
            await pg.wait_for_timeout(1500)
            await pg.evaluate("() => { const m = __sbx.life.cap(); return __sbx.life.hitCap(Math.ceil(m.hp - m.mx * 0.33)); }"); await pg.wait_for_timeout(300); await snap("rage stagger")
            await pg.wait_for_timeout(500); r = await pg.evaluate("() => ({ st: __sbx.life.cap().st, rage: __sbx.life.cap().rage, cine: __sbx.life.cine() })"); await snap("slam")
            check("rage: he slams the deck and the floor cracks", r["rage"] == 1 and r["cine"]["k"] > 0, str(r))
            await pg.wait_for_timeout(1200)
            await pg.evaluate("() => __sbx.life.hitCap(99999)"); await pg.wait_for_timeout(400); await snap("buckle")
            await pg.wait_for_timeout(1200); await snap("beam"); r = await pg.evaluate("() => __sbx.life.cine()")
            check("defeat: a victory beam", r["v"] > 0, str(r))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    if shots:
        ims = [Image.open(p).crop((250, 120, 1150, 720)).resize((450, 300)) for p, l in shots]
        out = Image.new("RGB", (450 * 4, 300 * ((len(ims) + 3) // 4))); [out.paste(im, ((i % 4) * 450, (i // 4) * 300)) for i, im in enumerate(ims)]; out.save("/tmp/cyg/cap_sheet.png")
    print([l for p, l in shots]); print("CAPTAIN", "ok" if not fails else "%d FAILED" % len(fails))
asyncio.run(main())
