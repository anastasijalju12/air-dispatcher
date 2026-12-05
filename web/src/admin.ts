/** /admin: booth staff page. PIN is kept in sessionStorage (until the tab is closed). */
import './style.css';
import type { AdminCommand, AdminState } from '../../shared/contract';
import { AGENT_IDS, AGENTS, SETTINGS_LIMITS, solveSpeed } from '../../shared/rules';
import { adminCommand } from './api';
import { $, escapeHtml, seconds } from './dom';

const PIN_KEY = 'air-dispatcher.admin-pin';
const app = $('#app');
let pin = sessionStorage.getItem(PIN_KEY) ?? '';
let state: AdminState | null = null;
let newDayArmed = 0;
let pollTimer = 0;

function showLogin(message = ''): void {
  window.clearTimeout(pollTimer);
  app.innerHTML = `
    <main class="admin admin-login">
      <h1 class="logo">Air <span>Dispatcher</span> admin</h1>
      <form class="panel" data-login>
        <label for="pin">PIN</label>
        <input id="pin" type="password" inputmode="numeric" autocomplete="current-password" required />
        <p class="form-error">${escapeHtml(message)}</p>
        <button class="btn primary" type="submit">Enter</button>
      </form>
    </main>`;
  const input = $<HTMLInputElement>('#pin');
  input.focus();
  $('[data-login]').addEventListener('submit', async (e) => {
    e.preventDefault();
    pin = input.value.trim();
    await run({ cmd: 'state' });
  });
}

async function run(cmd: AdminCommand): Promise<boolean> {
  const res = await adminCommand(pin, cmd);
  if (!res.ok) {
    if (res.code === 'unauthorized' || (res.code === 'rate-limited' && !document.querySelector('.admin-main'))) {
      sessionStorage.removeItem(PIN_KEY);
      showLogin(res.error);
    } else {
      flash(res.error, true);
    }
    return false;
  }
  sessionStorage.setItem(PIN_KEY, pin);
  const first = state === null || !document.querySelector('.admin-main');
  state = res;
  if (first) renderAll();
  else renderData();
  return true;
}

function flash(message: string, error = false): void {
  const el = document.querySelector<HTMLElement>('[data-flash]');
  if (!el) return;
  el.textContent = message;
  el.className = `flash show ${error ? 'error' : ''}`;
  window.setTimeout(() => el.classList.remove('show'), 2500);
}

