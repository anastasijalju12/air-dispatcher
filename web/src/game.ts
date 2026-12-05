/**
 * The game screen. All rules come from shared/rules (RoundState); this file only
 * draws the state and turns taps / drags into moves.
 */
import {
  AGENTS,
  bugIntervalMs,
  complexityLevel,
  estimateMs,
  solveSpeed,
  GRID_COLS,
  GRID_ROWS,
  pickQuality,
  RoundState,
  type AgentId,
  type Assignment,
  type ComplexityLevel,
  type Round,
  type RoundSummary,
  type Task,
} from '../../shared/rules';
import { escapeHtml, h, prefersReducedMotion, seconds, vibrate } from './dom';
import { problemIcon } from './icons';
import { mascotEl, platformUrl, setMascotView } from './mascot';
import { line, PERSONALITIES } from './personality';
import { isMuted, playMusic, playSound, setMuted, stopMusic } from './sound';

export interface GameEnd {
  summary: RoundSummary;
  state: RoundState;
}

interface Point {
  x: number;
  y: number;
}

interface CardView {
  el: HTMLDivElement;
  /** Repair progress bar under the machine (scaleX 0 = not started, 1 = done). */
  progress: HTMLElement;
  eta: HTMLElement;
  /** Fuse bar (bugs only). */
  fuse: HTMLElement | null;
  gone: boolean;
}

interface Layout {
  W: number;
  H: number;
  trayH: number;
  fieldH: number;
  cardW: number;
  cardH: number;
  /** Size of the box that holds the machine inside a card (the machine's bottom is the box's bottom). */
  cube: number;
  mascotH: number;
  mascotW: number;
  /** y of an agent's feet at home (on its platform). */
  homeY: number;
  platW: number;
  platH: number;
}

const COUNTDOWN_STEP_MS = 750;
/** A bug whose fuse is this far gone looks impatient, then angry, then blinks. */
const IMPATIENT_AT = 0.5;
const ANGRY_AT = 0.75;
const BLINK_LAST_MS = 3000;
/** After the explosion, wait this long before showing the result. */
const END_DELAY_MS = 2200;
/** An agent idle this long while a bug waits shows "zzz". */
const BORED_MS = 1500;
/** Solves this close together build a combo. */
const COMBO_MS = 3000;
/** Machine width as a share of the card's box; harder bugs are bigger machines. */
const MACHINE_BASE = 1.4;
const MACHINE_SCALE: Record<ComplexityLevel, number> = { easy: 0.82, medium: 1, hard: 1.18 };
/** Each machine is tilted a little (up to this many degrees either way), so they don't all look the same. */
const MACHINE_TILT_DEG = 9;
/** The machine sheet's frame is 192 x 165. */
const MACHINE_RATIO = 165 / 192;
/** Platform image is 240 x 154; agents stand this far down its top face. */
const PLATFORM_RATIO = 154 / 240;
const PLATFORM_FEET = 0.45;
/** The music switches to the fast track once bugs come this much faster than at the start. */
const FAST_MUSIC_AT = 0.75;
/** The "game over" sound comes right after the bang. */
const GAME_OVER_SOUND_DELAY_MS = 350;

export class Game {
  private readonly root: HTMLElement;
  private readonly round: Round;
  private readonly state: RoundState;
  private readonly onEnd: (end: GameEnd) => void;

  private readonly el: HTMLDivElement;
  private readonly arena: HTMLDivElement;
  private readonly field: HTMLDivElement;
  private readonly lines: SVGSVGElement;
  private readonly hintEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly countdownEl: HTMLDivElement;
  private readonly timerEl: HTMLElement;
  private readonly solvedEl: HTMLElement;
  private readonly nextEl: HTMLElement;
  private readonly slots: HTMLButtonElement[] = [];
  private readonly platforms: HTMLDivElement[] = [];
  private readonly slotStatus: HTMLElement[] = [];
  private readonly agents: HTMLDivElement[] = [];
  private readonly mascots: HTMLDivElement[] = [];
  private readonly paths: SVGPolylineElement[] = [];
  private readonly cards = new Map<number, CardView>();
  private readonly fxLayer: HTMLDivElement;
  private readonly says: HTMLDivElement[] = [];
  private readonly sayTimers: number[] = [];
  private readonly boredSaid: boolean[] = [];
  private lastSolveAt = -Infinity;
  private combo = 0;
  /** Bugs that have appeared so far (for the music tempo). */
  private bugsShown = 0;
  private fastMusic = false;

  private layout!: Layout;
  private startPerf = 0;
  private running = false;
  private finished = false;
  private raf = 0;
  private selected: number | null = null;
  private toastTimer = 0;
  private lastHint = '';
  private drag: { agent: number; pointerId: number; x0: number; y0: number; active: boolean; ghost: HTMLElement | null; over: number | null } | null = null;
  private readonly cleanup: Array<() => void> = [];

