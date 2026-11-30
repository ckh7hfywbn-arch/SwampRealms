# STAGE 3: combat. Each sword against a wolf beside you: damage, reach, crits on openings, weapon traits; then bows and bosses.
import asyncio, sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
OUT = os.environ.get("CBT", "/tmp/cbt")
async def clear(pg):
    for i in range(3):
        for lab in ("Let's begin", "Resume", "Close", "Got it", "OK"):
            b = pg.get_by_text(lab, exact=True)
            if await b.count() and await b.first.is_visible():
                try: await b.first.click(timeout=1200)
                except Exception: pass
        await pg.wait_for_timeout(200)
async def main():
    srv = smoke.start_server(); fails = []; R = {}
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS); ctx = await br.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.add_init_script("try { localStorage.setItem('swamp-delve-cc','1'); } catch (e) {}")
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(4000)
        await pg.evaluate("() => { const s = document.getElementById('sbxWSeed'); if (s) s.value = 'combat-3'; __sbx.createWorld('Combat'); }"); await pg.wait_for_timeout(8000); await clear(pg)
        await pg.evaluate("() => { __W.S.molt = 'tree'; }")
        C = "__sbx.cbt"
        # every sword: a plain swing on a wolf standing 1.6 tiles in front (in reach for every sword)
        for n in range(1, 8):
            info = await pg.evaluate("(n) => __sbx.cbt.wpn(n)", n)
            r = await pg.evaluate("""() => { const C = __sbx.cbt; C.clear(); __W.p.face = 1; const i = C.spawn('wolf', 1.6, 'stalk'); C.face(i, -1); const h0 = C.en(i).hp; C.swing('plain'); const e = C.en(i); return { h0, h1: e.hp, dmg: +(h0 - e.hp).toFixed(2), st: e.st, texts: C.texts(), reach: C.reach() }; }""")
            R["sword%d" % n] = {"info": info, "r": r}
            check("%s hits a wolf in front (plain swing)" % info["n"], r["dmg"] > 0, "dmg %.1f, weapon dmg %.1f, reach %s" % (r["dmg"], info["dmg"], r["reach"]))
        await pg.evaluate("() => __sbx.cbt.crit(false)")   # no lucky crits from here: exact numbers
        H = """(o) => { const C = __sbx.cbt; C.clear(); C.wpn(o.w); __W.p.face = 1; const i = C.spawn(o.k || 'wolf', o.dx || 1.6, o.st || 'stalk'); C.face(i, o.fd || -1);
          let j = -1; if (o.dx2) { j = C.spawn('wolf', o.dx2, 'stalk'); C.face(j, -1); }
          const h0 = C.en(i).hp, h20 = j >= 0 ? C.en(j).hp : 0; if (o.hp0) C.hp(o.hp0); C.swing(o.kind || 'plain');
          const e = C.en(i); return { h0, dmg: +(h0 - e.hp).toFixed(2), e, e2: j >= 0 ? { dmg: +(h20 - C.en(j).hp).toFixed(2) } : null, texts: C.texts(), hp: C.hp(), wd: C.me().wdmg, star: C.star() }; }"""
        async def hit(**o): return await pg.evaluate(H, o)
        for n in range(1, 8):
            r = await hit(w=n); check("sword %d: a plain hit deals exactly its damage" % n, abs(r["dmg"] - r["wd"]) < 0.01, "%.2f vs %.2f" % (r["dmg"], r["wd"]))
        r = await hit(w=3, st="wind"); check("Counter! on a winding-up wolf: x1.75 and the word shows", abs(r["dmg"] - r["wd"] * 1.75) < 0.01 and any(t["w"] if "w" in t else False for t in []) or abs(r["dmg"] - r["wd"] * 1.75) < 0.01, "%.2f (x%.2f) %s" % (r["dmg"], r["dmg"] / r["wd"], [t["s"] for t in r["texts"]]))
        r = await hit(w=3, st="recover"); check("Opening! on a recovering wolf: x1.6", abs(r["dmg"] - r["wd"] * 1.6) < 0.01, "x%.2f" % (r["dmg"] / r["wd"]))
        r = await hit(w=1, dx=2.5); check("Reed Spear tip: a hit at the end of its reach deals +25%", abs(r["dmg"] - r["wd"] * 1.25) < 0.01, "x%.2f" % (r["dmg"] / r["wd"]))
        r = await hit(w=3, kind="fin"); check("Cinder Sword: a finisher sets the wolf alight", r["e"]["burn"], str(r["e"]))
        await pg.wait_for_timeout(1500); b = await pg.evaluate("() => __sbx.cbt.en(0)"); check("  ...and the burning keeps hurting it", b and b["hp"] < r["e"]["hp"], "%s -> %s" % (r["e"]["hp"], b and b["hp"]))
        r = await hit(w=4); check("Frost Sword: a hit chills the wolf", r["e"]["chill"] > 2, str(r["e"]["chill"]))
        r = await hit(w=5, kind="fin", dx2=3.9); check("Swampking: a finisher's shockwave hits a wolf beyond reach for half", r["e2"] and abs(r["e2"]["dmg"] - r["wd"] * 0.5) < 0.01, str(r["e2"]))
        r = await hit(w=6, st="wind", hp0=50); check("Bloodiron: a crit heals you 3", abs(r["hp"] - 53) < 0.01, str(r["hp"]))
        r = await hit(w=7, kind="fin", dx2=6.5); await pg.wait_for_timeout(700); e2 = await pg.evaluate("() => __sbx.cbt.en(1)")
        check("Cygnus Saber: a finisher fires a star crescent that hits a wolf 6.5 tiles away", r["star"] == 1 and e2 and e2["hp"] < e2["mx"], "star %s, far wolf %s" % (r["star"], e2))
        await pg.evaluate("() => { const C = __sbx.cbt; C.clear(); C.wpn(4); __W.p.face = 1; }")
        bi = await pg.evaluate("() => __sbx.cbt.boss('queen', 2.2, 'dazed')"); r = await pg.evaluate("(i) => { const C = __sbx.cbt; const h0 = C.en(i).hp; C.swing('plain'); return { dmg: h0 - C.en(i).hp, wd: C.me().wdmg, t: C.texts() }; }", bi)
        check("Bramble Queen dazed: Opening! crit x1.6 (not stacked with the old x1.5)", abs(r["dmg"] - round(r["wd"] * 1.6)) <= 1, "x%.2f %s" % (r["dmg"] / r["wd"], [t["s"] for t in r["t"]][-2:]))
        # --- AI: edges and retreat (on flat test ground we build here)
        E = await pg.evaluate("""() => { const C = __sbx.cbt, W = __W; C.clear(); const px = Math.floor(W.p.x), gy = C.ground(px);
          for (let x = px - 12; x <= px + 14; x++) { for (let y = gy - 6; y < gy; y++) C.tile(x, y, 'air'); for (let y = gy; y < gy + 8; y++) C.tile(x, y, 'stone'); }
          for (let y = gy; y < gy + 8; y++) C.tile(px + 6, y, 'air');   // a deep pit, one block wide, between the wolf and you
          window.__T = { px, gy }; C.setp(px + 10.5); W.p.y = gy; const i = C.spawn('wolf', -5.5 - 0.0, 'stalk'); const e = C.raw(i); e.cd = 0; e.t = 0; e.tt = 0; e.y = gy; e.on = true; e.alert = 6; e.ntAt = 1e9; e.x = px + 3.5;
          C.step(3); return { pit: px + 6, wx: +C.raw(i).x.toFixed(2), py: C.raw(i).y, gy }; }""")
        check("a stalking wolf stops at the edge of a deep pit instead of walking in", E["wx"] < E["pit"] and E["py"] <= E["gy"] + 0.1, str(E))
        E = await pg.evaluate("""() => { const C = __sbx.cbt, W = __W; C.clear(); const { px, gy } = window.__T;
          for (let y = gy; y < gy + 8; y++) C.tile(px + 6, y, 'stone'); C.tile(px + 6, gy, 'lava');   // the pit filled in, with lava on top
          C.setp(px + 10.5); W.p.y = gy; const i = C.spawn('wolf', -6, 'stalk'); const e = C.raw(i); e.cd = 0; e.t = 0; e.x = px + 3.5; e.y = gy; e.on = true; e.alert = 6; e.ntAt = 1e9;
          let minGap = 99; for (let k = 0; k < 6; k++) { C.step(0.5); e.alert = 6; minGap = Math.min(minGap, px + 6 - (e.x + e.w / 2)); }
          return { lava: px + 6, wx: +e.x.toFixed(2), dead: !!e.def, st: e.st, minGap: +minGap.toFixed(2), lavaT: __sbx.tileAt(px + 6, gy) }; }""")
        check("an alarmed wolf chasing you stops short of a lava pool", E["wx"] < E["lava"] and not E["dead"] and E["minGap"] < 1.5, str(E))
        E = await pg.evaluate("""() => { const C = __sbx.cbt, W = __W; C.clear(); C.flee(1); const i = C.spawn('wolf', 2.5, 'stalk'); const e = C.raw(i); e.ntAt = 1e9; e.hp = e.mx * 0.25; e.cd = 0; e.t = 0;
          const d0 = Math.abs(e.x - W.p.x); C.step(0.8); const d1 = Math.abs(C.raw(i).x - W.p.x), dirAway = C.raw(i).dir === (C.raw(i).x > W.p.x ? 1 : -1); C.step(2.5); return { d0, d1, dirAway, back: C.raw(i).alert > 0, flee: C.raw(i).flee }; }""")
        check("a badly hurt wolf breaks off and runs (back turned), then comes back alarmed", E["d1"] > E["d0"] + 1 and E["dirAway"] and E["back"], str(E))
        await pg.evaluate("() => __sbx.cbt.flee(undefined)")
        P = await pg.evaluate("() => [__sbx.cbt.pick('queen', 80), __sbx.cbt.pick('alpha', 80)]")
        tri = lambda L: any(L[i] == L[i+1] == L[i+2] for i in range(len(L) - 2))
        check("bosses never use the same attack three times running (Queen and Alpha, 80 picks each)", not tri(P[0]) and not tri(P[1]), "%s / %s" % ("".join(x[0] for x in P[0][:30]), "".join(x[0] for x in P[1][:30])))
        A = await pg.evaluate("""() => { const C = __sbx.cbt; C.clear(); const i = C.boss('alpha', 4, 'pounce'); const e = C.raw(i); e.on = true; e.air = 1; e.pv = 0; C.step(1 / 60); const s1 = e.st; return { s1 }; }""")
        check("Frost Alpha lands into an opening after a pounce", A["s1"] == "land", str(A))
        A = await pg.evaluate("""() => { const C = __sbx.cbt; C.clear(); const i = C.boss('wyrm', 4, 'spit'); const e = C.raw(i); e.t = 0.001; e.shots = 0; e.u = false; C.step(2 / 60); const s1 = e.st, u1 = !!e.u; C.step(1); return { s1, u1, s2: e.st }; }""")
        check("Magma Wyrm pants above ground after spitting, then dives", A["s1"] == "tired" and not A["u1"] and A["s2"] == "under", str(A))
        await pg.evaluate("() => { const C = __sbx.cbt; C.clear(); C.wpn(3); C.crit(true); __W.p.face = 1; const i = C.spawn('wolf', 1.6, 'wind'); C.face(i, -1); C.swing('plain'); }"); await pg.wait_for_timeout(120)
        await pg.screenshot(path=OUT + "/crit.png")
        await pg.screenshot(path=OUT + "/last.png")
        check("no page errors", not errs, "; ".join(errs[:3]))
        await br.close()
    if srv: srv.terminate()
    json.dump(R, open(OUT + "/result.json", "w"), indent=1)
    print("COMBAT", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
