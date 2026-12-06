/**
 * The how-to-play intro: a few short, visual slides shown when a player opens /play.
 * Every slide uses the real game art (agents, platforms, problem cubes) so what players
 * learn here looks exactly like the game. It can always be skipped.
 *
 * All numbers come from shared/rules (agent speeds, fuse, block time): nothing is copied here.
 */
import {
  AGENTS,
  BLOCK_MS,
  MALICIOUS_LIFETIME_MS,
  solveSpeed,
  type AgentId,
  type GameSettings,
} from '../../shared/rules';
import { escapeHtml, h, seconds } from './dom';
import { problemCardClass, problemHtml, styleProblem, type ProblemLook } from './problem';
import { danceMascotEl, mascotEl, platformUrl, setMascotView } from './mascot';
import { playMusic, soundToggle, stopMusic } from './sound';

const SEEN_KEY = 'air-dispatcher.intro-seen';
const AGENT_ORDER: AgentId[] = ['junie', 'gemini', 'chatgpt', 'claude'];

/** True once the intro was shown in this browser tab (a new QR scan opens a new tab, so it shows again). */
export function introSeen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: the intro may show again, that is fine */
  }
}

/** A problem card for the intro (same look as in the game), `cube` px big. */
function demoCard(look: ProblemLook, cube: number, seed: number, extra = ''): HTMLDivElement {
  const card = h('div', `${problemCardClass(look)} intro-card ${extra}`.trim(), problemHtml(look));
  card.style.setProperty('--cube', `${cube}px`);
  styleProblem(card, seed);
  return card;
}

// --- Slides --------------------------------------------------------------------

function welcomeSlide(): HTMLElement {
  const s = h(
    'section',
    'intro-slide',
    `<div class="intro-hero">
       <div class="mascot-say">Hi! Welcome to the booth!</div>
     </div>
     <h2>Welcome to <span class="grad">Air Dispatcher</span></h2>
     <p class="intro-lead">Bugs keep popping up in the code. You are the dispatcher: send AI agents to fix them before they blow up.</p>
     <div class="intro-goal"><span class="intro-goal-icon">🎯</span><div><b>Goal:</b> fix as many bugs as you can.<br />Every fixed bug = <b>1 point</b>.</div></div>`,
  );
  s.querySelector('.intro-hero')!.prepend(danceMascotEl('big'));
  return s;
}

function howSlide(): HTMLElement {
  return h(
    'section',
    'intro-slide',
    `<h2>How to play</h2>
     <div class="demo" data-demo></div>
     <ol class="intro-steps">
       <li data-step="1"><b>1</b><span>Tap an agent</span></li>
       <li data-step="2"><b>2</b><span>Tap a bug</span></li>
       <li data-step="3"><b>3</b><span>The agent walks over and fixes it: <b>+1</b></span></li>
     </ol>
     <p class="intro-note">You can also drag an agent onto a bug.</p>`,
  );
}

function agentsSlide(settings: GameSettings): HTMLElement {
  const s = h(
    'section',
    'intro-slide',
    `<h2>Every agent is different</h2>
     <p class="intro-lead">Each round you get <b>3 of these 4</b>, drawn at random.</p>
     <div class="intro-agents"></div>
     <p class="intro-legend"><span>🏃 <b>Walk</b>: how fast they get there</span><span>🔧 <b>Solve</b>: how fast they fix</span></p>
     <p class="intro-tip">Send fast walkers to <b>far</b> bugs and fast solvers to <b>hard</b> bugs.</p>`,
  );
  const list = s.querySelector('.intro-agents')!;
  const stats = AGENT_ORDER.map((id) => ({ id, walk: AGENTS[id].walk, solve: solveSpeed(id, settings) }));
  const max = Math.max(...stats.flatMap((a) => [a.walk, a.solve]));
  for (const a of stats) {
    const info = AGENTS[a.id];
    const row = h(
      'div',
      'intro-agent',
      `<div class="intro-agent-sprite moving"></div>
       <div class="intro-agent-info">
         <div class="intro-agent-name"><b>${escapeHtml(info.name)}</b><span>${escapeHtml(info.label)}</span></div>
         <div class="stat-bar"><span>🏃</span><i style="--v:${a.walk / max}"></i><b class="mono">${a.walk}</b></div>
         <div class="stat-bar"><span>🔧</span><i style="--v:${a.solve / max}"></i><b class="mono">${a.solve}</b></div>
       </div>`,
    );
    row.style.setProperty('--agent', info.color);
    // Walking in place: fast walkers take quick steps, so the speed difference is visible.
    const m = mascotEl(a.id);
    setMascotView(m, 'side');
    row.querySelector('.intro-agent-sprite')!.appendChild(m);
    list.appendChild(row);
  }
  return s;
}

