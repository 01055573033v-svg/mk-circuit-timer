import { formatTime, parseTime } from './store.js?v=20261224-blocks';

/** 다단계(블록) 타이머: 블록을 순서대로 이어 실행한다.
 * 각 블록 = { name, reps, workSec, restSec, betweenRestSec }.
 * 한 회차 = 운동(workSec) → 회당 휴식(restSec). 마지막 회차 운동 뒤에는 회당 휴식 대신
 * 다음 블록이 있으면 betweenRestSec(중간휴식)으로 넘어가고, 마지막 블록이면 끝난다. */
export const BLOCK_STORAGE_KEY = 'mk-circuit-timer.blocks.v1';
export const MAX_SAVED_BLOCKS = 20;
export const MAX_BLOCK_NAME = 40;
export const BLOCK_LIMITS = Object.freeze({
  blocks: [1, 20], reps: [1, 99], workSec: [1, 3600], restSec: [0, 3600], betweenRestSec: [0, 3600],
});
for (const range of Object.values(BLOCK_LIMITS)) Object.freeze(range);
const BLOCK_FIELD_NAMES = Object.freeze({ reps: '반복수', workSec: '운동', restSec: '회당 휴식', betweenRestSec: '다음 블록 중간휴식' });

export const BLOCK_BUILTINS = Object.freeze([
  Object.freeze({
    id: 'builtin-block-hs-remond-combo', builtin: true, mode: 'blocks', name: '고등S 르몽드 복합',
    blocks: Object.freeze([
      Object.freeze({ name: 'Rolling→Jump', reps: 4, workSec: 10, restSec: 360, betweenRestSec: 600 }),
      Object.freeze({ name: 'S.S', reps: 4, workSec: 8, restSec: 240, betweenRestSec: 0 }),
    ]),
  }),
  Object.freeze({
    id: 'builtin-block-hs-remond-ss', builtin: true, mode: 'blocks', name: '고등S 르몽드 S.S',
    blocks: Object.freeze([
      Object.freeze({ name: 'S.S', reps: 6, workSec: 7, restSec: 240, betweenRestSec: 0 }),
    ]),
  }),
  Object.freeze({
    id: 'builtin-block-roller-spin8', builtin: true, mode: 'blocks', name: '평롤러 스핀 8초',
    blocks: Object.freeze([
      Object.freeze({ name: '평롤러', reps: 6, workSec: 8, restSec: 240, betweenRestSec: 0 }),
    ]),
  }),
]);

export function validateBlockPreset(preset) {
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) {
    throw new TypeError('블록 타이머 구성이 아닙니다.');
  }
  if (typeof preset.name !== 'string' || !preset.name.trim() || preset.name.length > 80) {
    throw new TypeError('이름은 공백이 아닌 1~80자여야 합니다.');
  }
  const { blocks } = preset;
  if (!Array.isArray(blocks) || blocks.length < BLOCK_LIMITS.blocks[0] || blocks.length > BLOCK_LIMITS.blocks[1]) {
    throw new RangeError(`블록은 ${BLOCK_LIMITS.blocks[0]}~${BLOCK_LIMITS.blocks[1]}개 사이로 적어 주세요.`);
  }
  blocks.forEach((block, i) => {
    const label = `블록 ${i + 1}`;
    if (!block || typeof block !== 'object' || Array.isArray(block)) throw new TypeError(`${label} 구성이 아닙니다.`);
    if (typeof block.name !== 'string' || !block.name.trim() || block.name.length > MAX_BLOCK_NAME) {
      throw new TypeError(`${label} 이름은 공백이 아닌 1~${MAX_BLOCK_NAME}자여야 합니다.`);
    }
    for (const field of ['reps', 'workSec', 'restSec', 'betweenRestSec']) {
      const [min, max] = BLOCK_LIMITS[field];
      const value = block[field];
      if (!Number.isInteger(value) || value < min || value > max) {
        throw new RangeError(`${label} ${BLOCK_FIELD_NAMES[field]}: ${min}~${max}${field === 'reps' ? '' : '초'} 사이로 적어 주세요.`);
      }
    }
  });
  return true;
}

/** Pure expansion into the segment list the existing engine takes.
 * work/rest carry blockIndex(1-based) · blockCount · blockName · repIndex(1-based) · reps;
 * betweenRest (중간휴식) carries the block that just finished. */
export function generateBlockSegments(preset) {
  validateBlockPreset(preset);
  const segments = [];
  const count = preset.blocks.length;
  preset.blocks.forEach((block, i) => {
    const blockIndex = i + 1;
    const shared = { blockIndex, blockCount: count, blockName: block.name, reps: block.reps };
    for (let rep = 1; rep <= block.reps; rep++) {
      segments.push({ kind: 'work', seconds: block.workSec, ...shared, repIndex: rep });
      if (rep < block.reps && block.restSec > 0) {
        segments.push({ kind: 'rest', seconds: block.restSec, ...shared, repIndex: rep });
      }
    }
    if (i < count - 1 && block.betweenRestSec > 0) {
      segments.push({ kind: 'betweenRest', seconds: block.betweenRestSec, ...shared, repIndex: block.reps });
    }
  });
  return segments;
}

