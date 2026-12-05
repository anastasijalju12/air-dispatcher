/**
 * Agent personalities: short lines and a signature celebration. Purely cosmetic,
 * no effect on the rules or the score.
 */
import type { AgentId } from '../../shared/rules';

export type Cheer = 'jump' | 'spin' | 'twinkle' | 'hop';

interface Personality {
  /** Said when sent to a bug. */
  go: string[];
  /** Said when a bug is solved. */
  done: string[];
  /** Said when sent to a malicious task. */
  trapped: string[];
  /** Said while idle when bugs are waiting. */
  bored: string[];
  cheer: Cheer;
}

export const PERSONALITIES: Record<AgentId, Personality> = {
  chatgpt: {
    go: ['On it!', 'Sure thing!', 'Happy to help!'],
    done: ['Done and done!', 'Fixed it!', 'Anything else?'],
    trapped: ["I can't help with that!", 'Whoa, nope!'],
    bored: ['Need anything?', 'Ready when you are!'],
    cheer: 'spin',
  },
  junie: {
    go: ['Planning…', 'Running tests first!', "Let's build it!"],
    done: ['All tests green!', 'Build passed!', 'Shipped!'],
    trapped: ['That breaks the build!', 'Rollback!'],
    bored: ['Tests are idle…', 'Give me a task!'],
    cheer: 'hop',
  },
  claude: {
    go: ['Let me think…', 'Good one, on it.', 'Reading the code…'],
    done: ['Solved, with tests!', 'Nice, that was tricky.', 'Fixed and explained!'],
    trapped: ["I'd rather not do that…", 'That looks unsafe!'],
    bored: ['Thinking about bugs…', 'Anything for me?'],
    cheer: 'jump',
  },
  gemini: {
    go: ['Searching…', 'Looking into it!', 'Analyzing!'],
    done: ['Sparkling clean!', 'Got it!', 'Optimized!'],
    trapped: ['Hmm, that looks off!', 'Not a good idea!'],
    bored: ['Scanning for bugs…', 'Waiting for input…'],
    cheer: 'twinkle',
  },
};

export function line(id: AgentId, kind: 'go' | 'done' | 'trapped' | 'bored'): string {
  const lines = PERSONALITIES[id][kind];
  return lines[Math.floor(Math.random() * lines.length)];
}
