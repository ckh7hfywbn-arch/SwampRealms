import asyncio, sys
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from PIL import Image
async def main():
    srv = smoke.start_server(); fails = []; shots = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS); ctx = await smoke.new_ctx(br, "desk")
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "401" not in m.text and "ERR_" not in m.text else None)
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('Mob QA')"); await pg.wait_for_timeout(7000)
        for i in range(5):
            for lab in ("Let's begin", "Resume"):
                b = pg.get_by_text(lab, exact=True)
                if await b.count() and await b.first.is_visible():
                    try: await b.first.click(timeout=2000)
                    except Exception: pass
            await pg.wait_for_timeout(400)
        await pg.evaluate("() => { __W.S.time = 120; }"); await pg.wait_for_timeout(800)
        await pg.screenshot(path="/tmp/cyg/mob_start.png")
        print("   x moves?", await pg.evaluate("() => new Promise(r => { const i = __sbx.life.spawn('wolf', 25); const e = __sbx.life.en()[i]; const x = e.x; setTimeout(() => r([x, e.x, e.st]), 1500); })"))
        # god mode so the test isn't cut short
        await pg.evaluate("() => { try { __sbx.dev.A && 0; } catch (e) {} }")
        E = "__W.enemies ? __W.enemies : __sbx.life.en()"
        # 1) NOTICE: a wolf patrolling far off, then the player is put within reach
        await pg.evaluate("() => { const i = __sbx.life.spawn('wolf', 14); const e = __sbx.life.en()[i]; e.st = 'patrol'; e.dir = 1; window.__wolf = e; }")
        await pg.wait_for_timeout(600)
        seen = await pg.evaluate("""() => new Promise(res => { const e = window.__wolf; e.x = __W.p.x + 6; const log = []; const t0 = performance.now();
          (function f() { log.push([Math.round(performance.now() - t0), e.st, +(e.nt || 0).toFixed(2), Math.abs(e.mv || 0) > 0]); if (performance.now() - t0 < 1400) requestAnimationFrame(f); else res(log); })(); })""")
        firstStalk = next((r for r in seen if r[1] in ("stalk", "wind")), None); notice = [r for r in seen if r[2] > 0]
        check("a calm wolf pauses to notice you before it stalks", bool(notice) and not any(r[3] for r in notice), "notice frames %d, first %s" % (len(notice), firstStalk))
        moved_after = any(r[3] for r in seen if r[2] == 0 and r[0] > (notice[-1][0] if notice else 0))
        check("then it hunts as before", moved_after or any(r[1] == "wind" for r in seen))
        await pg.evaluate("() => { __sbx.life.en().length = 0; }")
        # 2) LOOK AROUND: force a look and watch it turn both ways without moving
        await pg.evaluate("() => { const i = __sbx.life.spawn('wolf', 20); const e = __sbx.life.en()[i]; e.st = 'patrol'; window.__w2 = e; }"); await pg.wait_for_timeout(400)
        lk = await pg.evaluate("""() => new Promise(res => { const e = window.__w2; e.lk = e.lkD = 1.6; e.sn = 1; const dirs = new Set(); const x0 = e.x; const t0 = performance.now();
          (function f() { dirs.add(e.dir); if (performance.now() - t0 < 1500) requestAnimationFrame(f); else res({ turns: dirs.size, moved: Math.abs(e.x - x0) }); })(); })""")
        check("looking around turns both ways and stands still", lk["turns"] == 2 and lk["moved"] < 0.3, str(lk))
        await pg.evaluate("() => { __sbx.life.en().length = 0; }")
        # 3) DEATHS: kill one of each style beside the player and snapshot mid-death
        for k in ("wolf", "bat", "crab"):
            await pg.evaluate("(k) => { const i = __sbx.life.spawn(k, 2.5); const e = __sbx.life.en()[i]; e.cd = 9; window.__d = e; }", k); await pg.wait_for_timeout(350)
            await pg.evaluate("() => { const e = window.__d; e.hp = 1; if (__sbxMobs && __sbxMobs.hit) __sbxMobs.hit(e, 99, -1); }")
            await pg.wait_for_timeout(200); p1 = "/tmp/cyg/die_%s.png" % k; await pg.screenshot(path=p1); shots.append(p1)
            st = await pg.evaluate("() => ({ def: !!window.__d.def, dd: window.__d.dd })"); check(k + " died with a death style", st["def"], str(st))
            await pg.wait_for_timeout(700); await pg.evaluate("() => { __sbx.life.en().length = 0; }")
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    ims = [Image.open(p).crop((560, 330, 880, 500)).resize((640, 340), Image.NEAREST) for p in shots]
    out = Image.new("RGB", (640 * len(ims), 340)); [out.paste(im, (i * 640, 0)) for i, im in enumerate(ims)]; out.save("/tmp/cyg/die_sheet.png")
    print("MOBS", "ok" if not fails else "%d FAILED" % len(fails))
asyncio.run(main())
