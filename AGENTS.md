# Rules for AI agents working on Air Dispatcher

Read `README.md` for what the game is and how it is built. These rules are not optional.

1. **Game rules live only in `shared/rules.ts`.** Agents, classes, formulas, round generation and move checks are there and nowhere else. The phone (`web/src`) and the server (`server/`) import them. Never copy a formula or a check into the client or the server.
2. **The API contract (`shared/contract.ts`) does not change without human approval.** If a change is approved, bump `API_VERSION` and update both client and server in the same change.
3. **Server state changes only through events.** Use `EventStore.append(event)` in `server/store.ts`. No direct writes to `scores`, `settings` or files from other code.
4. **Nicknames are always escaped before they go into HTML.** Use `escapeHtml()` from `web/src/dom.ts` or set `textContent`. This applies to the big screen, admin and the phone.
5. **Network calls happen only in `web/src/api.ts`.** No `fetch` anywhere else on the client.
6. **After every change run, in this order:**
   ```bash
   npm test
   npm run typecheck
   npm start          # in another terminal, then:
   npm run bots       # expect: all honest bots accepted, every 5th (cheater) rejected
   ```
   Do not report a task as done if any of these fail.
7. **All text in the game, the server and the code is in English.** (The README is in Serbian for the booth staff.)
8. **When you are not sure, stop and describe the options** (with trade-offs) instead of guessing. This especially applies to balance changes, anything touching verification, and the contract.

## Where things are

| What | File |
|---|---|
| Rules, PRNG, round generation, `RoundState`, `verifyRound` | `shared/rules.ts` |
| API types and version | `shared/contract.ts` |
| Greedy bot (tests, load test, balancing) | `shared/bot.ts` |
| HTTP API, static files, QR | `server/app.ts` |
| Event log | `server/store.ts` |
| LAN address choice | `server/network.ts` |
| Nickname filter | `server/moderation.ts` |
| Admin lockout, score rate limit, PIN compare | `server/limits.ts` |
| Game screen | `web/src/game.ts` |
| Mascots | `web/src/mascot.ts` |
| Home + result screens | `web/src/play.ts` |
| Big screen / admin | `web/src/screen.ts`, `web/src/admin.ts` |