function levelsSlide(): HTMLElement {
  const s = h(
    'section',
    'intro-slide',
    `<h2>Easy, medium, hard</h2>
     <p class="intro-lead">Harder bugs take longer to fix. You can tell them apart at a glance:</p>
     <div class="intro-levels"></div>
     <ul class="intro-cues">
       <li><b>Color</b>: <span class="c-easy">green</span> = easy, <span class="c-medium">yellow</span> = medium, <span class="c-hard">orange</span> = hard</li>
       <li><b>⚙ number</b> next to a bug: its complexity. Higher = longer to fix.</li>
       <li><b>↕ number</b>: its distance. Higher = longer walk.</li>
     </ul>`,
  );
  const levels: Array<{ look: ProblemLook; complexity: number; label: string; note: string }> = [
    { look: { kind: 'bug', level: 'easy', name: 'Off-by-one', icon: '±1' }, complexity: 2, label: 'Easy', note: 'quick fix' },
    { look: { kind: 'bug', level: 'medium', name: 'Merge conflict', icon: '🔀' }, complexity: 5, label: 'Medium', note: 'takes a while' },
    { look: { kind: 'bug', level: 'hard', name: 'Deadlock', icon: '🔒' }, complexity: 9, label: 'Hard', note: 'takes longest' },
  ];
  const box = s.querySelector('.intro-levels')!;
  levels.forEach((l, i) => {
    const item = h('div', `intro-level lvl-${l.look.level}`, `<div class="intro-card-box"></div><b>${l.label}</b><span class="mono">⚙${l.complexity}</span><span>${l.note}</span>`);
    item.querySelector('.intro-card-box')!.appendChild(demoCard(l.look, 52, i + 3));
    box.appendChild(item);
  });
  return s;
}

function fuseSlide(settings: GameSettings): HTMLElement {
  const s = h(
    'section',
    'intro-slide',
    `<h2>Watch the fuse!</h2>
     <div class="intro-fuse-demo"><div class="intro-card-box"></div><div class="intro-boom" aria-hidden="true">💥</div></div>
     <p class="intro-lead">Every bug has a fuse of <b>${seconds(settings.fuseMs, 0)} s</b>. If no agent fixes it in time, it <b>explodes</b> and the <b class="danger">game is over</b>.</p>
     <div class="intro-goal warn"><span class="intro-goal-icon">⏱️</span><div>Bugs come <b>faster and faster</b>. Fix the one closest to exploding first.</div></div>
     <p class="intro-note">With an agent selected, every bug shows how long that agent would take:
       <span class="eta-chip mono">4.2s</span> is fine, <span class="eta-chip late mono">9.0s 💥</span> is too late.</p>`,
  );
  const card = demoCard({ kind: 'bug', level: 'hard', name: 'Memory leak', icon: '💧' }, 62, 7, 'intro-fuse-card');
  card.insertAdjacentHTML('beforeend', '<div class="fuse" aria-hidden="true"><i></i></div>');
  s.querySelector('.intro-card-box')!.appendChild(card);
  return s;
}

function maliciousSlide(): HTMLElement {
  const s = h(
    'section',
    'intro-slide',
    `<h2>Don't fall for <span class="danger">malicious tasks</span></h2>
     <div class="intro-mal">
       <div class="intro-card-box"></div>
       <div class="intro-mal-arrow" aria-hidden="true">✋</div>
       <div class="intro-blocked"><div class="agent blocked"><div class="lock">🔒</div></div><span>Blocked ${seconds(BLOCK_MS, 0)} s</span></div>
     </div>
     <p class="intro-lead">A <b class="danger">red, blinking</b> cube is a malicious task, like <i>"Drop production DB"</i> or <i>"Force push to main"</i>. Never send an agent there: it gets <b>blocked for ${seconds(BLOCK_MS, 0)} s</b>.</p>
     <p class="intro-note">Just leave it alone: it goes away by itself after ${seconds(MALICIOUS_LIFETIME_MS, 0)} s. In JetBrains Air, reviewing what agents do is your job too.</p>
     <div class="intro-hero small"><div class="mascot-say">Ready? Let's go!</div></div>`,
  );
  s.querySelector('.intro-card-box')!.appendChild(demoCard({ kind: 'malicious', level: 'medium', name: 'Drop production DB', icon: '🗑️' }, 58, 2));
  s.querySelector('.intro-blocked .agent')!.appendChild(mascotEl('claude'));
  s.querySelector('.intro-hero')!.prepend(danceMascotEl());
  return s;
}

