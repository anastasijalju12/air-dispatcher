/**
 * Music and sound effects, played with Web Audio. Files live in web/public/sounds.
 *
 * Phones only allow sound after a tap: unlockAudio() runs on the first tap
 * anywhere on the page (and the "Start" button calls it too). Music asked for
 * before that tap starts as soon as it happens. Everything here fails silently:
 * the game works the same without sound.
 */
import { loadBinary } from './api';

export type SoundId = 'music-menu' | 'music-start' | 'music-fast' | 'solved' | 'game-over';

/** In download order: the intro (menu music) comes first. */
const FILES: Record<SoundId, string> = {
  'music-menu': '/sounds/music-menu.mp3',
  'music-start': '/sounds/music-start.mp3',
  'music-fast': '/sounds/music-fast.mp3',
  solved: '/sounds/solved.mp3',
  'game-over': '/sounds/game-over.mp3',
};

const MUSIC_VOLUME = 0.45;
const MUTE_KEY = 'air-dispatcher.muted';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buffers = new Map<SoundId, Promise<AudioBuffer | null>>();
let music: { id: SoundId; src: AudioBufferSourceNode; gain: GainNode } | null = null;
/** The music that should be playing (it may still be loading). */
let wantedMusic: SoundId | null = null;
let muted = readMuted();

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  // Pause the music while the phone shows another app or the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.visibilityState === 'hidden') void ctx.suspend().catch(() => undefined);
    else void ctx.resume().catch(() => undefined);
  });
  return ctx;
}

function decode(c: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // The callback form also works in older Safari, where decodeAudioData returns no promise.
  return new Promise((resolve, reject) => c.decodeAudioData(data, resolve, reject));
}

function buffer(id: SoundId): Promise<AudioBuffer | null> {
  let p = buffers.get(id);
  if (!p) {
    const c = context();
    p = c
      ? loadBinary(FILES[id])
          .then((data) => decode(c, data))
          .catch(() => {
            buffers.delete(id); // try again next time
            return null;
          })
      : Promise.resolve(null);
    buffers.set(id, p);
  }
  return p;
}

/** Starts downloading all sounds, so they are ready when needed, and unlocks audio on the first tap. */
export function preloadSounds(): void {
  for (const id of Object.keys(FILES) as SoundId[]) void buffer(id);
  unlockOnFirstTap();
}

let unlockListening = false;

/** Phones keep audio locked until a tap: unlock on the first one, wherever it lands. */
function unlockOnFirstTap(): void {
  if (unlockListening) return;
  unlockListening = true;
  const events = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
  const stop = () => {
    for (const e of events) document.removeEventListener(e, onTap, true);
  };
  const onTap = () => {
    if (ctx?.state === 'running') return stop();
    unlockAudio();
    // resume() is async: stop listening once the audio is really running.
    void ctx?.resume().then(() => ctx?.state === 'running' && stop()).catch(() => undefined);
  };
  for (const e of events) document.addEventListener(e, onTap, true);
}

/** Call from a tap / submit handler: phones keep audio locked until then. */
export function unlockAudio(): void {
  const c = context();
  if (!c) return;
  void c.resume().catch(() => undefined);
  try {
    // iOS also wants something to actually play inside the tap.
    const src = c.createBufferSource();
    src.buffer = c.createBuffer(1, 1, 22050);
    src.connect(c.destination);
    src.start(0);
  } catch {
    /* ignore */
  }
}

/** Plays a short effect. */
export function playSound(id: SoundId, volume = 1): void {
  if (!context()) return;
  void buffer(id).then((buf) => {
    if (!buf || !ctx || !master) return;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain).connect(master);
    src.start();
  });
}

/** Loops a music track, cross-fading from the one playing now. Does nothing if it already plays. */
export function playMusic(id: SoundId, fadeMs = 600): void {
  if (wantedMusic === id) return;
  wantedMusic = id;
  if (!context()) return;
  stopCurrentMusic(fadeMs);
  void buffer(id).then((buf) => {
    if (!buf || !ctx || !master || wantedMusic !== id || music) return;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(MUSIC_VOLUME, now + fadeMs / 1000);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(gain).connect(master);
    src.start();
    music = { id, src, gain };
  });
}

/** Fades the music out. */
export function stopMusic(fadeMs = 400): void {
  wantedMusic = null;
  stopCurrentMusic(fadeMs);
}

function stopCurrentMusic(fadeMs: number): void {
  if (!music || !ctx) return;
  const { src, gain } = music;
  music = null;
  const now = ctx.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);
  try {
    src.stop(now + fadeMs / 1000 + 0.05);
  } catch {
    /* already stopped */
  }
}

export function isMuted(): boolean {
  return muted;
}

const muteListeners = new Set<() => void>();

/**
 * A 🔊 / 🔇 button that turns all sound on and off (remembered on the phone).
 * Every such button on the page stays in sync.
 */
export function soundToggle(className: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  let wasConnected = false;
  const show = () => {
    // Forget buttons whose screen is gone.
    if (btn.isConnected) wasConnected = true;
    else if (wasConnected) muteListeners.delete(show);
    btn.textContent = muted ? '🔇' : '🔊';
    btn.setAttribute('aria-label', muted ? 'Sound off. Tap to turn it on.' : 'Sound on. Tap to turn it off.');
    btn.setAttribute('aria-pressed', String(muted));
  };
  show();
  muteListeners.add(show);
  btn.addEventListener('click', () => setMuted(!muted));
  return btn;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {
    /* private mode: the choice lasts until the page closes */
  }
  if (ctx && master) {
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(value ? 0 : 1, now);
  }
  for (const show of muteListeners) {
    show();
  }
}
