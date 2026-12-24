import { validatePreset, BUILTIN_PRESETS } from './presets.js?v=20261224-polish';

/** Device-local presets (localStorage). Pure apart from the injected storage object. */
export const STORAGE_KEY = 'mk-circuit-timer.presets.v1';
export const SELECTED_KEY = 'mk-circuit-timer.selected.v1';
export const SELECTION_KEY = 'mk-circuit-timer.selection.v2';
export const MAX_SAVED = 20;
export const SOUND_KEY = 'circuit-timer-sound';
/** 소리 켬/끔 저장값: 'off' 일 때만 끔(처음엔 켬). */
export function loadSoundOn(storage) { try { return storage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } }
export function saveSoundOn(storage, on) { try { storage.setItem(SOUND_KEY, on ? 'on' : 'off'); return true; } catch { return false; } }

/** The seven rows of the editor, in the coach's order. Laps stay 1 (each round = one pass of the stations); lap rest equals rest.
 * Time rows accept seconds ("90") or minutes:seconds ("1:30"). */
export const EDIT_FIELDS = Object.freeze([
  Object.freeze({ key: 'prep', label: '준비', kind: 'time', color: 'prep', min: 0, max: 3600 }),
  Object.freeze({ key: 'work', label: '운동', kind: 'time', color: 'work', min: 1, max: 3600 }),
  Object.freeze({ key: 'rest', label: '휴식', kind: 'time', color: 'rest', min: 0, max: 3600 }),
  Object.freeze({ key: 'stations', label: '종목', hint: '동작 수', kind: 'count', color: 'round', min: 1, max: 99 }),
  Object.freeze({ key: 'sets', label: '세트', hint: '반복 수', kind: 'count', color: 'cycle', min: 1, max: 99 }),
  Object.freeze({ key: 'setRest', label: '세트 사이 휴식', kind: 'time', color: 'setrest', min: 0, max: 3600 }),
  Object.freeze({ key: 'cooldown', label: '쿨 다운', kind: 'time', color: 'cooldown', min: 0, max: 3600 }),
]);

