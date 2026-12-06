/** /play: home screen -> game -> result screen. */
import './style.css';
import { API_VERSION, NICKNAME_MAX, NICKNAME_MIN, normalizeNickname, type PublicConfig, type ScoreRequest } from '../../shared/contract';
import { AGENTS, generateRound, generateTeam, reviewRound, sanitizeGameSettings, solveSpeed, type Round, type RoundReview } from '../../shared/rules';
import { flushQueue, loadConfig, loadScreen, onQueuedResult, pendingCount, startQueueSync, submitScore, type SubmitOutcome } from './api';
import { $, escapeHtml, h, randomId, randomSeed, seconds } from './dom';
import { Game, type GameEnd } from './game';
import { introSeen, showIntro } from './intro';
import { danceMascotEl, mascotEl } from './mascot';
import { playMusic, preloadSounds, soundToggle, stopMusic, unlockAudio } from './sound';

const NICK_KEY = 'air-dispatcher.nickname';
const app = $('#app');

let config: PublicConfig;
let online = false;
let seed = randomSeed();
let game: Game | null = null;

function storedNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveNickname(nick: string): void {
  try {
    localStorage.setItem(NICK_KEY, nick);
  } catch {
    /* ignore */
  }
}

function roundSeed(): number {
  return config.dailyChallenge && config.dailySeed !== null ? config.dailySeed : seed;
}

function teamHtml(): HTMLElement {
  const wrap = h('div', 'team');
  for (const member of generateTeam(roundSeed())) {
    const info = AGENTS[member.id];
    const card = h(
      'div',
      'team-card',
      `<div class="team-mascot"></div>
       <div class="team-name">${escapeHtml(info.name)}</div>
       <div class="team-class">${escapeHtml(info.label)}</div>
       <div class="team-stats mono"><span>Walk ${info.walk}</span><span>Solve ${solveSpeed(member.id, sanitizeGameSettings(config))}</span></div>`,
    );
    card.style.setProperty('--agent', info.color);
    card.querySelector('.team-mascot')!.appendChild(mascotEl(member.id, 'idle-bob'));
    wrap.appendChild(card);
  }
  return wrap;
}

// --- Home ---------------------------------------------------------------------

function openIntro(): void {
  showIntro({ settings: sanitizeGameSettings(config) });
}

/** What the mascot says on the result screen. */
function mascotLine(solved: number): string {
  if (solved === 0) return 'Boom! Try again, you got this!';
  if (solved < 10) return 'Nice start! One more round?';
  if (solved < 25) return 'Great dispatching!';
  return 'Legendary dispatcher!';
}

async function showHome(): Promise<void> {
  game?.destroy();
  game = null;
  document.body.classList.remove('in-game');
  stopMusic();
  app.innerHTML = '';

  const home = h(
    'main',
    'home',
    `<header class="home-head">
       <h1 class="logo">Air <span>Dispatcher</span></h1>
       <p class="tagline">Dispatch the AI agents from JetBrains Air to the bugs and fix them before they explode.</p>
     </header>
     <section class="panel team-panel">
       <div class="team-head"><h2 data-team-title></h2><button type="button" class="btn ghost small" data-reroll>Draw other agents</button></div>
       <div data-team></div>
     </section>
     <form class="panel start-form" novalidate>
       <label for="nick">Your nickname</label>
       <input id="nick" name="nick" autocomplete="nickname" maxlength="${NICKNAME_MAX}" placeholder="e.g. NullPointer" enterkeyhint="go" />
       <p class="form-error" data-nick-error></p>
       <button class="btn primary big" type="submit">Start</button>
       <p class="pending" data-pending></p>
     </form>
     <section class="panel how">
       <div class="how-head"><h2>How to play</h2><button type="button" class="btn ghost small" data-howto>Show the intro</button></div>
       <ol>
         <li>Tap an agent at the bottom, then a bug. Or drag the agent onto the bug.</li>
         <li>Bugs keep coming, faster and faster. Each one has a fuse: if it is not solved in time, it <b>explodes</b> and the game is over.</li>
         <li>Every agent is different: Junie runs fast but solves slowly, Claude walks slowly but solves fast.</li>
         <li>When an agent is selected, every bug shows how long it would take them. 💥 means they would be too late.</li>
         <li>Your score is the number of bugs solved. On a tie, the faster player wins.</li>
         <li class="warn">Watch out for malicious tasks: do not assign them, or you will block the agent.</li>
       </ol>
     </section>
     <section class="panel top5">
       <h2>Today's top 5</h2>
       <div data-top5><p class="muted">Loading…</p></div>
     </section>
     <footer class="home-foot muted" data-event></footer>`,
  );
  app.appendChild(home);

  const nick = $<HTMLInputElement>('#nick', home);
  nick.value = storedNickname();

  const renderTeam = () => {
    $('[data-team]', home).replaceChildren(teamHtml());
    $('[data-team-title]', home).textContent = config.dailyChallenge ? 'Daily challenge: same team for everyone' : 'Your team, drawn at random';
    $('[data-reroll]', home).hidden = config.dailyChallenge;
    $('[data-event]', home).textContent = online ? config.eventName : `${config.eventName} · offline mode: the game works, results are sent later`;
    const pending = pendingCount();
    $('[data-pending]', home).textContent = pending
      ? `${pending} result${pending > 1 ? 's' : ''} waiting to be sent to the booth.`
      : '';
  };

  ({ config, online } = await loadConfig());
  renderTeam();
  $('[data-howto]', home).addEventListener('click', openIntro);

  $('[data-reroll]', home).addEventListener('click', () => {
    seed = randomSeed();
    renderTeam();
  });

  $<HTMLFormElement>('.start-form', home).addEventListener('submit', (e) => {
    e.preventDefault();
    const value = normalizeNickname(nick.value);
    const len = [...value].length;
    const err = $('[data-nick-error]', home);
    if (len < NICKNAME_MIN || len > NICKNAME_MAX) {
      err.textContent = `Enter a nickname with ${NICKNAME_MIN} to ${NICKNAME_MAX} characters.`;
      nick.focus();
      return;
    }
    err.textContent = '';
    saveNickname(value);
    nick.blur();
    unlockAudio(); // inside the tap: phones only allow sound after one
    startGame(value);
  });

  void renderTop5(home);
}

