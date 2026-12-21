import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalRoutePath,
  findSportBySlug,
  getCanonicalSessionPath,
  getSessionEventPath,
  getSessionPath,
  getSportPath,
  isCountryDashboardIndexable,
  resolveSessionRoute,
  routeUrl,
  selectSeoSessionEntries,
  slugify
} from '../../src/lib/seo.js';

test('slugify creates stable URL slugs for sport names', () => {
  assert.equal(slugify('Football (Soccer)'), 'football-soccer');
  assert.equal(getSportPath('3x3 Basketball'), '/sports/3x3-basketball');
});

test('canonical public routes use the trailing slash served directly by GitHub Pages', () => {
  assert.equal(canonicalRoutePath('/countries/NED'), '/countries/NED/');
  assert.equal(canonicalRoutePath('/sports/?view=all#top'), '/sports/?view=all#top');
  assert.equal(canonicalRoutePath('/'), '/');
  assert.equal(routeUrl('/sports'), 'https://games28.paulzuiderduin.com/sports/');
});

test('findSportBySlug resolves sports from schedule entries', () => {
  const entries = [{ sport: 'Football (Soccer)' }, { sport: 'Swimming' }];
  assert.equal(findSportBySlug(entries, 'football-soccer'), 'Football (Soccer)');
  assert.equal(findSportBySlug(entries, 'missing'), null);
});

test('selectSeoSessionEntries prioritizes medal and final sessions with times', () => {
  const selected = selectSeoSessionEntries(
    [
      { id: 'early', eventName: 'Pool Round', phase: 'Preliminary', startAtUtc: '2028-07-15T10:00:00Z' },
      { id: 'quarterfinal', eventName: 'Quarterfinal', phase: 'Final', startAtUtc: '2028-07-16T10:00:00Z' },
      { id: 'final', eventName: 'Gold Medal Match', phase: 'Final', startAtUtc: '2028-07-20T10:00:00Z' },
      { id: 'tbd', eventName: 'Final', phase: 'Final', startAtUtc: null }
    ],
    1
  );

  assert.equal(selected[0].id, 'final');
});

test('selectSeoSessionEntries creates one page per session code', () => {
  const selected = selectSeoSessionEntries([
    { id: 'ctr05-a', sessionCode: 'CTR05', eventName: 'Gold Medal Match', startAtUtc: '2028-07-20T10:00:00Z' },
    { id: 'ctr05-b', sessionCode: 'CTR05', eventName: 'Sprint Final', startAtUtc: '2028-07-20T11:00:00Z' },
    { id: 'ctr06', sessionCode: 'CTR06', eventName: 'Keirin Final', startAtUtc: '2028-07-21T10:00:00Z' }
  ]);
  assert.deepEqual(
    selected.map((entry) => entry.id),
    ['ctr05-a', 'ctr06']
  );
});

test('getSessionPath encodes ids for route generation', () => {
  assert.equal(getSessionPath('swm01--women-s-final'), '/sessions/swm01--women-s-final');
});

test('selectSeoSessionEntries has no arbitrary cap on content-eligible sessions', () => {
  const entries = Array.from({ length: 300 }, (_, index) => ({
    id: `swm-${index + 1}`,
    sessionCode: `SWM${index + 1}`,
    eventName: `Event ${index + 1}`,
    startAtUtc: '2028-07-10T18:00:00Z'
  }));
  const selected = selectSeoSessionEntries(entries);
  assert.equal(selected.length, 300);
});

test('canonical session paths use the sessionCode; event-row paths keep the row id', () => {
  const entry = { id: 'ath02--women-s-400m-hurdles-round-1--b1c6adfd2c41', sessionCode: 'ATH02' };
  assert.equal(getCanonicalSessionPath(entry), '/sessions/ath02');
  assert.equal(getSessionEventPath(entry), '/sessions/ath02#ath02--women-s-400m-hurdles-round-1--b1c6adfd2c41');
  assert.equal(getSessionPath(entry.id), '/sessions/ath02--women-s-400m-hurdles-round-1--b1c6adfd2c41');
  // Entries without a sessionCode canonicalize to their own id slug.
  assert.equal(getCanonicalSessionPath({ id: 'swm-final' }), '/sessions/swm-final');
  assert.equal(getSessionEventPath({ id: 'swm-final' }), '/sessions/swm-final#swm-final');
});

test('resolveSessionRoute distinguishes canonical session URLs from event-row aliases', () => {
  const entries = [
    { id: 'ath02--event-a', sessionCode: 'ATH02', eventName: 'Event A', startAtUtc: '2028-07-15T10:00:00Z' },
    { id: 'ath02--event-b', sessionCode: 'ATH02', eventName: 'Event B', startAtUtc: '2028-07-15T11:00:00Z' },
    { id: 'swm-final', eventName: 'Final', startAtUtc: '2028-07-20T18:00:00Z' }
  ];

  const canonical = resolveSessionRoute(entries, 'ath02');
  assert.equal(canonical.isCanonical, true);
  assert.equal(canonical.key, 'ATH02');
  assert.equal(canonical.entries.length, 2);
  assert.equal(canonical.canonicalPath, '/sessions/ath02');

  const alias = resolveSessionRoute(entries, 'ath02--event-b');
  assert.equal(alias.isCanonical, false);
  assert.equal(alias.key, 'ATH02');
  assert.equal(alias.entry.id, 'ath02--event-b');
  assert.equal(alias.canonicalPath, '/sessions/ath02');

  // An entry without a sessionCode is its own canonical session.
  const single = resolveSessionRoute(entries, 'swm-final');
  assert.equal(single.isCanonical, true);
  assert.equal(single.key, 'swm-final');

  assert.equal(resolveSessionRoute(entries, 'missing'), null);
});

test('country dashboards need three qualification records or a confirmed session before indexing', () => {
  assert.equal(isCountryDashboardIndexable({ athleteCards: [], scheduleEntries: [] }, 'NED'), false);
  assert.equal(
    isCountryDashboardIndexable({ athleteCards: [{ noc: 'NED' }, { noc: 'NED' }], scheduleEntries: [] }, 'NED'),
    false
  );
  assert.equal(
    isCountryDashboardIndexable(
      { athleteCards: [{ noc: 'NED' }, { noc: 'NED' }, { noc: 'NED' }], scheduleEntries: [] },
      'NED'
    ),
    true
  );
  assert.equal(isCountryDashboardIndexable({ athleteCards: [], scheduleEntries: [{ nocs: ['NED'] }] }, 'NED'), true);
});
