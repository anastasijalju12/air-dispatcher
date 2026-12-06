/**
 * How a problem looks: a transparent cube spinning slowly inside a glowing ring, floating gently.
 * Color by difficulty (green = easy, yellow = medium, orange = hard); malicious tasks are a blinking red cube.
 * Used by the game screen and by the how-to-play intro, so both always look the same.
 * Styles: .card / .prob / .cube in style.css.
 */
import type { ComplexityLevel, TaskKind } from '../../shared/rules';
import { problemIcon } from './icons';

export interface ProblemLook {
  kind: TaskKind;
  level: ComplexityLevel;
  name: string;
  icon: string;
}

/** The cube with its halo, progress ring and icon: the card's `.prob` block. */
export function problemHtml(look: ProblemLook): string {
  return `<div class="prob">
     <div class="halo"></div>
     <svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle class="ring-track" cx="20" cy="20" r="18.5"/><circle class="ring-fill" cx="20" cy="20" r="18.5" pathLength="100"/></svg>
     <div class="cube-scene" aria-hidden="true"><div class="cube"><i class="f f1"></i><i class="f f2"></i><i class="f f3"></i><i class="f f4"></i><i class="f f5"></i><i class="f f6"></i></div></div>
     <span class="prob-icon">${problemIcon(look.name, look.icon)}</span>
   </div>`;
}

/** CSS classes of a card that shows this problem. */
export function problemCardClass(look: ProblemLook): string {
  return `card lvl-${look.level}${look.kind === 'malicious' ? ' mal' : ''}`;
}

/** Each problem floats and spins a little out of step with the others (stable per `seed`). */
export function styleProblem(el: HTMLElement, seed: number): void {
  el.style.setProperty('--phase', `${-((seed * 0.37) % 1) * 3}s`);
  el.style.setProperty('--spin-phase', `${-((seed * 0.61) % 1) * 8}s`);
}