function renderAll(): void {
  if (!state) return;
  const s = state.settings;
  const L = SETTINGS_LIMITS;
  app.innerHTML = `
    <main class="admin admin-main">
      <header class="admin-head">
        <h1 class="logo">Air <span>Dispatcher</span> admin</h1>
        <a class="btn ghost" href="/screen" target="_blank" rel="noopener">Open big screen</a>
      </header>
      <div class="flash" data-flash></div>
      <section class="stats" data-stats></section>
      <div class="admin-grid">
        <form class="panel settings" data-settings>
          <h2>Settings</h2>
          <p class="muted">Changes apply to new rounds.</p>
          <label>Event name<input name="eventName" maxlength="60" value="${escapeHtml(s.eventName)}" /></label>
          <label>Prize<input name="prize" maxlength="80" value="${escapeHtml(s.prize)}" /></label>
          <label>Fuse: seconds until an unsolved bug explodes (${L.fuseMs.min / 1000}-${L.fuseMs.max / 1000})<input name="fuse" type="number" step="1" min="${L.fuseMs.min / 1000}" max="${L.fuseMs.max / 1000}" value="${s.fuseMs / 1000}" /></label>
          <label>Seconds between bugs at the start (${L.startIntervalMs.min / 1000}-${L.startIntervalMs.max / 1000})<input name="startInterval" type="number" step="0.5" min="${L.startIntervalMs.min / 1000}" max="${L.startIntervalMs.max / 1000}" value="${s.startIntervalMs / 1000}" /></label>
          <label>Shortest gap between bugs, in seconds (${L.minIntervalMs.min / 1000}-${L.minIntervalMs.max / 1000})<input name="minInterval" type="number" step="0.1" min="${L.minIntervalMs.min / 1000}" max="${L.minIntervalMs.max / 1000}" value="${s.minIntervalMs / 1000}" /></label>
          <label>Speed-up: each bug comes this % sooner (${L.rampPercent.min}-${L.rampPercent.max})<input name="rampPercent" type="number" min="${L.rampPercent.min}" max="${L.rampPercent.max}" value="${s.rampPercent}" /></label>
          <label>Solve speed difference between agents, % (${L.solveSpreadPercent.min}-${L.solveSpreadPercent.max}; 100 = normal, higher = deep thinkers solve even faster and sprinters even slower, 0 = all solve equally fast)<input name="solveSpreadPercent" type="number" step="10" min="${L.solveSpreadPercent.min}" max="${L.solveSpreadPercent.max}" value="${s.solveSpreadPercent}" /></label>
          <p class="muted small" data-solve-preview></p>
          <label>Chance of a malicious task between bugs, % (${L.maliciousPercent.min}-${L.maliciousPercent.max})<input name="maliciousPercent" type="number" min="${L.maliciousPercent.min}" max="${L.maliciousPercent.max}" value="${s.maliciousPercent}" /></label>
          <label class="check"><input name="dailyChallenge" type="checkbox" ${s.dailyChallenge ? 'checked' : ''} /> Daily challenge (everyone gets the same team and tasks)</label>
          <button class="btn primary" type="submit">Save settings</button>
        </form>
        <section class="panel">
          <h2>Results today</h2>
          <div class="scores" data-scores></div>
        </section>
      </div>
      <section class="panel danger-zone">
        <h2>New day</h2>
        <p class="muted">Archives today's event log (nothing is deleted) and empties the leaderboard. Settings are kept.</p>
        <button class="btn danger" type="button" data-newday>New day</button>
      </section>
      <p class="muted small">Phones: <span class="mono" data-playurl></span></p>
    </main>`;

  // Live preview of what the spread does to each agent's solving speed.
  const spreadInput = $<HTMLInputElement>('[name="solveSpreadPercent"]');
  const preview = () => {
    const spread = Math.min(L.solveSpreadPercent.max, Math.max(L.solveSpreadPercent.min, Number(spreadInput.value) || 0));
    $('[data-solve-preview]').textContent =
      'Solve speeds: ' + AGENT_IDS.map((id) => `${AGENTS[id].name} ${solveSpeed(id, { solveSpreadPercent: spread })}`).join(', ') + ' (walk speeds stay the same)';
  };
  spreadInput.addEventListener('input', preview);
  preview();

  $('[data-settings]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target as HTMLFormElement);
    const ok = await run({
      cmd: 'settings',
      settings: {
        eventName: String(f.get('eventName') ?? ''),
        prize: String(f.get('prize') ?? ''),
        fuseMs: Math.round(Number(f.get('fuse')) * 1000),
        startIntervalMs: Math.round(Number(f.get('startInterval')) * 1000),
        minIntervalMs: Math.round(Number(f.get('minInterval')) * 1000),
        rampPercent: Number(f.get('rampPercent')),
        maliciousPercent: Number(f.get('maliciousPercent')),
        solveSpreadPercent: Number(f.get('solveSpreadPercent')),
        dailyChallenge: f.get('dailyChallenge') === 'on',
      },
    });
    if (ok) {
      renderAll();
      flash('Settings saved. They apply to new rounds.');
    }
  });

  const newDayBtn = $<HTMLButtonElement>('[data-newday]');
  newDayBtn.addEventListener('click', async () => {
    if (Date.now() - newDayArmed > 4000) {
      newDayArmed = Date.now();
      newDayBtn.textContent = 'Click again to confirm';
      newDayBtn.classList.add('armed');
      window.setTimeout(() => {
        newDayBtn.textContent = 'New day';
        newDayBtn.classList.remove('armed');
      }, 4000);
      return;
    }
    newDayArmed = 0;
    if (await run({ cmd: 'newDay' })) {
      renderAll();
      flash('New day started. The old log was archived.');
    }
  });

  $('[data-scores]').addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-remove]');
    if (!btn) return;
    btn.disabled = true;
    if (await run({ cmd: 'remove', roundId: btn.dataset.remove! })) flash('Result removed.');
  });

  renderData();
}

function renderData(): void {
  if (!state) return;
  const st = state.stats;
  $('[data-stats]').innerHTML = `
    <div class="stat"><b class="mono">${st.rounds}</b><span>rounds</span></div>
    <div class="stat"><b class="mono">${st.players}</b><span>players</span></div>
    <div class="stat"><b class="mono">${st.rounds ? st.avgSolved : '-'}</b><span>average bugs solved</span></div>
    <div class="stat"><b class="mono">${st.bestSolved !== null ? st.bestSolved : '-'}</b><span>best bugs solved</span></div>`;
  $('[data-playurl]').textContent = state.playUrl;
  $('[data-scores]').innerHTML = state.scores.length
    ? `<table><thead><tr><th>Nickname</th><th>Bugs</th><th>Last fix</th><th>When</th><th></th></tr></thead><tbody>${state.scores
        .map(
          (e) =>
            `<tr><td class="nick">${escapeHtml(e.nickname)}</td><td class="mono">${e.solved}</td><td class="mono">${seconds(e.timeMs)} s</td><td class="muted">${new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td><button class="btn small ghost" type="button" data-remove="${escapeHtml(e.roundId)}">Remove</button></td></tr>`,
        )
        .join('')}</tbody></table>`
    : `<p class="muted">No results yet.</p>`;
}

function poll(): void {
  window.clearTimeout(pollTimer);
  pollTimer = window.setTimeout(async () => {
    if (state && document.querySelector('.admin-main') && !document.querySelector('.admin-main :focus')) await run({ cmd: 'state' });
    poll();
  }, 5000);
}

if (pin) void run({ cmd: 'state' }).then(poll);
else {
  showLogin();
  poll();
}
