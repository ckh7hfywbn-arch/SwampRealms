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
        await pg.evaluate("__sbx.createWorld('Boss QA')"); await pg.wait_for_timeout(7000)
        for i in range(5):
            for lab in ("Let's begin", "Resume"):
                b = pg.get_by_text(lab, exact=True)
                if await b.count() and await b.first.is_visible():
                    try: await b.first.click(timeout=2000)
                    except Exception: pass
            await pg.wait_for_timeout(400)
        await pg.evaluate("() => { __W.S.time = 120; }")
        async def snap(l):
            pth = "/tmp/cyg/boss_%d.png" % len(shots); await pg.screenshot(path=pth); shots.append((pth, l))
        # NPC greeting: walk up to Old Croaker
        nx = await pg.evaluate("() => { const n = __sbx.life.npc(); return n && n.ok ? n.x : null; }")
        if nx is not None:
            await pg.evaluate("(x) => { __W.p.x = x - 5; }", nx); await pg.wait_for_timeout(500)
            await pg.keyboard.down("d"); await pg.wait_for_timeout(900); await pg.keyboard.up("d"); await pg.wait_for_timeout(120); await snap("npc greet")
            g = await pg.evaluate("() => Math.abs(__sbx.life.npc().x - __W.p.x)"); check("walked up to Old Croaker", g < 3, "dist %.1f" % g)
        await pg.evaluate("() => { __W.p.x += 20; }"); await pg.wait_for_timeout(600)
        # boss: rage phase change then defeat
        await pg.evaluate("() => { window.__B = __sbx.life.boss('queen', 6); }"); await pg.wait_for_timeout(900)
        await pg.evaluate("() => { const e = window.__B; e.hp = Math.round(e.mx * 0.42); __sbxMobs.hit(e, Math.round(e.mx * 0.05), 1); }")
        st = await pg.evaluate("() => ({ roar: window.__B.roar, rage: window.__B.rage, cine: __sbx.life.cine() })")
        check("rage starts with the stagger and the letterbox", st["rage"] == 1 and st["roar"] > 1.2 and st["cine"]["c"] > 0, str(st))
        await pg.wait_for_timeout(150); await snap("stagger")
        await pg.wait_for_timeout(500); await snap("roar + debris")
        await pg.wait_for_timeout(900); await snap("after roar")
        st = await pg.evaluate("() => ({ roar: window.__B.roar, st: window.__B.st, cr: __sbx.life.cine().k })")
        check("the fight goes on after the roar, cracks on the ground", st["roar"] == 0 and st["cr"] > 0, str(st))
        await pg.evaluate("() => { const e = window.__B; e.hp = 1; __sbxMobs.hit(e, 50, 1); }"); await pg.wait_for_timeout(450); await snap("buckle")
        await pg.wait_for_timeout(900); await snap("burst"); await pg.wait_for_timeout(1500); await snap("victory beam")
        st = await pg.evaluate("() => __sbx.life.cine()"); check("a victory beam after the burst", st["v"] > 0, str(st))
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    ims = [Image.open(p).crop((200, 100, 1200, 700)).resize((500, 300)) for p, l in shots]
    out = Image.new("RGB", (500 * 4, 300 * ((len(ims) + 3) // 4))); [out.paste(im, ((i % 4) * 500, (i // 4) * 300)) for i, im in enumerate(ims)]; out.save("/tmp/cyg/boss_sheet.png")
    print([l for p, l in shots]); print("BOSS", "ok" if not fails else "%d FAILED" % len(fails))
asyncio.run(main())
