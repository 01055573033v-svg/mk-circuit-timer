import { generateSegments, calculateTotalSeconds } from './segments.js?v=20261202-g3';
import { createEngine } from './engine.js';
import { cueBetween, nextPreview } from './cues.js?v=20261202-g3';
import { unlockAudio, playCue, setSoundOn, keepScreenOn, keepScreenOnWhileOpen, screenKeepAwakeHeld, screenAwakeAvailable, fullscreenSupported, inFullscreen, toggleFullscreen } from './device.js?v=20261224-ipadfs';
import { EDIT_FIELDS, formatTime, parseTime, NEW_PRESET, allPresets, loadSaved, writeSaved, upsert, remove, presetFromForm, newId, loadSelected, saveSelected, loadSoundOn, saveSoundOn } from './store.js?v=20261202-g3';

const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const memory = new Map();
const store = storage ?? { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)) };
let saved = loadSaved(store);
let preset = loadSelected(store, allPresets(saved));
const clock = () => Date.now();
let segments = generateSegments(preset);
let engine = createEngine(segments, clock);
let last = engine.snapshot();
let editingId = null;
const labels = { prep: '준비', work: '운동', rest: '휴식', lapRest: '라운드 사이 휴식', setRest: '세트 사이 휴식', cooldown: '쿨 다운' };
const find = id => document.getElementById(id);
const format = ms => {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};
const summary = p => `준비 ${formatTime(p.prep)} · 운동 ${formatTime(p.work)} · 휴식 ${formatTime(p.rest)} · ${p.stations}종목${p.laps > 1 ? ` × ${p.laps}라운드` : ''} × ${p.sets}세트 · 세트 사이 ${formatTime(p.setRest)} · 쿨 다운 ${formatTime(p.cooldown)} · 총 ${format(calculateTotalSeconds(p) * 1000)}`;

/* ---------- timer ---------- */
function select(id) {
  if (engine.snapshot().state !== 'idle') return;
  preset = allPresets(saved).find(item => item.id === id) ?? allPresets(saved)[0];
  saveSelected(store, preset.id);
  reset();
}
function reset() {
  segments = generateSegments(preset);
  engine = createEngine(segments, clock);
  last = engine.snapshot();
  fillPicker();
  render();
}
function fillPicker() {
  const picker = find('preset-picker');
  picker.replaceChildren(...allPresets(saved).map(item => new Option(item.name, item.id, false, item.id === preset.id)));
  find('preset-name').textContent = summary(preset);
}
function describeDevice() {
  const awake = screenKeepAwakeHeld();
  const screen = awake ? '● 화면 켜짐 유지 중'
    : screenAwakeAvailable() ? '화면을 한 번 누르면 화면 켜짐 유지가 켜집니다'
    : '화면 켜짐 유지 미지원 · 기기 자동 잠금을 「안 함」으로 바꿔 주세요';
  const status = find('device-status');
  status.classList.toggle('awake', awake);
  status.textContent = `${screen} · 아이폰은 무음 스위치를 끄고 소리를 키워 주세요`;
}
function render() {
  const s = engine.snapshot();
  playCue(cueBetween(last, s));
  last = s;
  const done = s.state === 'done';
  find('timer-active').hidden = done;
  find('timer-result').hidden = !done;
  find('preset-picker').disabled = s.state !== 'idle';
  describeDevice();
  if (done) { find('result-time').textContent = format(s.elapsedMs); return; }
  const { kind, stationIndex, lapIndex, setIndex } = s.segment;
  let laps = lapIndex ? preset.laps - lapIndex + 1 : preset.laps;
  let sets = setIndex ? preset.sets - setIndex + 1 : preset.sets;
  if (kind === 'lapRest') laps--;
  if (kind === 'setRest') sets--;
  if (kind === 'cooldown') laps = sets = 0;
  find('laps-box').hidden = preset.laps < 2;
  find('laps-left').textContent = laps;
  find('sets-left').textContent = sets;
  find('station').textContent = `${stationIndex ?? '—'}/${preset.stations}`;
  find('phase').className = `phase ${kind.endsWith('Rest') || kind === 'rest' ? 'rest' : kind}`;
  find('phase-label').textContent = `${labels[kind]}${s.state === 'paused' ? ' · 일시정지' : ''}`;
  find('segment-time').textContent = format(s.segmentRemainingMs);
  find('total-time').textContent = format(s.totalRemainingMs);
  find('timer-progress').value = s.progress;
  const idle = s.state === 'idle';
  find('start').hidden = !idle;
  for (const id of ['pause', 'skip', 'reset']) find(id).hidden = idle;
  find('pause').textContent = s.state === 'paused' ? '재개' : '일시정지';
  const next = nextPreview(segments, s.index);
  const band = find('next-band');
  band.textContent = next.text;
  band.className = `next-band ${next.kind === 'work' || next.kind === 'prep' || next.kind === 'cooldown' ? next.kind : next.kind === 'end' ? 'end' : 'rest'}`;
}
const RESET_SECOND_TAP_MS = 600;
function confirmReset() {
  const button = find('reset');
  // 12-02 v02 G3: 두 번 눌러야 초기화. 첫 번째 뒤 0.6초 안의 두 번째(연속 터치 · 두 번 톡)는 세지 않는다.
  if (button.dataset.armed === '1') {
    if (Date.now() - Number(button.dataset.armedAt) < RESET_SECOND_TAP_MS) return false;
    delete button.dataset.armed; button.textContent = '초기화'; return true;
  }
  button.dataset.armed = '1'; button.dataset.armedAt = String(Date.now()); button.textContent = '한 번 더';
  setTimeout(() => { if (button.dataset.armed) { delete button.dataset.armed; button.textContent = '초기화'; } }, 3000);
  return false;
}