  constructor(root: HTMLElement, round: Round, onEnd: (end: GameEnd) => void) {
    this.root = root;
    this.round = round;
    this.state = new RoundState(round);
    this.onEnd = onEnd;

    this.el = h(
      'div',
      'game',
      `<header class="hud">
        <div class="hud-cell"><span class="hud-label">Time</span><span class="hud-val mono" data-timer>0.0</span></div>
        <div class="hud-cell"><span class="hud-label">Solved</span><span class="hud-val mono" data-solved>0</span></div>
        <div class="hud-cell"><span class="hud-label">Next bug</span><span class="hud-val mono" data-next>-</span></div>
        <button class="hud-sound" type="button" data-sound></button>
      </header>
      <div class="arena">
        <div class="field"></div>
        <svg class="lines" aria-hidden="true"></svg>
        <div class="tray"></div>
        <div class="platforms" aria-hidden="true"></div>
        <div class="agents-layer"></div>
        <div class="fx-layer" aria-hidden="true"></div>
        <div class="hint" aria-live="polite"></div>
        <div class="toast" role="alert"></div>
        <div class="countdown"></div>
      </div>`,
    );
    this.arena = this.el.querySelector('.arena')!;
    this.field = this.el.querySelector('.field')!;
    this.lines = this.el.querySelector('.lines')!;
    this.hintEl = this.el.querySelector('.hint')!;
    this.toastEl = this.el.querySelector('.toast')!;
    this.fxLayer = this.el.querySelector('.fx-layer')!;
    this.countdownEl = this.el.querySelector('.countdown')!;
    this.timerEl = this.el.querySelector('[data-timer]')!;
    this.solvedEl = this.el.querySelector('[data-solved]')!;
    this.nextEl = this.el.querySelector('[data-next]')!;

    const tray = this.el.querySelector<HTMLDivElement>('.tray')!;
    const layer = this.el.querySelector<HTMLDivElement>('.agents-layer')!;
    const platforms = this.el.querySelector<HTMLDivElement>('.platforms')!;
    round.team.forEach((member, a) => {
      const info = AGENTS[member.id];
      const slot = h(
        'button',
        'slot',
        `<span class="slot-pad"></span>
         <span class="slot-name">${escapeHtml(info.name)}</span>
         <span class="slot-class">${escapeHtml(info.label)}</span>
         <span class="slot-stats mono">Walk ${info.walk} · Solve ${solveSpeed(member.id, round.settings)}</span>
         <span class="slot-status">Ready</span>`,
      );
      slot.type = 'button';
      slot.dataset.a = String(a);
      slot.style.setProperty('--agent', info.color);
      slot.setAttribute('aria-label', `${info.name}, ${info.label}: walk ${info.walk}, solve ${solveSpeed(member.id, round.settings)}`);
      tray.appendChild(slot);
      this.slots.push(slot);
      this.slotStatus.push(slot.querySelector('.slot-status')!);

      const platform = h('div', 'platform');
      platform.style.backgroundImage = `url("${platformUrl(member.id)}")`;
      platform.style.setProperty('--agent', info.color);
      platforms.appendChild(platform);
      this.platforms.push(platform);

      const agent = h(
        'div',
        `agent agent-${member.id}`,
        `<div class="lock">🔒</div><div class="zzz"><i>z</i><i>z</i><i>z</i></div><div class="say"></div>`,
      );
      agent.style.setProperty('--agent', info.color);
      const m = mascotEl(member.id);
      agent.appendChild(m);
      layer.appendChild(agent);
      this.agents.push(agent);
      this.mascots.push(m);
      this.says.push(agent.querySelector<HTMLDivElement>('.say')!);
      this.sayTimers.push(0);
      this.boredSaid.push(false);

      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute('stroke', info.color);
      poly.setAttribute('class', 'path');
      this.lines.appendChild(poly);
      this.paths.push(poly);
    });

    this.bindInput();
    this.bindSoundButton();
  }