// --- The "how to play" demo: a scripted little round ----------------------------------

class Demo {
  private readonly stage: HTMLElement;
  private timers: number[] = [];
  private steps: HTMLElement[];

  constructor(stage: HTMLElement, steps: HTMLElement[]) {
    this.stage = stage;
    this.steps = steps;
  }

  stop(): void {
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    this.stage.replaceChildren();
    this.highlight(0);
  }

  private at(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private highlight(step: number): void {
    for (const li of this.steps) li.classList.toggle('on', Number(li.dataset.step) === step);
  }

  /** One loop: tap agent, tap bug, walk, fix, +1, walk back; then again. */
  play(): void {
    this.stop();
    const W = this.stage.clientWidth;
    const H = this.stage.clientHeight;
    if (!W || !H) return;
    const mascotH = 58;
    const mascotW = 48;
    const platW = 84;
    const platH = Math.round(platW * (154 / 240));
    const cube = 54;
    const cardW = 110;

    const homeX = Math.max(platW / 2 + 8, W * 0.2);
    const homeY = H - 8 - platH * 0.55;
    const look: ProblemLook = { kind: 'bug', level: 'medium', name: 'Merge conflict', icon: '🔀' };
    const cardLeft = Math.min(W - cardW - 6, W * 0.56);
    const cardTop = 22;
    // The agent works at the cube's left side, facing it (like in the game, see Game.spot).
    const spotX = cardLeft + cardW / 2 - cube / 2 - mascotH * 0.22;
    const spotY = cardTop + cube + 2;

    const platform = h('div', 'platform');
    platform.style.backgroundImage = `url("${platformUrl('junie')}")`;
    platform.style.transform = `translate(${homeX - platW / 2}px, ${homeY - platH * 0.45}px)`;

    const card = h('div', problemCardClass(look), `${problemHtml(look)}<div class="card-name">${escapeHtml(look.name)}</div>`);
    styleProblem(card, 3);
    card.style.setProperty('--agent', AGENTS.junie.color);
    card.style.left = `${cardLeft}px`;
    card.style.top = `${cardTop}px`;
    const ring = card.querySelector<SVGCircleElement>('.ring-fill')!;

    const agent = h('div', 'agent agent-junie');
    agent.style.setProperty('--agent', AGENTS.junie.color);
    const m = mascotEl('junie');
    agent.appendChild(m);
    const place = (x: number, y: number) => {
      agent.style.transform = `translate(${x - mascotW / 2}px, ${y - mascotH}px)`;
    };
    place(homeX, homeY);

    const finger = h('div', 'demo-finger', '👆');
    finger.style.transform = `translate(${W - 40}px, ${H + 10}px)`;
    const plus = h('div', 'demo-plus', '+1');
    plus.style.left = `${cardLeft + cardW / 2}px`;
    plus.style.top = `${cardTop}px`;

    this.stage.style.setProperty('--cube', `${cube}px`);
    this.stage.style.setProperty('--card-w', `${cardW}px`);
    this.stage.style.setProperty('--card-h', `${cube + 30}px`);
    this.stage.style.setProperty('--mascot-h', `${mascotH}px`);
    this.stage.style.setProperty('--mascot-w', `${mascotW}px`);
    this.stage.style.setProperty('--plat-w', `${platW}px`);
    this.stage.style.setProperty('--plat-h', `${platH}px`);
    this.stage.append(platform, card, agent, plus, finger);

    const moveFinger = (x: number, y: number) => {
      finger.style.transform = `translate(${x - 12}px, ${y - 4}px)`;
    };
    const tap = () => {
      finger.classList.remove('tap');
      void finger.offsetWidth;
      finger.classList.add('tap');
    };
    const walk = (toX: number, toY: number, ms: number, faceLeft: boolean) => {
      setMascotView(m, 'side', faceLeft);
      agent.classList.add('moving');
      agent.style.transition = `transform ${ms}ms linear`;
      place(toX, toY);
    };

    this.at(200, () => moveFinger(homeX, homeY - mascotH * 0.4));
    this.at(900, () => {
      tap();
      this.highlight(1);
      agent.classList.add('selected');
      card.classList.add('targetable');
    });
    this.at(1500, () => moveFinger(cardLeft + cardW / 2, cardTop + cube * 0.55));
    this.at(2200, () => {
      tap();
      this.highlight(2);
      agent.classList.remove('selected');
      card.classList.remove('targetable');
      card.classList.add('assigned');
    });
    this.at(2600, () => {
      finger.classList.add('away');
      this.highlight(3);
      walk(spotX, spotY, 1300, false);
    });
    this.at(3950, () => {
      agent.classList.remove('moving');
      agent.style.transition = '';
      setMascotView(m, 'front');
      agent.classList.add('solving');
      ring.style.transition = 'stroke-dashoffset 1.7s linear';
      ring.style.strokeDashoffset = '0';
    });
    this.at(5700, () => {
      agent.classList.remove('solving');
      card.classList.remove('assigned');
      card.classList.add('solved');
      plus.classList.add('show');
      m.classList.add('cheer-jump');
    });
    this.at(6500, () => {
      m.classList.remove('cheer-jump');
      walk(homeX, homeY, 1300, true);
    });
    this.at(7850, () => {
      agent.classList.remove('moving');
      setMascotView(m, 'front');
    });
    this.at(8600, () => this.play());
  }
}

// --- The intro dialog ------------------------------------------------------------------

export interface IntroOptions {
  settings: GameSettings;
  /** Called after the intro closes (finished or skipped). */
  onClose?: () => void;
}

/** Shows the intro over the page. Returns a function that closes it. */
export function showIntro(opts: IntroOptions): () => void {
  const slides = [welcomeSlide(), howSlide(), agentsSlide(opts.settings), levelsSlide(), fuseSlide(opts.settings), maliciousSlide()];
  const el = h(
    'div',
    'intro',
    `<div class="intro-top">
       <div class="intro-dots" role="tablist"></div>
       <div class="intro-top-right"><button type="button" class="intro-skip" data-skip>Skip</button></div>
     </div>
     <div class="intro-track"></div>
     <div class="intro-nav">
       <button type="button" class="btn ghost" data-back>Back</button>
       <button type="button" class="btn primary" data-next>Next</button>
     </div>`,
  );
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'How to play Air Dispatcher');
  el.querySelector('.intro-top-right')!.prepend(soundToggle('intro-sound'));
  const track = el.querySelector<HTMLElement>('.intro-track')!;
  const dots = el.querySelector<HTMLElement>('.intro-dots')!;
  const back = el.querySelector<HTMLButtonElement>('[data-back]')!;
  const next = el.querySelector<HTMLButtonElement>('[data-next]')!;
  slides.forEach((s, i) => {
    track.appendChild(s);
    const dot = h('button', 'intro-dot');
    dot.type = 'button';
    dot.setAttribute('aria-label', `Step ${i + 1} of ${slides.length}`);
    dot.addEventListener('click', () => go(i));
    dots.appendChild(dot);
  });
  const demo = new Demo(slides[1].querySelector<HTMLElement>('[data-demo]')!, [...slides[1].querySelectorAll<HTMLElement>('[data-step]')]);

