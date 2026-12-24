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
let keepAwakeVideo = null;
let videoAwake = false;

export function wakeLockSupported() { return 'wakeLock' in navigator; }

/* ---------- 기기 · 실행 모드 판별 ----------
 * 아이패드 Safari는 데스크톱 UA(Macintosh)를 보내기도 해서 터치 포인트로 가른다.
 * 버전은 iPhone UA의 `OS 18_4` 또는 iPad Safari UA의 `Version/18.4`에서 읽는다(검출 실패 시 0). */
function isIOS() {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}
function iosVersion() {
  const ua = navigator.userAgent || '';
  const m = /OS (\d+)[._](\d+)/.exec(ua) || /Version\/(\d+)[._](\d+)/.exec(ua);
  return m ? Number(m[1]) * 100 + Number(m[2]) : 0;
}
export function isStandaloneApp() {
  return !!(navigator.standalone
    || window.matchMedia?.('(display-mode: standalone)').matches
    || window.matchMedia?.('(display-mode: fullscreen)').matches);
}

/* 12-24 화면 꺼짐 대응 (WebKit bug 254545):
 * iOS/iPadOS 18.4 미만 홈 화면 앱에서는 navigator.wakeLock.request('screen')이 잠금 객체를
 * 돌려주고도 화면이 그대로 꺼졌다(18.4에서 고침). 그래서 그 환경과 Wake Lock 자체가 없는
 * iOS(16.4 미만)에는 소리 없는 2초 영상(assets/keepawake.mp4)을 반복 재생하는
 * NoSleep 방식의 보조 장치를 함께 돌린다. */
function wakeLockCountsHere() {
  return !(isIOS() && isStandaloneApp() && iosVersion() < 1804);
}
export function screenAwakeAvailable() { return wakeLockSupported() || isIOS(); }
function videoFallbackNeeded() {
  if (!wanted || !isIOS()) return false;
  if (!wakeLockSupported()) return true;
  if (!wakeLockCountsHere()) return true;
  return !lock; // 18.4 이상에서는 Wake Lock이 실제로 잡혔을 때만 영상 보조를 안 쓴다
}

function ensureKeepAwakeVideo() {
  if (keepAwakeVideo) return keepAwakeVideo;
  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.setAttribute('aria-hidden', 'true');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.tabIndex = -1;
  video.src = './assets/keepawake.mp4?v=20261224';
  video.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:.01;pointer-events:none;z-index:-1;';
  // iOS 홈 화면 앱에서는 loop 속성이 먹지 않는 경우가 있어, 끝에 닿기 전에 처음으로 되돌려 계속 재생한다.
  video.addEventListener('timeupdate', () => {
    if (video.duration && video.currentTime > Math.min(1.5, video.duration * 0.6)) {
      try { video.currentTime = 0.01; } catch { /* seek refused */ }
    }
  });
  video.addEventListener('ended', () => { if (wanted) playKeepAwakeVideo(); });
  video.addEventListener('playing', () => { videoAwake = true; });
  video.addEventListener('pause', () => { videoAwake = false; });
  video.addEventListener('error', () => { videoAwake = false; });
  (document.body || document.documentElement).append(video);
  keepAwakeVideo = video;
  return video;
}

/** 사용자 터치 안에서 부르면 iOS에서도 재생이 허용된다(무음 영상). */
function playKeepAwakeVideo() {
  if (!videoFallbackNeeded() || document.visibilityState !== 'visible') return Promise.resolve(false);
  const video = ensureKeepAwakeVideo();
  if (!video.paused && !video.ended) { videoAwake = true; return Promise.resolve(true); }
  try { video.muted = true; video.playbackRate = 0.1; } catch { /* ignore */ }
  return Promise.resolve(video.play()).then(() => { videoAwake = true; return true; }).catch(() => { videoAwake = false; return false; });
}

/** Keep the screen on while wanted. Browsers drop the lock when the page is hidden, so it is retaken on return. */
export async function keepScreenOn(on) {
  wanted = on;
  if (!on) {
    const held = lock; lock = null;
    try { await held?.release(); } catch { /* already gone */ }
    videoAwake = false;
    try { keepAwakeVideo?.pause(); } catch { /* not created */ }
    return false;
  }
  if (!wakeLockSupported() || lock || document.visibilityState !== 'visible') return !!lock;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
    return true;
  } catch { lock = null; return false; }
}
document.addEventListener('visibilitychange', () => { if (wanted && document.visibilityState === 'visible') keepScreenOn(true); });
export function screenLockHeld() { return !!lock; }
/** 화면이 실제로 꺼지지 않게 잡혀 있는지: 이 기기에서 통하는 Wake Lock 또는 무음 영상 보조 */
export function screenKeepAwakeHeld() { return (!!lock && wakeLockCountsHere()) || videoAwake; }

/**
 * Keep the screen on for as long as the app is open (not only while a timer runs).
 * Some browsers (Safari) only grant the lock after a tap, and some drop it silently,
 * so it is retaken on every tap/key and checked every few seconds.
 * On iPhone/iPad Home Screen apps where Wake Lock is ignored (before iOS 18.4) a silent video also loops.
 */
export function keepScreenOnWhileOpen(onChange = () => {}) {
  const retake = () => {
    // Wake Lock을 먼저 시도해 결과를 본 뒤에 무음 영상 보조가 필요한지 정한다.
    keepScreenOn(true).then(() => {
      if (lock && wakeLockCountsHere()) {
        videoAwake = false;
        try { keepAwakeVideo?.pause(); } catch { /* not created */ }
      }
      onChange();
      playKeepAwakeVideo().then(onChange);
    });
  };
  retake();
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
