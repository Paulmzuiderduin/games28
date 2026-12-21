import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeoPages, getSeoPage, seoHeadElements, applySeoPage } from '../../src/lib/seo-pages.js';

const runtime = {
  countries: [
    { noc: 'NED', name: 'Netherlands' },
    { noc: 'AFG', name: 'Afghanistan' }
  ],
  athleteCards: [{ noc: 'NED', sport: 'Swimming' }],
  changes: [],
  meta: {},
  scheduleEntries: [
    {
      id: 'swm-final',
      sport: 'Swimming',
      eventName: 'Final',
      venue: 'Galen Center',
      startAtUtc: '2028-07-20T18:00:00Z'
    }
  ]
};
test('direct and client navigation use identical metadata for every generated page', () => {
  for (const page of buildSeoPages(runtime)) {
    assert.deepEqual(seoHeadElements(getSeoPage(runtime, new URL(page.url).pathname)), seoHeadElements(page));
  }
});
test('country case and trailing slash use the canonical route; missing pages are noindex', () => {
  assert.equal(getSeoPage(runtime, '/countries/ned/').url, 'https://games28.paulzuiderduin.com/countries/NED/');
  assert.equal(getSeoPage(runtime, '/countries/XXX').indexable, false);
  assert.equal(getSeoPage(runtime, '/admin').indexable, false);
});
test('only valid session details receive Event data; qualification pages do not', () => {
  assert.ok(getSeoPage(runtime, '/sessions/swm-final').structuredData.some((item) => item['@type'] === 'Event'));
  assert.ok(!getSeoPage(runtime, '/countries/NED').structuredData.some((item) => item['@type'] === 'Event'));
  const missingVenue = { ...runtime, scheduleEntries: [{ ...runtime.scheduleEntries[0], venue: 'TBD' }] };
  assert.ok(!getSeoPage(missingVenue, '/sessions/swm-final').structuredData.some((item) => item['@type'] === 'Event'));
});
test('navigation replaces noindex, titles and JSON-LD instead of accumulating old route tags', () => {
  let nodes = [];
  const doc = {
    head: { querySelectorAll: () => [...nodes], appendChild: (node) => nodes.push(node) },
    createElement: (tag) => {
      const node = {
        tag,
        attributes: {},
        setAttribute(key, value) {
          this.attributes[key] = value;
        },
        remove() {
          nodes = nodes.filter((item) => item !== node);
        }
      };
      return node;
    }
  };
  for (const route of ['/countries/AFG', '/sessions/swm-final', '/schedule', '/admin', '/']) {
    const page = getSeoPage(runtime, route);
    applySeoPage(page, doc);
    assert.equal(nodes.filter((node) => node.tag === 'title').length, 1);
    assert.equal(nodes.find((node) => node.tag === 'title').textContent, page.title);
    assert.equal(
      nodes.find((node) => node.attributes.name === 'robots').attributes.content,
      page.indexable === false ? 'noindex,follow' : 'index,follow'
    );
    assert.equal(nodes.filter((node) => node.tag === 'script').length, (page.structuredData || []).length);
  }
});

test('Event requires a verified venue and time; cancelled events retain honest metadata', () => {
  const event = (overrides) =>
    getSeoPage(
      { ...runtime, scheduleEntries: [{ ...runtime.scheduleEntries[0], ...overrides }] },
      '/sessions/swm-final'
    ).structuredData.find((item) => item['@type'] === 'Event');
  for (const venue of ['Pool', 'Unknown', '', '2028 Stadium']) assert.equal(event({ venue }), undefined);
  assert.equal(event({ startAtUtc: 'invalid' }), undefined);
  const data = event({ status: 'cancelled', endAtUtc: 'invalid' });
  assert.equal(data.eventStatus, 'https://schema.org/EventCancelled');
  assert.equal(data.organizer.name, 'LA28');
  assert.equal(data.location.address.postalCode, '90089');
  for (const field of ['offers', 'performer', 'image', 'endDate']) assert.equal(data[field], undefined);
});

