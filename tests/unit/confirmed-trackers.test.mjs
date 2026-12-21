import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingestQualificationSources } from '../../scripts/qualification-ingestion.mjs';
import { parseFeiQuotaTracker, parseIssfQuotaTracker } from '../../scripts/tracker-parsers.mjs';

const checkedAt = '2026-12-21T12:00:00.000Z';
const issfFixture = readFileSync(new URL('../fixtures/issf-quota-tracker.html', import.meta.url), 'utf8');
const feiFixture = readFileSync(new URL('../fixtures/fei-la28-olympic-qualification-tracker.pdf', import.meta.url));
const issfSource = {
  id: 'if-shooting',
  url: 'https://www.issf-sports.org/competitions/olympic-qualification-data/quota-places/by-country',
  sourceTier: 'if',
  sport: 'Shooting',
  status: 'structured_live',
  adapter: 'issf_quota_tracker',
  qualificationEvents: [
    { key: 'air-rifle-men', label: '10m Air Rifle Men', sports: ['Shooting (Rifle & Pistol)'] },
    { key: 'trap-women', label: 'Trap Women', sports: ['Shooting (Shotgun)'] },
    { key: 'pistol-women', label: '25m Pistol Women', sports: ['Shooting (Rifle & Pistol)'] }
  ]
};
const feiSource = {
  id: 'if-fei-la28-quota-tracker',
  url: 'https://inside.fei.org/system/files/LA28%20-%20Olympic%20Qualification%20tracker.pdf',
  sourceTier: 'if',
  sport: 'Equestrian',
  status: 'structured_live',
  adapter: 'fei_quota_tracker_pdf',
  qualificationEvents: []
};
const feiNocs = ['AUS', 'BEL', 'DEN', 'FRA', 'GBR', 'GER', 'IRL', 'ITA', 'NED', 'NZL', 'SUI', 'SWE', 'USA'];
const feiCountries = feiNocs.map((noc) => ({ noc, name: noc }));

function response(body, contentType = 'text/html') {
  return new Response(body, { status: 200, headers: { 'content-type': contentType } });
}

function withGroupTotal(body, group, total) {
  const pattern = new RegExp(
    `(<span class="font-bold">${group}</span>[\\s\\S]*?<span class="ml-auto font-bold">)\\d+(</span>)`
  );
  const mutated = body.replace(pattern, `$1${total}$2`);
  assert.notEqual(mutated, body, `Expected to mutate the ${group} group total`);
  return mutated;
}

test('ISSF grouped tracker imports allocations but excludes host and open rows', async () => {
  const result = await ingestQualificationSources({
    sources: [issfSource],
    countries: [
      { noc: 'NED', name: 'Netherlands' },
      { noc: 'USA', name: 'United States' }
    ],
    checkedAt,
    fetchImpl: async () => response(issfFixture)
  });

  assert.equal(result.sourceChecks[0].available, true);
  assert.equal(result.sourceChecks[0].dataValidated, true);
  assert.equal(result.sourceChecks[0].tracker.structuredRecordCount, 2);
  assert.equal(result.structuredRecords.length, 2);
  assert.deepEqual(
    result.structuredRecords.map((record) => record.disciplines[0]),
    ['10m Air Rifle Men', 'Trap Women']
  );
  assert.ok(result.structuredRecords.every((record) => record.subjectType === 'noc_quota'));
  assert.ok(result.structuredRecords.every((record) => record.quotaCount === 1));
  assert.match(result.structuredRecords[0].notes, /not confirmed as selected/i);
  assert.equal(result.reviewQueue.length, 1);
  assert.equal(result.reviewQueue[0].suggestedRecord.noc, 'AIN');
  assert.equal(result.scans[0].adapter.rowCount, 4);
  assert.equal(result.scans[0].adapter.namedRowCount, 3);
  assert.equal(result.scans[0].adapter.hostRowsExcluded, 1);
  assert.equal(result.scans[0].adapter.openRowsExcluded, 2);
  assert.equal(result.scans[0].adapter.sourcePublishedAt, '2026-11-29T00:00:00.000Z');
});