  start(): void {
    this.root.appendChild(this.el);
    this.measure();
    const onResize = () => this.measure();
    window.addEventListener('resize', onResize);
    this.cleanup.push(() => window.removeEventListener('resize', onResize));

    playMusic('music-start');
    const steps = ['3', '2', '1'];
    let i = 0;
    const tick = () => {
      if (i < steps.length) {
        this.countdownEl.innerHTML = `<span>${steps[i]}</span>`;
        i++;
        window.setTimeout(tick, COUNTDOWN_STEP_MS);
      } else {
        this.countdownEl.innerHTML = '';
        this.countdownEl.classList.add('done');
        this.startPerf = performance.now();
        this.running = true;
      }
    };
    tick();
    const loop = () => {
      this.frame();
      if (!this.finished) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy(): void {
    stopMusic();
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.toastTimer);
    for (const timer of this.sayTimers) window.clearTimeout(timer);
    for (const fn of this.cleanup) fn();
    this.el.remove();
  }

  // --- Layout ----------------------------------------------------------------

  private measure(): void {
    const r = this.arena.getBoundingClientRect();
    const W = r.width;
    const H = r.height;
    const mascotH = Math.round(Math.min(64, Math.max(42, H * 0.075)));
    // Each agent stands on its platform; the slot's name and stats sit below the platform.
    const platW = Math.round(Math.min(W / this.round.team.length - 16, mascotH * 1.35));
    const platH = Math.round(platW * PLATFORM_RATIO);
    const trayH = Math.round(mascotH + 4 + platH * (1 - PLATFORM_FEET) + 76);
    const fieldH = H - trayH;
    const colW = W / GRID_COLS;
    const rowH = fieldH / GRID_ROWS;
    const cardW = Math.min(colW - 12, 170);
    const cardH = Math.max(40, Math.min(rowH * 0.85 - 2, 96));
    this.layout = {
      W,
      H,
      trayH,
      fieldH,
      cardW,
      cardH,
      cube: Math.round(Math.max(30, Math.min(cardW * 0.62, cardH - 26, 70))),
      mascotH,
      mascotW: Math.round((mascotH * 100) / 120),
      homeY: fieldH + mascotH + 4,
      platW,
      platH,
    };
    this.arena.style.setProperty('--tray-h', `${trayH}px`);
    this.arena.style.setProperty('--card-w', `${this.layout.cardW}px`);
    this.arena.style.setProperty('--card-h', `${this.layout.cardH}px`);
    this.arena.style.setProperty('--cube', `${this.layout.cube}px`);
    this.arena.style.setProperty('--mascot-h', `${mascotH}px`);
    this.arena.style.setProperty('--mascot-w', `${this.layout.mascotW}px`);
    this.arena.style.setProperty('--plat-w', `${platW}px`);
    this.arena.style.setProperty('--plat-h', `${platH}px`);
    this.platforms.forEach((p, a) => {
      const home = this.home(a);
      p.style.transform = `translate(${home.x - platW / 2}px, ${home.y - platH * PLATFORM_FEET}px)`;
    });
    this.lines.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const [k, view] of this.cards) this.placeCard(this.round.tasks[k], view.el);
  }

  private cardCenter(task: Task): Point {
    const { W, fieldH } = this.layout;
    return { x: task.x * W, y: fieldH * (1 - task.y) };
  }

  private placeCard(task: Task, el: HTMLElement): void {
    const c = this.cardCenter(task);
    el.style.left = `${c.x - this.layout.cardW / 2}px`;
    el.style.top = `${c.y - this.layout.cardH / 2}px`;
  }

  /** Where the agent stands (feet) when at home: on its platform. */
  private home(a: number): Point {
    const { W, homeY } = this.layout;
    return { x: ((a + 0.5) * W) / this.round.team.length, y: homeY };
  }

  /** Width of a task's machine on screen. */
  private machineWidth(task: Task): number {
    const scale = task.kind === 'malicious' ? 1 : MACHINE_SCALE[complexityLevel(task.complexity)];
    return Math.round(this.layout.cube * MACHINE_BASE * scale);
  }

  /**
   * Where the agent stands (feet) when working on a task: at the machine's right side, facing it,
   * or at its left side when there is no room on the right.
   */
  private spot(task: Task): Point & { faceLeft: boolean } {
    const c = this.cardCenter(task);
    const { cube, cardH, mascotW, mascotH, W } = this.layout;
    const reach = this.machineWidth(task) * 0.42 + mascotH * 0.22;
    const y = c.y - cardH / 2 + cube + 2;
    if (c.x + reach + mascotW * 0.6 <= W) return { x: c.x + reach, y, faceLeft: true };
    return { x: Math.max(mascotW * 0.6, c.x - reach), y, faceLeft: false };
  }

  /** Position on the straight line between two points (diagonal when the task is diagonal from the agent). */
  private along(from: Point, to: Point, p: number): { pos: Point; dx: number; dy: number } {
    return { pos: { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p }, dx: to.x - from.x, dy: to.y - from.y };
  }

  // --- Time and frames --------------------------------------------------------

  private now(): number {
    return this.running ? Math.round(performance.now() - this.startPerf) : 0;
  }

  /** The agent a tap on a task would send: the selected one, or the only free one. */
  private effectiveAgent(t: number): number | null {
    if (this.selected !== null && this.state.isAgentFree(this.selected, t)) return this.selected;
    const free = this.state.freeAgents(t);
    return free.length === 1 ? free[0] : null;
  }

