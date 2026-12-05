/**
 * Load test: N fake phones play a round at the same time and submit the result.
 * Every 5th bot cheats by moving its move times earlier. The server must accept
 * the honest ones and reject the cheaters.
 *
 *   npm run bots                       50 bots against http://localhost:8080
 *   npm run bots -- 20 http://host:8080
 */
import { randomBytes } from 'node:crypto';
import { API_VERSION, type PublicConfig, type ScoreRequest, type ScoreResponse } from '../shared/contract';
import { generateRound, sanitizeGameSettings, type Move } from '../shared/rules';
import { playGreedy } from '../shared/bot';

export interface BotRunResult {
  total: number;
  honestAccepted: number;
  honestRejected: number;
  cheatersAccepted: number;
  cheatersRejected: number;
  errors: string[];
}

export async function runBots(count: number, baseUrl: string, log = false): Promise<BotRunResult> {
  const config = (await (await fetch(`${baseUrl}/api/config`)).json()) as PublicConfig;
  const settings = sanitizeGameSettings(config);
  const result: BotRunResult = { total: count, honestAccepted: 0, honestRejected: 0, cheatersAccepted: 0, cheatersRejected: 0, errors: [] };

  async function bot(i: number): Promise<void> {
    const cheater = (i + 1) % 5 === 0;
    const seed = config.dailyChallenge && config.dailySeed !== null ? config.dailySeed : randomBytes(4).readUInt32LE(0);
    const round = generateRound(seed, settings);
    const { moves, state } = playGreedy(round, { seed: i + 1, reactionMs: 250, jitterMs: 600 });
    // Cheat: claim every move happened 1.5 s earlier than it really did.
    const sent: Move[] = cheater ? moves.map((m) => ({ ...m, t: Math.max(0, m.t - 1500) })) : moves;
    const body: ScoreRequest = {
      apiVersion: API_VERSION,
      roundId: `bot-${randomBytes(8).toString('hex')}`,
      nickname: `Bot ${String(i + 1).padStart(2, '0')}${cheater ? ' x' : ''}`,
      seed,
      settings,
      dailyChallenge: config.dailyChallenge,
      moves: sent,
      clientSolved: state.summary().solved,
      clientTimeMs: Math.max(0, state.summary().timeMs - (cheater ? 1500 : 0)),
    };
    try {
      const res = await fetch(`${baseUrl}/api/score`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as ScoreResponse;
      if (data.ok) {
        if (cheater) result.cheatersAccepted++;
        else result.honestAccepted++;
      } else {
        if (cheater) result.cheatersRejected++;
        else {
          result.honestRejected++;
          result.errors.push(`${body.nickname}: ${data.error}`);
        }
      }
      if (log) console.log(`${body.nickname.padEnd(10)} ${cheater ? 'CHEATER' : 'honest '} -> ${data.ok ? `accepted ${data.solved} bugs in ${data.timeMs} ms, rank ${data.rank}` : `rejected: ${data.error}`}`);
    } catch (err) {
      result.errors.push(`${body.nickname}: ${(err as Error).message}`);
    }
  }

  await Promise.all(Array.from({ length: count }, (_, i) => bot(i)));
  return result;
}

const isMain = process.argv[1] && /bots\.ts$/.test(process.argv[1]);
if (isMain) {
  const count = Number(process.argv[2]) || 50;
  const baseUrl = (process.argv[3] || process.env.BOTS_URL || 'http://localhost:8080').replace(/\/$/, '');
  console.log(`Running ${count} bots against ${baseUrl} (every 5th one cheats)...\n`);
  const started = Date.now();
  runBots(count, baseUrl, true)
    .then((r) => {
      console.log(`\nDone in ${Date.now() - started} ms.`);
      console.log(`Honest:   ${r.honestAccepted} accepted, ${r.honestRejected} rejected`);
      console.log(`Cheaters: ${r.cheatersRejected} rejected, ${r.cheatersAccepted} accepted`);
      for (const e of r.errors) console.log(`  ! ${e}`);
      const pass = r.honestRejected === 0 && r.cheatersAccepted === 0 && r.errors.length === 0;
      console.log(pass ? '\nPASS: the server accepted every honest bot and rejected every cheater.' : '\nFAIL');
      process.exit(pass ? 0 : 1);
    })
    .catch((err) => {
      console.error(`Could not reach the server at ${baseUrl}: ${(err as Error).message}`);
      process.exit(1);
    });
}
