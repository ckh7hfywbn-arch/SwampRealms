#!/usr/bin/env python3
"""SwampRealms smoke test (local only; never touches the live site or real accounts).

What it checks:
  1. Every page loads on a desktop and a phone screen with no JavaScript errors, no unhandled promise rejections,
     no console errors and no missing local files (404s), and nothing wider than the screen on phones.
  2. Adventure (sandbox.html): makes a new world, runs the game check (__sbx.audit(), expect AUDIT []), plays for a
     few seconds, saves, reloads the page and checks the world and the backpack came back.
  3. Corrupt-save safety: an unreadable world and a world from a newer version are never opened or written over.
  4. Frame time of the Adventure renderer on a desktop and a phone screen (printed, not a pass/fail).

/api/* calls are answered locally with "not signed in", so nothing reaches a real server.

Run from the repository folder:   python3 tests/smoke.py
Needs: python3 with playwright (pip install playwright; playwright install chromium).
Prints AUDIT [...] and ERRORS n at the end; exits 1 when anything failed.
"""
import asyncio, json, os, subprocess, sys, time, socket, re
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
BASE = f"http://127.0.0.1:{PORT}"
PAGES = sorted(f for f in os.listdir(ROOT) if f.endswith(".html") and not f.startswith("google"))
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
             user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
DESK = dict(viewport={"width": 1400, "height": 900}, device_scale_factor=1)
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"]
# Messages from the browser itself that are not bugs in the game (no GPU in the test machine, autoplay rules, offline fonts).
IGNORE = re.compile(r"GPU stall|WebGL|AudioContext was not allowed|fonts\.(googleapis|gstatic)|cloudflareinsights|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|status of 401")

problems = []
def bad(msg):
    problems.append(msg); print("  FAIL", msg)

def start_server():
    s = socket.socket()
    if s.connect_ex(("127.0.0.1", PORT)) == 0: s.close(); return None
    s.close()
    p = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        time.sleep(0.1)
        s = socket.socket()
        if s.connect_ex(("127.0.0.1", PORT)) == 0: s.close(); return p
    raise SystemExit("could not start the local web server")

async def new_ctx(browser, kind):
    ctx = await browser.new_context(**(PHONE if kind == "phone" else DESK))
    await ctx.add_init_script("try{localStorage.setItem('swamp-delve-cc','1')}catch(e){}")
    async def api(route):   # offline accounts: every API call says "not signed in"
        await route.fulfill(status=401, content_type="application/json", body='{"error":"Not signed in"}')
    await ctx.route("**/api/**", api)
    async def outside(route):   # no outside requests (fonts, analytics)
        await route.abort()
    await ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1).*"), outside)
    return ctx

def watch(page, label, errs):
    page.on("pageerror", lambda e: errs.append(f"{label}: page error: {e}"))
    page.on("console", lambda m: m.type == "error" and not IGNORE.search(m.text) and errs.append(f"{label}: console error: {m.text[:300]}"))
    def resp(r):
        if r.url.startswith(BASE) and r.status >= 400 and "/api/" not in r.url:
            errs.append(f"{label}: {r.status} {r.url[len(BASE):]}")
    page.on("response", resp)

async def check_pages(browser):
    print("Pages")
    for kind in ("desktop", "phone"):
        ctx = await new_ctx(browser, kind)
        for f in PAGES:
            pg = await ctx.new_page(); errs = []; watch(pg, f"{f} ({kind})", errs)
            await pg.add_init_script("window.addEventListener('unhandledrejection',function(e){console.error('unhandled rejection: '+(e.reason&&e.reason.message||e.reason))})")
            try:
                await pg.goto(f"{BASE}/{f}", wait_until="load", timeout=45000)
                await pg.wait_for_timeout(2500 if f != "sandbox.html" else 6000)
                if kind == "phone":
                    w = await pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0)")
                    if w > 392: errs.append(f"{f} (phone): the page is {w}px wide on a 390px screen (sideways scrolling)")
            except Exception as e:
                errs.append(f"{f} ({kind}): did not load: {e}")
            for e in errs: bad(e)
            print(f"  {'ok  ' if not errs else 'BAD '} {kind:7} {f}")
            await pg.close()
        await ctx.close()

