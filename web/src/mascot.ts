/**
 * Original 2D robot mascots (no company logos). One SVG per agent with three
 * views: front (moving down / standing), back (moving up) and side (moving
 * left/right; left is the mirrored right view). The body shape follows the
 * class: heavy = big and stocky, light = small and slim.
 */
import { AGENTS, type AgentClass, type AgentId } from '../../shared/rules';

export type MascotView = 'front' | 'back' | 'side';

interface Shape {
  headW: number;
  headH: number;
  bodyW: number;
  bodyH: number;
  legH: number;
  limb: number;
  armL: number;
}

const SHAPES: Record<AgentClass, Shape> = {
  light: { headW: 32, headH: 25, bodyW: 24, bodyH: 27, legH: 34, limb: 5, armL: 25 },
  balanced: { headW: 40, headH: 27, bodyW: 36, bodyH: 31, legH: 24, limb: 7, armL: 26 },
  heavy: { headW: 50, headH: 28, bodyW: 58, bodyH: 38, legH: 15, limb: 11, armL: 28 },
};

function shade(hex: string, factor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(Math.min(255, Math.max(0, v * factor)));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function antenna(id: AgentId, x: number, top: number, color: string, glow: string): string {
  const stem = (ax: number) => `<line x1="${ax}" y1="${top}" x2="${ax}" y2="${top - 8}" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>`;
  switch (id) {
    case 'codex':
      return `${stem(x)}<circle cx="${x}" cy="${top - 11}" r="3.6" fill="none" stroke="${glow}" stroke-width="2.2"/>`;
    case 'junie':
      return `${stem(x)}<ellipse cx="${x + 3}" cy="${top - 11}" rx="5" ry="2.8" transform="rotate(-30 ${x + 3} ${top - 11})" fill="${glow}"/>`;
    case 'claude': {
      const cy = top - 12;
      const p = (a: number, r: number) => `${x + Math.cos(a) * r},${cy + Math.sin(a) * r}`;
      const pts = Array.from({ length: 8 }, (_, i) => p((i * Math.PI) / 4, i % 2 ? 1.6 : 5)).join(' ');
      return `${stem(x)}<polygon points="${pts}" fill="${glow}"/>`;
    }
    case 'copilot':
      return (
        `<line x1="${x - 7}" y1="${top}" x2="${x - 10}" y2="${top - 8}" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>` +
        `<line x1="${x + 7}" y1="${top}" x2="${x + 10}" y2="${top - 8}" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>` +
        `<circle cx="${x - 10}" cy="${top - 10}" r="3" fill="${glow}"/><circle cx="${x + 10}" cy="${top - 10}" r="3" fill="${glow}"/>`
      );
  }
}

function geometry(cls: AgentClass) {
  const s = SHAPES[cls];
  const cx = 50;
  const ground = 117;
  const legTop = ground - s.legH;
  const bodyTop = legTop + 2 - s.bodyH;
  const headTop = bodyTop - 3 - s.headH;
  return { s, cx, ground, legTop, bodyTop, headTop };
}

function leg(x: number, top: number, s: Shape, fill: string, cls: string): string {
  const footW = s.limb + 6;
  return `<g class="limb leg ${cls}"><rect x="${x}" y="${top}" width="${s.limb}" height="${s.legH - 2}" rx="${s.limb / 2}" fill="${fill}"/><rect x="${x + s.limb / 2 - footW / 2}" y="${top + s.legH - 5}" width="${footW}" height="5" rx="2.5" fill="${fill}"/></g>`;
}

function arm(x: number, top: number, s: Shape, fill: string, cls: string): string {
  return `<g class="limb arm ${cls}"><rect x="${x}" y="${top}" width="${s.limb}" height="${s.armL}" rx="${s.limb / 2}" fill="${fill}"/><circle cx="${x + s.limb / 2}" cy="${top + s.armL}" r="${s.limb / 2 + 1.5}" fill="${fill}"/></g>`;
}

function frontView(id: AgentId, cls: AgentClass, main: string, dark: string, glow: string): string {
  const { s, cx, legTop, bodyTop, headTop } = geometry(cls);
  const legOff = s.bodyW * 0.22;
  return `<g class="v v-front">
    ${leg(cx - legOff - s.limb / 2, legTop, s, dark, 'leg-a')}
    ${leg(cx + legOff - s.limb / 2, legTop, s, dark, 'leg-b')}
    ${arm(cx - s.bodyW / 2 - s.limb + 1, bodyTop + 3, s, dark, 'arm-a')}
    ${arm(cx + s.bodyW / 2 - 1, bodyTop + 3, s, dark, 'arm-b')}
    <rect x="${cx - s.bodyW / 2}" y="${bodyTop}" width="${s.bodyW}" height="${s.bodyH}" rx="8" fill="${main}"/>
    <rect x="${cx - s.bodyW * 0.28}" y="${bodyTop + s.bodyH * 0.3}" width="${s.bodyW * 0.56}" height="${s.bodyH * 0.42}" rx="4" fill="${dark}" opacity=".55"/>
    <circle class="core" cx="${cx}" cy="${bodyTop + s.bodyH * 0.51}" r="${Math.max(3, s.bodyW * 0.09)}" fill="${glow}"/>
    ${antenna(id, cx, headTop, dark, glow)}
    <rect x="${cx - s.headW / 2}" y="${headTop}" width="${s.headW}" height="${s.headH}" rx="9" fill="${main}"/>
    <rect x="${cx - s.headW / 2 + 4}" y="${headTop + 5}" width="${s.headW - 8}" height="${s.headH - 11}" rx="6" fill="#11111b"/>
    <g class="eyes"><circle cx="${cx - s.headW * 0.18}" cy="${headTop + s.headH * 0.45}" r="3.2" fill="#8ff6ff"/><circle cx="${cx + s.headW * 0.18}" cy="${headTop + s.headH * 0.45}" r="3.2" fill="#8ff6ff"/></g>
  </g>`;
}

function backView(id: AgentId, cls: AgentClass, main: string, dark: string, glow: string): string {
  const { s, cx, legTop, bodyTop, headTop } = geometry(cls);
  const legOff = s.bodyW * 0.22;
  return `<g class="v v-back">
    ${leg(cx - legOff - s.limb / 2, legTop, s, dark, 'leg-a')}
    ${leg(cx + legOff - s.limb / 2, legTop, s, dark, 'leg-b')}
    ${arm(cx - s.bodyW / 2 - s.limb + 1, bodyTop + 3, s, dark, 'arm-b')}
    ${arm(cx + s.bodyW / 2 - 1, bodyTop + 3, s, dark, 'arm-a')}
    <rect x="${cx - s.bodyW / 2}" y="${bodyTop}" width="${s.bodyW}" height="${s.bodyH}" rx="8" fill="${main}"/>
    <rect x="${cx - s.bodyW * 0.34}" y="${bodyTop + 4}" width="${s.bodyW * 0.68}" height="${s.bodyH - 9}" rx="5" fill="${dark}"/>
    <line x1="${cx - s.bodyW * 0.2}" y1="${bodyTop + 10}" x2="${cx + s.bodyW * 0.2}" y2="${bodyTop + 10}" stroke="${main}" stroke-width="2" stroke-linecap="round" opacity=".7"/>
    <line x1="${cx - s.bodyW * 0.2}" y1="${bodyTop + 16}" x2="${cx + s.bodyW * 0.2}" y2="${bodyTop + 16}" stroke="${main}" stroke-width="2" stroke-linecap="round" opacity=".7"/>
    <circle cx="${cx}" cy="${bodyTop + s.bodyH - 9}" r="2.4" fill="${glow}"/>
    ${antenna(id, cx, headTop, dark, glow)}
    <rect x="${cx - s.headW / 2}" y="${headTop}" width="${s.headW}" height="${s.headH}" rx="9" fill="${main}"/>
    <rect x="${cx - s.headW / 2 + 6}" y="${headTop + s.headH * 0.55}" width="${s.headW - 12}" height="3" rx="1.5" fill="${dark}"/>
  </g>`;
}

function sideView(id: AgentId, cls: AgentClass, main: string, dark: string, glow: string): string {
  const { s, cx, legTop, bodyTop, headTop } = geometry(cls);
  const bw = s.bodyW * 0.68;
  const hw = s.headW * 0.8;
  const darker = shade(dark, 0.75);
  return `<g class="v v-side">
    ${leg(cx - s.limb / 2 - 2, legTop, s, darker, 'leg-b')}
    ${arm(cx - s.limb / 2 - 1, bodyTop + 3, s, darker, 'arm-b')}
    ${leg(cx - s.limb / 2 + 2, legTop, s, dark, 'leg-a')}
    <rect x="${cx - bw / 2}" y="${bodyTop}" width="${bw}" height="${s.bodyH}" rx="8" fill="${main}"/>
    <rect x="${cx - bw / 2 - 3}" y="${bodyTop + 4}" width="5" height="${s.bodyH - 9}" rx="2" fill="${dark}"/>
    ${arm(cx - s.limb / 2 + 1, bodyTop + 3, s, dark, 'arm-a')}
    ${antenna(id, cx - 4, headTop, dark, glow)}
    <rect x="${cx - hw / 2}" y="${headTop}" width="${hw}" height="${s.headH}" rx="9" fill="${main}"/>
    <rect x="${cx}" y="${headTop + 5}" width="${hw / 2 - 3}" height="${s.headH - 11}" rx="5" fill="#11111b"/>
    <circle class="eyes" cx="${cx + hw * 0.3}" cy="${headTop + s.headH * 0.45}" r="3.2" fill="#8ff6ff"/>
  </g>`;
}

/** Full mascot SVG with all three views; CSS shows one view based on data-view on the parent. */
export function mascotSvg(id: AgentId, cls: AgentClass): string {
  const main = AGENTS[id].color;
  const dark = shade(main, 0.62);
  const glow = shade(main, 1.25);
  return `<svg class="mascot-svg" viewBox="0 0 100 120" aria-hidden="true" focusable="false">
    <ellipse class="shadow" cx="50" cy="117" rx="${SHAPES[cls].bodyW * 0.55 + 6}" ry="3.5" fill="#000" opacity=".35"/>
    <g class="bot">
      ${frontView(id, cls, main, dark, glow)}
      ${backView(id, cls, main, dark, glow)}
      ${sideView(id, cls, main, dark, glow)}
    </g>
  </svg>`;
}

/** A mascot element: <div class="mascot" data-view="front">svg</div>. */
export function mascotEl(id: AgentId, cls: AgentClass, extraClass = ''): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `mascot cls-${cls} ${extraClass}`.trim();
  el.dataset.view = 'front';
  el.style.setProperty('--agent', AGENTS[id].color);
  el.innerHTML = mascotSvg(id, cls);
  return el;
}

/** Sets view and facing; left is the mirrored side view. */
export function setMascotView(el: HTMLElement, view: MascotView, faceLeft = false): void {
  if (el.dataset.view !== view) el.dataset.view = view;
  el.classList.toggle('face-left', view === 'side' && faceLeft);
}
