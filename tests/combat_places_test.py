# STAGE 3: combat away from the surface and on a phone. Crits and sword traits in the mines and at sea; tapping a creature on a phone
# swings; the Special button fires a special (the Cygnus Saber's has its name).
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
DEVF = """(re) => { const A = __sbx.dev.A; let n = 0; Object.keys(A).forEach(k => (A[k] || []).forEach(a => { if (n === 0 && new RegExp(re).test(a[0])) { a[1](); n++; } })); return n; }"""
async def clear(pg):
    for i in range(3):
        for lab in ("Let's begin", "Resume", "Close", "Got it", "OK"):
            b = pg.get_by_text(lab, exact=True)
            if await b.count() and await b.first.is_visible():
                try: await b.first.click(timeout=1200)
                except Exception: pass
        await pg.wait_for_timeout(200)
async def world(pg):
    await pg.add_init_script("try { localStorage.setItem('swamp-delve-cc','1'); } catch (e) {}")
    await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(4000)
    await pg.evaluate("() => { const s = document.getElementById('sbxWSeed'); if (s) s.value = 'combat-3'; __sbx.createWorld('Combat'); }"); await pg.wait_for_timeout(8000); await clear(pg)
    await pg.evaluate("() => { __W.S.molt = 'tree'; __sbx.cbt.crit(false); }")
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        # --- the mines
        ctx = await br.new_context(viewport={"width": 1280, "height": 720}); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg); await pg.evaluate(DEVF, "^Mine: floor 1$"); await pg.wait_for_timeout(5000); await clear(pg)
        r = await pg.evaluate("() => { const C = __sbx.cbt; const i = C.cmob('wolf', 1.5, 'wind'); return i < 0 ? null : C.chit(i, 3); }")
        check("mines: hitting a winding-up wolf is a Counter! crit (x1.75)", r and abs(r["dmg"] - r["wd"] * 1.75) < 0.01, str(r))
        r = await pg.evaluate("() => { const C = __sbx.cbt; const i = C.cmob('crab', 1.5, 'patrol'); return C.chit(i, 4); }")
        check("mines: the Frost Sword chills, plain hit deals exactly its damage", r and abs(r["dmg"] - r["wd"]) < 0.01 and r["chill"] > 2, str(r))
        r = await pg.evaluate("() => { const C = __sbx.cbt; let b = false, n = 0; for (let k = 0; k < 40 && !b; k++) { const i = C.cmob('crab', 1.5, 'patrol'); const q = C.chit(i, 3); b = q.burn; n++; } return { burn: b, tries: n }; }")
        check("mines: the Cinder Sword sets creatures alight", r["burn"], str(r))
        check("mines: no page errors", not errs, "; ".join(errs[:3])); await ctx.close()
        # --- the sea
        ctx = await br.new_context(viewport={"width": 1280, "height": 720}); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg); await pg.evaluate(DEVF, "^Croaker's Pier$"); await pg.wait_for_timeout(4000); await clear(pg)
        await pg.evaluate(DEVF, "^Every dive item"); await pg.evaluate("() => __sbx.life.dive()"); await pg.wait_for_timeout(3000)
        r = await pg.evaluate("() => __sbx.cbt.shit('eel', 'aim', 1)")
        check("sea: hitting an eel taking aim is a Counter! crit (x1.75)", r and abs(r["dmg"] - r["wd"] * 1.75) < 0.01, str(r))
        r = await pg.evaluate("() => __sbx.cbt.shit('eel', 'idle', 1)")
        check("sea: a plain hit deals exactly its damage", r and abs(r["dmg"] - r["wd"]) < 0.01, str(r))
        check("sea: no page errors", not errs, "; ".join(errs[:3])); await ctx.close()
        # --- a phone: tap a creature to swing at it; the Special button
        ctx = await br.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg)
        st = await pg.evaluate("() => { const C = __sbx.cbt; C.clear(); C.wpn(3); __W.p.face = 1; const i = C.spawn('wolf', 1.7, 'stalk'); C.face(i, -1); const e = C.raw(i); return { hp: e.hp, v: __sbx.atmo.lm ? 1 : 0 }; }")
        ok = False; e = None
        for k in range(6):
            sp = await pg.evaluate("() => __sbx.cbt.scr(0)")
            if not sp: break
            await pg.touchscreen.tap(sp["x"], sp["y"]); await pg.wait_for_timeout(700)
            e = await pg.evaluate("() => __sbx.cbt.en(0)")
            if not e or e["hp"] < st["hp"]: ok = True; break
        check("phone: tapping a creature swings at it and hits", ok, str(e))
        await pg.evaluate("() => { __sbx.cbt.wpn(7); }"); await pg.wait_for_timeout(300)
        await pg.evaluate("() => { const C = __sbx.cbt; C.clear(); const i = C.spawn('wolf', 2, 'stalk'); }")
        await pg.evaluate("() => { const b = document.getElementById('sbxSpec'); window.__toasts = []; }")
        await pg.evaluate("() => __sbx.cbt.focus()")
        await pg.wait_for_timeout(300); vis = await pg.evaluate("() => { const b = document.getElementById('sbxSpec'); return b && !b.hidden && b.classList.contains('ready'); }")
        if vis: await pg.tap("#sbxSpec"); await pg.wait_for_timeout(400)
        t = await pg.evaluate("() => document.body.innerText")
        check("phone: the Special button fires the Cygnus Saber's Star Tempest", vis and "Star Tempest" in t, "button ready %s" % vis)
        await pg.screenshot(path="/tmp/cbt/phone.png")
        check("phone: no page errors", not errs, "; ".join(errs[:3])); await ctx.close()
        await br.close()
    if srv: srv.terminate()
    print("COMBAT PLACES", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