async def check_adventure(browser):
    print("Adventure")
    ctx = await new_ctx(browser, "desktop"); pg = await ctx.new_page(); errs = []; watch(pg, "sandbox.html", errs)
    await pg.goto(f"{BASE}/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
    await pg.evaluate("__sbx.createWorld('Smoke Test')"); await pg.wait_for_timeout(6000)
    audit = await pg.evaluate("__sbx.audit()")
    print("  AUDIT", json.dumps(audit))
    for a in audit: bad("audit: " + a)
    # play a little: walk both ways, jump, swing
    for k in ("ArrowRight", "ArrowLeft"):
        await pg.keyboard.down(k); await pg.wait_for_timeout(1500); await pg.keyboard.press("Space"); await pg.wait_for_timeout(700); await pg.keyboard.up(k)
    await pg.mouse.click(700, 520); await pg.wait_for_timeout(500)
    before = await pg.evaluate("(function(){var S=__W.S;S.inv.wood=(S.inv.wood||0)+7;__W.save();return {seed:S.seed,wood:S.inv.wood,id:JSON.parse(localStorage.getItem('swamp-delve-worlds:guest')).last}})()")
    await pg.reload(wait_until="load"); await pg.wait_for_timeout(5000)
    await pg.evaluate(f"__sbx.switchWorld ? __sbx.switchWorld('{before['id']}') : null")
    await pg.wait_for_timeout(5000)
    after = await pg.evaluate("(function(){var S=__W.S;return {seed:S.seed,wood:S.inv.wood}})()")
    if after != {"seed": before["seed"], "wood": before["wood"]}: bad(f"save and reload: expected {before}, got {after}")
    else: print("  ok   save, reload and reopen the world (seed and backpack kept)")
    # corrupt and newer-version saves are never opened or overwritten
    res = await pg.evaluate("""(function(){
      var u='guest', ik='swamp-delve-worlds:'+u, idx=JSON.parse(localStorage.getItem(ik));
      var bad1='wbadsave01', new1='wnewsave01', raw1='{"seed":5,"inv":{', nv=JSON.stringify({seed:77,wv:99,inv:{wood:3},e:"1:2"});
      localStorage.setItem('swamp-delve-w:'+u+':'+bad1, raw1); localStorage.setItem('swamp-delve-w:'+u+':'+new1, nv);
      idx.list.push({id:bad1,name:'Broken',made:1,played:1},{id:new1,name:'Future',made:1,played:1}); localStorage.setItem(ik, JSON.stringify(idx));
      return {raw1:raw1, nv:nv, bad1:bad1, new1:new1};
    })()""")
    await pg.reload(wait_until="load"); await pg.wait_for_timeout(5000)
    for wid in (res["bad1"], res["new1"]):
        await pg.evaluate(f"__sbx.switchWorld('{wid}')"); await pg.wait_for_timeout(1500)
    kept = await pg.evaluate(f"[localStorage.getItem('swamp-delve-w:guest:{res['bad1']}'), localStorage.getItem('swamp-delve-w:guest:{res['new1']}'), __W.S.seed]")
    if kept[0] != res["raw1"] or kept[1] != res["nv"]: bad("an unreadable or newer save was changed")
    elif kept[2] in (5, 77): bad("an unreadable or newer save was opened")
    else: print("  ok   unreadable and newer-version saves are left alone")
    for e in errs: bad(e)
    await ctx.close()

PERF_JS = """(async function(){
  var t=[], last=performance.now(); await new Promise(function(done){ var n=0; function f(now){ t.push(now-last); last=now; if(++n<240) requestAnimationFrame(f); else done(); } requestAnimationFrame(f); });
  var r=[]; for (var i=0;i<60;i++){ var a=performance.now(); __sbx.perf.render(performance.now()); r.push(performance.now()-a); }
  r.sort(function(a,b){return a-b}); t.sort(function(a,b){return a-b});
  return {render_ms_median:+r[30].toFixed(2), render_ms_p95:+r[57].toFixed(2), frame_ms_median:+t[120].toFixed(1)};
})()"""

async def check_perf(browser):
    print("Frame time (software rendering on the test machine; compare before/after, not with a real phone)")
    out = {}
    for kind in ("desktop", "phone"):
        ctx = await new_ctx(browser, kind); pg = await ctx.new_page()
        await pg.goto(f"{BASE}/sandbox.html?dev=1", wait_until="load"); await pg.wait_for_timeout(5000)
        await pg.evaluate("__sbx.createWorld('Perf')"); await pg.wait_for_timeout(6000)
        out[kind] = await pg.evaluate(PERF_JS); print(" ", kind, out[kind]); await ctx.close()
    return out

async def main():
    srv = start_server()
    try:
        async with async_playwright() as pw:
            b = await pw.chromium.launch(args=ARGS)
            only = sys.argv[1:] or ["pages", "adventure", "perf"]
            if "pages" in only: await check_pages(b)
            if "adventure" in only: await check_adventure(b)
            if "perf" in only: await check_perf(b)
            await b.close()
    finally:
        if srv: srv.terminate()
    print("AUDIT", json.dumps([p for p in problems if p.startswith("audit: ")]))
    print("ERRORS", len(problems))
    sys.exit(1 if problems else 0)

if __name__ == "__main__":
    asyncio.run(main())
