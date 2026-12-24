import { generateSegments, calculateTotalSeconds } from './segments.js?v=20261224-polish';
import { createEngine } from './engine.js?v=20261224-polish';
import { cueBetween, nextPreview } from './cues.js?v=20261224-polish';
import { unlockAudio, playCue, setSoundOn, keepScreenOn, keepScreenOnWhileOpen, screenKeepAwakeHeld, screenAwakeAvailable, fullscreenSupported, inFullscreen, toggleFullscreen } from './device.js?v=20261224-polish';
import { EDIT_FIELDS, formatTime, parseTime, NEW_PRESET, allPresets, loadSaved, writeSaved, upsert, remove, presetFromForm, newId, loadSelected, saveSelected, loadSoundOn, saveSoundOn, loadSelection, saveSelection } from './store.js?v=20261224-polish';
import { allBlockPresets, loadSavedBlocks, writeSavedBlocks, upsertBlock, removeBlock, blockFromValues, generateBlockSegments, blockSummary, blockPreviewText } from './blocks.js?v=20261224-polish';

const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const memory = new Map();
const store = storage ?? { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)) };
let saved = loadSaved(store);
let savedBlocks = loadSavedBlocks(store);
let preset = loadSelected(store, allPresets(saved));
let blockPreset = allBlockPresets(savedBlocks)[0];
let mode = 'single';
const initialSelection = loadSelection(store);
if (initialSelection?.mode === 'blocks') {
  const found = allBlockPresets(savedBlocks).find(item => item.id === initialSelection.id);
  if (found) { mode = 'blocks'; blockPreset = found; }
} else if (initialSelection?.mode === 'single') {
  const found = allPresets(saved).find(item => item.id === initialSelection.id);
  if (found) preset = found;
}
const clock = () => Date.now();
let segments = mode === 'blocks' ? generateBlockSegments(blockPreset) : generateSegments(preset);
let engine = createEngine(segments, clock);
let last = engine.snapshot();
let editingId = null;
let editingBlockId = null;
let editingBlocks = [];
const labels = { prep: '준비', work: '운동', rest: '휴식', lapRest: '라운드 사이 휴식', setRest: '세트 사이 휴식', betweenRest: '중간휴식', cooldown: '쿨 다운' };
const find = id => document.getElementById(id);
const format = ms => {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
};
const summary = p => `준비 ${formatTime(p.prep)} · 운동 ${formatTime(p.work)} · 휴식 ${formatTime(p.rest)} · ${p.stations}종목${p.laps > 1 ? ` × ${p.laps}라운드` : ''} × ${p.sets}세트 · 세트 사이 ${formatTime(p.setRest)} · 쿨 다운 ${formatTime(p.cooldown)} · 총 ${format(calculateTotalSeconds(p) * 1000)}`;

