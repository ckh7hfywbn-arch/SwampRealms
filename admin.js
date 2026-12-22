// ===== MODERATION PAGE (admin.html) =====
// Signed in with an account named in the Worker's ADMIN_USERS setting, this lists open reports, open ban appeals and active bans,
// and lets you dismiss a report, ban from a report, answer an appeal, ban by username and lift a ban. All calls go to /api/admin/*
// on this same site (worker.js); the server checks the sign-in and the admin list on every call.
// SECURITY: everything players wrote (names, notes, chat lines, appeals) is shown with textContent, never as HTML.
(function () {
  "use strict";
  var app = document.getElementById("app"), who = document.getElementById("who");
  var REASON = { chat: "Mean or rude chat", grief: "Breaking or taking things", cheat: "Cheating", name: "Bad name", other: "Something else" };
  var DAYS = [[1, "1 day"], [3, "3 days"], [7, "7 days"], [30, "30 days"], [0, "Permanent"]];

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function when(ms) { return ms ? new Date(ms).toLocaleString() : ""; }
  function until(ms) { return ms ? "until " + when(ms) : "permanent"; }
  async function api(method, path, body) {
    var r = await fetch(path, { method: method, credentials: "same-origin", cache: "no-store", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    var j = null; try { j = await r.json(); } catch (e) {}
    return { s: r.status, j: j };
  }
  function daysSelect() { var s = el("select", { "aria-label": "How long" }); DAYS.forEach(function (d) { s.appendChild(el("option", { value: d[0], text: d[1] })); }); s.value = "7"; return s; }

  function login(msg) {
    who.textContent = msg || "Sign in with a moderator account.";
    var u = el("input", { autocomplete: "username", placeholder: "Username", maxlength: "20" }), p = el("input", { type: "password", autocomplete: "current-password", placeholder: "Password", maxlength: "200" }), err = el("p", { class: "err" });
    var f = el("form", { class: "login" }, [u, p, el("button", { type: "submit", text: "Sign in" }), err]);
    f.addEventListener("submit", async function (e) {
      e.preventDefault(); err.textContent = "";
      var r = await api("POST", "/api/login", { username: u.value.trim(), password: p.value });
      if (r.s !== 200) { err.textContent = (r.j && r.j.error) || "Couldn't sign in."; return; }
      load();
    });
    app.replaceChildren(f, el("div", { class: "help", text: "Only accounts listed in the ADMIN_USERS setting of the Worker can use this page. Anyone else sees nothing here." }));
  }

  async function act(btn, path, body, errEl) {
    btn.disabled = true; errEl.textContent = "";
    var r = await api("POST", path, body);
    if (r.s !== 200) { btn.disabled = false; errEl.textContent = (r.j && r.j.error) || "That didn't work (" + r.s + ")."; return; }
    load();
  }

  function reportCard(r) {
    var chat = []; try { chat = JSON.parse(r.chat) || []; } catch (e) {}
    var err = el("p", { class: "err" }), reason = el("input", { placeholder: "Reason they will see", maxlength: "200", value: REASON[r.reason] || "" }), days = daysSelect();
    var ban = el("button", { class: "warn", text: "Ban" }), dismiss = el("button", { class: "ghost", text: "Dismiss" });
    ban.addEventListener("click", function () { act(ban, "/api/admin/report", { id: r.id, action: "ban", days: +days.value, reason: reason.value.trim() }, err); });
    dismiss.addEventListener("click", function () { act(dismiss, "/api/admin/report", { id: r.id, action: "dismiss" }, err); });
    return el("div", { class: "card" }, [
      el("div", { class: "top" }, [el("b", { text: r.target_name }), r.target_id ? el("span", { class: "tag" + (r.total > 1 ? " red" : ""), text: r.total + " report" + (r.total === 1 ? "" : "s") + " in total" }) : el("span", { class: "tag", text: "guest, no account" }),
        el("span", { class: "tag", text: REASON[r.reason] || r.reason }), el("span", { class: "muted", text: "reported by " + r.reporter_name + " · room " + r.room + " · " + when(r.created) })]),
      r.note ? el("div", { class: "quote", text: r.note }) : null,
      chat.length ? el("div", { class: "muted", text: "Their last chat lines (as the reporter saw them, already filtered):" }) : null,
      chat.length ? el("ol", { class: "chat" }, chat.map(function (c) { return el("li", { text: String(c) }); })) : null,
      el("div", { class: "row" }, r.target_id ? [days, reason, ban, dismiss] : [dismiss]), err
    ]);
  }
  function appealCard(a) {
    var err = el("p", { class: "err" }), reply = el("textarea", { placeholder: "Reply they will see (optional)", maxlength: "500" });
    var yes = el("button", { text: "Accept and lift the ban" }), no = el("button", { class: "ghost", text: "Refuse" });
    yes.addEventListener("click", function () { act(yes, "/api/admin/appeal", { id: a.id, action: "accept", reply: reply.value.trim() }, err); });
    no.addEventListener("click", function () { act(no, "/api/admin/appeal", { id: a.id, action: "deny", reply: reply.value.trim() }, err); });
    return el("div", { class: "card" }, [
      el("div", { class: "top" }, [el("b", { text: a.name }), el("span", { class: "muted", text: "sent " + when(a.created) }), a.reason ? el("span", { class: "tag red", text: "banned " + until(a.until) + ": " + a.reason }) : el("span", { class: "tag", text: "ban already ended" })]),
      el("div", { class: "quote", text: a.text }), reply, el("div", { class: "row" }, [yes, no]), err
    ]);
  }
  function banRow(b) {
    var err = el("p", { class: "err" }), lift = el("button", { class: "ghost", text: "Lift ban" });
    lift.addEventListener("click", function () { act(lift, "/api/admin/unban", { name: b.name }, err); });
    return el("div", { class: "card" }, [el("div", { class: "top" }, [el("b", { text: b.name }), el("span", { class: "tag red", text: until(b.until) }), el("span", { class: "muted", text: b.reason + " · by " + b.by + " · " + when(b.created) }), lift]), err]);
  }
  function banForm() {
    var err = el("p", { class: "err" }), name = el("input", { placeholder: "Username", maxlength: "20" }), reason = el("input", { placeholder: "Reason they will see", maxlength: "200" }), days = daysSelect(), go = el("button", { class: "warn", text: "Ban" });
    go.addEventListener("click", function () { act(go, "/api/admin/ban", { name: name.value.trim(), days: +days.value, reason: reason.value.trim() }, err); });
    return el("div", { class: "card" }, [el("div", { class: "row" }, [name, days, reason, go]), err]);
  }

  async function load() {
    var r = await api("GET", "/api/admin/queue");
    if (r.s === 401 || r.s === 404) return login(r.s === 404 ? "This account isn't a moderator, or you're not signed in." : "");
    if (r.s === 503) { who.textContent = "Accounts aren't switched on for this copy of the site."; app.replaceChildren(); return; }
    if (r.s !== 200 || !r.j) { who.textContent = "Couldn't load the queue (" + r.s + ")."; return; }
    var q = r.j;
    who.textContent = "Signed in as " + q.me + ". Ban = no hosting, no joining worlds while signed in, no reports and no leaderboard scores. They can still play alone and appeal.";
    var refresh = el("button", { class: "ghost", text: "Refresh", onclick: load });
    app.replaceChildren(
      el("div", { class: "row" }, [refresh]),
      el("h2", {}, ["Reports ", el("small", { text: q.reports.length + " open" })]),
      q.reports.length ? el("div", {}, q.reports.map(reportCard)) : el("p", { class: "empty", text: "No open reports." }),
      el("h2", {}, ["Ban appeals ", el("small", { text: q.appeals.length + " open" })]),
      q.appeals.length ? el("div", {}, q.appeals.map(appealCard)) : el("p", { class: "empty", text: "No open appeals." }),
      el("h2", {}, ["Ban someone by username"]), banForm(),
      el("h2", {}, ["Active bans ", el("small", { text: String(q.bans.length) })]),
      q.bans.length ? el("div", {}, q.bans.map(banRow)) : el("p", { class: "empty", text: "Nobody is banned." })
    );
  }
  load();
})();
