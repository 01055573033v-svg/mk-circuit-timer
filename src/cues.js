/** Pure cue decisions between two engine snapshots (no audio, no DOM).
 * 'go'    : a work segment just began (higher tone, long vibration) — also a block start
 * 'rest'  : a rest, betweenRest(중간휴식), prep or cooldown segment just began (lower tone)
 * 'count' : 5, 4, 3, 2, 1 seconds left in the current segment (short tick, every segment kind).
 *           A segment of 5 s or less ticks only after it began (a 5 s prep ticks at 4, 3, 2, 1).
 * 'done'  : the whole run finished
 * Only the latest boundary is cued, so a phone waking from sleep does not replay missed beeps. */
export const COUNT_FROM = 5;

export function cueBetween(previous, current) {
  if (!previous || !current) return null;
  if (current.state === 'done') return previous.state === 'done' ? null : 'done';
  if (current.state !== 'running') return null;
  if (previous.state === 'idle' || current.index !== previous.index) {
    return current.segment.kind === 'work' ? 'go' : 'rest';
  }
  const before = Math.ceil(previous.segmentRemainingMs / 1000);
  const now = Math.ceil(current.segmentRemainingMs / 1000);
  if (now < before && now >= 1 && now <= COUNT_FROM && now < current.segment.seconds) return 'count';
  return null;
}

const NEXT_LABELS = { prep: '준비', work: '운동', rest: '휴식', lapRest: '라운드 휴식', setRest: '세트 휴식', betweenRest: '중간휴식', cooldown: '쿨 다운' };

/** Preview band text for the segment after `index`: '다음: 운동 00:40', or '다음: 끝' on the last segment.
 * 블록 모드에서 다음 블록이 시작될 때는 블록 번호·이름을 앞에 붙인다: '다음: 블록 2 S.S · 운동 00:08'. */
export function nextPreview(segments, index) {
  const next = segments[index + 1];
  if (!next) return { kind: 'end', text: '다음: 끝' };
  const mm = String(Math.floor(next.seconds / 60)).padStart(2, '0'), ss = String(next.seconds % 60).padStart(2, '0');
  const current = segments[index];
  const blockStart = next.kind === 'work' && next.blockIndex && current?.blockIndex !== next.blockIndex;
  const prefix = blockStart ? `블록 ${next.blockIndex} ${next.blockName} · ` : '';
  return { kind: next.kind, text: `다음: ${prefix}${NEXT_LABELS[next.kind]} ${mm}:${ss}` };
}
