import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildQuotaLeaderboard, QUOTA_LEADERBOARD_LIMIT } from '../../src/lib/view-models.js';

const countries = [
  { noc: 'NED', name: 'Netherlands', iso2: 'nl', flagMode: 'flag-icons', continent: 'Europe' },
  { noc: 'USA', name: 'United States', iso2: 'us', flagMode: 'flag-icons', continent: 'North America' },
  { noc: 'JPN', name: 'Japan', iso2: 'jp', flagMode: 'flag-icons', continent: 'Asia' },
  { noc: 'FRA', name: 'France', iso2: 'fr', flagMode: 'flag-icons', continent: 'Europe' }
];

function quotaCard(overrides = {}) {
  return {
    id: overrides.id || `card-${Math.random().toString(36).slice(2)}`,
    noc: 'NED',
    sport: 'Swimming',
    status: 'quota',
    state: 'allocated',
    quotaCount: 1,
    ...overrides
  };
}

test('sums confirmed quota places per country across sports', () => {
  const runtime = {
    countries,
    athleteCards: [
      quotaCard({ id: 'ned-swim', noc: 'NED', sport: 'Swimming', quotaCount: 2 }),
      quotaCard({ id: 'ned-hockey', noc: 'NED', sport: 'Hockey', quotaCount: 3 }),
      quotaCard({ id: 'usa-swim', noc: 'USA', sport: 'Swimming', quotaCount: 5 }),
      quotaCard({ id: 'jpn-swim', noc: 'JPN', sport: 'Swimming', quotaCount: 1 })
    ]
  };

  const board = buildQuotaLeaderboard(runtime);
  assert.deepEqual(
    board.map((entry) => [entry.noc, entry.quotaCount, entry.rank]),
    [
      ['NED', 5, 1],
      ['USA', 5, 1],
      ['JPN', 1, 3]
    ]
  );
  assert.equal(board[0].name, 'Netherlands');
  assert.equal(board[0].country.iso2, 'nl');
  assert.equal(board[0].sportCount, 2);
});

test('counts only active quota records and never double-counts named selections', () => {
  const runtime = {
    countries,
    athleteCards: [
      quotaCard({ id: 'quota', noc: 'NED', quotaCount: 2 }),
      quotaCard({
        id: 'named',
        noc: 'NED',
        status: 'named',
        state: 'selected',
        subjectType: 'athlete',
        quotaCount: null,
        allocationRecordId: 'quota'
      }),
      quotaCard({ id: 'withdrawn', noc: 'USA', state: 'withdrawn', quotaCount: 9 }),
      quotaCard({ id: 'replaced', noc: 'JPN', state: 'replaced', quotaCount: 7 }),
      quotaCard({ id: 'zero', noc: 'FRA', quotaCount: 0 }),
      quotaCard({ id: 'missing-count', noc: 'FRA', quotaCount: null })
    ]
  };

  const board = buildQuotaLeaderboard(runtime);
  assert.deepEqual(
    board.map((entry) => [entry.noc, entry.quotaCount]),
    [['NED', 2]]
  );
});

test('caps the leaderboard at ten rows by default and respects a custom limit', () => {
  assert.equal(QUOTA_LEADERBOARD_LIMIT, 10);
  const athleteCards = Array.from({ length: 15 }, (_, index) =>
    quotaCard({ id: `c${index}`, noc: `N${String(index).padStart(2, '0')}`, quotaCount: 15 - index })
  );
  const runtime = { countries: athleteCards.map((card) => ({ noc: card.noc, name: card.noc })), athleteCards };

  const board = buildQuotaLeaderboard(runtime);
  assert.equal(board.length, 10);
  assert.deepEqual(
    board.map((entry) => entry.rank),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
  assert.equal(board[0].noc, 'N00');
  assert.equal(board[9].noc, 'N09');

  assert.equal(buildQuotaLeaderboard(runtime, { limit: 3 }).length, 3);
  assert.deepEqual(buildQuotaLeaderboard(runtime, { limit: 0 }), []);
});

test('breaks ties by country name and shares the rank between tied countries', () => {
  const runtime = {
    countries,
    athleteCards: [
      quotaCard({ id: 'jpn', noc: 'JPN', quotaCount: 4 }),
      quotaCard({ id: 'fra', noc: 'FRA', quotaCount: 4 }),
      quotaCard({ id: 'ned', noc: 'NED', quotaCount: 2 }),
      quotaCard({ id: 'usa', noc: 'USA', quotaCount: 9 })
    ]
  };

  const board = buildQuotaLeaderboard(runtime);
  assert.deepEqual(
    board.map((entry) => [entry.noc, entry.rank]),
    [
      ['USA', 1],
      ['FRA', 2],
      ['JPN', 2],
      ['NED', 4]
    ]
  );
});

test('falls back to the NOC code when the country is not indexed', () => {
  const runtime = { countries, athleteCards: [quotaCard({ noc: 'XXX', quotaCount: 3 })] };
  const [entry] = buildQuotaLeaderboard(runtime);
  assert.equal(entry.name, 'XXX');
  assert.equal(entry.country.noc, 'XXX');
  assert.equal(entry.quotaCount, 3);
});

test('returns an empty board for an empty runtime', () => {
  assert.deepEqual(buildQuotaLeaderboard({ countries: [], athleteCards: [] }), []);
  assert.deepEqual(buildQuotaLeaderboard({}), []);
});

test('leaderboard wording says confirmed quota places in the UI and the build comment', async () => {
  const component = await readFile(new URL('../../src/components/QuotaLeaderboard.jsx', import.meta.url), 'utf8');
  assert.match(component, /Countries by confirmed quota places/);
  assert.match(component, /No confirmed quota places yet/);
  assert.doesNotMatch(component, /earned quota/i);

  const viewModels = await readFile(new URL('../../src/lib/view-models.js', import.meta.url), 'utf8');
  assert.doesNotMatch(viewModels, /confirmed \(earned\) quota places/);
});

test('matches a direct aggregation over the bundled runtime dataset', async () => {
  const runtime = JSON.parse(await readFile(new URL('../../src/data/runtime.json', import.meta.url), 'utf8'));
  const nameByNoc = new Map(runtime.countries.map((country) => [country.noc, country.name]));
  const expected = new Map();
  for (const card of runtime.athleteCards) {
    if (card.status !== 'quota' || ['withdrawn', 'replaced'].includes(card.state)) continue;
    if (!(Number.isInteger(card.quotaCount) && card.quotaCount > 0)) continue;
    expected.set(card.noc, (expected.get(card.noc) || 0) + card.quotaCount);
  }
  const sorted = [...expected.entries()]
    .sort(
      (left, right) =>
        right[1] - left[1] || (nameByNoc.get(left[0]) || left[0]).localeCompare(nameByNoc.get(right[0]) || right[0])
    )
    .slice(0, QUOTA_LEADERBOARD_LIMIT);

  const board = buildQuotaLeaderboard(runtime);
  assert.equal(board.length, Math.min(QUOTA_LEADERBOARD_LIMIT, expected.size));
  assert.deepEqual(
    board.map((entry) => [entry.noc, entry.quotaCount]),
    sorted.map(([noc, quotaCount]) => [noc, quotaCount])
  );
  for (const entry of board) {
    assert.ok(
      runtime.countries.some((country) => country.noc === entry.noc),
      `${entry.noc} should be indexed`
    );
  }
});