/* ---------- timer ---------- */
const currentId = () => (mode === 'blocks' ? blockPreset.id : preset.id);
function select(id) {
  if (engine.snapshot().state !== 'idle') { fillPicker(); return; }
  const single = allPresets(saved).find(item => item.id === id);
  if (single) {
    mode = 'single'; preset = single;
    saveSelected(store, single.id);
    saveSelection(store, 'single', single.id);
  } else {
    const block = allBlockPresets(savedBlocks).find(item => item.id === id);
    if (!block) return;
    mode = 'blocks'; blockPreset = block;
    saveSelection(store, 'blocks', block.id);
  }
  reset();
}
function reset() {
  segments = mode === 'blocks' ? generateBlockSegments(blockPreset) : generateSegments(preset);
  engine = createEngine(segments, clock);
  last = engine.snapshot();
  fillPicker();
  render();
}
function fillPicker() {
  const picker = find('preset-picker');
  const group = (label, items) => {
    const g = document.createElement('optgroup');
    g.label = label;
    g.append(...items.map(item => new Option(item.name, item.id, false, item.id === currentId())));
    return g;
  };
  picker.replaceChildren(group('서킷 타이머', allPresets(saved)), group('블록 타이머', allBlockPresets(savedBlocks)));
  find('preset-name').textContent = mode === 'blocks' ? blockSummary(blockPreset) : summary(preset);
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
function renderBlockBar(s) {
  const seg = s.segment;
  const blocks = blockPreset.blocks;
  const total = blocks.length;
  if (seg.kind === 'betweenRest') {
    const nextBlock = blocks[seg.blockIndex];
    find('block-kicker').textContent = `블록 ${seg.blockIndex}/${total} 완료`;
    find('block-name').textContent = labels.betweenRest;
    find('block-rep-label').textContent = '회차';
    find('block-rep').textContent = `${seg.repIndex}/${seg.reps}`;
    find('block-next').textContent = nextBlock ? `다음 블록: ${blockPreviewText(nextBlock)}` : '';
    return;
  }
  const block = blocks[seg.blockIndex - 1];
  const nextBlock = blocks[seg.blockIndex];
  find('block-kicker').textContent = `블록 ${seg.blockIndex}/${total}`;
  find('block-name').textContent = block.name;
  find('block-rep-label').textContent = '회차';
  find('block-rep').textContent = `${seg.repIndex}/${seg.reps}`;
  find('block-next').textContent = nextBlock ? `다음 블록: ${blockPreviewText(nextBlock)}` : '마지막 블록';
}
/* 12-24 apple-design #13: 구간 전환의 비프·진동과 배경·숫자 상태 변경을 같은 프레임에 묶는다.
   화면(DOM)을 먼저 새 상태로 칠하고, 소리·진동은 그 프레임의 requestAnimationFrame에서 함께 시작한다.
   탭이 숨겨져 rAF가 멈추는 백그라운드일 때만 바로 재생한다. 음소거·초기화 안전장치는 device.js의 playCue 그대로. */
let cueFrame = 0;
let cuePending = null;
function playCueInFrame(cue) {
  if (!cue) return;
  if (document.hidden || typeof requestAnimationFrame !== 'function') { playCue(cue); return; }
  cuePending = cue;
  if (cueFrame) return;
  cueFrame = requestAnimationFrame(() => { cueFrame = 0; const pending = cuePending; cuePending = null; if (!document.hidden) playCue(pending); });   // 그새 탭이 숨겨졌으면 묵은 소리는 버린다
}
function render() {
  const s = engine.snapshot();
  const cue = cueBetween(last, s);
  last = s;
  paint(s);
  playCueInFrame(cue);
}
function paint(s) {
  const done = s.state === 'done';
  const blockMode = mode === 'blocks';
  find('timer-active').hidden = done;
  find('timer-result').hidden = !done;
  find('preset-picker').disabled = s.state !== 'idle';
  describeDevice();
  if (done) { find('result-time').textContent = format(s.elapsedMs); return; }
  const { kind } = s.segment;
  const phaseClass = kind === 'work' ? 'work' : kind === 'betweenRest' ? 'between' : (kind.endsWith('Rest') || kind === 'rest') ? 'rest' : kind;
  find('phase').className = `phase ${phaseClass}`;
  find('phase-label').textContent = `${labels[kind]}${s.state === 'paused' ? ' · 일시정지' : ''}`;
  find('segment-time').textContent = format(s.segmentRemainingMs);
  find('total-time').textContent = format(s.totalRemainingMs);
  find('timer-progress').value = s.progress;
  const idle = s.state === 'idle';
  find('start').hidden = !idle;
  for (const id of ['pause', 'skip', 'reset']) find(id).hidden = idle;
  find('pause').textContent = s.state === 'paused' ? '재개' : '일시정지';

  if (blockMode) {
    find('stat-sets').hidden = true;
    find('laps-box').hidden = true;
    find('stat-station').hidden = true;
    find('stat-block').hidden = false;
    find('block-count').textContent = `${s.segment.blockIndex}/${blockPreset.blocks.length}`;
    find('block-bar').hidden = false;
    find('timer-active').classList.add('is-block');
    renderBlockBar(s);
  } else {
    find('stat-sets').hidden = false;
    find('stat-block').hidden = true;
    find('block-bar').hidden = true;
    find('timer-active').classList.remove('is-block');
    const { stationIndex, lapIndex, setIndex } = s.segment;
    let laps = lapIndex ? preset.laps - lapIndex + 1 : preset.laps;
    let sets = setIndex ? preset.sets - setIndex + 1 : preset.sets;
    if (kind === 'lapRest') laps--;
    if (kind === 'setRest') sets--;
    if (kind === 'cooldown') laps = sets = 0;
    find('laps-box').hidden = preset.laps < 2;
    find('laps-left').textContent = laps;
    find('sets-left').textContent = sets;
    find('station').textContent = `${stationIndex ?? '—'}/${preset.stations}`;
  }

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

/* ---------- presets (단일 타이머) ---------- */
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

/* ---------- block presets (다단계 블록 타이머) ---------- */
const NEW_BLOCK = Object.freeze({
  name: '새 블록 타이머',
  blocks: Object.freeze([Object.freeze({ name: '블록 1', reps: 4, workSec: 10, restSec: 240, betweenRestSec: 0 })]),
});
const BLOCK_STEP_FIELDS = Object.freeze([
  Object.freeze({ field: 'reps', label: '반복수', kind: 'count', min: 1, max: 99, step: 1 }),
  Object.freeze({ field: 'workSec', label: '운동', kind: 'time', min: 1, max: 3600, step: 1 }),
  Object.freeze({ field: 'restSec', label: '회당 휴식', kind: 'time', min: 0, max: 3600, step: 10 }),
  Object.freeze({ field: 'betweenRestSec', label: '다음 블록 중간휴식', kind: 'time', min: 0, max: 3600, step: 60 }),
]);
const blockToForm = block => ({
  name: block.name,
  reps: String(block.reps),
  workSec: formatTime(block.workSec),
  restSec: formatTime(block.restSec),
  betweenRestSec: formatTime(block.betweenRestSec),
});
function showBlockMessage(text) { find('block-message').textContent = text; }
function updateBlockPreview() {
  try {
    const name = find('block-form').elements.name.value;
    find('block-preview').textContent = blockSummary(blockFromValues(name, editingBlocks, 'preview'));
  } catch (error) { find('block-preview').textContent = error.message; }
}
function makeBlockTextField(block, index) {
  const wrap = document.createElement('div');
  wrap.className = 'bfield bfield-name';
  const label = document.createElement('label');
  label.htmlFor = `bf-${index}-name`;
  label.textContent = '블록명';
  const input = document.createElement('input');
  input.id = `bf-${index}-name`;
  input.type = 'text';
  input.maxLength = 40;
  input.autocomplete = 'off';
  input.value = block.name;
  input.addEventListener('input', () => { block.name = input.value; updateBlockPreview(); });
  wrap.append(label, input);
  return wrap;
}
function makeBlockStepField(block, index, def) {
  const wrap = document.createElement('div');
  wrap.className = `bfield bfield-${def.field}`;
  const label = document.createElement('label');
  label.htmlFor = `bf-${index}-${def.field}`;
  label.textContent = def.label;
  const stepper = document.createElement('div');
  stepper.className = 'stepper';
  const input = document.createElement('input');
  input.id = `bf-${index}-${def.field}`;
  input.type = 'text';
  input.inputMode = def.kind === 'time' ? 'decimal' : 'numeric';
  input.autocomplete = 'off';
  input.className = 'big';
  input.value = block[def.field];
  input.setAttribute('aria-label', `${def.label}${def.kind === 'time' ? ' (초 또는 분:초)' : ''}`);
  const stepText = def.kind === 'time' ? `${def.step}초` : '1';
  const minus = document.createElement('button');
  minus.type = 'button'; minus.className = 'step'; minus.textContent = '−';
  minus.setAttribute('aria-label', `${def.label} ${stepText} 줄이기`);
  const plus = document.createElement('button');
  plus.type = 'button'; plus.className = 'step'; plus.textContent = '+';
  plus.setAttribute('aria-label', `${def.label} ${stepText} 늘리기`);
  const apply = delta => {
    const raw = input.value.trim();
    const now = def.kind === 'time' ? parseTime(raw) : (/^\d+$/.test(raw) ? Number(raw) : NaN);
    const base = Number.isFinite(now) ? now : def.min;
    const next = Math.min(def.max, Math.max(def.min, base + delta));
    input.value = def.kind === 'time' ? formatTime(next) : String(next);
    block[def.field] = input.value;
    updateBlockPreview();
  };
  minus.addEventListener('click', () => apply(-def.step));
  plus.addEventListener('click', () => apply(def.step));
  input.addEventListener('input', () => { block[def.field] = input.value; updateBlockPreview(); });
  if (def.kind === 'time') {
    input.addEventListener('blur', () => {
      const t = parseTime(input.value);
      if (Number.isInteger(t) && t >= def.min && t <= def.max) {
        input.value = formatTime(t);
        block[def.field] = input.value;
        updateBlockPreview();
      }
    });
  }
  stepper.append(minus, input, plus);
  wrap.append(label, stepper);
  return wrap;
}
function makeBlockRow(block, index) {
  const row = document.createElement('div');
  row.className = 'block-row';
  row.dataset.index = String(index);
  const head = document.createElement('div');
  head.className = 'block-row-head';
  const title = document.createElement('strong');
  title.className = 'block-row-title';
  title.textContent = `블록 ${index + 1}`;
  const tools = document.createElement('div');
  tools.className = 'block-row-tools';
  const tool = (act, text, aria, disabled = false) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'step'; button.dataset.act = act; button.textContent = text;
    button.setAttribute('aria-label', aria); button.disabled = disabled;
    return button;
  };
  tools.append(
    tool('up', '↑', `블록 ${index + 1} 위로 옮기기`, index === 0),
    tool('down', '↓', `블록 ${index + 1} 아래로 옮기기`, index === editingBlocks.length - 1),
    tool('remove', '삭제', `블록 ${index + 1} 삭제`),
  );
  head.append(title, tools);
  const fields = document.createElement('div');
  fields.className = 'block-fields';
  fields.append(makeBlockTextField(block, index));
  for (const def of BLOCK_STEP_FIELDS) fields.append(makeBlockStepField(block, index, def));
  row.append(head, fields);
  return row;
}
function renderBlockRows() {
  find('block-rows').replaceChildren(...editingBlocks.map((block, index) => makeBlockRow(block, index)));
}
function openBlockForm(source, id) {
  editingBlockId = id;
  const form = find('block-form');
  form.hidden = false;
  form.elements.name.value = id || source === NEW_BLOCK ? source.name : `${source.name} 복사`.slice(0, 80);
  editingBlocks = source.blocks.map(blockToForm);
  find('block-form-title').textContent = id ? '블록 타이머 수정' : '새 블록 타이머';
  showBlockMessage('');
  renderBlockRows();
  updateBlockPreview();
  form.scrollIntoView({ block: 'start' });
}
function renderBlockList() {
  const list = find('block-list');
  list.replaceChildren(...allBlockPresets(savedBlocks).map(item => {
    const li = document.createElement('li');
    const title = document.createElement('p'); title.className = 'preset-title'; title.textContent = item.name;
    const detail = document.createElement('p'); detail.className = 'note'; detail.textContent = blockSummary(item);
    const actions = document.createElement('div'); actions.className = 'controls';
    const use = document.createElement('button'); use.type = 'button'; use.textContent = '이 타이머 쓰기';
    use.addEventListener('click', () => { select(item.id); location.hash = '#timer'; });
    const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = item.builtin ? '복사해서 수정' : '수정';
    edit.addEventListener('click', () => openBlockForm(item, item.builtin ? null : item.id));
    actions.append(use, edit);
    if (!item.builtin) {
      const del = document.createElement('button'); del.type = 'button'; del.textContent = '삭제';
      del.addEventListener('click', () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = '한 번 더 누르면 삭제'; return; }
        savedBlocks = removeBlock(savedBlocks, item.id);
        if (!writeSavedBlocks(store, savedBlocks)) showBlockMessage('이 기기에 저장하지 못했습니다(사생활 보호 모드 등). 새로 고치면 사라집니다.');
        if (mode === 'blocks' && blockPreset.id === item.id && engine.snapshot().state === 'idle') select(allBlockPresets(savedBlocks)[0].id);
        renderBlockList(); fillPicker();
      });
      actions.append(del);
    }
    li.append(title, detail, actions);
    return li;
  }));
}
function buildBlockEditor() {
  const form = find('block-form');
  form.elements.name.addEventListener('input', updateBlockPreview);
  find('block-add').addEventListener('click', () => {
    editingBlocks.push({
      name: `블록 ${editingBlocks.length + 1}`, reps: '4',
      workSec: formatTime(10), restSec: formatTime(240), betweenRestSec: formatTime(0),
    });
    renderBlockRows();
    updateBlockPreview();
  });
  find('block-rows').addEventListener('click', event => {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const row = button.closest('.block-row');
    const index = Number(row?.dataset.index);
    if (!Number.isInteger(index)) return;
    const act = button.dataset.act;
    if (act === 'up' && index > 0) {
      [editingBlocks[index - 1], editingBlocks[index]] = [editingBlocks[index], editingBlocks[index - 1]];
    } else if (act === 'down' && index < editingBlocks.length - 1) {
      [editingBlocks[index + 1], editingBlocks[index]] = [editingBlocks[index], editingBlocks[index + 1]];
    } else if (act === 'remove') {
      editingBlocks.splice(index, 1);
    } else return;
    renderBlockRows();
    updateBlockPreview();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    try {
      const next = blockFromValues(form.elements.name.value, editingBlocks, editingBlockId ?? newId());
      savedBlocks = upsertBlock(savedBlocks, next);
      const ok = writeSavedBlocks(store, savedBlocks);
      editingBlockId = next.id;
      renderBlockList();
      if (engine.snapshot().state === 'idle') select(next.id); else fillPicker();
      showBlockMessage(ok ? `저장했습니다. 타이머에서 「${next.name}」이 선택돼 있습니다.` : '이 기기에 저장하지 못했습니다(사생활 보호 모드 등). 지금 화면에서는 쓸 수 있지만 새로 고치면 사라집니다.');
    } catch (error) { showBlockMessage(error.message); }
  });
  find('block-close').addEventListener('click', () => { form.hidden = true; editingBlockId = null; });
  find('new-block-preset').addEventListener('click', () => openBlockForm(NEW_BLOCK, null));
}

/* ---------- wiring ---------- */
/* 12-24 apple-design #1: iOS Safari는 빈 touchstart 리스너가 있어야 :active(누르는 순간 반응)를 칠한다 */
document.addEventListener('touchstart', () => {}, { passive: true });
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
buildBlockEditor();
renderList();
renderBlockList();
fillPicker();
setInterval(render, 200);
document.addEventListener('visibilitychange', render);
render();
