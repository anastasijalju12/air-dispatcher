/**
 * SpriteCharacter — lik iz sprite sheet-a, kreće se kao pingvin u Penguin Diner.
 *
 * Sprite sheet: mreža frejmova iste veličine.
 *   red 0 = hoda ka tebi (dole)
 *   red 1 = hoda od tebe (gore)
 *   red 2 = hoda desno
 *   red 3 = hoda levo
 *   kolone 0..3 = frejmovi koraka
 */
export class SpriteCharacter {
  constructor(stage, opts = {}) {
    this.stage = stage;
    this.sheet = opts.sheet;                       // putanja do PNG-a
    this.frame = opts.frame ?? 256;                // veličina jednog frejma u sheet-u
    this.cols = opts.cols ?? 4;
    this.rows = opts.rows ?? { down: 0, up: 1, right: 2, left: 3 };
    this.size = opts.size ?? 140;                  // visina na ekranu u px
    this.speed = opts.speed ?? 220;                // px/s
    this.stepLength = opts.stepLength ?? this.size * 0.22; // px puta po jednom frejmu
    this.x = opts.x ?? 200;
    this.y = opts.y ?? 300;
    this.bounds = opts.bounds ?? null;
    // opciono: animacija rada { sheet, frame, cols, count, fps, facing: 'right' }
    this.work = opts.work ?? null;
    this.working = false;

    this.dir = 'down';
    this.queue = [];
    this.target = null;
    this.frameIdx = 0;
    this.distAcc = 0;          // pređeni put -> sledeći frejm
    this.time = Math.random() * 10;
    this.squash = 0;
    this.jumpT = -1;

    this.#buildDom();
    this.render();
  }

