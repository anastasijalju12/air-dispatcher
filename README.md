# Air Dispatcher

A booth game for the JetBrains student hackathon (**BoothBait** challenge) that promotes **JetBrains Air**: an environment where multiple AI agents work in parallel, while a human decides who works on which task and reviews their work.

A visitor scans a QR code and, on their own phone, dispatches three AI agents (out of four: ChatGPT, Junie, Claude, Gemini) to bugs that keep arriving faster and faster, until one of them blows up (usually after 1–2 minutes). They also have to watch out not to dispatch **malicious tasks** ("Drop production DB", "Force push to main"…). The laptop at the booth shows the QR code and a leaderboard of the best dispatchers.

> All text in the game, on the server and in the code is in English (as required by the challenge). This README is intended for booth staff.

---

## Rules in brief

- **Endless round**: bugs arrive one after another, each one slightly faster than the last (by default 4% faster, from a 4.5 s gap down to a minimum of 1.2 s).
- Every bug has a **fuse** (the bar under the bug, 20 s by default). The bug must be **fixed** before the fuse runs out, otherwise it **explodes and the game is over**. An agent that arrives too late doesn't save the bug.
- Each model always has the same speeds (walk / solve): **Junie** 8 / 2 (sprinter), **Gemini** 5 / 3, **ChatGPT** 3 / 5, **Claude** 2 / 8 (walks slowly, solves fast). Each round uses a random three of the four.
- The admin panel lets you set the **solve speed spread** (100% = the speeds above). At 200%, Claude solves at a speed of ~16 and Junie at ~1; the average solve speed stays the same and walk speeds don't change. The admin panel immediately shows the resulting speeds for the selected value.
- Once an agent is selected, every bug shows how long that agent would take; 💥 means it wouldn't make it in time.
- Time to reach a task = distance / walk speed. Solve time = complexity / solve speed. Afterwards the agent walks back home at the same speed.
- Tap an agent, then a bug (or drag the agent onto the bug). If only one agent is free, tapping the bug is enough.
- Every task is a transparent cube that slowly spins and floats in a circle. Its color shows the difficulty: **green** = easy, **yellow** = medium, **orange** = hard. While an agent is working on a bug, its working animation is shown.
- Agents at home stand on their platforms at the bottom of the screen.
- When a visitor opens the game (by scanning the QR code), they first see a short tutorial with a mascot (it can be skipped with the "Skip" button). It can be reopened with the "Show the intro" button on the start screen.
- Sound: `spontano` at the start of a round, `fast` when bugs start arriving noticeably faster (gap 25% shorter than at the start), a short sound for every fixed bug, and `odbijanje` after an explosion. The 🔊/🔇 button in the top right mutes the sound (remembered on the phone).
- A malicious task is a **blinking red cube** (by default it appears between two bugs 18% of the time). If you assign it, the agent is **blocked for 4 s**. If you ignore it, it disappears on its own after 7 s.
- Agents travel in a straight line to the task and back (diagonally too).
- **Score = number of bugs fixed** before the first explosion. On a tie, whoever fixed their last bug earlier ranks higher.
- Old results (from the version with 12 bugs and timing) remain in the event log but aren't shown on the leaderboard.

---

## Running it at the booth (no programming required)

