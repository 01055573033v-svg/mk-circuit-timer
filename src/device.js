/** Browser-only helpers: self-made beeps, vibration and screen wake lock.
 * Every feature is optional; unsupported devices simply stay silent or let the screen sleep. */
const TONES = {
  go: [{ hz: 1320, ms: 450 }],
  rest: [{ hz: 660, ms: 350 }],
  count: [{ hz: 880, ms: 120 }],
  done: [{ hz: 880, ms: 200 }, { hz: 1100, ms: 200 }, { hz: 1320, ms: 500 }],
};
const PULSES = { go: [400], rest: [200, 100, 200], count: [60], done: [300, 100, 300, 100, 600] };

let audio = null;
let soundOn = true;

/** 소리 끔이면 모든 소리(시작음 · 카운트다운 · 완료음)를 내지 않는다. 진동은 그대로. */
export function setSoundOn(on) { soundOn = !!on; }

/** Must be called inside a tap (start / resume), as iOS Safari only unlocks audio from a user gesture. */
export function unlockAudio() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    audio ??= new Context();
    if (audio.state === 'suspended') audio.resume();
    const silent = audio.createBuffer(1, 1, 22050);
    const source = audio.createBufferSource();
    source.buffer = silent; source.connect(audio.destination); source.start(0);
    return true;
  } catch { return false; }
}

export function playCue(cue) {
  if (!cue) return;
  if (navigator.vibrate) { try { navigator.vibrate(PULSES[cue]); } catch { /* unsupported */ } }
  if (!audio || !soundOn) return;
  if (audio.state === 'suspended') audio.resume();
  let at = audio.currentTime + 0.01;
  for (const { hz, ms } of TONES[cue]) {
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = 'square'; osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.5, at + 0.01);
    gain.gain.setValueAtTime(0.5, at + ms / 1000 - 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
    osc.connect(gain).connect(audio.destination);
    osc.start(at); osc.stop(at + ms / 1000 + 0.02);
    at += ms / 1000 + 0.08;
  }
}

let lock = null;
let wanted = false;

export function wakeLockSupported() { return 'wakeLock' in navigator; }

/** Keep the screen on while wanted. Browsers drop the lock when the page is hidden, so it is retaken on return. */
export async function keepScreenOn(on) {
  wanted = on;
  if (!on) { const held = lock; lock = null; try { await held?.release(); } catch { /* already gone */ } return false; }
  if (!wakeLockSupported() || lock || document.visibilityState !== 'visible') return !!lock;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
    return true;
  } catch { lock = null; return false; }
}
document.addEventListener('visibilitychange', () => { if (wanted && document.visibilityState === 'visible') keepScreenOn(true); });
export function screenLockHeld() { return !!lock; }

/**
 * Keep the screen on for as long as the app is open (not only while a timer runs).
 * Some browsers (Safari) only grant the lock after a tap, and some drop it silently,
 * so it is retaken on every tap/key and checked every few seconds.
 */
export function keepScreenOnWhileOpen(onChange = () => {}) {
  const retake = () => { if (!lock) keepScreenOn(true).then(onChange); };
  keepScreenOn(true).then(onChange);
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, retake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => setTimeout(retake, 300));
  setInterval(retake, 5000);
}

/* ---------- full screen ---------- */
const root = () => document.documentElement;
export function fullscreenSupported() {
  return !!(root().requestFullscreen || root().webkitRequestFullscreen);
}
export function inFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
export async function toggleFullscreen() {
  try {
    if (inFullscreen()) await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
    else await (root().requestFullscreen?.({ navigationUI: 'hide' }) ?? root().webkitRequestFullscreen?.());
  } catch { /* refused: stay as is */ }
  return inFullscreen();
}
