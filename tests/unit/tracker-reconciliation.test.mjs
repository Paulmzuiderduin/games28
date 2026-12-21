import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupeReviewQueue, reconcileConfirmedTrackerRecords } from '../../scripts/tracker-reconciliation.mjs';

const checkedAt = '2026-12-21T12:00:00.000Z';
const sources = [
  {
    id: 'if-shooting',
    qualificationSystemKey: 'shooting',
    url: 'https://www.issf-sports.org/competitions/olympic-qualification-data/quota-places/by-country',
    sourceTier: 'if',
    sport: 'Shooting',
    status: 'structured_live',
    qualificationEvents: [
      { key: 'air-rifle-men', label: '10m Air Rifle Men', sports: ['Shooting'] },
      { key: 'trap-women', label: 'Trap Women', sports: ['Shooting'] }
    ]
  }
];

function record(overrides = {}) {
  return {
    id: 'auto-tracker-ned-air-rifle',
    noc: 'NED',
    sport: 'Shooting',
    disciplines: ['10m Air Rifle Men'],
    subjectType: 'noc_quota',
    state: 'allocated',
    quotaCount: 1,
    teamSizeMax: null,
    athleteName: null,
    teamName: null,
    qualificationRoute: '2026 WCH, Doha (QAT)',
    sourceId: 'if-shooting',
    sourceTier: 'if',
    sourceUrl: sources[0].url,
    sourcePublishedAt: '2026-11-29T00:00:00.000Z',
    verifiedAt: checkedAt,
    sourceRecordType: 'structured_allocation',
    ...overrides
  };
}

function reconcile(records, existingRecords) {
  return reconcileConfirmedTrackerRecords({
    records,
    existingRecords,
    sources,
    checkedAt
  });
}

test('exact tracker duplicates never publish another record', () => {
  const result = reconcile(
    [record()],
    [
      record({
        id: 'verified-ned-air-rifle',
        state: 'earned',
        verifiedAt: '2026-12-01T00:00:00.000Z'
      })
    ]
  );

  assert.equal(result.records.length, 0);
  assert.equal(result.duplicates.length, 1);
  assert.deepEqual(result.duplicates[0].existingIds, ['verified-ned-air-rifle']);
  assert.equal(result.reviewQueue.length, 0);
});

test('stronger dated evidence can replace an exact weaker allocation', () => {
  const result = reconcile(
    [record({ state: 'selected' })],
    [
      record({
        id: 'verified-ned-air-rifle',
        state: 'allocated',
        verifiedAt: '2026-12-01T00:00:00.000Z'
      })
    ]
  );

  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].state, 'selected');
  assert.equal(result.duplicates.length, 0);
  assert.equal(result.reviewQueue.length, 0);
});

test('possible aggregate overlaps go to a stable review instead of double counting', () => {
  const incoming = record({
    id: 'auto-tracker-usa-air-rifle',
    noc: 'USA',
    qualificationRoute: '2026 CAT, Lima (PER)'
  });
  const aggregate = record({
    id: 'verified-usa-lima-aggregate',
    noc: 'USA',
    disciplines: ['Event TBD'],
    quotaCount: 8,
    qualificationRoute: '2026 CAT, Lima - 8 places',
    verifiedAt: '2026-12-01T00:00:00.000Z'
  });
  const first = reconcile([incoming], [aggregate]);
  const second = reconcile([incoming], [aggregate]);

  assert.equal(first.records.length, 0);
  assert.equal(first.duplicates.length, 0);
  assert.equal(first.reviewQueue.length, 1);
  assert.match(first.reviewQueue[0].reason, /aggregate or event-unresolved/i);
  assert.equal(first.reviewQueue[0].id, second.reviewQueue[0].id);
  assert.equal(dedupeReviewQueue([...first.reviewQueue, ...second.reviewQueue]).length, 1);
  assert.match(first.reviewQueue[0].suggestedRecord.id, /^approved-/);
  assert.equal(first.reviewQueue[0].suggestedRecord.sourceRecordType, 'review_approved');
  assert.equal(first.reviewQueue[0].suggestedRecord.reviewCandidateId, first.reviewQueue[0].id);
  assert.equal('recordKey' in first.reviewQueue[0].suggestedRecord, false);
  assert.equal('canonicalEventKey' in first.reviewQueue[0].suggestedRecord, false);
});

test('reconciliation review decisions are scoped to the tracker version', () => {
  const incoming = record({
    id: 'auto-tracker-usa-air-rifle',
    noc: 'USA',
    qualificationRoute: '2026 CAT, Lima (PER)'
  });
  const aggregate = record({
    id: 'verified-usa-lima-aggregate',
    noc: 'USA',
    disciplines: ['Event TBD'],
    quotaCount: 8,
    qualificationRoute: '2026 CAT, Lima - 8 places',
    verifiedAt: '2026-12-01T00:00:00.000Z'
  });
  const current = reconcile([incoming], [aggregate]);
  const newer = reconcileConfirmedTrackerRecords({
    records: [{ ...incoming, sourcePublishedAt: '2026-11-30T00:00:00.000Z' }],
    existingRecords: [aggregate],
    sources,
    checkedAt
  });

  assert.notEqual(current.reviewQueue[0].id, newer.reviewQueue[0].id);
});

test('conflicting quota counts for the same event require review', () => {
  const result = reconcile([record()], [record({ id: 'verified-ned-air-rifle', quotaCount: 2 })]);

  assert.equal(result.records.length, 0);
  assert.equal(result.duplicates.length, 0);
  assert.equal(result.reviewQueue.length, 1);
  assert.match(result.reviewQueue[0].reason, /quotaCount/);
});

test('invalid tracker rows are rejected rather than silently published', () => {
  const result = reconcile([record({ quotaCount: null })], []);

  assert.equal(result.records.length, 0);
  assert.equal(result.rejected.length, 1);
  assert.match(result.rejected[0].problems.join(' '), /quota record missing quotaCount/);
});

test('review deduplication never discards an approved decision for a pending duplicate', () => {
  const pending = { id: 'review-shared', resolution: 'pending' };
  const approved = { id: 'review-shared', resolution: 'approved', record: record() };

  assert.deepEqual(dedupeReviewQueue([pending, approved]), [approved]);
  assert.deepEqual(dedupeReviewQueue([approved, pending]), [approved]);
});
