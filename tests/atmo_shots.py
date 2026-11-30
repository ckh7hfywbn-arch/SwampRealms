# STAGE 2: the same world (fixed seed), the same spots, times and weather, so before/after shots and frame times compare fairly.
# python3 tests/atmo_shots.py OUTDIR [desk|phone] [perf]
import asyncio, sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/atmo"
DEV = sys.argv[2] if len(sys.argv) > 2 else "desk"
PERF = len(sys.argv) > 3 and sys.argv[3] == "perf"
ONLY = os.environ.get("ONLY", "")
os.makedirs(OUT, exist_ok=True)
DEVF = """(re) => { const A = __sbx.dev.A; let n = 0; Object.keys(A).forEach(k => (A[k] || []).forEach(a => { if (n === 0 && new RegExp(re).test(a[0])) { a[1](); n++; } })); return n; }"""
FRAMES = """(ms) => new Promise(res => { const d = []; let last = performance.now(); const end = last + ms; function f(t) { d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else { d.sort((a, b) => a - b); const q = x => d[Math.min(d.length - 1, Math.floor(d.length * x))]; res({ n: d.length, med: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), worst: +d[d.length - 1].toFixed(1), slow: d.filter(x => x > 25).length }); } } requestAnimationFrame(f); })"""

# name, place, time, weather
SCENES = [
    ("swamp_noon", "b0", 120, "calm"), ("swamp_golden", "b0", 252, "calm"), ("swamp_night", "b0", 320, "calm"), ("swamp_dawn", "b0", 452, "calm"),
    ("swamp_rain", "b0", 120, "wet"), ("swamp_storm_night", "b0", 320, "storm"),
    ("frost_day", "b2", 120, "calm"), ("frost_snow", "b2", 120, "wet"), ("frost_night", "b2", 320, "calm"),
    ("ember_day", "b1", 120, "calm"), ("ember_night", "b1", 320, "calm"),
    ("cherry_day", "v0", 120, "calm"), ("shores_day", "v1", 120, "calm"), ("shores_golden", "v1", 252, "calm"), ("oak_day", "v2", 120, "calm"), ("oak_night", "v2", 320, "calm"),
    ("swamp_pool", "pb0", 120, "calm"), ("swamp_pool_dusk", "pb0", 256, "calm"), ("frost_pool", "pb2", 120, "calm"), ("ember_pool", "pb1", 120, "calm"), ("shores_pool", "pv1", 120, "calm"), ("oak_pool", "pv2", 120, "calm"),
    ("cave_f1", "mine1", 120, "calm"), ("cave_f20", "mine20", 120, "calm"),
    ("homestead", "home", 120, "calm"), ("pier_day", "pier", 120, "calm"), ("pier_dusk", "pier", 252, "calm"), ("underwater", "dive", 120, "calm"),
]
PERF_SCENES = {"swamp_noon", "swamp_night", "swamp_storm_night", "frost_snow", "ember_night", "cave_f20", "homestead", "pier_day", "underwater"}

async def clear(pg):
    for i in range(3):
        for lab in ("Let's begin", "Resume", "Close", "Got it", "OK"):
            b = pg.get_by_text(lab, exact=True)
            if await b.count() and await b.first.is_visible():
                try: await b.first.click(timeout=1200)
                except Exception: pass
        await pg.wait_for_timeout(200)