test('ISSF review decisions are scoped to the tracker version', () => {
  const parse = (body) =>
    parseIssfQuotaTracker({
      body,
      source: issfSource,
      knownNocs: new Set(['NED', 'USA']),
      checkedAt,
      resolvedUrl: issfSource.url
    });
  const current = parse(issfFixture);
  const newer = parse(issfFixture.replace('Version: 29.11.2026', 'Version: 30.11.2026'));

  assert.equal(current.reviewCandidates[0].suggestedRecord.id, newer.reviewCandidates[0].suggestedRecord.id);
  assert.notEqual(current.reviewCandidates[0].id, newer.reviewCandidates[0].id);
});

test('ISSF country or open-row total mismatches invalidate the whole response', () => {
  const mutations = [
    {
      body: withGroupTotal(issfFixture, 'NED', 3),
      reason: /NED country total 3 does not match parsed rows 2/
    },
    {
      body: withGroupTotal(issfFixture, 'Open', 3),
      reason: /Open-place total 3 does not match parsed rows 2/
    }
  ];

  for (const mutation of mutations) {
    const result = parseIssfQuotaTracker({
      body: mutation.body,
      source: issfSource,
      knownNocs: new Set(['NED', 'USA']),
      checkedAt,
      resolvedUrl: issfSource.url
    });
    assert.equal(result.adapter.eligible, false);
    assert.equal(result.records.length, 0);
    assert.equal(result.reviewCandidates.length, 0);
    assert.match(result.adapter.reason, mutation.reason);
  }
});

test('the real FEI PDF yields 24 confirmed team allocations with three-athlete team maxima', async () => {
  const result = await parseFeiQuotaTracker({
    bytes: feiFixture,
    source: feiSource,
    knownNocs: new Set(feiNocs),
    checkedAt,
    resolvedUrl: feiSource.url
  });

  assert.equal(result.adapter.eligible, true);
  assert.equal(result.adapter.rowCount, 24);
  assert.equal(result.adapter.sourcePublishedAt, '2026-08-25T00:00:00.000Z');
  assert.equal(result.records.length, 24);
  assert.equal(result.reviewCandidates.length, 0);
  assert.ok(result.records.every((record) => record.subjectType === 'team_quota'));
  assert.ok(result.records.every((record) => record.quotaCount === 1));
  assert.ok(result.records.every((record) => record.teamSizeMax === 3));
  assert.equal(result.records.filter((record) => record.noc === 'USA').length, 3);
  assert.ok(result.records.some((record) => record.noc === 'GER' && record.disciplines[0] === 'Jumping - Team'));
});

test('FEI binary ingestion exposes row counts and validation state', async () => {
  const result = await ingestQualificationSources({
    sources: [feiSource],
    countries: feiCountries,
    checkedAt,
    fetchImpl: async () => response(feiFixture, 'application/pdf')
  });

  assert.equal(result.structuredRecords.length, 24);
  assert.equal(result.scans[0].format, 'application/pdf');
  assert.equal(result.scans[0].dataValidated, true);
  assert.equal(result.scans[0].rowCount, 24);
  assert.equal(result.sourceChecks[0].tracker.structuredRecordCount, 24);
  assert.equal(result.sourceChecks[0].tracker.name, 'fei_quota_tracker_pdf');
});

test('a broken FEI PDF is an HTTP-available but invalid source', async () => {
  const result = await ingestQualificationSources({
    sources: [feiSource],
    countries: feiCountries,
    checkedAt,
    fetchImpl: async () => response(Buffer.from('%PDF-1.4\nbroken'), 'application/pdf')
  });

  assert.equal(result.sourceChecks[0].available, true);
  assert.equal(result.sourceChecks[0].dataValidated, false);
  assert.equal(result.structuredRecords.length, 0);
  assert.equal(result.scans[0].adapter.eligible, false);
});
