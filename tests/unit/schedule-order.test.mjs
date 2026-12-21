import test from 'node:test';
import assert from 'node:assert/strict';
import { prioritizeScheduleEntries } from '../../src/lib/schedule-order.js';

test('schedule prioritization puts valid times first, keeps chronology and leaves TBD last', () => {
  const entries = [
    { id: 'tbd', eventName: 'Group stage', startAtUtc: null },
    { id: 'later', eventName: 'Later final', startAtUtc: '2028-07-16T16:00:00.000Z', phase: 'Final' },
    { id: 'first', eventName: 'First preliminary', startAtUtc: '2028-07-15T16:00:00.000Z', phase: 'Preliminary' },
    { id: 'invalid', eventName: 'Invalid time', startAtUtc: 'not-a-date' }
  ];

  assert.deepEqual(
    prioritizeScheduleEntries(entries).map((entry) => entry.id),
    ['first', 'later', 'tbd', 'invalid']
  );
});

test('schedule prioritization prefers medal events only when start times tie', () => {
  const entries = [
    { id: 'preliminary', eventName: 'Preliminary', startAtUtc: '2028-07-15T16:00:00.000Z', phase: 'Preliminary' },
    { id: 'final', eventName: 'Final', startAtUtc: '2028-07-15T16:00:00.000Z', phase: 'Final' }
  ];

  assert.deepEqual(
    prioritizeScheduleEntries(entries).map((entry) => entry.id),
    ['final', 'preliminary']
  );
});