test('every content-eligible session gets an indexable canonical page without a cap', () => {
  const entries = Array.from({ length: 241 }, (_, index) => ({
    id: `swm-${index + 1}`,
    sessionCode: `SWM${index + 1}`,
    sport: 'Swimming',
    eventName: `Event ${index + 1}`,
    venue: 'Galen Center',
    startAtUtc: '2028-07-10T18:00:00Z'
  }));
  const dynamicRuntime = { ...runtime, scheduleEntries: entries };
  const sessionPages = buildSeoPages(dynamicRuntime).filter((page) => page.url.includes('/sessions/'));
  assert.equal(sessionPages.length, 241);
  assert.ok(sessionPages.every((page) => page.indexable !== false));

  const page = getSeoPage(dynamicRuntime, '/sessions/swm241');
  assert.equal(page.url, 'https://games28.paulzuiderduin.com/sessions/swm241/');
  assert.equal(page.title, 'Event 241 - Jul 10, 2028 | LA 2028 Swimming');
  assert.notEqual(page.indexable, false);
  const repeated = getSeoPage(dynamicRuntime, '/sessions/swm241');
  assert.equal(repeated, page);

  // The older event-row URL resolves as a noindex alias of the session page.
  const alias = getSeoPage(dynamicRuntime, '/sessions/swm-241');
  assert.equal(alias.indexable, false);
  assert.equal(alias.url, 'https://games28.paulzuiderduin.com/sessions/swm-241/');
  assert.equal(alias.canonicalUrl, 'https://games28.paulzuiderduin.com/sessions/swm241/');
});

test('two event rows sharing an ATH02-like sessionCode get one canonical page and noindex aliases', () => {
  const entries = [
    {
      id: 'ath02--women-s-100m-final--4fd63fd757f9',
      sessionCode: 'ATH02',
      sport: 'Athletics (Track & Field)',
      eventName: "Women's 100m Final",
      venue: 'Galen Center',
      startAtUtc: '2028-07-15T18:00:00Z'
    },
    {
      id: 'ath02--men-s-10-000m-final--12c102a27147',
      sessionCode: 'ATH02',
      sport: 'Athletics (Track & Field)',
      eventName: "Men's 10,000m Final",
      venue: 'Galen Center',
      startAtUtc: '2028-07-15T20:00:00Z'
    }
  ];
  const data = { ...runtime, scheduleEntries: entries };

  // Exactly one canonical session page for the shared sessionCode.
  const sessionPages = buildSeoPages(data).filter((page) => page.url.includes('/sessions/'));
  assert.equal(sessionPages.length, 1);
  const canonical = sessionPages[0];
  assert.equal(canonical.url, 'https://games28.paulzuiderduin.com/sessions/ath02/');
  assert.notEqual(canonical.indexable, false);

  // The canonical page lists both events with anchors for event-specific links.
  const canonicalViaRoute = getSeoPage(data, '/sessions/ath02');
  assert.equal(canonicalViaRoute.url, canonical.url);
  const anchors = canonicalViaRoute.sections.flatMap((section) => section.items).map((item) => item.anchor);
  assert.deepEqual(new Set(anchors.filter(Boolean)), new Set(entries.map((entry) => entry.id)));

  for (const entry of entries) {
    const alias = getSeoPage(data, `/sessions/${entry.id}`);
    assert.equal(alias.indexable, false);
    assert.equal(alias.url, `https://games28.paulzuiderduin.com/sessions/${entry.id}/`);
    assert.equal(alias.canonicalUrl, canonical.url);
    // Direct event details stay understandable on the alias page.
    assert.ok(alias.title.includes(entry.eventName));
    assert.ok(alias.heading.includes(entry.eventName));
    const head = seoHeadElements(alias);
    assert.ok(
      head.some(
        (element) =>
          element.tag === 'link' && element.attributes.rel === 'canonical' && element.attributes.href === canonical.url
      )
    );
    assert.ok(
      head.some(
        (element) =>
          element.tag === 'meta' &&
          element.attributes.name === 'robots' &&
          element.attributes.content === 'noindex,follow'
      )
    );
  }

  // Internal links use canonical session URLs with event anchors, never event-row URLs.
  const sportPage = getSeoPage(data, '/sports/athletics-track-and-field');
  const hrefs = [
    ...(sportPage.links || []).map((link) => link.href),
    ...sportPage.sections.flatMap((section) =>
      section.items.flatMap((item) => (item.links || []).map((link) => link.href))
    )
  ];
  const sessionHrefs = hrefs.filter((href) => href.startsWith('/sessions/'));
  assert.ok(sessionHrefs.length > 0);
  for (const href of sessionHrefs) {
    assert.ok(href.startsWith('/sessions/ath02'), href);
    assert.ok(!href.split('#')[0].includes('--'), `event-row URL leaked into internal link: ${href}`);
  }
});

