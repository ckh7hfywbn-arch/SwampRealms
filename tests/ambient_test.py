# Nov 30 (Notion list): a ground critter standing in front of a flower no longer blocks breaking it (critters can't be tapped),
# there are no more beetles, and at most two critters are around at once.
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
        await pg.evaluate("() => { const C = __sbx.cbt; C.setp(__W.p.x + 25); __W.p.y = C.ground(__W.p.x) - 0.01; }"); await pg.wait_for_timeout(2500)   # away from Old Croaker and the farm animals at the spawn
        r = await pg.evaluate("""() => { const C = __sbx.cbt; C.clear(); __sbx.choose('pick'); const x = Math.floor(__W.p.x) - 2, gy = C.ground(x + 0.5);
            C.tile(x, gy - 1, 'flower'); const L = __sbx.fp.CRIT.L; L.length = 0; L.push({ k: 'frog', x: x + 0.5, y: gy, vx: 0, vy: 0, kv: 0, on: true, w: 0.5, h: 0.36, face: 1, t: 0, hop: 99, flee: 0, life: 99, ph: 0 });
            const v = __sbx.view(); return { x: x, y: gy - 1, sx: v.ox + (x + 0.5) * v.ts, sy: v.oy + (gy - 0.75) * v.ts, b0: __W.S.st.boops || 0 }; }""")
        await pg.wait_for_timeout(800); sx, sy = r["sx"], r["sy"]
        for _ in range(6):   # the camera may still be settling: nudge the pointer until the game aims at the flower
            await pg.mouse.move(sx, sy); await pg.wait_for_timeout(120)
            a = await pg.evaluate("() => { const v = __sbx.view(); return { tx: __sbx.aim.tx, ty: __sbx.aim.ty, ts: v.ts }; }")
            if a["tx"] == r["x"] and a["ty"] == r["y"]: break
            sx += (r["x"] - a["tx"]) * a["ts"]; sy += (r["y"] - a["ty"]) * a["ts"]
        await pg.mouse.down(); await pg.wait_for_timeout(1500); await pg.mouse.up(); await pg.wait_for_timeout(300)
        t = await pg.evaluate("([x, y]) => [__sbx.cbt.get(x, y), __sbx.cbt.FLOWER, __W.S.st.boops || 0]", [r["x"], r["y"]])
        check("a frog sitting on a flower doesn't stop you breaking the flower", t[0] != t[1] and t[2] == r["b0"], "tile %s (flower %s), boops %s -> %s" % (t[0], t[1], r["b0"], t[2]))
        k = await pg.evaluate("""() => { const L = __sbx.fp.CRIT.L, w = __sbx.world(), seen = {}; const x = Math.floor(__W.p.x) - 10, o = w.bio[x];
            for (let i = 0; i < 400; i++) { L.length = 0; w.bio[x] = i % 3; __sbx.fp.spawnCrit(); L.forEach(c => seen[c.k] = 1); } w.bio[x] = o; L.length = 0;
            for (let i = 0; i < 200; i++) __sbx.fp.spawnCrit(); return { kinds: Object.keys(seen), most: L.length }; }""")
        check("no beetles spawn", "beetle" not in k["kinds"], str(k["kinds"]))
        check("at most two ground critters at once", k["most"] <= 2, str(k["most"]))
        check("no page errors", not errs, "; ".join(errs[:3])); await ctx.close(); await br.close()
    if srv: srv.terminate()
    print("AMBIENT", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