export function blockTotalSeconds(preset) {
  validateBlockPreset(preset);
  let total = 0;
  preset.blocks.forEach((block, i) => {
    total += block.reps * block.workSec + (block.reps - 1) * block.restSec;
    if (i < preset.blocks.length - 1) total += block.betweenRestSec;
  });
  return total;
}

/** List / preview line: 블록1 Rolling→Jump 4회 × (운동 00:10 / 휴식 06:00) → 중간휴식 10:00 → … · 총 41:12 */
export function blockSummary(preset) {
  validateBlockPreset(preset);
  const parts = [];
  preset.blocks.forEach((block, i) => {
    parts.push(`블록${i + 1} ${block.name} ${block.reps}회 × (운동 ${formatTime(block.workSec)} / 휴식 ${formatTime(block.restSec)})`);
    if (i < preset.blocks.length - 1) parts.push(`중간휴식 ${formatTime(block.betweenRestSec)}`);
  });
  return `${parts.join(' → ')} · 총 ${formatTime(blockTotalSeconds(preset))}`;
}

/** Short preview of a block for the big next-block line: S.S · 4회 × 운동 00:08 / 휴식 04:00 */
export function blockPreviewText(block) {
  return `${block.name} · ${block.reps}회 × 운동 ${formatTime(block.workSec)} / 휴식 ${formatTime(block.restSec)}`;
}

/** Build a block preset from form values (strings or numbers). Throws a Korean message when invalid. */
export function blockFromValues(name, rows, id) {
  const presetName = String(name ?? '').trim();
  if (!presetName) throw new TypeError('이름을 적어 주세요.');
  if (presetName.length > 80) throw new TypeError('이름은 80자까지입니다.');
  if (!Array.isArray(rows) || rows.length < 1) throw new RangeError('블록을 하나 이상 추가해 주세요.');
  if (rows.length > BLOCK_LIMITS.blocks[1]) throw new RangeError(`블록은 ${BLOCK_LIMITS.blocks[1]}개까지입니다.`);
  const blocks = rows.map((row, i) => {
    const label = `블록 ${i + 1}`;
    const blockName = String(row?.name ?? '').trim();
    if (!blockName) throw new TypeError(`${label} 이름을 적어 주세요.`);
    if (blockName.length > MAX_BLOCK_NAME) throw new TypeError(`${label} 이름은 ${MAX_BLOCK_NAME}자까지입니다.`);
    const block = { name: blockName };
    for (const field of ['reps', 'workSec', 'restSec', 'betweenRestSec']) {
      const [min, max] = BLOCK_LIMITS[field];
      const text = String(row[field] ?? '').trim();
      const isTime = field !== 'reps';
      const number = isTime ? parseTime(text) : (/^\d{1,3}$/.test(text) ? Number(text) : NaN);
      if (!Number.isInteger(number) || number < min || number > max) {
        const range = isTime ? `${formatTime(min)}~${formatTime(max)}(초 또는 분:초)` : `${min}~${max}`;
        throw new RangeError(`${label} ${BLOCK_FIELD_NAMES[field]}: ${range} 사이로 적어 주세요.`);
      }
      block[field] = number;
    }
    return block;
  });
  const preset = { mode: 'blocks', name: presetName, blocks };
  validateBlockPreset(preset);
  return { id, ...preset };
}

function cleanBlockPreset(item) {
  if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.startsWith('user-')) return null;
  try {
    const blocks = Array.isArray(item.blocks) ? item.blocks.map(block => ({
      name: block?.name, reps: block?.reps, workSec: block?.workSec, restSec: block?.restSec, betweenRestSec: block?.betweenRestSec,
    })) : [];
    const preset = { mode: 'blocks', name: item.name, blocks };
    validateBlockPreset(preset);
    return { id: item.id, ...preset };
  } catch { return null; }
}

export function loadSavedBlocks(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(BLOCK_STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.map(cleanBlockPreset).filter(Boolean).slice(0, MAX_SAVED_BLOCKS) : [];
  } catch { return []; }
}

/** Returns true when the write reached storage (private mode or a full disk can refuse it). */
export function writeSavedBlocks(storage, list) {
  try { storage.setItem(BLOCK_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_BLOCKS))); return true; } catch { return false; }
}

export function upsertBlock(list, preset) {
  const index = list.findIndex(item => item.id === preset.id);
  if (index >= 0) return list.map((item, i) => (i === index ? preset : item));
  if (list.length >= MAX_SAVED_BLOCKS) throw new RangeError(`저장은 ${MAX_SAVED_BLOCKS}개까지입니다. 쓰지 않는 블록 타이머를 지워 주세요.`);
  return [...list, preset];
}

export function removeBlock(list, id) { return list.filter(item => item.id !== id); }

export function allBlockPresets(saved) { return [...BLOCK_BUILTINS, ...saved]; }
