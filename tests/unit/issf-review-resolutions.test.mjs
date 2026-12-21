import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildQualificationPipeline, toQualificationCards } from '../../scripts/qualification-records.mjs';
import { qualificationSystems, toQualificationSources } from '../../scripts/qualification-systems.mjs';
import { buildCountrySelectionRegistry, toCountrySelectionSources } from '../../scripts/country-selection-registry.mjs';
import { reconcileConfirmedTrackerRecords } from '../../scripts/tracker-reconciliation.mjs';

const read = async (name) => JSON.parse(await readFile(new URL(`../../src/data/${name}`, import.meta.url), 'utf8'));
const input = await read('qualification-sources.source.json');
const overrides = await read('country-selection-source-overrides.json');
const sources = [
  ...toQualificationSources(qualificationSystems),
  ...toCountrySelectionSources(
    buildCountrySelectionRegistry(
      overrides.sources.map(({ noc }) => ({ noc, name: noc })),
      overrides
    )
  )
];
const newsUrl = 'https://www.issf-sports.org/news/5361';
const trackerUrl = 'https://www.issf-sports.org/competitions/olympic-qualification-data/quota-places/by-country';
const approved = input.reviewQueue.filter(
  (entry) => entry.resolution === 'approved' && entry.record?.sourceUrl === newsUrl
);
const rejectedAin = input.reviewQueue.filter(
  (entry) => entry.resolution === 'rejected' && entry.suggestedRecord?.noc === 'AIN'
);
const hostRecords = input.structuredRecords.filter((record) =>
  [
    'verified-research-usa-shooting-rifle-pistol-host-la28',
    'verified-research-usa-shooting-shotgun-host-la28'
  ].includes(record.id)
);
const resolutions = [...approved, ...rejectedAin];

test('ISSF news 5361 resolves ten CAT reviews and two AIN reviews without invalid records', () => {
  assert.equal(approved.length, 10);
  assert.equal(rejectedAin.length, 2);
  assert.ok(approved.every((entry) => entry.record.reviewCandidateId === entry.id));
  assert.ok(approved.every((entry) => entry.record.state === 'earned'));
  assert.ok(approved.every((entry) => entry.record.quotaCount === 1));

  const result = buildQualificationPipeline({ structuredRecords: hostRecords, reviewQueue: resolutions }, sources);
  const cards = toQualificationCards(result.activeRecords, result.history);
  const totals = Object.fromEntries(
    ['USA', 'ARG', 'MEX'].map((noc) => [
      noc,
      cards.filter((card) => card.noc === noc).reduce((sum, card) => sum + card.quotaCount, 0)
    ])
  );

  assert.deepEqual(result.rejected, []);
  assert.deepEqual(totals, { USA: 12, ARG: 1, MEX: 1 });
  assert.equal(cards.filter((card) => card.noc === 'USA').length, 10);
  assert.equal(
    cards.some((card) => card.noc === 'AIN'),
    false
  );
  assert.equal(result.reviewQueue.filter((entry) => entry.resolution === 'pending').length, 0);
  assert.equal(result.reviewQueue.filter((entry) => entry.resolution === 'approved').length, 10);
  assert.equal(result.reviewQueue.filter((entry) => entry.resolution === 'rejected').length, 2);
  assert.deepEqual(
    hostRecords.map((record) => record.quotaCount).sort((left, right) => left - right),
    [1, 3]
  );
});

test('the approved CAT records deduplicate the same tracker rows without host overlap reviews', () => {
  const trackerRecords = approved.map((entry) => ({
    ...entry.record,
    id: entry.record.id.replace(/^approved-/, 'auto-'),
    state: 'allocated',
    sourceUrl: trackerUrl,
    sourcePublishedAt: '2026-11-29T00:00:00.000Z',
    verifiedAt: '2026-12-21T12:56:01.636Z',
    reviewCandidateId: null,
    sourceRecordType: 'structured_allocation'
  }));
  const result = reconcileConfirmedTrackerRecords({
    records: trackerRecords,
    existingRecords: [...approved.map((entry) => entry.record), ...hostRecords],
    sources,
    checkedAt: '2026-12-21T12:56:01.636Z'
  });

  assert.equal(result.stats.input, 10);
  assert.equal(result.stats.duplicates, 10);
  assert.equal(result.stats.publishable, 0);
  assert.equal(result.stats.reviews, 0);
  assert.deepEqual(result.rejected, []);
});
