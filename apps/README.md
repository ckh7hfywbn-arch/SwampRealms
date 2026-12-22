# SwampRealms Adventure: the apps

The game (SwampRealms Adventure, code name Delve) ships as its own app. The website stays on swamprealms.com, separate.
Endless Realms (`adventure.html`) and the rest of the site are not in the apps.

```
apps/build-web.mjs   copies only the game into apps/www (sandbox.html becomes index.html)
apps/desktop/        Windows / macOS / Linux app for Steam (Electron)
apps/mobile/         iPhone and iPad app (Capacitor); Android is one command away
```

`apps/www`, `node_modules` and build output are not kept in git: they are rebuilt from the game files every time.

## What changes inside the app
- `window.SV_APP` is set, so `account.js` talks to `https://swamprealms.com`: same accounts, cloud saves and multiplayer as the website.
  The server trusts the apps' fixed addresses (`worker.js`, `EXTERNAL`): `app://swamprealms` (desktop), `capacitor://localhost` (iPhone), `https://localhost` (Android).
- The website's page links, menu button and bottom tab bar are hidden. The account button, coins and gems stay.
  A link to another page of the website opens in the player's browser.
- The website's coming-soon lock (`comingsoon.js`) is left out, and the window is titled "SwampRealms Adventure".
- Fonts, sounds and pictures are all inside the app, so it plays offline. Only signing in, cloud saves, leaderboards and multiplayer need the internet.
- Nothing is tracked: the game page has no analytics.

## Desktop (Steam)
Needs Node 20+.
```
cd apps/desktop
npm install
npm start              # builds apps/www and opens the game in a window (F11 = fullscreen)
npm run dist:win       # Windows build in apps/desktop/dist (folder + installer)
npm run dist:linux     # Linux build (folder + AppImage), for Steam Deck / SteamOS
npm run dist:mac       # macOS (needs a Mac; signing and notarizing need an Apple Developer account)
```
Tested here: the window opens, the game loads from inside the app, the fonts load and accounts point at swamprealms.com
(`SV_SHOT=shot.png npx electron . --no-sandbox` saves a screenshot and quits).

**Putting it on Steam**
1. Steamworks partner account (one-time $100 Steam Direct fee per game). Create the app; note its App ID.
2. Upload builds with SteamPipe: one depot for Windows (`dist/win-unpacked`), one for Linux (`dist/linux-unpacked`). Launch option: `SwampRealms Adventure.exe` (Windows), `swamprealms-adventure` (Linux).
3. Steam Deck: the Linux build runs natively. Controller support is built in (below). The game was checked at the Deck's 1280x800.
   For "Deck Verified", Valve also checks that the default text is readable on the 7" screen and that no step needs a keyboard
   (typing a world name or chat uses Steam's on-screen keyboard: Steam button + X).
4. Achievements and Steam Cloud are optional extras: Steam Cloud can sync the app's save folder with no code; achievements need the
   `steamworks.js` package and a small bridge (not done yet).
5. The Steam overlay switches (`in-process-gpu`, `disable-direct-composition`) are already set in `main.js`.

## iPhone and iPad (App Store)
The Xcode project is in `apps/mobile/ios` (landscape only, full screen, no status bar, the game's icon and a logo splash screen).
Building and uploading needs a Mac with Xcode and an Apple Developer account ($99 a year). This can't be done from a Linux machine.
```
cd apps/mobile
npm install
npm run ios            # builds apps/www, copies it into the Xcode project and opens Xcode
```
In Xcode: pick your team under Signing & Capabilities, then Product > Archive > Distribute App > App Store Connect, then TestFlight.
App Store Review needs: account deletion inside the app (done: account dialog > Delete my account), a way to report and block players
and a chat filter (done: Play together), and a privacy policy link (write one; the game collects only a username, a password hash and saves).

**Android (Google Play)**: `npm install @capacitor/android && npx cap add android && npm run android` (needs Android Studio).
Google Play's one-time fee is $25.

## Controllers
`gamepad.js` (loaded by the game page, so the website gets it too): Xbox, PlayStation, Switch Pro and Steam Deck controls.

| Control | Does |
|---|---|
| Left stick / D-pad | walk; down = crouch / drop; D-pad up = climb |
| A | jump |
| B | dodge; Back when a window is open |
| X | use / talk (F) |
| Y | pack (B) |
| RT | left click: mine, attack, place, press buttons |
| LT | right click: special move |
| LB / RB | hotbar left / right; scroll the list under the cursor in a window |
| Right stick | moves the cursor (shows only while you use the controller) |
| Start | pause; Back/View = map; L3 = special (V); R3 = crafting (E) |

The controller drives the game's own keys and mouse, so menus, rebinding and hints work as they are. Hints still name keyboard keys;
showing controller buttons in hints is on the plan.

## Store art sizes
Make these from real game footage (see `ART-AND-MENUS-PLAN.md`). Sizes as the stores ask for them in late 2026; check each upload page,
they change now and then.

| Where | Image | Size (px) |
|---|---|---|
| Steam | Header capsule | 920 x 430 |
| Steam | Small capsule | 462 x 174 |
| Steam | Main capsule | 1232 x 706 |
| Steam | Vertical capsule | 748 x 896 |
| Steam | Library capsule | 600 x 900 |
| Steam | Library hero (no text) | 3840 x 1240 |
| Steam | Library logo (transparent) | 1280 x 720 |
| Steam | Page background (optional) | 1438 x 810 |
| Steam | Screenshots (5 or more) | 1920 x 1080 |
| Steam | Trailer | 1920 x 1080, MP4 (H.264) |
| App Store | App icon (no transparency) | 1024 x 1024 (done) |
| App Store | iPhone 6.9" screenshots, landscape | 2868 x 1320 (or 2796 x 1290) |
| App Store | iPad 13" screenshots, landscape | 2752 x 2064 |
| App Store | App preview video | up to 30 s, same sizes as the screenshots |
| Google Play | Icon | 512 x 512 |
| Google Play | Feature graphic | 1024 x 500 |
| Google Play | Screenshots | 1920 x 1080 (16:9) |