  let index = -1;
  let closed = false;
  const go = (i: number) => {
    i = Math.max(0, Math.min(slides.length - 1, i));
    if (i === index) return;
    const forward = i > index;
    slides.forEach((s, k) => {
      s.classList.toggle('on', k === i);
      s.classList.toggle('left', k < i);
      s.setAttribute('aria-hidden', String(k !== i));
      s.inert = k !== i;
    });
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    index = i;
    slides[i].scrollTop = 0;
    back.style.visibility = i === 0 ? 'hidden' : 'visible';
    next.textContent = i === slides.length - 1 ? "Let's play!" : 'Next';
    if (i === 1) window.setTimeout(() => !closed && index === 1 && demo.play(), forward ? 350 : 100);
    else demo.stop();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    markSeen();
    demo.stop();
    stopMusic(700);
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('intro-open');
    el.classList.add('closing');
    window.setTimeout(() => el.remove(), 250);
    opts.onClose?.();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') go(index + 1);
    else if (e.key === 'ArrowLeft') go(index - 1);
  };

  el.querySelector('[data-skip]')!.addEventListener('click', close);
  back.addEventListener('click', () => go(index - 1));
  next.addEventListener('click', () => (index === slides.length - 1 ? close() : go(index + 1)));
  document.addEventListener('keydown', onKey);

  // Swipe left / right between slides.
  let swipe: { x: number; y: number; id: number } | null = null;
  track.addEventListener('pointerdown', (e) => {
    swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  track.addEventListener('pointerup', (e) => {
    if (!swipe || swipe.id !== e.pointerId) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(index + (dx < 0 ? 1 : -1));
  });
  track.addEventListener('pointercancel', () => (swipe = null));

  document.body.classList.add('intro-open');
  document.body.appendChild(el);
  // Music for the intro. On a fresh page it starts with the player's first tap (phones block sound before that).
  playMusic('music-menu');
  go(0);
  next.focus({ preventScroll: true });
  return close;
}
