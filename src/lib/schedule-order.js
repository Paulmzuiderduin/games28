import { isMedalEvent } from './schedule-events.js';

function startTime(entry) {
  if (!entry?.startAtUtc) return null;
  const timestamp = Date.parse(entry.startAtUtc);
  return Number.isFinite(timestamp) ? timestamp : null;
}

/** Keep the chronological schedule useful by putting unknown times last. */
export function prioritizeScheduleEntries(entries) {
  return (entries || [])
    .map((entry, index) => ({ entry, index, start: startTime(entry) }))
    .sort((left, right) => {
      if ((left.start === null) !== (right.start === null)) return left.start === null ? 1 : -1;
      if (left.start !== null && left.start !== right.start) return left.start - right.start;
      if (left.start !== null && isMedalEvent(left.entry) !== isMedalEvent(right.entry)) {
        return isMedalEvent(left.entry) ? -1 : 1;
      }
      return left.index - right.index;
    })
    .map(({ entry }) => entry);
}