/** "90" → 90, "1:30" or "1.30" → 90 (phone number pads have a dot, not a colon). Returns NaN for anything else. */
export function parseTime(text) {
  const value = String(text ?? '').trim();
  if (/^\d{1,4}$/.test(value)) return Number(value);
  const match = /^(\d{1,2})[:.]([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}
export function formatTime(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export const NEW_PRESET = Object.freeze({
  name: '40/20 서킷', stations: 7, laps: 1, sets: 3,
  work: 40, rest: 20, lapRest: 20, setRest: 60, prep: 10, cooldown: 0,
});

export const BUILTINS = Object.freeze([
  Object.freeze({ id: 'builtin-4020', builtin: true, ...NEW_PRESET, name: '40/20 · 7종목 × 3세트' }),
  Object.freeze({ id: 'builtin-hs-4020-3x2', builtin: true, ...NEW_PRESET, laps: 3, sets: 2, setRest: 600, name: '고등부 40/20 · 7종목 × 3라운드 × 2세트(세트 사이 10분)' }),
  Object.freeze({ id: 'builtin-winter-2', builtin: true, ...BUILTIN_PRESETS[1], name: '동계 30/15 · 7종목 × 2라운드 × 2세트(중등)' }),
  Object.freeze({ id: 'builtin-winter-3', builtin: true, ...BUILTIN_PRESETS[1], sets: 3, name: '동계 30/15 · 7종목 × 2라운드 × 3세트(고등)' }),
  // 12-02 코치 확정 v02(12/10·17 ②안 → 12/24 고S만 ①안) — 연구 채팅 대조 보고 2장 기준.
  Object.freeze({ id: 'builtin-jump-2040', builtin: true, ...NEW_PRESET, stations: 5, sets: 2, work: 20, rest: 40, lapRest: 40, setRest: 120, name: '점프 20/40 · 5종목 × 2세트(저강도 · ②안)' }),
  Object.freeze({ id: 'builtin-ankle-hip-3', builtin: true, ...NEW_PRESET, stations: 4, sets: 1, work: 40, rest: 0, lapRest: 0, setRest: 0, name: '발목·골반 준비 3분 · 40초 × 4' }),
  Object.freeze({ id: 'builtin-camp-a', builtin: true, ...NEW_PRESET, stations: 8, sets: 1, work: 40, rest: 20, lapRest: 20, setRest: 0, name: 'A 준비 v2 · 8동작' }),
  Object.freeze({ id: 'builtin-prep-a9', builtin: true, ...NEW_PRESET, stations: 9, sets: 1, work: 40, rest: 20, lapRest: 20, setRest: 0, name: 'A 준비 v2 · 40/20 × 9' }),
  Object.freeze({ id: 'builtin-jump-low-2040', builtin: true, ...NEW_PRESET, stations: 2, sets: 2, work: 20, rest: 40, lapRest: 40, setRest: 40, name: '점프 저강도 20/40' }),
  Object.freeze({ id: 'builtin-jump-pair-2030', builtin: true, ...NEW_PRESET, stations: 22, sets: 1, work: 20, rest: 30, lapRest: 30, setRest: 0, name: '점프 세트 2조 교대 20/30' }),
  Object.freeze({ id: 'builtin-camp-c', builtin: true, ...NEW_PRESET, stations: 7, sets: 2, work: 40, rest: 20, lapRest: 20, setRest: 60, cooldown: 180, name: '전지 C 맨몸 · 40/20 · 7종목 × 2세트' }),
]);

/** Build a preset from form values (strings or numbers). Throws with a Korean message when invalid. */
export function presetFromForm(values, id) {
  const name = String(values.name ?? '').trim();
  const preset = { name, laps: 1 };
  for (const { key, label, hint, kind, min, max } of EDIT_FIELDS) {
    const text = String(values[key] ?? '').trim();
    const number = kind === 'time' ? parseTime(text) : (/^\d{1,3}$/.test(text) ? Number(text) : NaN);
    if (!Number.isInteger(number) || number < min || number > max) {
      const range = kind === 'time' ? `${formatTime(min)}~${formatTime(max)}(초 또는 분:초)` : `${min}~${max}`;
      throw new RangeError(`${label}${hint ? `(${hint})` : ''}: ${range} 사이로 적어 주세요.`);
    }
    preset[key] = number;
  }
  preset.lapRest = preset.rest;
  if (!name) throw new TypeError('이름을 적어 주세요.');
  validatePreset(preset);
  return { id, ...preset };
}

function clean(item) {
  if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.startsWith('user-')) return null;
  try {
    const { id, name, stations, laps, sets, work, rest, lapRest, setRest, prep, cooldown } = item;
    const preset = { name, stations, laps, sets, work, rest, lapRest, setRest, prep, cooldown };
    validatePreset(preset);
    return { id, ...preset };
  } catch { return null; }
}

export function loadSaved(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.map(clean).filter(Boolean).slice(0, MAX_SAVED) : [];
  } catch { return []; }
}

/** Returns true when the write reached storage (private mode or a full disk can refuse it). */
export function writeSaved(storage, list) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED))); return true; } catch { return false; }
}

export function upsert(list, preset) {
  const index = list.findIndex(item => item.id === preset.id);
  if (index >= 0) return list.map((item, i) => (i === index ? preset : item));
  if (list.length >= MAX_SAVED) throw new RangeError(`저장은 ${MAX_SAVED}개까지입니다. 쓰지 않는 타이머를 지워 주세요.`);
  return [...list, preset];
}

export function remove(list, id) { return list.filter(item => item.id !== id); }

export function allPresets(saved) { return [...BUILTINS, ...saved]; }

export function newId(now = Date.now(), random = Math.random) {
  return `user-${now.toString(36)}-${Math.floor(random() * 1e6).toString(36)}`;
}

export function loadSelected(storage, list) {
  let id = null;
  try { id = storage.getItem(SELECTED_KEY); } catch { /* unavailable */ }
  return list.find(item => item.id === id) ?? list[0];
}
export function saveSelected(storage, id) { try { storage.setItem(SELECTED_KEY, id); } catch { /* unavailable */ } }
/** 통합 선택(단일 타이머 ↔ 블록 타이머): { mode: 'single' | 'blocks', id }. 예전 v1 키는 그대로 둔다. */
export function loadSelection(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(SELECTION_KEY) ?? 'null');
    return parsed && (parsed.mode === 'single' || parsed.mode === 'blocks') && typeof parsed.id === 'string' ? parsed : null;
  } catch { return null; }
}
export function saveSelection(storage, mode, id) { try { storage.setItem(SELECTION_KEY, JSON.stringify({ mode, id })); } catch { /* unavailable */ } }
