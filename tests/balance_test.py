# Nov 30 balance: creature health grows with the land (swamp x1, Ember Bog x1.5, Frostfen x2) and with the mine floor (12% a floor),
# and the top swords were trimmed, so better weapons keep mattering. Prints hits-to-kill for each sword.
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from combat_places_test import world
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await br.new_context(viewport={"width": 1280, "height": 720}); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg)
        r = await pg.evaluate("""() => { const w = __sbx.world(), out = {}; const x = Math.floor(__W.p.x), o = w.bio[x]; [0, 1, 2].forEach(b => { w.bio[x] = b;   // the land at one spot, set to each in turn
            ['wolf', 'gator', 'imp'].forEach(k => { out[b + k] = __sbx.newEnemy(k, x + 0.5, 10).mx; }); }); w.bio[x] = o; out.dmg = __sbx.WEAPONS.map(q => q.dmg); return out; }""")
        base = await pg.evaluate("() => ({ wolf: __sbx.ENEMY.wolf.hp, gator: __sbx.ENEMY.gator.hp, imp: __sbx.ENEMY.imp.hp })")
        ok = all(r["0" + k] == base[k] and abs(r["1" + k] - r["0" + k] * 1.5) <= 1 and abs(r["2" + k] - r["0" + k] * 2) <= 1 for k in base)
        check("creature health: swamp x1, Ember Bog x1.5, Frostfen x2", ok, str({k: (r["0" + k], r["1" + k], r["2" + k]) for k in base}))
        check("swords: 5, 9, 16, 22, 32, 42, 54", r["dmg"][1:] == [5, 9, 16, 22, 32, 42, 54], str(r["dmg"]))
        print("  hits to kill a Frostfen wolf (%d hp):" % r["2wolf"], ", ".join("%s %d" % (n, -(-r["2wolf"] // d)) for n, d in zip(["spear", "glow", "cinder", "frost", "swampking", "bloodiron", "cygnus"], r["dmg"][1:])))
        check("no page errors", not errs, "; ".join(errs[:3])); await ctx.close(); await br.close()
    if srv: srv.terminate()
    print("BALANCE", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