  private frame(): void {
    const now = this.now();
    // The round ends when the first bug explodes; nothing moves after that.
    const done = this.running && this.state.isOver(now);
    const t = done ? this.state.endAt() : now;

    // HUD
    this.timerEl.textContent = seconds(t);
    this.solvedEl.textContent = String(this.state.solvedCount(t));
    const next = this.round.tasks.find((task) => task.kind === 'bug' && task.spawnAt > t);
    this.nextEl.textContent = next ? `${seconds(next.spawnAt - t)} s` : '-';

    if (this.selected !== null && !this.state.isAgentFree(this.selected, t)) this.selected = null;
    const eff = done ? null : this.effectiveAgent(t);

    this.renderCards(t, eff);
    this.renderAgents(t, eff);
    this.renderHint(t, eff);

    if (this.running && !done) this.updateMusic();

    if (done && !this.finished) {
      this.finished = true;
      stopMusic(300);
      this.el.classList.add('finished');
      const summary = this.state.summary();
      if (summary.explodedTask !== null) this.onExploded(this.round.tasks[summary.explodedTask]);
      window.setTimeout(() => this.onEnd({ summary, state: this.state }), END_DELAY_MS);
    }
  }

  private renderCards(t: number, eff: number | null): void {
    const member = eff !== null ? this.round.team[eff] : null;
    for (const task of this.round.tasks) {
      if (task.spawnAt > t) break; // tasks are sorted by spawn time
      const status = this.state.taskStatus(task.id, t);
      let view = this.cards.get(task.id);
      if (status === 'hidden') continue;
      if (!view) {
        if (status !== 'waiting' && status !== 'assigned') continue;
        view = this.createCard(task);
      }
      if (view.gone) continue;
      const el = view.el;
      const left = task.expiresAt - t;
      if (status === 'waiting') {
        el.classList.toggle('targetable', member !== null);
        el.classList.toggle('expiring', left < (task.kind === 'bug' ? BLINK_LAST_MS : 2000));
        if (task.kind === 'bug') {
          const est = member ? estimateMs(member, task, this.round.settings) : 0;
          const late = member !== null && est > left;
          view.eta.textContent = member ? (late ? `${seconds(est)}s 💥` : `${seconds(est)}s`) : '';
          view.eta.classList.toggle('late', late);
          this.renderFuse(task, view, t);
        } else {
          view.eta.textContent = member ? `${seconds(estimateMs(member, task, this.round.settings))}s` : '';
        }
      } else if (status === 'assigned') {
        const asg = this.state.assignments.get(task.id)!;
        if (!el.classList.contains('assigned')) {
          el.classList.add('assigned');
          el.classList.remove('targetable', 'impatient', 'angry');
          el.classList.toggle('doomed', !this.state.isSaved(task.id));
          el.style.setProperty('--agent', AGENTS[this.round.team[asg.agent].id].color);
          view.eta.textContent = '';
        }
        // A saved bug's fuse stops; a doomed one keeps burning.
        if (el.classList.contains('doomed')) {
          el.classList.toggle('expiring', left < BLINK_LAST_MS);
          this.renderFuse(task, view, t);
        } else el.classList.remove('expiring');
        // The machine is under repair once the agent is there.
        el.classList.toggle('fixing', t >= asg.arriveAt);
        const p = t < asg.arriveAt ? 0 : Math.min(1, (t - asg.arriveAt) / (asg.solvedAt - asg.arriveAt));
        view.progress.style.transform = `scaleX(${p})`;
      } else {
        // solved, expired, trapped or exploded: animate out, then remove.
        view.gone = true;
        el.classList.remove('targetable', 'assigned', 'fixing', 'impatient', 'angry', 'expiring', 'doomed');
        const refused = status === 'expired' && task.kind === 'malicious';
        if (status === 'exploded') {
          el.classList.add('exploded');
          continue; // stays on the field: the round is over
        }
        el.classList.add(refused ? 'refused' : status);
        if (status === 'solved') {
          view.progress.style.transform = 'scaleX(1)';
          this.onSolved(task, this.state.assignments.get(task.id)!);
        }
        if (refused) this.onRefused(task);
        window.setTimeout(() => el.remove(), prefersReducedMotion() ? 150 : refused ? 1100 : status === 'solved' ? 950 : 650);
      }
    }
  }

