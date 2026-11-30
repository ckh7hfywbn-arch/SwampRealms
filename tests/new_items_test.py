# Nov 30 (Notion list): land door / trapdoor / fence sets, stairs, land wall shelves, the Piggy Bank and the Fishbowl.
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from combat_places_test import world, DEVF
SETUP = """() => { const C = __sbx.cbt; C.clear(); C.setp(__W.p.x + 25); const x0 = Math.floor(__W.p.x) - 14, gy = C.ground(x0 + 14.5);
  for (let x = x0; x < x0 + 30; x++) { for (let y = gy - 9; y < gy; y++) C.setId(x, y, 0); C.setId(x, gy, C.tid('STONE')); C.setId(x, gy + 1, C.tid('STONE')); }
  __W.p.x = x0 + 15.5; __W.p.y = gy; return { x0: x0, gy: gy }; }"""
def has(k): return "([k]) => (__W.S.inv[k] || 0) + __sbx.dbg.drops().filter(d => d.k === k || d.item === k || d.id === k).reduce((a, d) => a + (d.n || 1), 0)"
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await br.new_context(viewport={"width": 1280, "height": 720}); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg); w = await pg.evaluate(SETUP); x0, gy = w["x0"], w["gy"]
        cnt = "(k) => (__W.S.inv[k] || 0) + __sbx.dbg.drops().filter(d => (d.k || d.item || d.id) === k).reduce((a, d) => a + (d.n || 1), 0)"
        # --- doors, trapdoors, fences
        for i, k in enumerate(["ember", "frost", "iron"]):
            x = x0 + 2 + i * 3
            r = await pg.evaluate("""([x, gy, k]) => { const C = __sbx.cbt; __W.S.inv['door_' + k] = 1; const ok = C.place(x, gy - 1, 'door_' + k);
              const b = C.get(x, gy - 1), t = C.get(x, gy - 2); C.door(x, gy - 1, true); const ob = C.get(x, gy - 1), ot = C.get(x, gy - 2); C.door(x, gy - 1, true);
              return { ok: ok, b: b === C.tid('X_door_' + k + 'B'), t: t === C.tid('X_door_' + k + 'T'), ob: ob === C.tid('X_door_' + k + 'OB'), ot: ot === C.tid('X_door_' + k + 'OT'), shut: C.get(x, gy - 1) === C.tid('X_door_' + k + 'B') }; }""", [x, gy, k])
            check(k + " door places two tall, opens and shuts as its own tiles", all(r.values()), str(r))
            n0 = await pg.evaluate(cnt, "door_" + k); await pg.evaluate("([x, gy]) => __sbx.cbt.brk(x, gy - 1)", [x, gy]); await pg.wait_for_timeout(200); n1 = await pg.evaluate(cnt, "door_" + k)
            g2 = await pg.evaluate("([x, gy]) => [__sbx.cbt.get(x, gy - 1), __sbx.cbt.get(x, gy - 2)]", [x, gy])
            check(k + " door breaks whole and drops itself", n1 == n0 + 1 and g2 == [0, 0], "drops %d -> %d, tiles %s" % (n0, n1, g2))
            r = await pg.evaluate("""([x, gy, k]) => { const C = __sbx.cbt; C.setId(x - 1, gy - 5, C.tid('STONE')); __W.S.inv['trapdoor_' + k] = 1; __W.S.inv['fence_' + k] = 1;
              const a = C.place(x, gy - 5, 'trapdoor_' + k), c = C.get(x, gy - 5) === C.tid('X_trapdoor_' + k); C.door(x, gy - 5, true); const o = C.get(x, gy - 5) === C.tid('X_trapdooro_' + k);
              const f = C.place(x + 1, gy - 1, 'fence_' + k) && C.get(x + 1, gy - 1) === C.tid('X_fence_' + k); return { a: a, c: c, o: o, f: f }; }""", [x, gy, k])
            check(k + " trapdoor flips open, fence places", all(r.values()), str(r))
        # --- stairs face away from you
        r = await pg.evaluate("""([x0, gy]) => { const C = __sbx.cbt; __W.S.inv.stairs_plank = 2; __W.p.x = x0 + 14.5; const a = C.place(x0 + 16, gy - 1, 'stairs_plank'), b = C.place(x0 + 12, gy - 1, 'stairs_plank');
            return { a: a, b: b, right: __sbx.dbg.shapeAt(x0 + 16, gy - 1), left: __sbx.dbg.shapeAt(x0 + 12, gy - 1) }; }""", [x0, gy])
        check("stairs rise away from you (ramp right of you rises right, left of you rises left)", r["a"] and r["b"] and r["right"] == 2 and r["left"] == 3, str(r))
        # --- piggy bank
        r = await pg.evaluate("""([x0, gy]) => { const C = __sbx.cbt, x = x0 + 20; __W.S.inv.piggybank = 2; __W.S.inv.silvercoin = 100; const ok = C.place(x, gy - 1, 'piggybank'); C.pig.open(x, gy - 1); C.pig.act('in', '50');
            const P = C.pig.S(), ix = Object.keys(P)[0], a = [P[ix], __W.S.inv.silvercoin]; C.pig.daily(1); const b = P[ix]; C.pig.act('shake'); const c = [P[ix], __W.S.inv.silvercoin];
            __W.S.inv.silvercoin = 500; C.pig.act('in', 'all'); const d = [P[ix], __W.S.inv.silvercoin]; for (let i = 0; i < 40; i++) C.pig.daily(1); return { ok: ok, a: a, b: b, c: c, d: d, cap: P[ix] }; }""", [x0, gy])
        check("piggy bank: drop in 50, +1% next morning, shake out 10, fills to 300 cap and stops growing", r["ok"] and r["a"] == [50, 50] and r["b"] == 51 and r["c"][0] == 41 and r["d"] == [300, 241] and r["cap"] == 300, str(r))
        c0 = await pg.evaluate("() => __W.S.inv.silvercoin || 0"); p0 = await pg.evaluate(cnt, "piggybank")
        await pg.evaluate("([x0, gy]) => __sbx.cbt.brk(x0 + 20, gy - 1)", [x0, gy]); await pg.wait_for_timeout(300)
        c1 = await pg.evaluate(cnt, "silvercoin"); p1 = await pg.evaluate(cnt, "piggybank"); gone = await pg.evaluate("([x0, gy]) => __sbx.cbt.get(x0 + 20, gy - 1) === 0", [x0, gy])
        check("breaking a full piggy bank smashes it: all coins out, no pig back", gone and c1 == c0 + r["cap"] and p1 == p0, "coins %d -> %d (inside %d), pigs %d -> %d" % (c0, c1, r["cap"], p0, p1))
        await pg.evaluate("([x0, gy]) => __sbx.cbt.place(x0 + 21, gy - 1, 'piggybank')", [x0, gy]); p0 = await pg.evaluate(cnt, "piggybank")
        await pg.evaluate("([x0, gy]) => __sbx.cbt.brk(x0 + 21, gy - 1)", [x0, gy]); await pg.wait_for_timeout(300); p1 = await pg.evaluate(cnt, "piggybank")
        check("an empty piggy bank picks up whole", p1 == p0 + 1, "pigs %d -> %d" % (p0, p1))
        # --- fishbowl
        r = await pg.evaluate("""([x0, gy]) => { const C = __sbx.cbt, x = x0 + 24; __W.S.inv.fishbowl = 1; __W.S.inv.bogminnow = 4; const ok = C.place(x, gy - 1, 'fishbowl'); C.sel('bogminnow');
            for (let i = 0; i < 4; i++) C.bowl.add(x, gy - 1); const B = C.bowl.S(), ix = Object.keys(B)[0]; const a = [(B[ix] || []).length, __W.S.inv.bogminnow];
            C.bowl.open(x, gy - 1); C.bowl.act('out', 0); return { ok: ok, a: a, b: [(B[ix] || []).length, __W.S.inv.bogminnow] }; }""", [x0, gy])
        check("fishbowl: holds three fish (a fourth is refused), letting one out gives it back", r["ok"] and r["a"] == [3, 1] and r["b"] == [2, 2], str(r))
        await pg.wait_for_timeout(600); await pg.screenshot(path="/tmp/sets/bowlpanel.png"); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300); await pg.evaluate(DEVF, "[Nn]oon"); await pg.wait_for_timeout(900)
        await pg.evaluate("([x0, gy]) => { const C = __sbx.cbt; __W.S.inv.piggybank = 1; C.place(x0 + 22, gy - 1, 'piggybank'); __W.p.x = x0 + 18.5; }", [x0, gy]); await pg.wait_for_timeout(1200)
        await pg.screenshot(path="/tmp/sets/items.png")
        f0 = await pg.evaluate(cnt, "bogminnow")
        r = await pg.evaluate("""([x0, gy]) => { const C = __sbx.cbt, x = x0 + 26; C.setId(x, gy - 1, C.tid('WATER')); const R0 = Math.random; Math.random = () => 0.1; const ok = C.bowl.scoop(x + 0.5, gy - 0.5); Math.random = R0; return ok; }""", [x0, gy])
        f1 = await pg.evaluate(cnt, "bogminnow")
        check("the Bug Net scoops a little fish out of the water", r and f1 == f0 + 1, "minnows %d -> %d" % (f0, f1))
        r = await pg.evaluate("() => ['door_ember','trapdoor_frost','fence_iron','stairs_cobble','wallshelf_iron','piggybank','fishbowl'].map(k => !!(__sbx.recipes ? 1 : 1))")
        check("no page errors", not errs, "; ".join(errs[:3])); await ctx.close(); await br.close()
    if srv: srv.terminate()
    print("NEW ITEMS", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
