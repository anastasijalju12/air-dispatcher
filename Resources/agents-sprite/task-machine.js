/**
 * TaskMachine — pokvaren servis (mašina) koji agent treba da popravi.
 *
 * Sprite sheet (4 kolone x 3 reda, frejm 278x239):
 *   frejmovi 0-3   = radi normalno (tekst na ekranu)
 *   frejmovi 4-7   = radi, grafikon na ekranu  -> kad je popravljena
 *   frejmovi 8-10  = zupčanici se vrte         -> dok se popravlja
 *   frejm 11       = JAMMED / CRITICAL         -> pokvarena, čeka agenta
 *
 * Tok:  pojavi se -> pokvarena (trese se) -> agent stigne -> popravlja (progress bar)
 *       -> popravljena (zeleni ekran, ✓) -> nestane (poof)
 *
 * Kompleksnost 0-15: koliko je posla. Trajanje popravke računa igra
 * (zavisi od umeća agenta) i prosleđuje ga u startFix(agent, sekunde).
 */

export const MAX_COMPLEXITY = 15;

/** Boja oznake po kompleksnosti: 0-5 zelena, 6-10 žuta, 11-15 crvena. */
export function complexityColor(c) {
  if (c <= 5)  return { color: '#4CC764', dark: '#173404' };
  if (c <= 10) return { color: '#F5C542', dark: '#412402' };
  return { color: '#EF4B4B', dark: '#501313' };
}

const FRAMES = { ok: [0, 1, 2, 3], fixed: [4, 5, 6, 7], fixing: [8, 9, 10], broken: [11] };

export class TaskMachine {
  /**
   * @param {HTMLElement} stage
   * @param {object} opts
   *   x, y        — pozicija (dno mašine)
   *   complexity  — 0..15
   *   label       — kratka oznaka (npr. 'A'), prikazana na znački
   *   sheet       — putanja do sprite sheet-a
   *   width       — širina mašine na ekranu (px)
   *   onFixed     — poziva se čim je popravka gotova: onFixed(machine, agent)
 *   onDone      — poziva se kad mašina nestane: onDone(machine, agent)
   */
  constructor(stage, opts) {
    this.stage = stage;
    this.x = opts.x; this.y = opts.y;
    this.label = opts.label ?? '';              // npr. 'A' — oznaka servisa u planu
    this.complexity = Math.min(MAX_COMPLEXITY, Math.max(0, Math.round(opts.complexity ?? 0)));
    this.sheet = opts.sheet;
    this.fw = opts.frameW ?? 278; this.fh = opts.frameH ?? 239; this.cols = 4;
    this.width = opts.width ?? 150;
    this.height = this.width * (this.fh / this.fw);
    this.fixTime = 1;
    this.onDone = opts.onDone;
    this.onFixed = opts.onFixed;   // poziva se čim je popravka gotova: onFixed(machine, agent)

    this.state = 'spawn';      // spawn | broken | fixing | fixed | vanish | gone
    this.t = 0;                // vreme u trenutnom stanju
    this.progress = 0;
    this.claimedBy = null;     // agent koji je krenuo ka njoj
    this.fixer = null;

    this.#buildDom();
    this.render();
  }

  /** Mesto gde agent staje da bi popravljao (levo ili desno ispred mašine). */
  workSpot(fromX) {
    const side = fromX < this.x ? -1 : 1;
    return { x: this.x + side * this.width * 0.42, y: this.y + 6, face: side < 0 ? 'right' : 'left' };
  }

  get available() { return this.state === 'broken' && !this.claimedBy; }

  /** Agent je stigao: kreni sa popravkom koja traje `seconds`. */
  startFix(agent, seconds = 1) {
    if (this.state !== 'broken') return;
    this.fixer = agent;
    this.fixTime = Math.max(0.4, seconds);
    this.#go('fixing');
  }

