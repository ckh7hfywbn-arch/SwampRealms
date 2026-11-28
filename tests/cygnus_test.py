"""Cygnus Armor Set: the six recipes exist, stay locked until the Bloodiron gear, all craft and are worn, use Cygnus Plumes, and survive a save.
Local only (uses the smoke test server). Run: python3 tests/cygnus_test.py"""
import asyncio, os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
DEV = """(re) => { const A = __sbx.dev.A; let n = 0; Object.keys(A).forEach(k => (A[k] || []).forEach(a => { if (new RegExp(re).test(a[0])) { a[1](); n++; } })); return n; }"""

async def main():
    srv = smoke.start_server(); fails = []
    def check(label, cond, extra=""):
        print(("  ok  " if cond else "  FAIL"), label, extra)
        if not cond: fails.append(label)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await smoke.new_ctx(br, "desk")
        await ctx.add_init_script("try { localStorage.setItem('swamp-delve-craftgames', '0'); } catch (e) {}")
        pg = await ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('Cygnus Craft')"); await pg.wait_for_timeout(7000)
        r = await pg.evaluate("""() => { const R = __W.RECIPES, ids = ['wpn7', 'arm7', 'ap_helm7', 'ap_legs7', 'ap_boots7', 'x_bow5'];
          return ids.map(id => { const q = R.filter(x => x.id === id)[0]; return q ? [id, q.n, JSON.stringify(q.cost), q.bl, q.need] : [id, 'MISSING']; }); }""")
        for x in r: print("   ", x)
        check("all six Cygnus recipes exist", all(len(x) > 2 for x in r))
        # 1) with only the materials and no Bloodiron gear, the Cygnus gear stays locked
        await pg.evaluate(DEV, "Give: Cygnus Plumes")
        await pg.evaluate("() => { __sbx.stn('bench'); }"); await pg.wait_for_timeout(300)
        lk = await pg.evaluate("() => { ['wpn7', 'arm7', 'x_bow5'].forEach(id => __sbx.cg.craft(id)); return { wpn: __W.S.wpn, arm: __W.S.arm, bow: __W.S.bow }; }")
        check("locked before the Bloodiron gear", lk["wpn"] < 7 and lk["arm"] < 7 and lk["bow"] < 5, str(lk))
        # 2) with the Bloodiron gear at a Workbench, each piece crafts and is worn
        await pg.evaluate(DEV, "Bloodiron gear \\(tier 6")
        await pg.evaluate("() => { __W.S.arm = 6; __W.S.ap = { helm: 6, legs: 6, boots: 6 }; }")
        await pg.evaluate("() => { __sbx.stn('bench'); }"); await pg.wait_for_timeout(300)
        plume0 = await pg.evaluate("() => __W.S.inv.cy_plume || 0")
        st = await pg.evaluate("""() => { ['wpn7', 'arm7', 'ap_helm7', 'ap_legs7', 'ap_boots7', 'x_bow5'].forEach(id => __sbx.cg.craft(id)); const S = __W.S; return { wpn: S.wpn, arm: S.arm, ap: S.ap, bow: S.bow, plume: S.inv.cy_plume || 0 }; }""")
        print("   ", st)
        check("Saber, Robe, Helmet, Leggings, Boots and Blaster all crafted", st["wpn"] == 7 and st["arm"] == 7 and st["ap"] == {"helm": 7, "legs": 7, "boots": 7} and st["bow"] == 5)
        check("Plumes were used", st["plume"] < plume0, "%d -> %d" % (plume0, st["plume"]))
                # 3) save and reload keeps tier 7 and bow 5
        await pg.evaluate("() => { __W.save(); }"); await pg.wait_for_timeout(500)
        await pg.reload(wait_until="load"); await pg.wait_for_timeout(5000)
        sw = await pg.evaluate("""() => { try { const raw = Object.keys(localStorage).filter(k => k.indexOf('swamp-delve-w:') === 0).map(k => JSON.parse(localStorage.getItem(k))).filter(o => o && o.n !== undefined || o); return raw.map(o => ({ wpn: o.wpn, arm: o.arm, ap: o.ap, bow: o.bow })); } catch (e) { return String(e); } }""")
        check("the save holds tier 7 gear and the Blaster", any(isinstance(x, dict) and x.get("wpn") == 7 and x.get("bow") == 5 and x.get("arm") == 7 for x in sw), json.dumps(sw)[:200])
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    print("CYGNUS CRAFT", "ok" if not fails else "%d FAILED" % len(fails))

asyncio.run(main())
