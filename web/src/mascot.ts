/**
 * Agent mascots drawn from sprite sheets in web/public/agents/<id>.png.
 *
 * Each sheet is a 4x4 grid of square frames:
 *   row 0 = walking towards the viewer (front), row 1 = walking away (back),
 *   row 2 = walking right, row 3 = walking left; columns 0..3 = step frames.
 * CSS picks the row from data-view (+ face-left) and steps through the
 * columns while the parent is moving. Each agent has its own size and pace:
 * the fast walker is small and quick on its feet, the deep thinker big and slow.
 *
 * web/public/agents/<id>-work.png is the "working on a machine" animation:
 * 4 columns x 2 rows = 8 frames, the agent faces right. CSS switches to it
 * while the agent is solving (see .agent.solving in style.css).
 */
import { AGENTS, type AgentId } from '../../shared/rules';

export type MascotView = 'front' | 'back' | 'side';

/** URL of an agent's sprite sheet (served from web/public). */
export function spriteUrl(id: AgentId): string {
  return `/agents/${id}.png`;
}

/** URL of an agent's working animation sheet. */
export function workSpriteUrl(id: AgentId): string {
  return `/agents/${id}-work.png`;
}

/** URL of the platform the agent stands on at home. */
export function platformUrl(id: AgentId): string {
  return `/platforms/${id}.png`;
}

/** A mascot element: <div class="mascot" data-view="front"><div class="sprite"></div></div>. */
export function mascotEl(id: AgentId, extraClass = ''): HTMLDivElement {
  const info = AGENTS[id];
  const el = document.createElement('div');
  el.className = `mascot agent-${id} ${extraClass}`.trim();
  el.dataset.view = 'front';
  el.style.setProperty('--agent', info.color);
  // Step length follows walking speed: fast walkers take quick steps.
  el.style.setProperty('--step', `${(0.2 + 1.2 / info.walk).toFixed(2)}s`);
  el.style.setProperty('--work-sheet', `url("${workSpriteUrl(id)}")`);
  el.setAttribute('aria-hidden', 'true');

  const shadow = document.createElement('div');
  shadow.className = 'mascot-shadow';
  const bot = document.createElement('div');
  bot.className = 'bot';
  const sprite = document.createElement('div');
  sprite.className = 'sprite';
  sprite.style.backgroundImage = `url("${spriteUrl(id)}")`;
  bot.appendChild(sprite);
  el.append(shadow, bot);
  return el;
}

/** Sets view and facing; the side view uses the right or left row of the sheet. */
export function setMascotView(el: HTMLElement, view: MascotView, faceLeft = false): void {
  if (el.dataset.view !== view) el.dataset.view = view;
  el.classList.toggle('face-left', view === 'side' && faceLeft);
}

/**
 * The booth mascot dancing (web/public/mascot/dance.webp: 3 x 3 poses of 192 px).
 * It welcomes players in the intro and celebrates on the result screen. Styles: .dance-mascot.
 */
export function danceMascotEl(extraClass = ''): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `dance-mascot ${extraClass}`.trim();
  el.setAttribute('aria-hidden', 'true');
  return el;
}