  update(dt) {
    this.t += dt;
    switch (this.state) {
      case 'spawn':
        if (this.t > 0.35) this.#go('broken');
        break;
      case 'fixing':
        this.progress = Math.min(1, this.t / this.fixTime);
        if (this.progress >= 1) { this.#go('fixed'); this.onFixed?.(this, this.fixer); this.#floatText('✓ Rešeno!'); this.#sparks(14, '#7CF29A'); }
        break;
      case 'fixed':
        if (this.t > 1.0) { this.#go('vanish'); this.#sparks(18, '#ffffff'); }
        break;
      case 'vanish':
        if (this.t > 0.4) { this.#go('gone'); this.root.remove(); this.onDone?.(this, this.fixer); }
        break;
    }
    this.render();
  }

  render() {
    if (this.state === 'gone') return;
    const k = this.width / this.fw;
    // frejm animacije
    const list = this.state === 'fixing' ? FRAMES.fixing
      : this.state === 'fixed' || this.state === 'vanish' ? FRAMES.fixed
      : FRAMES.broken;
    const fps = this.state === 'fixing' ? 12 : 8;
    const f = list[Math.floor(this.t * fps) % list.length];
    const col = f % this.cols, row = Math.floor(f / this.cols);
    this.sprite.style.backgroundPosition = `${-col * this.fw * k}px ${-row * this.fh * k}px`;

    // pokreti
    let sx = 1, sy = 1, dx = 0, rot = 0, op = 1;
    if (this.state === 'spawn') {                    // iskoči
      const p = Math.min(1, this.t / 0.35);
      const s = 1 - Math.pow(1 - p, 3) * 1 + Math.sin(p * Math.PI) * 0.15;
      sx = sy = s;
    } else if (this.state === 'broken') {            // trese se na svakih ~1.2s
      const cyc = this.t % 1.2;
      if (cyc < 0.3) { dx = Math.sin(cyc * 70) * 3; rot = Math.sin(cyc * 60) * 2; }
    } else if (this.state === 'fixing') {            // vibrira dok se popravlja
      dx = Math.sin(this.t * 55) * 1.2;
    } else if (this.state === 'fixed') {             // mali "boing"
      const b = Math.max(0, 1 - this.t * 3);
      sy = 1 + Math.sin(this.t * 20) * 0.06 * b; sx = 2 - sy;
    } else if (this.state === 'vanish') {            // skupi se i nestane
      const p = Math.min(1, this.t / 0.4);
      sx = sy = 1 - p; op = 1 - p; rot = p * 25;
    }
    this.root.style.transform = `translate(${this.x}px, ${this.y}px)`;
    this.root.style.zIndex = Math.round(this.y);
    this.sprite.style.transform = `translateX(${dx}px) rotate(${rot}deg) scale(${sx}, ${sy})`;
    this.sprite.style.opacity = op;
    this.badge.style.opacity = this.state === 'vanish' || this.state === 'fixed' ? 0 : 1;

    // crveni "!" pulsira dok čeka
    const alert = this.state === 'broken';
    this.alert.style.opacity = alert ? 1 : 0;
    this.alert.style.transform = `translate(-50%, 0) scale(${alert ? 1 + Math.sin(this.t * 6) * 0.12 : 0.5})`;

    // progress bar
    this.bar.style.opacity = this.state === 'fixing' ? 1 : 0;
    this.barFill.style.width = `${this.progress * 100}%`;
  }

  destroy() { this.root.remove(); this.state = 'gone'; }

  /* ---------- interno ---------- */
  #go(state) { this.state = state; this.t = 0; }

  #buildDom() {
    const k = this.width / this.fw;
    const root = el('div', 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;');
    root.className = 'task-machine';

    const shadow = el('div',
      `position:absolute;left:${-this.width * 0.4}px;top:${-this.height * 0.12}px;width:${this.width * 0.8}px;` +
      `height:${this.height * 0.2}px;border-radius:50%;background:rgba(0,0,0,.35);filter:blur(3px);`);

    const sprite = el('div',
      `position:absolute;left:${-this.width / 2}px;top:${-this.height}px;width:${this.width}px;height:${this.height}px;` +
      `background-image:url("${this.sheet}");background-repeat:no-repeat;` +
      `background-size:${this.cols * this.fw * k}px auto;transform-origin:50% 100%;pointer-events:auto;cursor:pointer;`);

    // oznaka kompleksnosti: "⚙ 9/15"
    const d = complexityColor(this.complexity);
    const badge = el('div',
      `position:absolute;left:0;top:${-this.height - 12}px;transform:translate(-50%,-100%);white-space:nowrap;` +
      `background:${d.color};color:${d.dark};font:700 13px/1 system-ui,sans-serif;padding:5px 9px;` +
      `border:2.5px solid #1b1b2f;border-radius:9px;box-shadow:0 3px 0 #1b1b2f;transition:opacity .2s;`);
    badge.innerHTML = (this.label ? `<b style="margin-right:6px">${this.label}</b>` : '') +
      `⚙ ${this.complexity}<span style="opacity:.6;font-weight:600">/${MAX_COMPLEXITY}</span>`;
    badge.title = `Kompleksnost ${this.complexity} od ${MAX_COMPLEXITY}`;

    const alert = el('div',
      `position:absolute;left:${this.width * 0.36}px;top:${-this.height - 4}px;width:24px;height:24px;` +
      `border-radius:50%;background:#EF4B4B;border:2.5px solid #1b1b2f;color:#fff;` +
      `font:800 15px/19px system-ui,sans-serif;text-align:center;transition:opacity .2s;`);
    alert.textContent = '!';

    const bar = el('div',
      `position:absolute;left:${-this.width * 0.35}px;top:${-this.height - 8}px;width:${this.width * 0.7}px;height:10px;` +
      `background:#1b1b2f;border-radius:6px;padding:2px;transition:opacity .2s;`);
    const barFill = el('div', `height:100%;width:0;border-radius:4px;background:${d.color};`);
    bar.appendChild(barFill);

    root.append(shadow, sprite, badge, alert, bar);
    this.stage.appendChild(root);
    Object.assign(this, { root, sprite, badge, alert, bar, barFill });
  }

  #floatText(text) {
    const t = el('div',
      `position:absolute;left:${this.x}px;top:${this.y - this.height - 10}px;transform:translate(-50%,0);` +
      `font:800 18px system-ui,sans-serif;color:#7CF29A;text-shadow:0 2px 0 #1b1b2f,0 0 6px #000;` +
      `pointer-events:none;z-index:99999;transition:transform 1.1s ease-out, opacity 1.1s ease-in;`);
    t.textContent = text;
    this.stage.appendChild(t);
    requestAnimationFrame(() => { t.style.transform = 'translate(-50%,-50px)'; t.style.opacity = '0'; });
    setTimeout(() => t.remove(), 1200);
  }

  #sparks(n, color) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const r = 40 + Math.random() * 40;
      const s = el('div',
        `position:absolute;left:${this.x}px;top:${this.y - this.height * 0.5}px;width:8px;height:8px;` +
        `border-radius:50%;background:${color};box-shadow:0 0 6px ${color};pointer-events:none;z-index:99999;` +
        `transition:transform .6s cubic-bezier(.2,.8,.3,1), opacity .6s ease-in;`);
      this.stage.appendChild(s);
      requestAnimationFrame(() => {
        s.style.transform = `translate(${Math.cos(a) * r}px, ${Math.sin(a) * r}px) scale(.3)`;
        s.style.opacity = '0';
      });
      setTimeout(() => s.remove(), 650);
    }
  }
}

function el(tag, css) { const e = document.createElement(tag); e.style.cssText = css; return e; }