/* ---------- presets ---------- */
function renderList() {
  const list = find('preset-list');
  list.replaceChildren(...allPresets(saved).map(item => {
    const li = document.createElement('li');
    const title = document.createElement('p'); title.className = 'preset-title'; title.textContent = item.name;
    const detail = document.createElement('p'); detail.className = 'note'; detail.textContent = summary(item);
    const actions = document.createElement('div'); actions.className = 'controls';
    const use = document.createElement('button'); use.type = 'button'; use.textContent = '이 타이머 쓰기';
    use.addEventListener('click', () => { select(item.id); location.hash = '#timer'; });
    const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = item.builtin ? '복사해서 수정' : '수정';
    edit.addEventListener('click', () => openForm(item, item.builtin ? null : item.id));
    actions.append(use, edit);
    if (!item.builtin) {
      const del = document.createElement('button'); del.type = 'button'; del.textContent = '삭제';
      del.addEventListener('click', () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = '한 번 더 누르면 삭제'; return; }
        saved = remove(saved, item.id);
        if (!writeSaved(store, saved)) showMessage('이 기기에 저장하지 못했습니다(사생활 보호 모드 등). 새로 고치면 사라집니다.');
        if (preset.id === item.id && engine.snapshot().state === 'idle') select(allPresets(saved)[0].id);
        renderList(); fillPicker();
      });
      actions.append(del);
    }
    li.append(title, detail, actions);
    return li;
  }));
}
function openForm(source, id) {
  editingId = id;
  const form = find('preset-form');
  form.hidden = false;
  form.elements.name.value = id || source === NEW_PRESET ? source.name : `${source.name} 복사`.slice(0, 80);
  for (const { key, kind } of EDIT_FIELDS) form.elements[key].value = kind === 'time' ? formatTime(source[key]) : source[key];
  find('form-title').textContent = id ? '타이머 수정' : '새 타이머';
  showMessage('');
  updatePreview();
  form.scrollIntoView({ block: 'start' });
}
function formValues() {
  const form = find('preset-form');
  return Object.fromEntries(['name', ...EDIT_FIELDS.map(f => f.key)].map(key => [key, form.elements[key].value]));
}
function updatePreview() {
  try { find('form-preview').textContent = summary(presetFromForm(formValues(), 'preview')); }
  catch (error) { find('form-preview').textContent = error.message; }
}
function showMessage(text) { find('form-message').textContent = text; }
function buildForm() {
  const box = find('form-fields');
  box.replaceChildren(...EDIT_FIELDS.map(({ key, label, hint, kind, color, min, max }, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    const dot = document.createElement('span'); dot.className = `dot c-${color}`; dot.setAttribute('aria-hidden', 'true');
    const name = document.createElement('label'); name.className = 'row-label'; name.htmlFor = `f-${key}`;
    name.textContent = `${'①②③④⑤⑥⑦'[i]} ${label}`;
    const small = document.createElement('small'); small.textContent = hint ?? (kind === 'time' ? '분:초' : ''); name.append(small);
    const input = document.createElement('input');
    Object.assign(input, { id: `f-${key}`, name: key, type: 'text', inputMode: kind === 'time' ? 'decimal' : 'numeric', autocomplete: 'off', required: true, className: 'big' });
    const step = 1;
    const bump = sign => {
      const now = kind === 'time' ? parseTime(input.value) : Number(input.value);
      const base = Number.isInteger(now) ? now : min;
      const next = Math.min(max, Math.max(min, base + sign * step));
      input.value = kind === 'time' ? formatTime(next) : String(next);
      updatePreview();
    };
    const minus = document.createElement('button'); minus.type = 'button'; minus.className = 'step'; minus.textContent = '−'; minus.setAttribute('aria-label', `${label} ${kind === 'time' ? '1초' : '1'} 줄이기`); minus.addEventListener('click', () => bump(-1));
    const plus = document.createElement('button'); plus.type = 'button'; plus.className = 'step'; plus.textContent = '+'; plus.setAttribute('aria-label', `${label} ${kind === 'time' ? '1초' : '1'} 늘리기`); plus.addEventListener('click', () => bump(1));
    if (kind === 'time') input.addEventListener('blur', () => { const t = parseTime(input.value); if (Number.isInteger(t) && t <= max) input.value = formatTime(t); });
    row.append(dot, name, minus, input, plus);
    return row;
  }));
  const form = find('preset-form');
  form.addEventListener('input', updatePreview);
  form.addEventListener('submit', event => {
    event.preventDefault();
    try {
      const next = presetFromForm(formValues(), editingId ?? newId());
      saved = upsert(saved, next);
      const ok = writeSaved(store, saved);
      editingId = next.id;
      renderList();
      if (engine.snapshot().state === 'idle') select(next.id); else fillPicker();
      showMessage(ok ? `저장했습니다. 타이머에서 「${next.name}」이 선택돼 있습니다.` : '이 기기에 저장하지 못했습니다(사생활 보호 모드 등). 지금 화면에서는 쓸 수 있지만 새로 고치면 사라집니다.');
    } catch (error) { showMessage(error.message); }
  });
  find('form-close').addEventListener('click', () => { form.hidden = true; editingId = null; });
  find('new-preset').addEventListener('click', () => openForm(NEW_PRESET, null));
}

