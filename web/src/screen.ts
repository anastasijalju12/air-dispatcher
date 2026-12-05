/** /screen: big screen for the booth laptop. Refreshes every 2 seconds. */
import './style.css';
import type { ScoreEntry, ScreenData } from '../../shared/contract';
import { AGENT_IDS, AGENTS } from '../../shared/rules';
import { loadScreen } from './api';
import { $, escapeHtml, seconds } from './dom';
import { mascotEl } from './mascot';

const REFRESH_MS = 2000;
const app = $('#app');

app.innerHTML = `
  <div class="offline-bar" data-offline hidden>No connection to the server. Retrying…</div>
  <header class="screen-head">
    <h1 class="logo">Air <span>Dispatcher</span></h1>
    <div class="event" data-event></div>
    <div class="counters">
      <div><b class="mono" data-rounds>0</b><span>rounds played</span></div>
      <div><b class="mono" data-players>0</b><span>players</span></div>
      <div><b class="mono" data-total>0:00</b><span>total play time</span></div>
    </div>
  </header>
  <main class="screen-cols">
    <section class="col col-qr">
      <div class="qr-frame"><img data-qr alt="QR code to play" /></div>
      <h2>Scan and play on your phone</h2>
      <p class="prize-line" data-prize></p>
      <p class="url mono" data-url></p>
    </section>
    <section class="col col-board">
      <h2>Top dispatchers today</h2>
      <ol class="board" data-board></ol>
    </section>
    <section class="col col-recent">
      <h2>Just arrived</h2>
      <ul class="recent" data-recent></ul>
      <div class="parade" aria-hidden="true"></div>
      <p class="air-line">In <b>JetBrains Air</b>, several AI agents work in parallel. You decide who does which task, and you review their work.</p>
    </section>
  </main>`;

// Mascot parade: every agent walks across at its own pace.
const parade = $('.parade');
AGENT_IDS.forEach((id, i) => {
  const m = mascotEl(id);
  m.dataset.view = 'side';
  m.classList.add('parade-bot');
  m.style.animationDelay = `${-i * 3.2}s`;
  parade.appendChild(m);
});

/** Scores saved before an agent was renamed keep the old id: show it plainly instead of failing. */
function agentInfo(id: string): { name: string; color: string } {
  return (AGENTS as Record<string, { name: string; color: string } | undefined>)[id] ?? { name: id, color: '#8a93a6' };
}

function teamDots(entry: ScoreEntry): string {
  return entry.team
    .map((m) => {
      const info = agentInfo(m.id);
      return `<span class="dot" style="--agent:${info.color}" title="${escapeHtml(info.name)}">${escapeHtml(info.name)}</span>`;
    })
    .join('');
}

let qrLoaded = false;
let lastBoard = '';
let lastRecent = '';

function render(data: ScreenData): void {
  $('[data-event]').textContent = data.eventName;
  $('[data-rounds]').textContent = String(data.stats.rounds);
  $('[data-players]').textContent = String(data.stats.players);
  const totalS = Math.round(data.stats.totalTimeMs / 1000);
  $('[data-total]').textContent = `${Math.floor(totalS / 60)}:${String(totalS % 60).padStart(2, '0')}`;
  $('[data-prize]').innerHTML = data.prize ? `Prize for the fastest: <b>${escapeHtml(data.prize)}</b>` : '';
  $('[data-url]').textContent = data.playUrl;
  if (!qrLoaded) {
    $<HTMLImageElement>('[data-qr]').src = `/api/qr.svg?v=${encodeURIComponent(data.playUrl)}`;
    qrLoaded = true;
  }

  const board = data.leaderboard.length
    ? data.leaderboard
        .map(
          (e, i) =>
            `<li class="${i === 0 ? 'first' : ''}"><span class="pos mono">${i + 1}</span><span class="nick">${escapeHtml(e.nickname)}</span><span class="time mono">${e.solved} 🐞<small> ${seconds(e.timeMs)} s</small></span></li>`,
        )
        .join('')
    : `<li class="empty">No results yet. Scan the code and be the first!</li>`;
  if (board !== lastBoard) {
    $('[data-board]').innerHTML = board;
    lastBoard = board;
  }

  const recent = data.recent.length
    ? data.recent
        .map(
          (e) =>
            `<li><div class="recent-top"><span class="nick">${escapeHtml(e.nickname)}</span><span class="time mono">${e.solved} 🐞<small> ${seconds(e.durationMs)} s</small></span></div><div class="recent-team">${teamDots(e)}${
              e.maliciousTrapped ? `<span class="trap">fell for ${e.maliciousTrapped} malicious</span>` : ''
            }</div></li>`,
        )
        .join('')
    : `<li class="empty">Waiting for the first round…</li>`;
  if (recent !== lastRecent) {
    $('[data-recent]').innerHTML = recent;
    lastRecent = recent;
  }
}

async function refresh(): Promise<void> {
  try {
    render(await loadScreen());
    $('[data-offline]').hidden = true;
  } catch {
    $('[data-offline]').hidden = false;
  } finally {
    window.setTimeout(refresh, REFRESH_MS);
  }
}

void refresh();