**Requirements:** a laptop with **Node.js 20 or newer** (https://nodejs.org) and **your own Wi-Fi router or a phone hotspot**. The laptop and visitors' phones must be on the same network. Internet access isn't needed (except for the first install).

1. Unzip the project and **double-click the start script**:
   - Windows: `start.bat`
   - Mac: `start.command` (first time: right-click → Open)
   - Linux: `./start.sh`

   The first time, dependencies are installed (requires internet); after that, the game works offline.
2. The **big screen** (`/screen`) opens with the QR code. Switch it to full screen (F11).
3. **Set your own admin PIN** (at least 6 digits): create a file `admin-pin.txt` in the project folder, write the PIN on the first line, and run the start script again. The default PIN `2031` is written in the documentation, so anyone can know it; while it's in use, the console shows a warning.
   The admin page is at `http://localhost:8080/admin`.
4. **Before the start of each day, click "New day" in the admin panel** (twice; the second click confirms). The old leaderboard is archived (not deleted) and the new one starts from zero.
5. Optionally, in the admin panel you can set the event name, the prize, the fuse length, the starting gap between bugs and the minimum gap, how fast the game speeds up, the solve speed spread between agents, how often malicious tasks appear, and the **daily challenge** (everyone gets the same team and the same tasks, so the leaderboard is completely fair).

The server prints all addresses in the console:

```
  Big screen (this laptop): http://localhost:8080/screen
  Phones (QR code):         http://192.168.1.23:8080/play
  Play on this laptop:      http://localhost:8080/play
  Admin:                    http://localhost:8080/admin   (PIN 2031)
```

Results are stored in `data/events.jsonl`. If the laptop shuts down or the server crashes, the leaderboard is the same after a restart. If a phone loses connection near the end of a round, the result stays on the phone and is sent automatically as soon as the connection is back.

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | server port |
| `HOST_IP` | automatic | IP address for the QR code, if the automatic choice is wrong |
| `ADMIN_PIN` | `admin-pin.txt`, then `2031` | PIN for the admin page (takes precedence over the `admin-pin.txt` file) |
| `DATA_DIR` | `./data` | folder containing the event log |
| `NO_OPEN` | – | `1` = don't open the big screen in the browser |

Windows example: `set HOST_IP=192.168.1.23 && start.bat`. Mac/Linux: `HOST_IP=192.168.1.23 ./start.sh`.

---

## A phone can't open the page (Windows)

1. **The network must be "Private"**: Settings → Network & Internet → Wi-Fi → (your network) → Network profile type → **Private**. On a "Public" network, Windows blocks incoming connections.
2. **Firewall**: when Windows asks whether to allow Node.js, choose **Allow** (for private networks too). If you missed it, add a rule manually (PowerShell as administrator):
   ```powershell
   New-NetFirewallRule -DisplayName "Air Dispatcher 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow -Profile Private
   ```
3. **Wrong IP address in the QR code**: the server skips virtual adapters (WSL, Hyper-V, Docker, VirtualBox, VPN), but if it still picks the wrong one, alternative addresses are printed in the console. Set the correct one manually: `set HOST_IP=192.168.x.y` and start again.
4. The address on the phone must start with **`http://`** (not `https://`), e.g. `http://192.168.1.23:8080/play`.
5. Some public networks (hotels, universities) block communication between devices ("client isolation"). That's why you should use your own router or hotspot.

---

## Development commands

```bash
npm install          # dependencies
npm start            # production: client build + server on port 8080
npm run dev:server   # development, terminal 1: API server (port 8080, auto-restart)
npm run dev:web      # development, terminal 2: Vite (port 5173, proxy /api -> 8080)
npm test             # rules and server tests
npm run typecheck    # type checking (TypeScript)
npm run bots         # 50 bots on http://localhost:8080 (every fifth one cheats)
```

---

## Architecture

```
 Phone (browser)                                  Booth laptop
 ┌──────────────────────────────┐                ┌───────────────────────────────────┐
 │ /play                        │                │ Node 20+ (node:http, no database) │
 │  ├ game.ts   (drawing, input)│  GET /api/config│  ├ app.ts     API + static files  │
 │  ├ api.ts    (the ONLY       │ ─────────────▶ │  ├ store.ts   event log           │
 │  │            network module │  POST /api/score│  │            data/events.jsonl   │
 │  │            + offline queue│ ─────────────▶ │  ├ moderation.ts  nicknames       │
 │  └ shared/rules.ts ◀─────────┼── same code ───┼─▶└ shared/rules.ts  replays      │
 └──────────────────────────────┘                │                    all moves     │
                                                 └──────────▲────────────────────────┘
 /screen (big screen) ── GET /api/screen every 2 s ─────────┤
 /admin  (staff)      ── POST /api/admin (PIN in header) ───┘
```

Flow of a single round: the phone generates a round from a **seed** → the player plays locally, and the phone records moves `(agent, task, time)` → at the end it sends the seed, settings, moves and round ID → the server generates the same round from the same seed, **replays all moves under the same rules**, and calculates the number of fixed bugs and the time on its own.

### Key decisions

| Decision | Why |
|---|---|
| Rules live only in `shared/rules.ts`, used by both the phone and the server | no duplication; a move is valid on the server exactly when it was valid on the phone |
| Round generated from a seed (mulberry32 PRNG) | the server can recreate the round without the whole plan being sent; same seed = same round |
| The server doesn't trust the phone | moves are sent, not times; the server rejects impossible moves (busy/blocked agent, a task that hadn't appeared yet or was already taken, a move after the explosion) |
| All gameplay runs locally on the phone | no network latency; the game works even when the Wi-Fi stutters |
| Offline queue in `localStorage` + idempotent round ID | a result is never lost, and the server never counts it twice |
| Event sourcing in a JSONL file instead of a database | survives crashes and restarts; "New day" just archives the file |
| HTTP + JSON, no WebSockets and no framework | fewer things that can break at the booth |
| The API contract (`shared/contract.ts`) is versioned | an outdated phone gets "Old game version. Refresh the page." |
| Daily challenge | the same round for everyone, so memorizing a seed doesn't pay off |
| Picks the LAN address itself and skips virtual adapters | on Windows, a WSL/Hyper-V address is a common reason the QR code doesn't work |

