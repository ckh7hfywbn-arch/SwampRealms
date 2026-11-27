# SwampRealms tests (local only)

None of these touch the live site, the live database or real accounts.

| Test | What it checks | Run |
|---|---|---|
| `smoke.py` | Every page on desktop and phone (no errors, no missing files, no sideways scroll); Adventure game check (`AUDIT []`), save and reload, corrupt and newer-version saves left alone; frame time | `python3 tests/smoke.py` (prints `AUDIT` and `ERRORS`) |
| `relay.test.mjs` | Multiplayer relay rules in `worker.js` (fake sockets) | `node tests/relay.test.mjs` |
| `api_test.py` | Accounts, sign-in limits, card and world cloud saves (conflicts, ownership, size limits), leaderboard, room names | start a local Worker, then `python3 tests/api_test.py` |
| `mp_e2e.py` | Two browsers in one world on a local Worker; the guest follows the host into Malcruor and back | start a local Worker, then `python3 tests/mp_e2e.py` |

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
