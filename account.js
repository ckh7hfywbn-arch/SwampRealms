// ===== SwampRealms accounts: sign in + cloud save =====
// Load AFTER cards.js and store.js on every page:
//   <script src="cards.js"></script><script src="store.js"></script><script src="account.js"></script>
// The game keeps saving to localStorage exactly as before. This file copies that save to the
// visitor's account (via /api/*, see worker.js) and pulls it back on a new device.
(function () {
  "use strict";
  // ---- Where the API lives ----
  // On the website itself the API is on the same address and the session is a cookie. When the game is embedded somewhere else
  // (itch.io runs it in an iframe on *.itch.zone) relative /api/ calls would hit itch, and browsers block our cookie there. So off-site copies
  // call the Worker by its full address and sign in with a token kept in localStorage (see "Bearer" in worker.js).
  // window.SV is shared with sandbox.js: SV.fetch(path, opts) for API calls, SV.ws(path) for the multiplayer socket.
  var HOME = "https://swamprealms.com";   // the live site and its Worker (custom domain); change this if it ever moves
  var TOKEN = "swamp-token-v1";
  var BASE = (function () {
    if (typeof window.SV_API_BASE === "string") return window.SV_API_BASE.replace(/\/$/, "");
    // APP BUILDS (apps/README.md): inside the Steam desktop app or the phone apps the page isn't on the website (app://, capacitor://
    // or https://localhost), so like itch.io they call the Worker by its full address and sign in with a token
    if (/^(app|capacitor|file):$/.test(location.protocol) || (location.hostname === "localhost" && window.SV_APP)) return HOME;
    return /(^|\.)itch\.(io|zone)$/i.test(location.hostname) ? HOME : "";
  })();
  function tok() { try { return localStorage.getItem(TOKEN) || ""; } catch (e) { return ""; } }
  window.SV = {
    base: BASE,
    remote: !!BASE,
    token: tok,
    fetch: function (path, o) {
      o = Object.assign({}, o || {});
      if (!BASE) { o.credentials = "same-origin"; return fetch(path, o); }
      o.credentials = "omit";
      var t = tok(), h = Object.assign({}, o.headers || {});
      if (t) h.authorization = "Bearer " + t;
      o.headers = h;
      return fetch(BASE + path, o);
    },
    ws: function (path) {   // path like /api/mp/ws/ABC123?role=host
      var t = tok(), u = BASE ? BASE.replace(/^http/, "ws") : (location.protocol === "https:" ? "wss://" : "ws://") + location.host;
      return u + path + (BASE && t ? (path.indexOf("?") > -1 ? "&" : "?") + "t=" + t : "");
    }
  };

  var LS = { cards: "swamp-cards-v1", packs: "swamp-packs-v1", crystals: "swamp-crystals-v1" };
  var SYNC = "swamp-sync-v1";   // this device's link to the account: {user, rev, base}
  var KEYS = [LS.cards, LS.packs, LS.crystals];

  function rd(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  // JSON with sorted keys, so two saves with the same content always compare equal
  function canon(v) {
    return JSON.stringify(v, function (k, x) {
      if (x && typeof x === "object" && !Array.isArray(x)) return Object.keys(x).sort().reduce(function (o, y) { o[y] = x[y]; return o; }, {});
      return x;
    });
  }
  function local() { return { cards: rd(LS.cards) || {}, packs: rd(LS.packs) || {}, crystals: rd(LS.crystals) || {} }; }

  var S = Object.assign({ user: "", rev: 0, base: "" }, rd(SYNC) || {});
  function saveS() { try { localStorage.setItem(SYNC, JSON.stringify(S)); } catch (e) {} }

  var ready = false, pushing = false, timer = 0, unavailable = false, pending = null, status = "", savedAt = 0;
  var rawSet = Storage.prototype.setItem;

  // Watch the game's own saves so we know when to upload
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (this === localStorage && KEYS.indexOf(k) > -1) queue();
    if (this === localStorage && k === LS.crystals) setTimeout(paint, 0);   // avatar changed: refresh the header circle
  };

  function queue() {
    if (!S.user || !ready || pending) return;
    clearTimeout(timer);
    timer = setTimeout(function () { push(false); }, 2500);
  }

  function isFresh(d) {
    return !Object.keys(d.cards).length && !(d.packs.coins > 0) && !(d.crystals.earned > 0) && !d.packs.lastClaim;
  }
  function summary(d) {
    var n = Object.keys(d.cards || {}).length;
    return n + (n === 1 ? " card" : " cards") + " · " + ((d.packs && d.packs.coins) || 0) + " coins · " + ((d.crystals && d.crystals.c) || 0) + " crystals";
  }

  function applyCloud(cloud) {
    rawSet.call(localStorage, LS.cards, JSON.stringify(cloud.data.cards || {}));
    rawSet.call(localStorage, LS.packs, JSON.stringify(cloud.data.packs || {}));
    rawSet.call(localStorage, LS.crystals, JSON.stringify(cloud.data.crystals || {}));
    S.rev = cloud.rev; S.base = canon(local()); saveS();
    location.reload();
  }

  async function api(method, path, body, keepalive) {
    var r = await window.SV.fetch(path, {
      method: method, cache: "no-store", keepalive: !!keepalive,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    var j = null;
    try { j = await r.json(); } catch (e) {}
    return { status: r.status, body: j };
  }

  async function push(keepalive) {
    if (!S.user || !ready || pushing || pending) return true;
    var d = local(), c = canon(d);
    if (c === S.base) return true;
    pushing = true;
    var good = false;
    try {
      var r = await api("PUT", "/api/save", { data: d, baseRev: S.rev }, keepalive);
      if (r.status === 200) { S.rev = r.body.rev; S.base = c; saveS(); savedAt = Date.now(); status = "saved"; good = true; }
      else if (r.status === 409) { pushing = false; reconcile(r.body); paint(); return false; }
      else if (r.status === 401) { signedOut(); }
      else status = "error";
    } catch (e) { status = "offline"; }
    pushing = false;
    paint();
    if (good && canon(local()) !== S.base) queue();   // changed again while we were saving
    return good;
  }

  function signedOut() {
    S.user = ""; S.rev = 0; S.base = ""; saveS(); ready = false; status = "";
    try { localStorage.removeItem(TOKEN); } catch (e) {}
  }

  // Compare this device with the cloud save and decide what to do
  function reconcile(cloud) {
    var d = local(), c = canon(d);
    if (!cloud || !cloud.data) {                       // new account, nothing in the cloud yet
      S.rev = 0; S.base = ""; saveS(); ready = true; push(false); return;
    }
    if (S.rev === cloud.rev && S.base) {               // already in step
      ready = true; if (c !== S.base) push(false); return;
    }
    if (c === canon(cloud.data)) {                     // same content already
      S.rev = cloud.rev; S.base = c; saveS(); ready = true; return;
    }
    if ((S.base && c === S.base) || isFresh(d)) {      // nothing new here: just take the cloud copy
      applyCloud(cloud); return;
    }
    pending = { cloud: cloud, local: d };              // both sides have different progress: ask
    ready = false;
    paint(); openDialog();
  }

  async function init() {
    var r;
    try { r = await api("GET", "/api/me"); } catch (e) { ready = !!S.user; paint(); return; }   // offline: keep going as before
    if (r.status === 401 && r.body) { if (S.user) signedOut(); paint(); return; }
    if (r.status !== 200 || !r.body || !r.body.user) { unavailable = true; paint(); return; }
    if (S.user !== r.body.user.name) { S = { user: r.body.user.name, rev: 0, base: "" }; saveS(); }
    window.SV.ban = r.body.ban || null;   // MODERATION: the game's Play together window shows the ban and the appeal form
    reconcile(r.body.save);
    paint();
  }

  async function authenticate(mode, username, password) {
    var r = await api("POST", mode === "up" ? "/api/register" : "/api/login", { username: username, password: password });
    if (r.status === 503) throw new Error("Accounts aren't switched on for this site yet.");
    if (r.status !== 200 || !r.body || !r.body.user) throw new Error((r.body && r.body.error) || "Something went wrong. Try again.");
    if (BASE) { try { if (r.body.token) localStorage.setItem(TOKEN, r.body.token); } catch (e) {} }
    S = { user: r.body.user.name, rev: 0, base: "" }; saveS();
    reconcile(r.body.save);
  }

  async function logout() {
    clearTimeout(timer);
    if (S.user && ready) {
      await push(false);
      if (canon(local()) !== S.base && !confirm("Your latest progress hasn't been saved to your account yet. Sign out anyway and lose it?")) return;
    }
    try { await api("POST", "/api/logout", {}); } catch (e) {}
    KEYS.concat([SYNC, TOKEN]).forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    location.reload();
  }

  // ---------- UI ----------
  var btn, dlg, mode = "in", msg = "", busy = false, del = false;   // del: the "delete my account" page of the dialog
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';

  // The visitor's current avatar (animal + gear from the Arcade page) as a small SVG, or null if it can't be drawn yet
  function avatarArt() {
    try {
      if (typeof AV === "undefined" || typeof Crystals === "undefined") return null;
      var o = Crystals.outfit();
      return { svg: AV.svg(o).replace('viewBox="0 0 200 200"', 'viewBox="22 4 156 156"'), ac: AV.aura(o) || "#4ee6b4" };
    } catch (e) { return null; }
  }

  function paint() {
    if (btn) {
      if (S.user) {
        var av = avatarArt();
        if (av) {   // signed in: the circle shows the player's own avatar
          btn.className = "acct on av";
          btn.innerHTML = av.svg;
          btn.style.setProperty("--ac", av.ac);
        } else {    // avatar code not loaded yet: show the first letter for now
          btn.className = "acct on";
          btn.innerHTML = "<b>" + esc(S.user.charAt(0).toUpperCase()) + "</b>";
          btn.style.removeProperty("--ac");
        }
        btn.setAttribute("aria-label", "Account: " + S.user);
      } else {
        btn.style.removeProperty("--ac");
        btn.className = "acct out";
        btn.innerHTML = ICON + "<span>Sign in</span>";
        btn.setAttribute("aria-label", "Sign in to save your progress");
      }
    }
    if (dlg && dlg.open) render();
  }

  function ago() {
    if (!savedAt) return "";
    var s = Math.round((Date.now() - savedAt) / 1000);
    return s < 10 ? "just now" : s < 60 ? s + " seconds ago" : Math.round(s / 60) + " min ago";
  }

  function render() {
    var h = '<button class="pv-close" type="button" data-x aria-label="Close">&times;</button>';
    if (pending) {
      h += '<h3 id="acct-t">Which progress do you want?</h3>' +
        '<p class="acct-sub">This device and your account both have progress. Pick one to keep. The other is replaced.</p>' +
        '<div class="acct-cmp"><div><small>Your account</small><b>' + esc(summary(pending.cloud.data)) + '</b><button class="btn" type="button" data-use="cloud">Use account</button></div>' +
        '<div><small>This device</small><b>' + esc(summary(pending.local)) + '</b><button class="btn ghost" type="button" data-use="local">Use this device</button></div></div>';
    } else if (S.user && del) {   // DELETE ACCOUNT (Dec 2026): required by the app stores; asks for the password again
      h += '<h3 id="acct-t">Delete your account?</h3><p class="acct-sub">This deletes <b>' + esc(S.user) + '</b> and everything saved with it: your cloud saves, your Adventure worlds in the cloud, your leaderboard scores and any reports or appeals you sent. It can\'t be undone.</p>' +
        '<form class="acct-form acct-del" novalidate><label>Type your password to confirm<input name="p" type="password" autocomplete="current-password" maxlength="200" required></label>' +
        '<p class="acct-err" role="alert">' + esc(msg) + '</p>' +
        '<div class="row"><button class="btn warn" type="submit"' + (busy ? " disabled" : "") + '>' + (busy ? "Deleting…" : "Delete my account") + '</button><button class="btn ghost" type="button" data-del-no>Keep my account</button></div></form>' +
        '<p class="acct-fine">Worlds and progress saved on this device are not deleted, but this device is signed out.</p>';
    } else if (S.user) {
      var st = status === "saved" ? "Saved " + ago() : status === "offline" ? "Offline. Will save when you're back online." : status === "error" ? "Couldn't save. Will retry." : ready ? "Progress is saved to your account." : "Checking your account…";
      h += '<h3 id="acct-t">Hi, ' + esc(S.user) + '</h3><p class="acct-sub">Your cards, coins, crystals and avatar are saved to your account. Sign in on any device to keep playing.</p>' +
        '<p class="acct-st" aria-live="polite">' + esc(st) + '</p>' +
        '<div class="row"><button class="btn" type="button" data-save>Save now</button><button class="btn ghost" type="button" data-out>Sign out</button></div>' +
        '<p class="acct-fine">Signing out clears the game from this device. It stays safe in your account.</p>' +
        '<p class="acct-fine"><button class="acct-link" type="button" data-del>Delete my account</button></p>';
    } else {
      var up = mode === "up";
      h += '<h3 id="acct-t">' + (up ? "Create account" : "Sign in") + '</h3>' +
        '<p class="acct-sub">Save your progress and play on any device. Free, and no email needed.</p>' +
        '<div class="acct-tabs" role="tablist"><button type="button" role="tab" aria-selected="' + !up + '" data-mode="in">Sign in</button><button type="button" role="tab" aria-selected="' + up + '" data-mode="up">Create account</button></div>' +
        '<form class="acct-form" novalidate>' +
        '<label>Username<input name="u" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" required></label>' +
        '<label>Password<input name="p" type="password" autocomplete="' + (up ? "new-password" : "current-password") + '" maxlength="200" required></label>' +
        (up ? '<p class="acct-fine">3 to 20 letters, numbers or underscores. Password: 8 or more characters. We don\'t collect an email, so a lost password can\'t be reset. Write it down.</p>' : '') +
        '<p class="acct-err" role="alert">' + esc(msg) + '</p>' +
        '<button class="btn" type="submit"' + (busy ? " disabled" : "") + '>' + (busy ? "Please wait…" : up ? "Create account" : "Sign in") + '</button></form>' +
        (unavailable ? '<p class="acct-err">Accounts aren\'t available right now. Your progress is still saved on this device.</p>' : "") +
        '<p class="acct-fine">Already playing without an account? Your progress on this device is added to your account.</p>';
    }
    dlg.innerHTML = h;
  }

  function openDialog() {
    del = false;
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "acct"; dlg.className = "acct-dlg"; dlg.setAttribute("aria-labelledby", "acct-t");
      document.body.appendChild(dlg);
      dlg.addEventListener("click", function (e) {
        var t = e.target;
        if (t === dlg) { if (!pending) dlg.close(); return; }
        if (!t.closest) return;
        if (t.closest("[data-x]")) { if (!pending) dlg.close(); return; }
        var m = t.closest("[data-mode]"); if (m) { mode = m.getAttribute("data-mode"); msg = ""; render(); return; }
        if (t.closest("[data-out]")) { logout(); return; }
        if (t.closest("[data-del]")) { del = true; msg = ""; render(); return; }
        if (t.closest("[data-del-no]")) { del = false; msg = ""; render(); return; }
        if (t.closest("[data-save]")) { status = ""; push(false); return; }
        var u = t.closest("[data-use]");
        if (u && pending) {
          var p = pending; pending = null;
          if (u.getAttribute("data-use") === "cloud") applyCloud(p.cloud);
          else { S.rev = p.cloud.rev; S.base = ""; saveS(); ready = true; push(false).then(function () { render(); }); }
        }
      });
      dlg.addEventListener("cancel", function (e) { if (pending) e.preventDefault(); });
      dlg.addEventListener("submit", async function (e) {
        e.preventDefault();
        if (busy) return;
        if (e.target.classList.contains("acct-del")) {   // DELETE ACCOUNT
          var dp = e.target.p.value; if (!dp) { msg = "Type your password."; render(); return; }
          busy = true; msg = ""; render();
          var dr = null; try { dr = await api("POST", "/api/account/delete", { password: dp }); } catch (er) {}
          busy = false;
          if (!dr || dr.status !== 200) { msg = (dr && dr.body && dr.body.error) || "Couldn't reach the server. Try again."; render(); return; }
          [SYNC, TOKEN].forEach(function (k) { try { localStorage.removeItem(k); } catch (er) {} });
          dlg.innerHTML = '<h3 id="acct-t">Your account is deleted</h3><p class="acct-sub">Everything saved with it is gone. Thanks for playing.</p>';
          setTimeout(function () { location.reload(); }, 1600); return;
        }
        var f = e.target, un = f.u.value.trim(), pw = f.p.value;
        if (!un || !pw) { msg = "Enter a username and password."; render(); return; }
        busy = true; msg = ""; render();
        try { await authenticate(mode, un, pw); }
        catch (err) { msg = err.message || "Something went wrong."; }
        busy = false; paint(); render();
        if (S.user && !pending && dlg.open) setTimeout(function () { if (!pending && dlg.open) dlg.close(); }, 700);
      });
    }
    render();
    if (!dlg.open) dlg.showModal();
  }

  function mount() {
    var nav = document.querySelector("header nav");
    if (!nav) return;
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "acctbtn";
    btn.addEventListener("click", openDialog);
    var snd = document.getElementById("snd");
    if (snd) nav.insertBefore(btn, snd); else nav.appendChild(btn);
    paint();
    var tries = 0;   // avatar.js can finish loading after this file: check a few times, then stop
    (function waitAv() { if (S.user && typeof AV === "undefined" && tries++ < 20) setTimeout(function () { paint(); waitAv(); }, 300); })();
    addEventListener("load", paint);
  }

  // Another tab changed the avatar
  addEventListener("storage", function (e) { if (e.key === LS.crystals) setTimeout(paint, 0); });

  // Save right before the page goes away, and when the connection comes back
  addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") { clearTimeout(timer); push(true); } });
  addEventListener("pagehide", function () { clearTimeout(timer); push(true); });
  addEventListener("online", function () { push(false); });

  mount();
  init();
})();
