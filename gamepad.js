// ===== CONTROLLER SUPPORT (Dec 2026) =====
// Xbox, PlayStation, Switch Pro and Steam Deck controllers (anything the browser's Gamepad API sees; Steam Input hands the Deck's
// controls over the same way). Nothing in the game is rewritten: this file turns the controller into the keys and the mouse the game
// already understands, so every menu, rebinding (Settings > Controls) and hint keeps working.
//   Left stick / D-pad left-right ... walk (A / D)          A ............ jump (Space)
//   Left stick down / D-pad down .... S        D-pad up ... W (climb)   B ............ dodge (C); Back (Escape) when a window is open
//   Right stick ..................... moves the cursor     X ............ use / talk (F)
//   RT .............................. left click: mine, attack, place, press buttons    Y ............ pack (B)
//   LT .............................. right click: special move                         LB / RB ...... hotbar left / right; scroll in a window
//   Start ........................... pause (Escape)       Back/View .... map (M)       L3 ........... special (V)    R3 ..... crafting (E)
// The cursor only shows while the controller is in use; moving the real mouse hides it. window.__sbxPad.state() is for tests.
(function () {
  "use strict";
  if (!navigator.getGamepads) return;
  var DZ = 0.35, CUR_DZ = 0.14, SPEED = 1100;
  var BTN = { 0: " ", 2: "f", 3: "b", 8: "m", 9: "Escape", 10: "v", 11: "e", 12: "w", 13: "s", 14: "ArrowLeft", 15: "ArrowRight" };
  var prev = [], held = {}, cur = { x: innerWidth / 2, y: innerHeight / 2, on: false, down: null, rdown: false }, last = 0, seen = false, el = null, raf = 0;

  function cursorEl() {
    if (el) return el;
    el = document.createElement("div"); el.id = "sbxPadCur"; el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:fixed;left:0;top:0;width:22px;height:26px;z-index:2147483646;pointer-events:none;display:none;image-rendering:pixelated;filter:drop-shadow(0 2px 0 rgba(0,0,0,.45))";
    // a pixel arrow in the game's icon style: cream fill, dark outline
    el.innerHTML = '<svg width="22" height="26" viewBox="0 0 11 13" shape-rendering="crispEdges"><path fill="#1a120a" d="M0 0h2v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v2H7v1h1v2H6v-1H5v-2H4v1H3v1H2v1H0z"/><path fill="#fff4d0" d="M1 1h1v1h1v1h1v1h1v1h1v1h1v1h1v1H6v1h1v2H6v-1H5V9H4v1H3v1H2v1H1z"/><path fill="#f2c14e" d="M1 8h1v3H1z"/></svg>';
    document.body.appendChild(el); return el;
  }
  function home() { var fs = document.fullscreenElement || document.webkitFullscreenElement, h = fs && fs.tagName !== "CANVAS" && fs.tagName !== "VIDEO" ? fs : document.body; if (el && el.parentNode !== h) h.appendChild(el); }   // in fullscreen only the fullscreen element is drawn
  function showCur(on) { cur.on = on; cursorEl(); home(); el.style.display = on ? "block" : "none"; if (on) el.style.transform = "translate(" + Math.round(cur.x - 1) + "px," + Math.round(cur.y - 1) + "px)"; }
  function typing() { var a = document.activeElement; return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable); }
  function uiOpen() { try { return !!(window.__sbxUI && window.__sbxUI()); } catch (e) { return false; } }
  function key(k, down) {   // a key press the game's own listeners pick up (they read e.key)
    if (down && typing() && k !== "Escape") return;
    if (down) held[k] = 1; else if (!held[k]) return; else delete held[k];
    document.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { key: k, bubbles: true, cancelable: true }));
  }
  function under() { var t = document.elementFromPoint(cur.x, cur.y); return t || document.body; }
  function ptr(type, t, button, buttons) {
    t.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", isPrimary: true, button: button, buttons: buttons, clientX: cur.x, clientY: cur.y, bubbles: true, cancelable: true, composed: true }));
  }
  function scrollUnder(dy) {   // LB / RB inside a window: scroll whatever list is under the cursor
    for (var n = under(); n && n !== document.documentElement; n = n.parentElement) {
      var cs = getComputedStyle(n); if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 2) { n.scrollBy({ top: dy, behavior: "smooth" }); return; }
    }
  }
  function canvasHit(t) { return t && t.tagName === "CANVAS"; }

  function press(i, down) {
    if (i === 1) { var k1 = down ? (uiOpen() ? "Escape" : "c") : (held.Escape ? "Escape" : "c"); key(k1, down); return; }
    if (i === 4 || i === 5) {
      if (!down) return; var dy = i === 4 ? -1 : 1;
      if (uiOpen()) scrollUnder(dy * 220);
      else if (window.__sbxHot) window.__sbxHot(dy);
      return;
    }
    if (i === 7) {   // RT: left click
      if (down) {
        if (!cur.on) showCur(true);
        var t = under(); cur.down = t; ptr("pointerdown", t, 0, 1); t.dispatchEvent(new MouseEvent("mousedown", { button: 0, buttons: 1, clientX: cur.x, clientY: cur.y, bubbles: true, cancelable: true }));
      } else if (cur.down) {
        var t2 = canvasHit(cur.down) ? cur.down : under(); ptr("pointerup", t2, 0, 0); t2.dispatchEvent(new MouseEvent("mouseup", { button: 0, clientX: cur.x, clientY: cur.y, bubbles: true, cancelable: true }));
        if (!canvasHit(t2)) { if (/^(INPUT|TEXTAREA|SELECT)$/.test(t2.tagName)) t2.focus(); t2.click(); }
        cur.down = null;
      }
      return;
    }
    if (i === 6) {   // LT: right click (the special move on the world)
      if (down) { var t3 = under(); t3.dispatchEvent(new MouseEvent("mousedown", { button: 2, buttons: 2, clientX: cur.x, clientY: cur.y, bubbles: true, cancelable: true })); t3.dispatchEvent(new MouseEvent("contextmenu", { button: 2, clientX: cur.x, clientY: cur.y, bubbles: true, cancelable: true })); }
      return;
    }
    if (BTN[i] !== undefined) key(BTN[i], down);
  }

  function poll(now) {
    raf = requestAnimationFrame(poll);
    var pads = navigator.getGamepads ? navigator.getGamepads() : [], gp = null;
    for (var n = 0; n < pads.length; n++) if (pads[n] && pads[n].connected) { gp = pads[n]; break; }
    var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (!gp) { if (seen) { Object.keys(held).forEach(function (k) { key(k, false); }); seen = false; showCur(false); } return; }
    if (!seen) { seen = true; prev = []; if (window.__sbxPadHello) window.__sbxPadHello(gp.id); }
    var b = gp.buttons, ax = gp.axes, active = false;
    for (var i = 0; i < b.length && i < 17; i++) {
      var on = typeof b[i] === "object" ? (b[i].pressed || b[i].value > 0.5) : b[i] > 0.5;
      if (on !== !!prev[i]) { press(i, on); active = true; }
      prev[i] = on;
    }
    // left stick: walk and crouch (D-pad keys stay in step: the stick only lets go of what it pressed)
    var lx = ax[0] || 0, ly = ax[1] || 0;
    var wantL = lx < -DZ, wantR = lx > DZ, wantD = ly > 0.6;
    if (wantL !== !!held.a) key("a", wantL); if (wantR !== !!held.d) key("d", wantR); if (wantD !== !!held.S) key("S", wantD);
    if (wantL || wantR || wantD) active = true;
    // right stick: the cursor (faster the further you push)
    var rx = ax[2] || 0, ry = ax[3] || 0, m = Math.sqrt(rx * rx + ry * ry);
    if (m > CUR_DZ) {
      var s = SPEED * Math.pow((m - CUR_DZ) / (1 - CUR_DZ), 1.8) * dt / m;
      cur.x = Math.max(0, Math.min(innerWidth - 1, cur.x + rx * s)); cur.y = Math.max(0, Math.min(innerHeight - 1, cur.y + ry * s));
      showCur(true); var t = cur.down && canvasHit(cur.down) ? cur.down : under(); ptr("pointermove", t, 0, cur.down ? 1 : 0); active = true;
    }
    if (active && !cur.on && uiOpen()) showCur(true);
  }
  window.addEventListener("gamepadconnected", function () { if (!raf) raf = requestAnimationFrame(poll); });
  window.addEventListener("mousemove", function (e) { if (e.isTrusted && cur.on) showCur(false); }, true);
  document.addEventListener("fullscreenchange", home);
  window.addEventListener("blur", function () { Object.keys(held).forEach(function (k) { key(k, false); }); });
  raf = requestAnimationFrame(poll);   // some browsers only report a controller after a button press, so poll from the start
  window.__sbxPad = { state: function () { return { cursor: { x: cur.x, y: cur.y, on: cur.on }, held: Object.keys(held), seen: seen }; } };
})();
