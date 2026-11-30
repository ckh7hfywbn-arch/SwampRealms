# STAGE 4 audio: the mixer (master / mute / music / effects / ambience), background and phone wake-up, the voice limit, rain that
# follows Ambience (not Music), the music director (explore -> fight -> back, mine floors -> danger), cave echo, and no errors when
# playing a lot of sounds over and over. Loudness is measured at the master output (RMS).
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.async_api import async_playwright
from combat_places_test import world, DEVF
HIDE = "(h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }"
async def level(pg, n=6):   # the loudest of a few readings (sounds come and go)
    m = 0
    for _ in range(n): m = max(m, await pg.evaluate("() => __sbx.cbt.aud.lvl()")); await pg.wait_for_timeout(120)
    return m
async def main():
    srv = smoke.start_server(); fails = []
    def check(l, c, x=""):
        print(("  ok  " if c else "  FAIL"), l, x)
        if not c: fails.append(l)
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=smoke.ARGS)
        ctx = await br.new_context(viewport={"width": 1280, "height": 720}); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg); await pg.mouse.click(640, 200); await pg.wait_for_timeout(5000)   # a click unlocks sound; the music loads
        st = await pg.evaluate("() => __sbx.cbt.aud.st()"); L0 = await level(pg)
        check("sound is running after the first click, music has loaded, and the mix is audible", st["ctx"] == "running" and "forest" in st["files"] and L0 > 0.002, "%s level %.4f" % ({k: st[k] for k in ("ctx", "zone", "env", "slot", "files")}, L0))
        await pg.evaluate("() => { __sbx.dbg.OPT.mute = true; __sbx.cbt.aud.apply(); }"); await pg.wait_for_timeout(700); L1 = await level(pg)
        check("Mute silences everything", L1 < 0.0005, "level %.5f" % L1)
        await pg.evaluate("() => { __sbx.dbg.OPT.mute = false; __sbx.dbg.OPT.master = 0.3; __sbx.cbt.aud.apply(); }"); await pg.wait_for_timeout(900); L2 = await level(pg)
        check("Master volume turns everything down (not off)", 0.0003 < L2 < L0, "level %.4f (full %.4f)" % (L2, L0))
        await pg.evaluate("() => { __sbx.dbg.OPT.master = 1; __sbx.cbt.aud.apply(); }")
        # rain follows Ambience, not the Music switch
        await pg.evaluate(DEVF, "[Tt]hunderstorm"); await pg.evaluate("() => __sbx.cbt.aud.musOn(false)"); await pg.wait_for_timeout(4000)
        r = await pg.evaluate("() => __sbx.cbt.aud.rain()"); gst = await pg.evaluate("() => __sbx.cbt.aud.bed('gust')")
        check("a storm with the music switched off still rains and blows (rain used to follow the Music switch)", r > 0.003 and gst > 0.0005, "rain %.4f, wind %.4f" % (r, gst))
        await pg.evaluate("() => __sbx.cbt.aud.musOn(true)"); await pg.evaluate(DEVF, "[Cc]lear weather"); await pg.wait_for_timeout(500)
        # background
        await pg.evaluate(HIDE, True); await pg.wait_for_timeout(400); sh = await pg.evaluate("() => __sbx.cbt.aud.st().ctx")
        await pg.evaluate(HIDE, False); await pg.wait_for_timeout(600); sv = await pg.evaluate("() => __sbx.cbt.aud.st().ctx")
        check("switching tabs suspends all sound, coming back resumes it", sh == "suspended" and sv == "running", "hidden %s, back %s" % (sh, sv))
        v = await pg.evaluate("() => __sbx.cbt.aud.tn(300)")
        check("voice limit: 300 sounds at once are capped", v <= 40, "voices %d" % v)
        # music director
        await pg.wait_for_timeout(1500)
        await pg.evaluate(DEVF, "^Set: fight music now"); await pg.wait_for_timeout(1500); s1 = await pg.evaluate("() => __sbx.cbt.aud.st().slot")
        await pg.evaluate("() => __sbx.cbt.clear()"); await pg.wait_for_timeout(4000); s2 = await pg.evaluate("() => __sbx.cbt.aud.st().slot")
        await pg.wait_for_timeout(9000); s3 = await pg.evaluate("() => __sbx.cbt.aud.st().slot")
        check("fight music comes in at once, holds through a short lull, then eases back to exploring", s1 == "combat" and s2 == "combat" and s3 in ("swamp", "night"), "%s -> %s -> %s" % (s1, s2, s3))
        # many sounds, over and over
        await pg.evaluate("() => { const C = __sbx.cbt; C.wpn(3); __sbx.choose('weapon'); }")
        for _ in range(25): await pg.evaluate("() => __sbx.cbt.swing && __sbx.cbt.swing()"); await pg.wait_for_timeout(40)
        v2 = await pg.evaluate("() => __sbx.cbt.aud.st().voices")
        check("25 quick swings in a row: no errors, voices stay in hand", not errs and v2 <= 40, "voices %d" % v2)
        # the mines: echo and danger music
        await pg.evaluate(DEVF, "^Mine: floor 10"); await pg.wait_for_timeout(6000)
        st = await pg.evaluate("() => __sbx.cbt.aud.st()"); se = await pg.evaluate("() => __sbx.cbt.aud.sends()")
        check("mine floor 10: deep echo on effects, danger music", st["env"] == "deep" and se and se["cave"] > 0.2 and st["slot"] == "danger", "%s %s" % ({k: st[k] for k in ("zone", "env", "slot")}, se))
        await pg.evaluate(DEVF, "^Mine: floor 1$"); await pg.wait_for_timeout(5000); st = await pg.evaluate("() => __sbx.cbt.aud.st()")
        check("mine floor 1: cave echo, underground music", st["env"] == "cave" and st["slot"] == "deep", str({k: st[k] for k in ("zone", "env", "slot")}))
        check("no page errors", not errs, "; ".join(errs[:3])); await ctx.close()
        # phone: a touch wakes the sound after the app was in the background
        ctx = await br.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True); pg = await ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await world(pg); await pg.touchscreen.tap(420, 150); await pg.wait_for_timeout(3000)
        a = await pg.evaluate("() => __sbx.cbt.aud.st().ctx")
        await pg.evaluate(HIDE, True); await pg.wait_for_timeout(300); await pg.evaluate("() => { /* a phone may keep it suspended on return */ }"); await pg.evaluate(HIDE, False)
        await pg.evaluate("() => { __sbx.cbt.aud.st(); }"); await pg.touchscreen.tap(420, 150); await pg.wait_for_timeout(600); b = await pg.evaluate("() => __sbx.cbt.aud.st().ctx"); Lp = await level(pg)
        check("phone: sound runs after a tap, and after switching apps a tap brings it back", a == "running" and b == "running" and Lp > 0.001, "first %s, after %s, level %.4f" % (a, b, Lp))
        check("phone: no page errors", not errs, "; ".join(errs[:3])); await ctx.close(); await br.close()
    if srv: srv.terminate()
    print("AUDIO", "ok" if not fails else "%d FAILED" % len(fails))
if __name__ == "__main__":
    asyncio.run(main())