async function renderTop5(home: HTMLElement): Promise<void> {
  const box = $('[data-top5]', home);
  try {
    const data = await loadScreen();
    if (!data.leaderboard.length) {
      box.innerHTML = `<p class="muted">No results yet today. Be the first!</p>`;
      return;
    }
    box.innerHTML = `<ol class="mini-board">${data.leaderboard
      .slice(0, 5)
      .map((e) => `<li><span class="nick">${escapeHtml(e.nickname)}</span><span class="mono">${e.solved} 🐞 · ${seconds(e.timeMs)} s</span></li>`)
      .join('')}</ol>`;
  } catch {
    box.innerHTML = `<p class="muted">The leaderboard is not available right now. The game works without it.</p>`;
  }
}

// --- Game -----------------------------------------------------------------------

function startGame(nickname: string): void {
  const settings = sanitizeGameSettings(config);
  const usedSeed = roundSeed();
  const round = generateRound(usedSeed, settings);
  const roundId = randomId();
  app.innerHTML = '';
  document.body.classList.add('in-game');
  window.scrollTo(0, 0);
  game = new Game(app, round, (end) => {
    game?.destroy();
    game = null;
    document.body.classList.remove('in-game');
    const req: ScoreRequest = {
      apiVersion: API_VERSION,
      roundId,
      nickname,
      seed: usedSeed,
      settings,
      dailyChallenge: config.dailyChallenge,
      moves: end.state.moves,
      clientSolved: end.summary.solved,
      clientTimeMs: end.summary.timeMs,
    };
    showResult(round, end, req);
  });
  game.start();
}

// --- Result -----------------------------------------------------------------------

function outcomeHtml(outcome: SubmitOutcome | null): string {
  if (!outcome) return `<p class="muted">Sending your result to the booth…</p>`;
  if (outcome.status === 'queued' && outcome.reason === 'rate-limited') {
    return `<p class="warn-box">Your result is saved and will be sent to the booth in a few seconds.</p>`;
  }
  if (outcome.status === 'queued') {
    return `<p class="warn-box">No connection to the booth. Your result is saved and will be sent as soon as the connection is back.</p>`;
  }
  if (outcome.status === 'rejected') return `<p class="error-box">${escapeHtml(outcome.error)}</p>`;
  const r = outcome.result;
  const parts = [`<p class="rank"><b>${r.rank}.</b> place of ${r.players} player${r.players === 1 ? '' : 's'} today</p>`];
  if (r.personalBest) parts.push(`<p class="pb">New personal best!</p>`);
  if (r.rank === 1) parts.push(`<p class="prize">You are first! Come to the booth for your prize: <b>${escapeHtml(config.prize)}</b></p>`);
  return parts.join('');
}