test('sport pages aggregate quota places and countries from overview stats with correct plurals', () => {
  // One card holding several quota places in a single country: card count
  // must not be reported as the quota place count, and "1 country" is singular.
  const multiPlaceSingleCountry = {
    ...runtime,
    athleteCards: [{ id: 'q1', noc: 'NED', sport: 'Swimming', status: 'quota', state: 'allocated', quotaCount: 3 }]
  };
  const multiPage = getSeoPage(multiPlaceSingleCountry, '/sports/swimming');
  assert.match(multiPage.description, /3 confirmed quota places across 1 country\b/);
  assert.doesNotMatch(multiPage.description, /1 confirmed quota place\b/);
  assert.doesNotMatch(multiPage.description, /1 countries/);
  assert.ok(multiPage.facts.some((fact) => fact.includes('3 confirmed quota places across 1 country')));

  // Singular quota place with plural countries.
  const singlePlaceTwoCountries = {
    ...runtime,
    athleteCards: [
      { id: 'q1', noc: 'NED', sport: 'Swimming', status: 'quota', state: 'allocated', quotaCount: 1 },
      { id: 'a1', noc: 'AFG', sport: 'Swimming', status: 'named', state: 'selected', name: 'Example Swimmer' }
    ]
  };
  const singlePage = getSeoPage(singlePlaceTwoCountries, '/sports/swimming');
  assert.match(singlePage.description, /1 confirmed quota place across 2 countries\b/);
  assert.ok(singlePage.facts.some((fact) => fact.includes('1 confirmed quota place across 2 countries')));
});

test('static qualifications keep linked athletes and source evidence without a duplicate quota row', () => {
  const quota = {
    id: 'q',
    noc: 'NED',
    sport: 'Swimming',
    status: 'quota',
    state: 'allocated',
    subjectType: 'noc_quota',
    quotaCount: 1,
    disciplines: ['100m'],
    sourceUrl: 'https://example.org/quota'
  };
  const athlete = {
    id: 'a',
    noc: 'NED',
    sport: 'Swimming',
    status: 'named',
    state: 'selected',
    subjectType: 'athlete',
    name: 'Example Swimmer',
    athleteName: 'Example Swimmer',
    disciplines: ['100m'],
    allocationRecordId: 'q',
    sourceUrl: 'https://example.org/selection'
  };
  const data = { ...runtime, athleteCards: [quota, athlete] };
  const page = getSeoPage(data, '/countries/NED/');
  const rows = page.sections.flatMap((section) => section.items);
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /Example Swimmer/);
  assert.doesNotMatch(rows[0].text, /not yet selected/);
  assert.ok(rows[0].links.some((link) => link.href === athlete.sourceUrl));
  assert.deepEqual(getSeoPage(data, '/countries/AFG/').sections, []);
});
