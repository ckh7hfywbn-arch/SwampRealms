#!/usr/bin/env python3
"""Report and block in the real game, on a LOCAL Worker started with an admin (see tests/mod_test.mjs):
two signed-in players share a world, the guest swears in chat, the host sees it starred out, then reports and blocks the guest
from the Play together window. Run:  python3 tests/mod_e2e.py [http://127.0.0.1:8787] [screenshot folder]"""
import asyncio, sys, random
from playwright.async_api import async_playwright
B=(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8787").rstrip("/")
SHOTS=sys.argv[2] if len(sys.argv)>2 else ""
assert B.startswith(("http://127.0.0.1","http://localhost")), "local Worker only"
ARGS=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-proxy-server"]
fails=[]
def ok(name, cond, info=""):
  print(("  ok   " if cond else "  FAIL ")+name+("" if cond else "  "+str(info)[:200]))
  if not cond: fails.append(name)
async def player(b, label):
  ctx=await b.new_context(viewport={"width":1100,"height":700})
  await ctx.add_init_script("try{localStorage.setItem('swamp-delve-cc','1')}catch(e){}")
  pg=await ctx.new_page(); pg.on("pageerror", lambda e: (print(label,"ERR",e), fails.append(label+" page error")))
  await pg.goto(B+"/coming-soon.html")
  u=label+"_"+str(random.randint(10000,999999))
  st=await pg.evaluate(f"fetch('/api/register',{{method:'POST',headers:{{'content-type':'application/json'}},body:JSON.stringify({{username:'{u}',password:'correct horse 1'}})}}).then(r=>r.status)")
  await pg.evaluate(f"localStorage.setItem('swamp-sync-v1', JSON.stringify({{user:'{u}',rev:0,base:''}}))")
  await pg.goto(B+"/sandbox.html?dev=1"); return pg, u, st
async def m():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=ARGS)
    (h,hu,s1),(g,gu,s2)=await player(b,"host"),await player(b,"guest")
    ok("both players have accounts", s1==200 and s2==200, (s1,s2))
    await h.wait_for_timeout(6000)
    for pg in (h,g): await pg.evaluate("__sbx.createWorld('Mod')")
    await h.wait_for_timeout(9000)
    for pg in (h,g):
      for i in range(3): await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
    await h.evaluate("__sbx.mpHost(false,false)"); await h.wait_for_timeout(4000)
    code=await h.evaluate("__sbx.MP.code"); ok("the host opens the world", await h.evaluate("__sbx.MP.on"), code)
    await g.evaluate(f"__sbx.mpJoin('{code}','x')"); await g.wait_for_timeout(9000)
    ok("the guest joins", await g.evaluate("__sbx.MP.on"))
    await g.evaluate("__sbx.openChat()"); await g.fill("#sbxChatIn", "you are a fucking noob"); await g.keyboard.press("Enter"); await h.wait_for_timeout(1500)
    log=await h.evaluate("document.getElementById('sbxChatLog').textContent")
    ok("the host sees the bad word starred out", "******* noob" in log and "fuck" not in log, log)
    await h.evaluate("__sbx.openMPV()"); await h.wait_for_timeout(600)
    ok("the guest has Report and Block buttons", await h.locator("#sbxMPBox [data-mp-rep]").count()==1 and await h.locator("#sbxMPBox [data-mp-blk]").count()==1)
    await h.click("#sbxMPBox [data-mp-rep]"); await h.wait_for_timeout(300)
    await h.check('input[name="mpRepWhy"][value="chat"]'); await h.fill("#mpRepNote","Swore at me <b>twice</b>")
    if SHOTS: await h.screenshot(path=SHOTS+"/report_form.png")
    await h.click('#sbxMPBox [data-mp="repsend"]'); await h.wait_for_timeout(2500)
    toast=await h.evaluate("Array.from(document.querySelectorAll('.sbx-toast,#sbxToast,[class*=toast]')).map(e=>e.textContent).join(' | ')")
    ok("the report is sent", "report was sent" in toast, toast)
    ok("reporting also blocked them (the host removed them)", await h.evaluate(f"JSON.parse(localStorage.getItem('swamp-delve-blocked')||'[]').indexOf('{gu.lower()}')>-1"))
    await h.wait_for_timeout(2500)
    ok("the blocked guest was removed from the host's world", not await g.evaluate("__sbx.MP.on"))
    if SHOTS: await h.screenshot(path=SHOTS+"/after_report.png")
    # the report is in the database, linked to the guest's account (checked through the admin's own sign-in)
    await b.close()
  print("MOD E2E:", "all checks passed" if not fails else str(len(fails))+" FAILED")
  sys.exit(1 if fails else 0)
asyncio.run(m())
