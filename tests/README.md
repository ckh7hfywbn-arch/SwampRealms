# SwampRealms tests (local only)

None of these touch the live site, the live database or real accounts.

| Test | What it checks | Run |
|---|---|---|
| `smoke.py` | Every page on desktop and phone (no errors, no missing files, no sideways scroll); Adventure game check (`AUDIT []`), save and reload, corrupt and newer-version saves left alone; frame time | `python3 tests/smoke.py` (prints `AUDIT` and `ERRORS`) |
| `relay.test.mjs` | Multiplayer relay rules in `worker.js` (fake sockets) | `node tests/relay.test.mjs` |
| `api_test.py` | Accounts, sign-in limits, card and world cloud saves (conflicts, ownership, size limits), leaderboard, room names | start a local Worker, then `python3 tests/api_test.py` |
| `mp_e2e.py` | Two browsers in one world on a local Worker; the guest follows the host into Malcruor and back | start a local Worker, then `python3 tests/mp_e2e.py` |
| `cygnus_test.py` | The Cygnus Armor Set: six recipes, locked until the Bloodiron gear, all craft and are worn, Plumes used, kept in the save | `python3 tests/cygnus_test.py` |
| `mp_guard.py` | Hostile multiplayer messages straight into the game as host and as guest (`__proto__` / `constructor` keys, fake senders); the real messages still work. `--old` runs the previous commit's files for comparison | `python3 tests/mp_guard.py` |
| `body.test.mjs` | `readJson()` on its own: an endless body is cancelled near 1.2 MB, a lying Content-Length changes nothing, exact limits, bad JSON | `node tests/body.test.mjs` |
| `body_test.py` | The same limits through a local Worker over raw sockets (with and without Content-Length, exact sizes, malformed JSON) | start a local Worker, then `python3 tests/body_test.py` |
| `preview_db_test.py` | A Worker run as a preview refuses a database without the test marker on every route, and works once the marker is added | see "Preview database" below |

Local Worker with its own empty database (never `--remote`):

```
npx wrangler d1 execute swampverse --local --file=schema.sql
npx wrangler dev --local --port 8787
```

Each api_test.py run makes 3 accounts and the Worker allows 10 new accounts per address per hour; to run it more often, clear the local
limits table: `npx wrangler d1 execute swampverse --local --command "DELETE FROM limits"`.

If the page files are served from the same folder, Wrangler may keep reloading because its `.wrangler` state folder sits inside the
assets folder; copying the site into a `public/` folder next to `worker.js` avoids that.

The GitHub "Room check" workflow also runs `SbxCave.checkRooms()` and `SbxCave.checkGame()` on every push.

## Preview database

Preview links run with `SV_ENV = "preview"` (wrangler.jsonc, `previews.vars`) and have no database until `swampverse-test` exists.
`worker.js` refuses any database that does not carry the test marker (`test-db-marker.sql`, run only on the test database), so a
preview can never use the live accounts and saves, even if it is pointed at the live database by mistake. To test that locally:

```
npx wrangler d1 execute swampverse --local --persist-to .prevstate --file=schema.sql
npx wrangler dev --local --port 8788 --var SV_ENV:preview --persist-to .prevstate
python3 tests/preview_db_test.py closed      # every route answers 503
npx wrangler d1 execute swampverse --local --persist-to .prevstate --file=test-db-marker.sql
python3 tests/preview_db_test.py open        # accounts work
```
