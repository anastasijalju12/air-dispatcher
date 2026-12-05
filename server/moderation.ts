/** Simple nickname moderation: length limits and a small word filter (English + Serbian). */
import { NICKNAME_MAX, NICKNAME_MIN, normalizeNickname } from '../shared/contract';

/** Matched anywhere inside the nickname. */
const BLOCKED_SUBSTRINGS = [
  'fuck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'bitch', 'asshole', 'rapist',
  'nazi', 'hitler', 'retard', 'pussy', 'penis', 'vagina', 'porn', 'dildo', 'jizz', 'wank',
  'kurac', 'kurc', 'picka', 'picku', 'pizda', 'jebem', 'jebi', 'jeban', 'jebo', 'jebe', 'peder', 'kurva', 'kurve',
  'govno', 'sranje', 'drolja', 'droca', 'sisa', 'supak', 'ustas', 'cetnik', 'balij',
];

/** Matched only as whole words. */
const BLOCKED_WORDS = ['ass', 'dick', 'cock', 'tits', 'sex', 'rape', 'kkk', 'jbg'];

function canonical(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // č -> c, š -> s, ž -> z
    .replace(/đ/g, 'dj')
    .replace(/[0@4]/g, (c) => (c === '0' ? 'o' : 'a'))
    .replace(/1|!|\|/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't');
}

export type NicknameCheck = { ok: true; nickname: string } | { ok: false; error: string };

export function checkNickname(raw: unknown): NicknameCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'Please enter a nickname.' };
  const nickname = normalizeNickname(raw);
  const length = [...nickname].length;
  if (length < NICKNAME_MIN) return { ok: false, error: `The nickname must have at least ${NICKNAME_MIN} characters.` };
  if (length > NICKNAME_MAX) return { ok: false, error: `The nickname can have at most ${NICKNAME_MAX} characters.` };
  if (/[<>\u0000-\u001f\u007f]/.test(nickname)) return { ok: false, error: 'The nickname contains characters that are not allowed.' };
  const flat = canonical(nickname);
  const squashed = flat.replace(/[^a-z]/g, '');
  const words = flat.split(/[^a-z]+/).filter(Boolean);
  if (BLOCKED_SUBSTRINGS.some((w) => squashed.includes(w)) || words.some((w) => BLOCKED_WORDS.includes(w))) {
    return { ok: false, error: 'Please choose a different nickname.' };
  }
  return { ok: true, nickname };
}
