#!/usr/bin/env python3
"""Two players in one world, on a LOCAL Worker (see tests/api_test.py for how to start one): the host opens the world, a guest joins,
the host goes through the cracked portal to Malcruor and back, and the guest must follow both ways.
Run:  python3 tests/mp_e2e.py [http://127.0.0.1:8787]
The test adds two hooks to its own copy of sandbox.js as it loads (window.__mcEnter / __mcLeave); the game files are not changed."""
import asyncio, json, sys
from playwright.async_api import async_playwright
B=(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8787").rstrip("/")
assert B.startswith(("http://127.0.0.1","http://localhost")), "local Worker only"
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-proxy-server"]
async def page(b, name):
  ctx=await b.new_context(viewport={"width":1100,"height":700})
  await ctx.add_init_script("try{localStorage.setItem('swamp-delve-cc','1')}catch(e){}")
  async def hook(route):
    r=await route.fetch(); body=await r.text()
    body=body.replace("  function mcEnter() {","  window.__mcEnter = function () { return mcEnter(); }; window.__mcLeave = function () { return mcLeave(false); };\n  function mcEnter() {",1)
    await route.fulfill(response=r, body=body)
  await ctx.route("**/sandbox.js*", hook)
  pg=await ctx.new_page(); pg.on("pageerror", lambda e: print(name,"ERR",e))
  pg.on("console", lambda m: m.type=="error" and "favicon" not in m.text and print(name,"console",m.text[:200]))
  return pg
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=ARGS)
    h=await page(b,"host"); g=await page(b,"guest")
    await h.goto(B+"/coming-soon.html")
    import random; u="host_"+str(random.randint(1000,99999))
    r=await h.evaluate(f"fetch('/api/register',{{method:'POST',headers:{{'content-type':'application/json'}},body:JSON.stringify({{username:'{u}',password:'correct horse 1'}})}}).then(r=>r.status)")
    print("register", r)
    await h.evaluate(f"localStorage.setItem('swamp-sync-v1', JSON.stringify({{user:'{u}',rev:0,base:''}}))")
    for pg in (h,g): await pg.goto(B+"/sandbox.html?dev=1"); 
    await h.wait_for_timeout(6000)
    for pg in (h,g):
      await pg.evaluate("__sbx.createWorld('MP')")
    await h.wait_for_timeout(9000)
    for pg in (h,g):
      for i in range(3): await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
    await h.evaluate("__sbx.mpHost(false,false)"); await h.wait_for_timeout(4000)
    code=await h.evaluate("__sbx.MP.code"); print("code", code, "host on", await h.evaluate("__sbx.MP.on"))
    await g.evaluate(f"__sbx.mpJoin('{code}','Ann')"); await g.wait_for_timeout(9000)
    print("guest on", await g.evaluate("__sbx.MP.on"), "role", await g.evaluate("__sbx.MP.role"), "peers", await h.evaluate("Object.keys(__sbx.MP.peers)"))
    act = """(function(){var D=__sbx.dev.A;for(var k in D){var L=D[k];if(Array.isArray(L))for(var i=0;i<L.length;i++)if(L[i]&&typeof L[i][0]==='string'&&L[i][0].indexOf('Malcruor (the corrupt world)')===0){L[i][1]();return k}}return 'none'})()"""
    print("host enters", await h.evaluate("(function(){var r=__mcEnter();return String(r)})()"))
    for t in range(30):
      await h.wait_for_timeout(1500)
      hs=await h.evaluate("__W.world.malc?'malc':''"); gs=await g.evaluate("__W.world.malc?'malc':''")
      print(t, (await h.evaluate("(document.querySelector('#sbxToast,.sbx-toast')||{}).textContent||''"))[:80], "host dim", hs, "guest dim", gs, "guest want", await g.evaluate("__sbx.MP.dimWant"))
      if hs=="malc" and gs=="malc": break
    else:
      print("MULTIPLAYER FAILED: the guest did not follow into Malcruor"); sys.exit(1)
    await h.wait_for_timeout(4000); await h.evaluate("__mcLeave()")
    for t in range(10):
      await h.wait_for_timeout(1500)
      hs=await h.evaluate("__W.world.malc?'malc':''"); gs=await g.evaluate("__W.world.malc?'malc':''")
      if hs and t % 2 == 1: await h.evaluate("__mcLeave()")   # the first press can land during a loading screen; a player presses again
      print("leave", t, "host", hs or "swamp", "guest", gs or "swamp")
      if not hs and not gs: break
    ok = hs=="" and gs==""
    print("MULTIPLAYER", "ok" if ok else "FAILED"); sys.exit(0 if ok else 1)
    await b.close()
asyncio.run(m())