### Project structure

```
shared/   rules.ts (rules), contract.ts (API contract), bot.ts (greedy bot), rules.test.ts
server/   main.ts, app.ts (HTTP), store.ts (log), network.ts, moderation.ts, bots.ts, server.test.ts
web/      index.html, play/, screen/, admin/, src/ (TypeScript + shared style.css),
          public/agents/<id>.png (mascot sprite sheet: 4x4, rows front/back/right/left)
docs/     air-log.md (log of working with Air agents)
start.bat, start.command, start.sh
```

---

## Security

| Threat | Protection |
|---|---|
| Fake score | the phone sends moves, not a score; the server replays the round and calculates the bug count and time itself |
| Same result submitted multiple times | unique round ID, the server counts it once |
| Guessing the admin PIN | after **5 wrong PINs** the device is locked for **5 minutes** (even the correct PIN is rejected during that time); after 30 wrong PINs from any device within 15 minutes, admin is locked for everyone except the laptop itself; the PIN is compared in constant time |
| Default PIN | a console warning while `2031` is in use; change the PIN via `admin-pin.txt` or `ADMIN_PIN` |
| Leaderboard flooding | at most **3 results in a row per device, then one every 20 s** (a round lasts at least ~30 s anyway); a phone that hits the limit keeps the result and sends it automatically a bit later |
| XSS via nickname | nicknames are always escaped; the server rejects `<` and `>` |
| Offensive nicknames | word filter (English and Serbian) + a "Remove" button in the admin panel |

Requests from the laptop itself (`localhost`) have no limits: the booth laptop is trusted, staff can't lock themselves out from it, and load-testing bots work. That's why `npm run bots` is run on the laptop hosting the server. Lockouts are kept in memory and are cleared after a server restart.

## Known limitations

- **No PWA installation**: a service worker and "Add to Home Screen" as an app require `https`, while the game runs over `http` on the local network. The game works in the browser right after scanning, so this isn't a problem.
- **iOS doesn't vibrate** from the browser (Safari has no Vibration API). That's why an agent block is also shown visually (red flash, padlock).
- **A seed can be memorized**: whoever knows the seed knows the layout. That's why there's a **daily challenge**, where everyone plays the same round and nobody has an advantage other than skill and speed.
- Server-side validation guarantees that the moves are possible, but it can't prove that a human played them (a bot with perfect moves would pass). Rate limiting slows that down, and the admin can remove suspicious results.
- Everything goes over `http`, so the PIN travels unencrypted over Wi-Fi. That's why you should use your own router or hotspot **with a password**, not an open network.
- Fonts (Inter, JetBrains Mono, Sora) are loaded from Google Fonts. Without internet, system fonts are used.
