// SWAMPREALMS ADVENTURE, DESKTOP APP (Electron, Dec 2026): the game in its own window, for Steam (Windows, macOS, Linux / Steam Deck).
// The game files come from apps/www (node apps/build-web.mjs) and are served from app://swamprealms/, a fixed address the
// SwampRealms server trusts (worker.js EXTERNAL), so accounts, cloud saves and multiplayer reach https://swamprealms.com.
// Saves made without an account stay in this app's own storage on the computer, like any desktop game.
const { app, BrowserWindow, protocol, net, shell, session } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const WWW = app.isPackaged ? path.join(process.resourcesPath, "www") : path.join(__dirname, "..", "www");
const ORIGIN = "app://swamprealms";

// the Steam overlay draws reliably on Windows with these (Valve's advice for Chromium-based games)
app.commandLine.appendSwitch("in-process-gpu");
app.commandLine.appendSwitch("disable-direct-composition");
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

function serve() {
  protocol.handle("app", (req) => {
    const u = new URL(req.url);
    if (u.host !== "swamprealms") return new Response("Not found", { status: 404 });
    let rel = decodeURIComponent(u.pathname); if (rel === "/" || rel === "") rel = "/index.html";
    const file = path.normalize(path.join(WWW, rel));
    if (!file.startsWith(WWW + path.sep)) return new Response("Not found", { status: 404 });   // never outside the game folder
    if (!require("node:fs").existsSync(file)) { if (process.env.SV_SHOT) console.log("MISSING", rel); return new Response("Not found", { status: 404 }); }
    return net.fetch(pathToFileURL(file).toString());
  });
}

function open() {
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 600, backgroundColor: "#07120e", title: "SwampRealms Adventure",
    autoHideMenuBar: true, show: false, icon: path.join(WWW, "delve-icon-512.png"),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false }
  });
  win.setMenu(null);
  win.once("ready-to-show", () => win.show());
  // links out of the game (the website, Discord) open in the player's browser; the window itself never leaves the game
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN + "/")) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  win.webContents.on("before-input-event", (e, input) => { if (input.type === "keyDown" && input.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.loadURL(ORIGIN + "/index.html");
  if (process.env.SV_SHOT) setTimeout(async () => {   // test hook: save a screenshot and quit (see apps/README.md)
    const img = await win.webContents.capturePage(); require("node:fs").writeFileSync(process.env.SV_SHOT, img.toPNG());
    const info = await win.webContents.executeJavaScript("JSON.stringify({ app: !!window.SV_APP, base: window.SV && window.SV.base, fonts: document.fonts.status, title: document.title })");
    console.log("SV_SHOT", info); app.quit();
  }, +process.env.SV_SHOT_WAIT || 9000);
  return win;
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === "fullscreen" || perm === "pointerLock"));   // nothing else (no camera, mic, location)
  serve(); open();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) open(); });
});
app.on("second-instance", () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