  /**
   * A problem is a broken machine. Difficulty shows in four ways at once: size (bigger = harder),
   * the colored glow under it, the pips on its sign (1-3) and smoke (none / steam / black smoke).
   */
  private createCard(task: Task): CardView {
    if (task.kind === 'bug') this.bugsShown++;
    const level = complexityLevel(task.complexity);
    const pips = task.kind === 'bug' ? { easy: 1, medium: 2, hard: 3 }[level] : 0;
    const el = h(
      'div',
      `card lvl-${level}${task.kind === 'malicious' ? ' mal' : ''}`,
      `<div class="prob">
         <div class="halo"></div>
         <div class="machine" aria-hidden="true"><div class="machine-sprite"></div></div>
         <div class="smoke" aria-hidden="true"><i></i><i></i><i></i></div>
         <span class="prob-sign"><span class="prob-icon">${problemIcon(task.name, task.icon)}</span>${
           pips ? `<span class="pips">${'<i class="on"></i>'.repeat(pips)}${'<i></i>'.repeat(3 - pips)}</span>` : ''
         }</span>
         <div class="work-bar" aria-hidden="true"><i></i></div>
       </div>
       ${task.kind === 'bug' ? '<div class="fuse" aria-hidden="true"><i></i></div>' : ''}
       <span class="chips mono"><span title="Distance">↕${task.distance}</span><span title="Complexity">⚙${task.complexity}</span></span>
       <b class="card-eta mono"></b>
       <div class="card-name">${escapeHtml(task.name)}</div>`,
    );
    el.dataset.k = String(task.id);
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `${task.name}, distance ${task.distance}, complexity ${task.complexity} (${task.kind === 'bug' ? level : 'malicious'})`);
    const machW = this.machineWidth(task);
    el.style.setProperty('--mach-w', `${machW}px`);
    el.style.setProperty('--mach-h', `${Math.round(machW * MACHINE_RATIO)}px`);
    // Pseudo-random but stable per task: the same task always has the same tilt.
    const r = Math.abs(Math.sin(task.id * 12.9898 + 78.233) * 43758.5453) % 1;
    el.style.setProperty('--tilt', `${((r * 2 - 1) * MACHINE_TILT_DEG).toFixed(1)}deg`);
    // About half the machines face the other way (mirrored), also stable per task.
    const r2 = Math.abs(Math.sin(task.id * 39.3468 + 11.135) * 24634.6345) % 1;
    el.style.setProperty('--flip', r2 < 0.5 ? '-1' : '1');
    // Each problem floats and spins a little out of step with the others.
    el.style.setProperty('--phase', `${-((task.id * 0.37) % 1) * 3}s`);
    el.style.setProperty('--spin-phase', `${-((task.id * 0.61) % 1) * 8}s`);
    this.placeCard(task, el);
    this.field.appendChild(el);
    const view: CardView = {
      el,
      progress: el.querySelector<HTMLElement>('.work-bar i')!,
      eta: el.querySelector('.card-eta')!,
      fuse: el.querySelector('.fuse i'),
      gone: false,
    };
    this.cards.set(task.id, view);
    return view;
  }

  /** Fuse bar: shrinks and turns from green to red; the card gets impatient, then angry. */
  private renderFuse(task: Task, view: CardView, t: number): void {
    const gone = Math.min(1, Math.max(0, (t - task.spawnAt) / (task.expiresAt - task.spawnAt)));
    if (view.fuse) {
      view.fuse.style.transform = `scaleX(${1 - gone})`;
      view.fuse.style.background = `hsl(${Math.round(130 * (1 - gone))} 85% 52%)`;
    }
    view.el.classList.toggle('impatient', gone >= IMPATIENT_AT && gone < ANGRY_AT);
    view.el.classList.toggle('angry', gone >= ANGRY_AT);
  }

  private renderAgents(t: number, eff: number | null): void {
    const { mascotW, mascotH, W } = this.layout;
    let bugWaitingLong = false;
    for (const task of this.round.tasks) {
      if (task.spawnAt > t) break;
      if (task.kind === 'bug' && t - task.spawnAt >= BORED_MS && this.state.taskStatus(task.id, t) === 'waiting') {
        bugWaitingLong = true;
        break;
      }
    }
    this.round.team.forEach((member, a) => {
      const phase = this.state.agentPhase(a, t);
      const home = this.home(a);
      let pos = home;
      let view: 'front' | 'back' | 'side' = 'front';
      let left = false;
      let workLeft = false;
      if (phase.kind === 'walking' || phase.kind === 'solving' || phase.kind === 'returning') {
        const target = this.spot(this.round.tasks[phase.task]);
        if (phase.kind === 'walking') {
          const r = this.along(home, target, phase.progress);
          pos = r.pos;
          if (Math.abs(r.dx) > Math.abs(r.dy)) {
            view = 'side';
            left = r.dx < 0;
          } else view = r.dy < 0 ? 'back' : 'front';
        } else if (phase.kind === 'solving') {
          pos = target;
          workLeft = target.faceLeft;
        } else {
          const r = this.along(target, home, phase.progress);
          pos = r.pos;
          if (Math.abs(r.dx) > Math.abs(r.dy)) {
            view = 'side';
            left = r.dx < 0;
          } else view = r.dy < 0 ? 'back' : 'front';
        }
        const poly = this.paths[a];
        if (phase.kind !== 'returning') {
          poly.setAttribute('points', `${home.x},${home.y - 4} ${target.x},${target.y - 4}`);
          poly.style.display = '';
        } else poly.style.display = 'none';
      } else {
        this.paths[a].style.display = 'none';
      }

      const agent = this.agents[a];
      agent.style.transform = `translate(${pos.x - mascotW / 2}px, ${pos.y - mascotH}px)`;
      setMascotView(this.mascots[a], view, left);
      for (const k of ['walking', 'solving', 'returning', 'blocked', 'idle'] as const) agent.classList.toggle(k, phase.kind === k);
      agent.classList.toggle('moving', phase.kind === 'walking' || phase.kind === 'returning');
      agent.classList.toggle('work-left', workLeft);
      agent.classList.toggle('selected', eff === a);
      agent.classList.toggle('away', phase.kind !== 'idle' && phase.kind !== 'blocked');
      agent.classList.toggle('near-top', pos.y - mascotH < 48);
      agent.classList.toggle('near-left', pos.x < 64);
      agent.classList.toggle('near-right', pos.x > W - 64);
      const bored = this.running && !this.finished && phase.kind === 'idle' && bugWaitingLong && t - this.state.agentFreeAt(a) >= BORED_MS;
      agent.classList.toggle('bored', bored);
      if (bored && !this.boredSaid[a]) {
        this.boredSaid[a] = true;
        this.say(a, line(member.id, 'bored'));
      } else if (!bored) this.boredSaid[a] = false;

      const platform = this.platforms[a];
      platform.classList.toggle('selected', eff === a);
      platform.classList.toggle('away', phase.kind !== 'idle' && phase.kind !== 'blocked');
      platform.classList.toggle('blocked', phase.kind === 'blocked');

      const slot = this.slots[a];
      slot.classList.toggle('selected', eff === a);
      slot.classList.toggle('busy', phase.kind !== 'idle');
      slot.classList.toggle('blocked', phase.kind === 'blocked');
      let status = 'Ready';
      if (phase.kind === 'walking') status = 'Walking…';
      else if (phase.kind === 'solving') status = `Solving ${Math.round(phase.progress * 100)}%`;
      else if (phase.kind === 'returning') status = 'Coming back…';
      else if (phase.kind === 'blocked') status = `Blocked ${seconds(phase.until - t)}s`;
      if (this.slotStatus[a].textContent !== status) this.slotStatus[a].textContent = status;
    });
  }

  private renderHint(t: number, eff: number | null): void {
    let hint = '';
    if (this.running && !this.finished) {
      const moves = this.state.moves.length;
      const free = this.state.freeAgents(t).length;
      let waiting = false;
      for (const task of this.round.tasks) {
        if (task.spawnAt > t) break;
        if (task.kind === 'bug' && this.state.taskStatus(task.id, t) === 'waiting') {
          waiting = true;
          break;
        }
      }
      if (eff !== null && (this.selected !== null || moves < 3) && waiting) hint = `${this.state.agentName(eff)}: tap a bug`;
      else if (moves === 0 && free > 1 && waiting) hint = 'Tap an agent below, then a bug';
    }
    if (hint !== this.lastHint) {
      this.lastHint = hint;
      this.hintEl.textContent = hint;
      this.hintEl.classList.toggle('show', hint !== '');
    }
  }

  // --- Input ----------------------------------------------------------------------

  private toast(message: string, kind: 'error' | 'danger' = 'error', ms = 1600): void {
    this.toastEl.textContent = message;
    this.toastEl.className = `toast show ${kind}`;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  private tapAgent(a: number): void {
    if (!this.running || this.finished) return;
    const t = this.now();
    if (!this.state.isAgentFree(a, t)) {
      const phase = this.state.agentPhase(a, t);
      const name = this.state.agentName(a);
      this.toast(phase.kind === 'blocked' ? `${name} is blocked for ${seconds(phase.until - t)} s.` : `${name} is busy.`);
      vibrate(30);
      return;
    }
    this.selected = this.selected === a ? null : a;
  }

  private tapTask(k: number, agentOverride?: number): void {
    if (!this.running || this.finished) return;
    const t = this.now();
    const status = this.state.taskStatus(k, t);
    if (status !== 'waiting') {
      if (status === 'assigned' || status === 'solved') this.toast('Another agent already has that one.');
      return;
    }
    const a = agentOverride ?? this.effectiveAgent(t);
    if (a === null) {
      this.toast(this.state.freeAgents(t).length === 0 ? 'All agents are busy. Wait for one to come back.' : 'Tap an agent first.');
      return;
    }
    const quality = pickQuality(this.state, a, k, t);
    const res = this.state.apply({ a, k, t });
    if (!res.ok) {
      this.toast(res.error.message);
      vibrate(30);
      return;
    }
    this.selected = null;
    const task = this.round.tasks[k];
    const id = this.round.team[a].id;
    const c = this.cardCenter(task);
    if (res.assignment.malicious) {
      const name = this.state.agentName(a);
      this.toast(`${name} is blocked: that was a malicious task!`, 'danger', 2600);
      vibrate([120, 60, 220]);
      this.restartClass(this.el, 'alarm');
      this.restartClass(this.arena, 'shake');
      this.fxBurst(c.x, c.y, '#ff3b4f', 16, 'bad');
      this.fxText(c.x, c.y - this.layout.cube * 0.6, '☠ Malicious!', 'bad');
      this.say(a, line(id, 'trapped'), 'bad');
    } else {
      vibrate(12);
      this.say(a, line(id, 'go'));
      if (quality?.late) {
        vibrate([60, 40, 60]);
        this.fxText(c.x, c.y - this.layout.cube * 0.6, `Too slow! ${this.state.agentName(a)} won't make it 💥`, 'bad');
      } else if (quality && quality.options > 1) {
        if (quality.isBest) {
          this.fxBurst(c.x, c.y, '#ffd34d', 10, 'good');
          this.fxText(c.x, c.y - this.layout.cube * 0.6, 'Great pick!', 'great');
        } else {
          this.fxText(c.x, c.y - this.layout.cube * 0.6, `+${seconds(quality.lossMs)} s vs ${this.state.agentName(quality.bestAgent)}`, 'meh');
        }
      }
    }
  }

  // --- Effects ----------------------------------------------------------------

  private restartClass(el: HTMLElement, cls: string): void {
    el.classList.remove(cls);
    void el.offsetWidth; // restart the animation
    el.classList.add(cls);
  }

  /** Floating text over the field (rises and fades). */
  private fxText(x: number, y: number, text: string, kind: 'great' | 'meh' | 'bad' | 'good' | 'combo' | 'plus' | 'boom'): void {
    const el = h('div', `fx-text ${kind}`);
    el.textContent = text;
    this.fxLayer.appendChild(el);
    // Keep the whole text on screen, also next to the edges.
    const { W } = this.layout;
    const half = el.offsetWidth / 2 + 6;
    el.style.left = `${Math.min(W - half, Math.max(half, x))}px`;
    el.style.top = `${Math.max(el.offsetHeight / 2 + 8, y)}px`;
    window.setTimeout(() => el.remove(), 1400);
  }

  /** A burst of particles. */
  private fxBurst(x: number, y: number, color: string, count: number, kind: 'good' | 'bad' | 'solve' | 'boom'): void {
    if (prefersReducedMotion()) return;
    const el = h('div', `fx-burst ${kind}`);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--c', color);
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const dist = (kind === 'boom' ? 60 : 26) + Math.random() * (kind === 'boom' ? 70 : 26);
      p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
      p.style.setProperty('--r', `${Math.round(Math.random() * 360)}deg`);
      el.appendChild(p);
    }
    this.fxLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 900);
  }

  /** A short speech bubble over an agent. */
  private say(a: number, text: string, kind: 'normal' | 'bad' = 'normal'): void {
    const el = this.says[a];
    el.textContent = text;
    el.classList.toggle('bad', kind === 'bad');
    this.restartClass(el, 'show');
    window.clearTimeout(this.sayTimers[a]);
    this.sayTimers[a] = window.setTimeout(() => el.classList.remove('show'), kind === 'bad' ? 2200 : 1500);
  }

  private cheer(a: number, id: AgentId): void {
    const m = this.mascots[a];
    const cls = `cheer-${PERSONALITIES[id].cheer}`;
    this.restartClass(m, cls);
    window.setTimeout(() => m.classList.remove(cls), 900);
  }

  private onSolved(task: Task, asg: Assignment): void {
    const member = this.round.team[asg.agent];
    const c = this.cardCenter(task);
    this.fxBurst(c.x, c.y, AGENTS[member.id].color, 14, 'solve');
    this.fxText(c.x, c.y - this.layout.cube * 0.5, '+1', 'plus');
    playSound('solved', 0.8);
    this.combo = asg.solvedAt - this.lastSolveAt <= COMBO_MS ? this.combo + 1 : 1;
    this.lastSolveAt = asg.solvedAt;
    if (this.combo >= 2) {
      this.fxText(c.x, c.y - this.layout.cube * 1.1, `Combo x${this.combo}!`, 'combo');
      vibrate([15, 40, 15]);
    }
    this.cheer(asg.agent, member.id);
    this.say(asg.agent, line(member.id, 'done'));
  }

  /** The round is over: the bug blows up. */
  private onExploded(task: Task): void {
    const c = this.cardCenter(task);
    vibrate([250, 80, 400]);
    window.setTimeout(() => playSound('game-over'), GAME_OVER_SOUND_DELAY_MS);
    this.restartClass(this.el, 'alarm');
    this.restartClass(this.arena, 'boom-shake');
    this.fxBurst(c.x, c.y, '#ff7a1a', 28, 'boom');
    this.fxBurst(c.x, c.y, '#ffd34d', 18, 'boom');
    const flash = h('div', 'fx-boom');
    flash.style.left = `${c.x}px`;
    flash.style.top = `${c.y}px`;
    this.fxLayer.appendChild(flash);
    this.fxText(c.x, c.y - this.layout.cube, '💥 BOOM!', 'boom');
    this.toast(`"${task.name}" exploded! Game over.`, 'danger', END_DELAY_MS);
    this.round.team.forEach((m, a) => this.say(a, line(m.id, 'trapped'), 'bad'));
  }

  private onRefused(task: Task): void {
    const c = this.cardCenter(task);
    this.fxBurst(c.x, c.y, '#3ee07a', 12, 'good');
    this.fxText(c.x, c.y - this.layout.cube * 0.6, '🛡️ Refused: good review!', 'good');
    vibrate(20);
  }

  // --- Sound ------------------------------------------------------------------

  /** Calm music at the start; the fast track once the bugs come noticeably faster. */
  private updateMusic(): void {
    if (this.fastMusic) return;
    const s = this.round.settings;
    if (bugIntervalMs(s, this.bugsShown) <= s.startIntervalMs * FAST_MUSIC_AT) {
      this.fastMusic = true;
      playMusic('music-fast', 900);
    }
  }

  private bindSoundButton(): void {
    const btn = this.el.querySelector<HTMLButtonElement>('[data-sound]')!;
    const show = () => {
      btn.textContent = isMuted() ? '🔇' : '🔊';
      btn.setAttribute('aria-label', isMuted() ? 'Sound off. Tap to turn it on.' : 'Sound on. Tap to turn it off.');
      btn.setAttribute('aria-pressed', String(isMuted()));
    };
    show();
    btn.addEventListener('click', () => {
      setMuted(!isMuted());
      show();
    });
  }

  private bindInput(): void {
    // Tap on a task card.
    this.field.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.card');
      if (card?.dataset.k) this.tapTask(Number(card.dataset.k));
    });

    // Tap or drag from an agent's place in the tray.
    for (const slot of this.slots) {
      slot.addEventListener('pointerdown', (e) => {
        if (!this.running || this.finished) return;
        this.drag = { agent: Number(slot.dataset.a), pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, active: false, ghost: null, over: null };
        try {
          slot.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      });
      slot.addEventListener('pointermove', (e) => this.onDragMove(e));
      slot.addEventListener('pointerup', (e) => this.onDragEnd(e, false));
      slot.addEventListener('pointercancel', (e) => this.onDragEnd(e, true));
      slot.addEventListener('click', (e) => e.preventDefault());
    }
  }

  private cardAt(x: number, y: number): number | null {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const card = el?.closest<HTMLElement>('.card');
    return card?.dataset.k ? Number(card.dataset.k) : null;
  }

  private onDragMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 12) return;
      const t = this.now();
      if (!this.state.isAgentFree(d.agent, t)) {
        this.tapAgent(d.agent); // shows "busy" / "blocked"
        this.drag = null;
        return;
      }
      d.active = true;
      this.selected = d.agent;
      const member = this.round.team[d.agent];
      d.ghost = h('div', 'drag-ghost');
      d.ghost.appendChild(mascotEl(member.id));
      d.ghost.style.setProperty('--agent', AGENTS[member.id].color);
      document.body.appendChild(d.ghost);
    }
    if (d.ghost) d.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    const over = this.cardAt(e.clientX, e.clientY);
    if (over !== d.over) {
      if (d.over !== null) this.cards.get(d.over)?.el.classList.remove('drop-over');
      if (over !== null) this.cards.get(over)?.el.classList.add('drop-over');
      d.over = over;
    }
  }

  private onDragEnd(e: PointerEvent, cancelled: boolean): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    this.drag = null;
    d.ghost?.remove();
    if (d.over !== null) this.cards.get(d.over)?.el.classList.remove('drop-over');
    if (cancelled) return;
    if (!d.active) {
      this.tapAgent(d.agent);
      return;
    }
    const k = this.cardAt(e.clientX, e.clientY);
    if (k !== null) this.tapTask(k, d.agent);
    else this.selected = d.agent; // dropped elsewhere: keep the agent selected
  }
}