/** "How good were your picks": the consequences of the player's choices, in numbers. */
function reviewHtml(review: RoundReview): string {
  const items: string[] = [];
  if (review.choices > 0) {
    const ratio = review.bestPicks / review.choices;
    items.push(
      `<div class="review-item ${ratio >= 0.7 ? 'good' : 'meh'}"><b class="mono">${review.bestPicks}/${review.choices}</b><span>best picks</span></div>`,
      `<div class="review-item ${review.slowPickLossMs === 0 ? 'good' : 'meh'}"><b class="mono">~${seconds(review.slowPickLossMs)} s</b><span>lost to slower picks</span></div>`,
    );
  }
  const totalBad = review.trapped + review.refused;
  if (totalBad > 0) {
    items.push(
      `<div class="review-item ${review.refused > 0 ? 'good' : 'meh'}"><b class="mono">${review.refused} 🛡️</b><span>malicious tasks refused</span></div>`,
      `<div class="review-item ${review.trapped > 0 ? 'bad' : 'good'}"><b class="mono">${review.trapped}</b><span>${review.trapped ? `fell for it · agents blocked ${seconds(review.trappedLossMs, 0)} s` : 'fell for malicious tasks'}</span></div>`,
    );
  }
  let note: string;
  if (totalBad === 0) note = 'No malicious tasks showed up this round.';
  else if (review.trapped > 0) note = 'Read every task before you send an agent. In Air, reviewing what agents do is your job.';
  else if (review.choices > 0 && review.bestPicks / review.choices < 0.7) note = 'Watch the times on the bugs when an agent is selected: they show who finishes first.';
  else note = 'Great reviewing: you left every malicious task alone.';
  return `<div class="review">${items.join('')}</div><p class="review-note">${note}</p>`;
}

function showResult(round: Round, end: GameEnd, req: ScoreRequest): void {
  app.innerHTML = '';
  const { summary } = end;
  const review = reviewRound(round, end.state.moves);
  const view = h(
    'main',
    'result',
    `<section class="result-head">
       <div class="result-mascot"><div class="mascot-say">${mascotLine(summary.solved)}</div></div>
       <p class="muted">Bugs solved</p>
       <p class="big-score mono">${summary.solved}<small> 🐞</small></p>
       <p class="score-sub">${
         summary.explodedTask !== null ? `💥 "${escapeHtml(round.tasks[summary.explodedTask].name)}" exploded after ${seconds(summary.durationMs)} s` : `You lasted ${seconds(summary.durationMs)} s`
       }${summary.solved ? ` · last fix at <span class="mono">${seconds(summary.timeMs)} s</span>` : ''}</p>
       <div class="outcome" data-outcome>${outcomeHtml(null)}</div>
     </section>
     <section class="panel">
       <h2>Your team</h2>
       <div class="result-team">${round.team
         .map((m, i) => `<div class="result-agent" data-i="${i}" style="--agent:${AGENTS[m.id].color}"><div class="ra-mascot"></div><div><b>${escapeHtml(AGENTS[m.id].name)}</b><span>${escapeHtml(AGENTS[m.id].label)}</span><span class="mono">${summary.solvedBy[i]} solved</span></div></div>`)
         .join('')}</div>
     </section>
     <section class="panel">
       <h2>How good were your picks?</h2>
       ${reviewHtml(review)}
     </section>
     <section class="panel tip">
       <p><b>Tip:</b> send fast walkers to far, easy bugs and deep thinkers to near, hard bugs. Watch the fuses: the bug closest to exploding comes first.</p>
     </section>
     <section class="panel cta">
       <h2>This is how JetBrains Air works</h2>
       <p>In Air, several AI agents (Codex, Claude Agent, Junie, GitHub Copilot…) work in parallel. You decide who works on which task and <b>review their work</b>, just like you refused the malicious tasks in this game.</p>
       <p>You can try Junie Lite for free, and students get JetBrains IDEs for free.</p>
     </section>
     <button class="btn primary big" type="button" data-again>Play again</button>`,
  );
  app.appendChild(view);
  view.querySelector('.result-mascot')!.prepend(danceMascotEl());
  view.prepend(soundToggle('result-sound'));
  playMusic('music-menu', 1200);
  view.querySelectorAll<HTMLElement>('.result-agent').forEach((el) => {
    const m = round.team[Number(el.dataset.i)];
    el.querySelector('.ra-mascot')!.appendChild(mascotEl(m.id, 'idle-bob'));
  });
  $('[data-again]', view).addEventListener('click', () => {
    if (!config.dailyChallenge) seed = randomSeed();
    void showHome();
  });

  const outcomeEl = $('[data-outcome]', view);
  const unsubscribe = onQueuedResult((roundId, outcome) => {
    if (roundId === req.roundId && outcomeEl.isConnected) outcomeEl.innerHTML = outcomeHtml(outcome);
  });
  void submitScore(req).then((outcome) => {
    if (outcomeEl.isConnected) outcomeEl.innerHTML = outcomeHtml(outcome);
    if (outcome.status !== 'queued') unsubscribe();
  });
}

// --- Boot -------------------------------------------------------------------------

startQueueSync();
void flushQueue();
// A new visitor (fresh QR scan) first sees the how-to-play intro; it can be skipped.
void showHome().then(() => {
  if (!introSeen()) openIntro();
});
preloadSounds();