  /* ---------- javni API ---------- */
  walkTo(x, y, onArrive) { this.queue.push({ ...this.#clamp(x, y), onArrive }); return this; }
  goNow(x, y, onArrive) { this.queue = []; this.target = null; return this.walkTo(x, y, onArrive); }
  face(dir) { this.dir = dir; this.render(); }
  celebrate() { this.jumpT = 0; }
  /** Pokreni/zaustavi animaciju rada (ako agent ima work sheet). */
  startWork() { this.working = true; this.workT = 0; this.render(); }
  stopWork() { this.working = false; this.render(); }
  get isBusy() { return this.target !== null || this.queue.length > 0; }

  update(dt) {
    this.time += dt;
    if (!this.target && this.queue.length) this.target = this.queue.shift();

    if (this.target) {
      const dx = this.target.x - this.x, dy = this.target.y - this.y;
      const dist = Math.hypot(dx, dy), step = this.speed * dt;

      // pravac: dominantna osa
      if (dist > 3) {
        if (Math.abs(dx) > Math.abs(dy)) this.dir = dx > 0 ? 'right' : 'left';
        else this.dir = dy > 0 ? 'down' : 'up';
      }

      if (dist <= step) {
        this.x = this.target.x; this.y = this.target.y;
        const done = this.target; this.target = null;
        this.frameIdx = 0; this.distAcc = 0; this.squash = 1;
        done.onArrive?.(this);
      } else {
        this.x += (dx / dist) * step; this.y += (dy / dist) * step;
        // frejm se menja po pređenom putu, ne po vremenu -> noge ne "klize"
        this.distAcc += step;
        while (this.distAcc >= this.stepLength) {
          this.distAcc -= this.stepLength;
          this.frameIdx = (this.frameIdx + 1) % this.cols;
        }
      }
    }

    this.squash = Math.max(0, this.squash - dt * 5);
    if (this.jumpT >= 0) {
      this.jumpT += dt / 0.55;
      if (this.jumpT >= 1) { this.jumpT = -1; this.squash = 1; }
    }
    this.render();
  }

  render() {
    const walking = this.target !== null;
    const showWork = this.working && this.work && !walking;
    this.sprite.style.visibility = showWork ? 'hidden' : 'visible';
    if (this.workSprite) this.workSprite.style.visibility = showWork ? 'visible' : 'hidden';
    if (showWork) {
      const w = this.work, kw = this.size / w.frame;
      const f = Math.floor(this.time * (w.fps ?? 10)) % w.count;
      const c = f % w.cols, r = Math.floor(f / w.cols);
      const flip = (w.facing ?? 'right') === 'right' ? (this.dir === 'left' ? -1 : 1) : (this.dir === 'right' ? -1 : 1);
      this.workSprite.style.backgroundPosition = `${-c * w.frame * kw}px ${-r * w.frame * kw}px`;
      this.workSprite.style.transform = `scaleX(${flip})`;
    }
    const row = this.rows[this.dir];
    const col = walking ? this.frameIdx : 0;     // stoji = prvi frejm
    const k = this.size / this.frame;            // faktor skaliranja

    this.sprite.style.backgroundPosition = `${-col * this.frame * k}px ${-row * this.frame * k}px`;

    // poskakivanje u ritmu koraka + disanje dok stoji
    const bob = walking ? -Math.abs(Math.sin((this.frameIdx + this.distAcc / this.stepLength) * Math.PI / 2)) * 3 : 0;
    const breathe = walking ? 0 : Math.sin(this.time * 2.4) * 0.02;
    const jumpY = this.jumpT >= 0 ? -Math.sin(this.jumpT * Math.PI) * this.size * 0.45 : 0;
    const sq = this.squash * 0.14;

    this.root.style.transform = `translate(${this.x}px, ${this.y}px)`;
    this.root.style.zIndex = Math.round(this.y);
    this.sprite.style.transform =
      `translateY(${bob + jumpY}px) scale(${1 + sq - breathe * 0.5}, ${1 - sq + breathe + (this.jumpT >= 0 ? 0.06 : 0)})`;

    const air = Math.min(1, -jumpY / (this.size * 0.45));
    this.shadow.style.transform = `translateX(-50%) scale(${1 - air * 0.4})`;
    this.shadow.style.opacity = String(0.35 - air * 0.15);
  }

  destroy() { this.root.remove(); }

  /* ---------- interno ---------- */
  #buildDom() {
    const k = this.size / this.frame;
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;will-change:transform;';

    const shadow = document.createElement('div');
    shadow.style.cssText =
      `position:absolute;left:0;top:${-this.size * 0.07}px;width:${this.size * 0.5}px;height:${this.size * 0.12}px;` +
      'border-radius:50%;background:#000;filter:blur(2px);';

    const sprite = document.createElement('div');
    sprite.style.cssText =
      `position:absolute;left:${-this.size / 2}px;top:${-this.size}px;width:${this.size}px;height:${this.size}px;` +
      `background-image:url("${this.sheet}");background-repeat:no-repeat;` +
      `background-size:${this.cols * this.frame * k}px auto;transform-origin:50% 100%;will-change:transform;`;

    root.append(shadow, sprite);
    let workSprite = null;
    if (this.work) {
      const w = this.work, kw = this.size / w.frame;
      workSprite = document.createElement('div');
      workSprite.style.cssText =
        `position:absolute;left:${-this.size / 2}px;top:${-this.size}px;width:${this.size}px;height:${this.size}px;` +
        `background-image:url("${w.sheet}");background-repeat:no-repeat;visibility:hidden;` +
        `background-size:${w.cols * w.frame * kw}px auto;transform-origin:50% 100%;`;
      root.appendChild(workSprite);
    }
    this.stage.appendChild(root);
    Object.assign(this, { root, shadow, sprite, workSprite });
  }

  #clamp(x, y) {
    const b = this.bounds; if (!b) return { x, y };
    return { x: Math.min(b.maxX, Math.max(b.minX, x)), y: Math.min(b.maxY, Math.max(b.minY, y)) };
  }
}

export function startLoop(characters) {
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    for (const c of characters) c.update(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
