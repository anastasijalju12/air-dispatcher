# Air work log

Log of the work with agents in JetBrains Air. This is the material for the required Air walkthrough.
Add a row for every task you give to an agent: what you accepted, what you rejected, and why.

**Teams**
- **Team 1, game:** field, mascot movement and animation, tap and drag, malicious tasks, balance (with the bot that measures the average time).
- **Team 2, platform:** home and result screens, sending results and the offline queue, server, leaderboard and verification, big screen, admin, booth network, load tests.

**Parallel agents** (each in its own worktree, with the full spec as context):
1. Foundation (e.g. Claude Agent): shared rules, contract and their tests. Goes first.
2. Server (e.g. Codex): section 2 without the client, bots, start scripts.
3. Phone game (e.g. Junie): section 1 and the game screen.
4. Screens around the game (e.g. GitHub Copilot): home, result, big screen, admin, README.

| Time | Team | Agent | Task | Accepted | Rejected, and why |
|---|---|---|---|---|---|
| 2026-12-05 | 1 + 2 | Claude (Claude Code) | Build the whole app from the spec `AIR-PROMPT-Air-Dispecer-v2.md` (rules, server, client, tests, bots, docs) | Everything in this repo: shared rules + 12 rule tests, server + 14 server tests, 4 pages, offline queue, start scripts | First version of the offline queue: `flushQueue` could get stuck when the queue was empty, so queued results were never retried. Found in the "kill the server mid-round" check and fixed before delivery. |
| | | | | | |
| | | | | | |

## Agent comparison (for the walkthrough)

Give the same task to two agents, for example:
> "Add a sound when an agent solves a problem and a warning sound when an agent gets blocked, without new dependencies."

| Agent | Approach | Size of change | Followed AGENTS.md? | Chosen? | Why |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
