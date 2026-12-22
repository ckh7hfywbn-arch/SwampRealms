// APP BUILD (Dec 2026): copies just the game (SwampRealms Adventure, code name Delve) out of the website into apps/www, ready for the desktop app
// (apps/desktop, Electron, for Steam) and the phone app (apps/mobile, Capacitor, for the App Store and Google Play).
// The website keeps running from the repo root on swamprealms.com; the apps never load it. Run:  node apps/build-web.mjs
// What it does to the game page (sandbox.html becomes index.html):
//  - sets window.SV_APP and the "sv-app" class, so account.js talks to https://swamprealms.com (same accounts, saves, multiplayer)
//  - hides the website's page links, menu button and bottom tab bar (the app is only the game); the account button stays
//  - links to other website pages open in the system browser instead of inside the app
//  - drops the website's coming-soon lock (comingsoon.js) and titles the window "SwampRealms Adventure"
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), OUT = join(ROOT, "apps", "www");
const DIRS = ["audio", "images", "fonts", "art"];   // folders the game loads files from while it runs
const EXT = new Set([".js", ".css", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".woff", ".woff2", ".json", ".webmanifest", ".mp3", ".ogg", ".wav"]);
// website-only and server-only files that never go into an app
const SKIP = new Set(["worker.js", "admin.js", "home.js", "comingsoon.js", "evolution.js", "evolution-boss.js", "evolution-fx.js", "arcade.css", "evolution.css", "home.css", "wrangler.jsonc", "package.json", "package-lock.json"]);
const SHOT = /^[a-e]\d?_[a-z_]+\.png$/;   // old screenshots lying in the repo root

rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
let files = 0;
for (const f of readdirSync(ROOT)) {
  const p = join(ROOT, f); if (!statSync(p).isFile()) continue;
  if (!EXT.has(extname(f).toLowerCase()) || SKIP.has(f) || SHOT.test(f)) continue;
  cpSync(p, join(OUT, f)); files++;
}
for (const d of DIRS) { try { cpSync(join(ROOT, d), join(OUT, d), { recursive: true }); } catch (e) { if (e.code !== "ENOENT") throw e; } }

const SITE = "https://swamprealms.com/";
let html = readFileSync(join(ROOT, "sandbox.html"), "utf8");
const APP_HEAD = `<script>window.SV_APP = true; document.documentElement.classList.add("sv-app");</script>
<style>/* the website's page links, menu button and bottom tab bar are hidden; the account button, coins and gems in the header stay */
.sv-app header nav > a.hide, .sv-app #menubtn, .sv-app #sitemenu, .sv-app #betabadge, .sv-app .tabbar, .sv-app .tt-link { display: none !important; } .sv-app header .logo { pointer-events: none; }</style>`;
const APP_TAIL = `<script>
// APP: a link to another page of the website opens in the system browser (the app only holds the game)
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
  var h = a.getAttribute("href") || ""; if (!h || h.charAt(0) === "#" || /^(javascript|mailto|blob|data):/i.test(h)) return;
  if (/^https?:/i.test(h)) { e.preventDefault(); window.open(h, "_blank", "noopener"); return; }
  if (/^(index|sandbox)\\.html(\\?|$)/.test(h) && !/#/.test(h)) { e.preventDefault(); return; }
  e.preventDefault(); window.open(${JSON.stringify(SITE)} + h.replace(/^\\.?\\//, ""), "_blank", "noopener");
}, true);
</script>`;
if (!html.includes("<head>")) throw new Error("sandbox.html has no <head>");
html = html.replace(/<script src="comingsoon\.js[^"]*"><\/script>\n?/, "")   // the website's coming-soon lock is not part of the app
  .replace(/<title>[^<]*<\/title>/, "<title>SwampRealms Adventure</title>");
html = html.replace("<head>", "<head>\n" + APP_HEAD).replace("</body>", APP_TAIL + "\n</body>");
writeFileSync(join(OUT, "index.html"), html);
console.log(`apps/www: index.html + ${files} files + ${DIRS.join(", ")}`);