/* ---------- wiring ---------- */
find('preset-picker').addEventListener('change', event => select(event.target.value));
find('start').addEventListener('click', () => { unlockAudio(); keepScreenOn(true).then(describeDevice); engine.start(); render(); });
find('pause').addEventListener('click', () => {
  const time = clock();
  unlockAudio();
  if (engine.snapshot(time).state === 'paused') { engine.resume(time); keepScreenOn(true).then(describeDevice); } else engine.pause(time);
  render();
});
find('skip').addEventListener('click', () => { engine.skip(); render(); });
find('reset').addEventListener('click', () => { if (confirmReset()) reset(); });
find('again').addEventListener('click', reset);
function describeFullscreen() {
  const on = inFullscreen();
  document.body.classList.toggle('fs', on);
  find('fullscreen').textContent = on ? '전체화면 끝' : '전체화면';
  find('fullscreen').setAttribute('aria-pressed', String(on));
}
find('fullscreen').addEventListener('click', async () => {
  if (!fullscreenSupported()) {
    find('device-status').textContent = '이 기기 브라우저는 전체화면 단추를 지원하지 않습니다 · 공유 → 「홈 화면에 추가」로 열면 상단바 없이 보입니다';
    return;
  }
  await toggleFullscreen();
  describeFullscreen();
});
for (const type of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(type, describeFullscreen);

/* ---------- 소리 켬/끔 (카운트다운 5·4·3·2·1 포함 모든 소리) ---------- */
let soundOn = loadSoundOn(store);
function describeSound() {
  setSoundOn(soundOn);
  find('sound').textContent = soundOn ? '소리 켬' : '소리 끔';
  find('sound').setAttribute('aria-pressed', String(soundOn));
}
find('sound').addEventListener('click', () => { soundOn = !soundOn; saveSoundOn(store, soundOn); if (soundOn) unlockAudio(); describeSound(); });
describeSound();
keepScreenOnWhileOpen(describeDevice);
buildForm();
renderList();
fillPicker();
setInterval(render, 200);
document.addEventListener('visibilitychange', render);
render();
