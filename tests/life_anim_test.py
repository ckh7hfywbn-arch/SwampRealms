import asyncio, sys
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
smoke.PHONE = dict(smoke.PHONE, viewport={"width": 844, "height": 390})
from playwright.async_api import async_playwright
from PIL import Image
DEV = """(re) => { const A = __sbx.dev.A; let n = 0; Object.keys(A).forEach(k => (A[k] || []).forEach(a => { if (new RegExp(re).test(a[0])) { a[1](); n++; } })); return n; }"""
CROP = (580, 330, 820, 490) if len(sys.argv) < 2 else (700, 300, 1000, 520)
async def main():
    srv = smoke.start_server(); shots = []; fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS); ctx = await smoke.new_ctx(br, sys.argv[1] if len(sys.argv) > 1 else "desk")
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "401" not in m.text and "ERR_" not in m.text else None)
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('Life QA')"); await pg.wait_for_timeout(7000)
        b = pg.get_by_text("Let's begin")
        if await b.count():
            try: await b.first.click(timeout=3000)
            except Exception: pass
        await pg.evaluate("() => { __W.S.time = 120; }"); await pg.wait_for_timeout(1000)
        for i in range(5):
            for lab in ("Let's begin", "Resume"):
                b = pg.get_by_text(lab, exact=True)
                if await b.count() and await b.first.is_visible():
                    try: await b.first.click(timeout=2000)
                    except Exception: pass
            await pg.wait_for_timeout(400)
        await pg.wait_for_timeout(800)
        async def snap(label):
            path = "/tmp/cyg/life_%d.png" % len(shots); await pg.screenshot(path=path); shots.append((path, label))
        # 1) knockdown
        await pg.evaluate("() => __sbx.hurt(9999, 'wolf')"); await pg.wait_for_timeout(60)
        print("   after hit", await pg.evaluate("() => ({ a: !!__sbx.life.DEATHA, why: __sbx.life.why() })"))
        t0 = await pg.evaluate("() => performance.now()")
        st = await pg.evaluate("() => ({ a: !!__sbx.life.DEATHA, dead: !document.getElementById('sbxDead').hidden })")
        for ms in (120, 420, 800, 1150):
            w = ms - (await pg.evaluate("() => performance.now()") - t0)
            if w > 0: await pg.wait_for_timeout(w)
            await snap("death %dms" % ms)
        check("during the knockdown the death screen waits", st["a"] and not st["dead"], str(st))
        await pg.wait_for_timeout(700)
        st = await pg.evaluate("() => ({ a: !!__sbx.life.DEATHA, dead: !document.getElementById('sbxDead').hidden, hp: __W.hp })")
        check("then the death screen opens, as before", (not st["a"]) and st["dead"], str(st))
        await pg.wait_for_timeout(900)
        await pg.get_by_text("Respawn", exact=True).first.click(); await pg.wait_for_timeout(150)
        await pg.screenshot(path="/tmp/cyg/after_respawn.png"); print("   paused?", await pg.evaluate("() => __sbx.life.why()"))
        for ms in (200, 900, 1400):
            await pg.wait_for_timeout(ms - 150 if ms == 200 else 500); await snap("wake %dms" % ms)
        await pg.wait_for_timeout(600)
        # 2) wake is cancelled by moving
        await pg.evaluate("() => __sbx.life.wake()"); await pg.wait_for_timeout(200)
        await pg.keyboard.down("d"); await pg.wait_for_timeout(250); await pg.keyboard.up("d")
        check("moving cancels the wake-up at once", not await pg.evaluate("() => !!__sbx.life.WAKE"))
        # 3) idle: sit
        await pg.wait_for_timeout(1200); await pg.evaluate(DEV, "Set: idle 24 s"); await pg.wait_for_timeout(600); print("   why", await pg.evaluate("() => __sbx.life.why()")); await snap("idle sit")
        await pg.evaluate(DEV, "Set: idle 14 s"); await pg.wait_for_timeout(450); await snap("idle stretch")
        await pg.evaluate(DEV, "Set: idle 7 s"); await pg.wait_for_timeout(550); await snap("idle glance")
        await pg.keyboard.down("a"); await pg.wait_for_timeout(40); await snap("turn squash"); await pg.wait_for_timeout(300); await pg.keyboard.up("a")
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    ims = [Image.open(p).crop(CROP).resize(((CROP[2]-CROP[0])*2, (CROP[3]-CROP[1])*2), Image.NEAREST) for p, l in shots]
    w, h = ims[0].size; cols = 4; rows = (len(ims) + cols - 1) // cols
    out = Image.new("RGB", (w * cols, h * rows)); [out.paste(im, ((i % cols) * w, (i // cols) * h)) for i, im in enumerate(ims)]; out.save("/tmp/cyg/life_sheet.png")
    print([l for p, l in shots]); print("LIFE", "ok" if not fails else "%d FAILED" % len(fails))
asyncio.run(main())