async def main():
    srv = smoke.start_server(); res = {}
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await smoke.new_ctx(br, "phone" if DEV == "phone" else "desk")
        if DEV == "phone": await ctx.close(); ctx = await br.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
        else: await ctx.close(); ctx = await br.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
        pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.add_init_script("try { localStorage.setItem('swamp-delve-cc','1'); localStorage.setItem('swamp-delve-dev','1'); } catch (e) {}")
        if os.environ.get("GQ"): await pg.add_init_script("try { localStorage.setItem('swamp-delve-opt', JSON.stringify({ gq: '" + os.environ["GQ"] + "' })); } catch (e) {}")
        elif DEV != "phone": await pg.add_init_script("try { localStorage.setItem('swamp-delve-opt', JSON.stringify({ gq: 'high', lq: 'high' })); } catch (e) {}")   # what a desktop shows (the speed governor would turn the extras off in this slow test browser)
        LOADW = os.environ.get("LOADW")
        if LOADW:   # the exact world saved by an earlier run (same land, same spots)
            W0 = json.load(open(LOADW)); await pg.add_init_script("(() => { const d = " + json.dumps(W0["ls"]) + "; try { if (!sessionStorage.getItem('atmo-w')) { for (const k in d) if (k !== 'swamp-delve-opt') localStorage.setItem(k, d[k]); sessionStorage.setItem('atmo-w', '1'); } } catch (e) {} })()")
        await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(4000)
        if LOADW:
            await pg.get_by_text("Continue", exact=True).first.click(); await pg.wait_for_timeout(7000); await clear(pg)
        else:
            await pg.evaluate("() => { const s = document.getElementById('sbxWSeed'); if (s) s.value = 'atmo-stage2'; __sbx.createWorld('Atmo'); }"); await pg.wait_for_timeout(8000); await clear(pg)
        await pg.evaluate("() => { __W.S.molt = 'tree'; }")
        need = {"b0", "b1", "b2", "v0", "v1", "v2"}
        for hop in range(0 if LOADW else 90):   # grow the land at its edges until every biome and variant exists
            cols = await pg.evaluate("() => __sbx.atmo.cols()")
            if need <= set(cols): break
            await pg.evaluate("(e) => __sbx.dev.act ? null : null", 0)
            await pg.evaluate("(e) => { const L = __sbx.dev.L('go'); const b = L.find(a => a[0] === (e ? 'East edge of the land' : 'West edge of the land')); if (b) b[1](); }", hop % 2 == 0)
            await pg.wait_for_timeout(3500)
        await pg.evaluate("() => { const L = __sbx.dev.L('go'); const b = L.find(a => a[0] === 'Old Croaker'); if (b) b[1](); }"); await pg.wait_for_timeout(2000)
        if LOADW: cols = W0["cols"]
        if os.environ.get("SAVEW"):
            await pg.evaluate("() => __decoT.save()"); await pg.wait_for_timeout(800)
            ls = await pg.evaluate("() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))")
            json.dump({"ls": ls, "cols": cols}, open(os.environ["SAVEW"], "w"))
        json.dump(cols, open(f"{OUT}/cols.json", "w"))
        print("cols", cols)
        cur = None
        for name, place, tm, wx in SCENES:
            if ONLY and not any(o in name for o in ONLY.split(",")): continue
            if place != cur:
                if cur in ("mine1", "mine20", "home", "pier", "dive"):
                    await pg.goto(smoke.BASE + "/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(4000)
                    await pg.get_by_text("Continue", exact=True).first.click(); await pg.wait_for_timeout(6000); await clear(pg)
                if place[0] in "bv" or place[:2] in ("pb", "pv"):
                    x = cols.get(place[1:] if place[0] == "p" and place[1] in "bv" else place)
                    if x is None: print("  no", place); continue
                    if place[0] == "p": x = await pg.evaluate("(x) => __sbx.atmo.pool(x)", x)
                    await pg.evaluate("(x) => __sbx.dev.tp(x)", x)
                elif place.startswith("mine"): await pg.evaluate(DEVF, "^Mine: floor " + place[4:] + "$")
                elif place == "home": await pg.evaluate(DEVF, "^Homestead \\(your farm\\)$")
                elif place in ("pier", "dive"):
                    await pg.evaluate(DEVF, "^Croaker's Pier$"); await pg.wait_for_timeout(4000)
                    if place == "dive": await pg.evaluate(DEVF, "^Every dive item"); await pg.evaluate("() => __sbx.life.dive()")
                await pg.wait_for_timeout(5000); await clear(pg); cur = place
            await pg.evaluate("([t, w]) => __sbx.atmo.set(t, w)", [tm, wx]); await pg.wait_for_timeout(2500)
            await pg.evaluate("([t, w]) => __sbx.atmo.set(t, w)", [tm, wx]); await pg.wait_for_timeout(300)
            await pg.screenshot(path=f"{OUT}/{name}.png")
            derr = await pg.evaluate("() => { try { __sbx.atmo.drawMs(1); return null; } catch (e) { return String(e && e.stack || e).split('\\n').slice(0, 2).join(' | '); } }")
            if derr: errs.append(name + ": " + derr); print("  DRAW ERROR", name, derr)
            r = {"where": await pg.evaluate("() => __sbx.atmo.where()"), "look": await pg.evaluate("() => ({ reduce: __sbxLook.reduce, lowq: __sbxLook.lowq })")}
            if PERF and name in PERF_SCENES:
                r["perf"] = await pg.evaluate(FRAMES, 5000); ms = []
                for k in range(3): ms.append(await pg.evaluate("() => __sbx.atmo.drawMs(20)")); await pg.wait_for_timeout(200)
                r["perf"]["draw"] = sorted(ms)[1]
                mv = []
                for k in range(3): mv.append(await pg.evaluate("() => __sbx.atmo.drawMsMove ? __sbx.atmo.drawMsMove(20) : 0")); await pg.wait_for_timeout(200)
                r["perf"]["walk"] = sorted(mv)[1]
            if os.environ.get("PROF") and name in PERF_SCENES:
                cdp = await ctx.new_cdp_session(pg); await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", {"interval": 200}); await cdp.send("Profiler.start")
                await pg.wait_for_timeout(4000); prof = (await cdp.send("Profiler.stop"))["profile"]
                dt = prof["timeDeltas"]; cnt = {}
                for sid, d in zip(prof["samples"], dt): cnt[sid] = cnt.get(sid, 0) + d
                agg = {}
                for nd in prof["nodes"]:
                    cf = nd["callFrame"]; k = cf["functionName"] or "(anon)"
                    if "sandbox" not in cf["url"] and k not in ("(program)", "(garbage collector)"): k = "[" + k + "]"
                    agg[k] = agg.get(k, 0) + cnt.get(nd["id"], 0)
                tot = sum(agg.values()) or 1
                r["prof"] = [(k, round(v / tot * 100, 1)) for k, v in sorted(agg.items(), key=lambda q: -q[1])[:18]]
                par = {}
                for nd in prof["nodes"]:
                    for c in nd.get("children", []): par[c] = nd
                byp = {}
                for nd in prof["nodes"]:
                    if nd["callFrame"]["functionName"] in ("drawImage", "fill", "fillRect", "stroke", "putImageData", "getImageData", "createRadialGradient", "createLinearGradient"):
                        pp = par.get(nd["id"]); k = nd["callFrame"]["functionName"] + "<" + (pp["callFrame"]["functionName"] if pp else "?") + ":" + str(pp["callFrame"]["lineNumber"] + 1 if pp else 0)
                        byp[k] = byp.get(k, 0) + cnt.get(nd["id"], 0)
                r["callers"] = [(k, round(v / tot * 100, 1)) for k, v in sorted(byp.items(), key=lambda q: -q[1])[:14]]
                print("  CALLERS", name, r["callers"])
                print("  PROF", name, r["prof"])
            res[name] = r; print(name, r.get("perf", ""))
        res["_errors"] = errs[:5]
        await br.close()
    if srv: srv.terminate()
    json.dump(res, open(f"{OUT}/result-{DEV}.json", "w"), indent=1)
    print("ERRORS", len(errs), errs[:2])

if __name__ == "__main__":
    asyncio.run(main())
