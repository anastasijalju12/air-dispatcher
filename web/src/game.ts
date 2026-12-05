/**
 * The game screen. All rules come from shared/rules (RoundState); this file only
 * draws the state and turns taps / drags into moves.
 */
import {
  AGENTS,
  CLASSES,
  complexityLevel,
  estimateMs,
  GRID_COLS,
  GRID_ROWS,
  RoundState,
  type Round,
  type RoundSummary,
  type Task,
} from '../../shared/rules';
import { escapeHtml, h, prefersReducedMotion, seconds, vibrate } from './dom';
import { mascotEl, setMascotView } from './mascot';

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
  bar: HTMLElement;
  eta: HTMLElement;
  gone: boolean;
}

interface Layout {
  W: number;
  H: number;
  trayH: number;
  fieldH: number;
  cardW: number;
  cardH: number;
  mascotH: number;
  mascotW: number;
}

const COUNTDOWN_STEP_MS = 750;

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
  private readonly slotStatus: HTMLElement[] = [];
  private readonly agents: HTMLDivElement[] = [];
  private readonly mascots: HTMLDivElement[] = [];
  private readonly paths: SVGPolylineElement[] = [];
  private readonly cards = new Map<number, CardView>();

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
        <div class="hud-cell"><span class="hud-label">Solved</span><span class="hud-val mono" data-solved>0/${round.bugCount}</span></div>
        <div class="hud-cell"><span class="hud-label">Next bug</span><span class="hud-val mono" data-next>-</span></div>
      </header>
      <div class="arena">
        <div class="field"></div>
        <svg class="lines" aria-hidden="true"></svg>
        <div class="tray"></div>
        <div class="agents-layer"></div>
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
    this.countdownEl = this.el.querySelector('.countdown')!;
    this.timerEl = this.el.querySelector('[data-timer]')!;
    this.solvedEl = this.el.querySelector('[data-solved]')!;
    this.nextEl = this.el.querySelector('[data-next]')!;

    const tray = this.el.querySelector<HTMLDivElement>('.tray')!;
    const layer = this.el.querySelector<HTMLDivElement>('.agents-layer')!;
    round.team.forEach((member, a) => {
      const info = AGENTS[member.id];
      const cls = CLASSES[member.cls];
      const slot = h(
        'button',
        'slot',
        `<span class="slot-pad"></span>
         <span class="slot-name">${escapeHtml(info.name)}</span>
         <span class="slot-class">${cls.label}</span>
         <span class="slot-stats mono">Walk ${cls.walk} · Solve ${cls.solve}</span>
         <span class="slot-status">Ready</span>`,
      );
      slot.type = 'button';
      slot.dataset.a = String(a);
      slot.style.setProperty('--agent', info.color);
      slot.setAttribute('aria-label', `${info.name}, ${cls.label}`);
      tray.appendChild(slot);
      this.slots.push(slot);
      this.slotStatus.push(slot.querySelector('.slot-status')!);

      const agent = h('div', `agent cls-${member.cls}`, `<div class="bubble"><i></i><i></i><i></i></div><div class="lock">🔒</div>`);
      agent.style.setProperty('--agent', info.color);
      const m = mascotEl(member.id, member.cls);
      agent.appendChild(m);
      layer.appendChild(agent);
      this.agents.push(agent);
      this.mascots.push(m);

      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute('stroke', info.color);
      poly.setAttribute('class', 'path');
      this.lines.appendChild(poly);
      this.paths.push(poly);
    });

    this.bindInput();
  }

  start(): void {
    this.root.appendChild(this.el);
    this.measure();
    const onResize = () => this.measure();
    window.addEventListener('resize', onResize);
    this.cleanup.push(() => window.removeEventListener('resize', onResize));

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
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.toastTimer);
    for (const fn of this.cleanup) fn();
    this.el.remove();
  }

  // --- Layout ----------------------------------------------------------------

  private measure(): void {
    const r = this.arena.getBoundingClientRect();
    const W = r.width;
    const H = r.height;
    const mascotH = Math.round(Math.min(64, Math.max(42, H * 0.075)));
    const trayH = Math.round(mascotH + 70);
    const fieldH = H - trayH;
    const colW = W / GRID_COLS;
    const rowH = fieldH / GRID_ROWS;
    this.layout = {
      W,
      H,
      trayH,
      fieldH,
      cardW: Math.min(colW - 12, 170),
      cardH: Math.max(40, Math.min(rowH * 0.85 - 2, 86)),
      mascotH,
      mascotW: Math.round((mascotH * 100) / 120),
    };
    this.arena.style.setProperty('--tray-h', `${trayH}px`);
    this.arena.style.setProperty('--card-w', `${this.layout.cardW}px`);
    this.arena.style.setProperty('--card-h', `${this.layout.cardH}px`);
    this.arena.style.setProperty('--mascot-h', `${mascotH}px`);
    this.arena.style.setProperty('--mascot-w', `${this.layout.mascotW}px`);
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

  /** Where the agent stands (feet) when at home. */
  private home(a: number): Point {
    const { W, fieldH, mascotH } = this.layout;
    return { x: ((a + 0.5) * W) / this.round.team.length, y: fieldH + mascotH + 6 };
  }

  /** Where the agent stands (feet) when working on a task: at the card's lower right corner, so the name stays readable. */
  private spot(task: Task): Point {
    const c = this.cardCenter(task);
    return { x: c.x + this.layout.cardW / 2 - this.layout.mascotW * 0.3, y: c.y + this.layout.cardH / 2 + 6 };
  }

  /**
   * Position along an L-shaped path: sideways along the corridor first, then
   * straight up to the task (reversed on the way back).
   */
  private along(from: Point, to: Point, p: number, sidewaysFirst: boolean): { pos: Point; dx: number; dy: number } {
    const corner = sidewaysFirst ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
    const l1 = Math.hypot(corner.x - from.x, corner.y - from.y);
    const l2 = Math.hypot(to.x - corner.x, to.y - corner.y);
    const total = l1 + l2 || 1;
    const d = p * total;
    if (d <= l1 && l1 > 0) {
      const q = d / l1;
      return { pos: { x: from.x + (corner.x - from.x) * q, y: from.y + (corner.y - from.y) * q }, dx: corner.x - from.x, dy: corner.y - from.y };
    }
    const q = l2 > 0 ? (d - l1) / l2 : 1;
    return { pos: { x: corner.x + (to.x - corner.x) * q, y: corner.y + (to.y - corner.y) * q }, dx: to.x - corner.x, dy: to.y - corner.y };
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
    const t = this.now();
    const summary = this.state.summary();
    const done = this.running && summary.complete && t >= summary.timeMs;
    const shownT = done ? summary.timeMs : t;

    // HUD
    this.timerEl.textContent = seconds(shownT);
    let solved = 0;
    for (const task of this.round.tasks) if (task.kind === 'bug' && this.state.taskStatus(task.id, shownT) === 'solved') solved++;
    this.solvedEl.textContent = `${solved}/${this.round.bugCount}`;
    const next = this.round.tasks.find((task) => task.kind === 'bug' && task.spawnAt > t);
    this.nextEl.textContent = next ? `${seconds(next.spawnAt - t)} s` : 'last one';

    if (this.selected !== null && !this.state.isAgentFree(this.selected, t)) this.selected = null;
    const eff = this.effectiveAgent(t);

    this.renderCards(t, eff);
    this.renderAgents(t, eff);
    this.renderHint(t, eff);

    if (done && !this.finished) {
      this.finished = true;
      this.el.classList.add('finished');
      vibrate([40, 60, 40]);
      window.setTimeout(() => this.onEnd({ summary, state: this.state }), 900);
    }
  }

  private renderCards(t: number, eff: number | null): void {
    const member = eff !== null ? this.round.team[eff] : null;
    for (const task of this.round.tasks) {
      const status = this.state.taskStatus(task.id, t);
      let view = this.cards.get(task.id);
      if (status === 'hidden') continue;
      if (!view) {
        if (status !== 'waiting' && status !== 'assigned') continue;
        view = this.createCard(task);
      }
      if (view.gone) continue;
      const el = view.el;
      if (status === 'waiting') {
        el.classList.toggle('targetable', member !== null);
        view.eta.textContent = member ? `${seconds(estimateMs(member, task))}s` : '';
        el.classList.toggle('expiring', task.expiresAt !== null && task.expiresAt - t < 2000);
      } else if (status === 'assigned') {
        const asg = this.state.assignments.get(task.id)!;
        if (!el.classList.contains('assigned')) {
          el.classList.add('assigned');
          el.classList.remove('targetable', 'expiring');
          el.style.setProperty('--agent', AGENTS[this.round.team[asg.agent].id].color);
          view.eta.textContent = '';
        }
        const p = t < asg.arriveAt ? 0 : Math.min(1, (t - asg.arriveAt) / (asg.solvedAt - asg.arriveAt));
        view.bar.style.transform = `scaleX(${p})`;
      } else {
        // solved, expired or trapped: animate out, then remove.
        view.gone = true;
        el.classList.remove('targetable', 'assigned');
        el.classList.add(status);
        if (status === 'solved') view.bar.style.transform = 'scaleX(1)';
        window.setTimeout(() => el.remove(), prefersReducedMotion() ? 150 : 650);
      }
    }
  }

  private createCard(task: Task): CardView {
    const level = complexityLevel(task.complexity);
    const el = h(
      'div',
      `card lvl-${level}${task.kind === 'malicious' ? ' mal' : ''}`,
      `<div class="card-bar"><i></i></div>
       <div class="card-top"><span class="card-icon">${escapeHtml(task.icon)}</span><span class="card-meta mono"><span title="Distance">↕${task.distance}</span><span title="Complexity">⚙${task.complexity}</span></span><b class="card-eta mono"></b></div>
       <div class="card-name">${escapeHtml(task.name)}</div>`,
    );
    el.dataset.k = String(task.id);
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `${task.name}, distance ${task.distance}, complexity ${task.complexity}`);
    this.placeCard(task, el);
    this.field.appendChild(el);
    const view: CardView = { el, bar: el.querySelector('.card-bar i')!, eta: el.querySelector('.card-eta')!, gone: false };
    this.cards.set(task.id, view);
    return view;
  }

  private renderAgents(t: number, eff: number | null): void {
    const { mascotW, mascotH } = this.layout;
    this.round.team.forEach((member, a) => {
      const phase = this.state.agentPhase(a, t);
      const home = this.home(a);
      let pos = home;
      let view: 'front' | 'back' | 'side' = 'front';
      let left = false;
      if (phase.kind === 'walking' || phase.kind === 'solving' || phase.kind === 'returning') {
        const target = this.spot(this.round.tasks[phase.task]);
        if (phase.kind === 'walking') {
          const r = this.along(home, target, phase.progress, true);
          pos = r.pos;
          if (Math.abs(r.dx) > Math.abs(r.dy)) {
            view = 'side';
            left = r.dx < 0;
          } else view = r.dy < 0 ? 'back' : 'front';
        } else if (phase.kind === 'solving') {
          pos = target;
        } else {
          const r = this.along(target, home, phase.progress, false);
          pos = r.pos;
          if (Math.abs(r.dx) > Math.abs(r.dy)) {
            view = 'side';
            left = r.dx < 0;
          } else view = r.dy < 0 ? 'back' : 'front';
        }
        const poly = this.paths[a];
        if (phase.kind !== 'returning') {
          const corner = { x: target.x, y: home.y };
          poly.setAttribute('points', `${home.x},${home.y - 4} ${corner.x},${corner.y - 4} ${target.x},${target.y - 4}`);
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
      agent.classList.toggle('selected', eff === a);
      agent.classList.toggle('away', phase.kind !== 'idle' && phase.kind !== 'blocked');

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
      const waiting = this.round.tasks.some((task) => task.kind === 'bug' && this.state.taskStatus(task.id, t) === 'waiting');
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
    const res = this.state.apply({ a, k, t });
    if (!res.ok) {
      this.toast(res.error.message);
      vibrate(30);
      return;
    }
    this.selected = null;
    if (res.assignment.malicious) {
      const name = this.state.agentName(a);
      this.toast(`${name} is blocked: that was a malicious task!`, 'danger', 2600);
      vibrate([120, 60, 220]);
      this.el.classList.remove('alarm');
      void this.el.offsetWidth; // restart the flash animation
      this.el.classList.add('alarm');
    } else {
      vibrate(12);
    }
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
      d.ghost.appendChild(mascotEl(member.id, member.cls));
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
