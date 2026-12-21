import { findVenue, venueAddress, eventOrganizer } from './venues.js';
import {
  buildSportQualificationOverview,
  buildCountryDashboard,
  buildQuotaLeaderboard,
  getQualificationSportLabels,
  QUOTA_LEADERBOARD_LIMIT
} from './view-models.js';
import { getSportGroup } from './sport-groups.js';
import { countUniqueSessions, groupEntriesBySession, getSessionKey } from './schedule-events.js';
import {
  SITE_NAME,
  SOCIAL_IMAGE_URL,
  canonicalRoutePath,
  findSportBySlug,
  getCanonicalSessionPath,
  getSessionEventPath,
  getSessionPath,
  getSportPath,
  isCountryDashboardIndexable,
  resolveSessionRoute,
  routeUrl,
  selectSeoSessionEntries
} from './seo.js';
import { parseRoute } from './router.js';

function compact(value, fallback = '') {
  return String(value || fallback)
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDateTime(isoString) {
  if (!isoString || !Number.isFinite(Date.parse(isoString))) {
    return 'Time TBD';
  }

  return new Intl.DateTimeFormat('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Los_Angeles',
    timeZoneName: 'short'
  }).format(new Date(isoString));
}

function formatShortDate(isoString) {
  if (!isoString || !Number.isFinite(Date.parse(isoString))) {
    return 'Date TBD';
  }

  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/Los_Angeles'
  }).format(new Date(isoString));
}

function seoTitle(primary, suffix = SITE_NAME, maxLength = 65) {
  const title = `${primary} | ${suffix}`;
  return title.length <= maxLength ? title : primary;
}

function joinList(values, maxItems = 4) {
  const items = values.filter(Boolean).slice(0, maxItems);
  if (!items.length) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  const label = `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  return values.length > maxItems ? `${label}, and more` : label;
}

const SPORT_SEO_NAMES = {
  'Athletics (Marathon)': 'Olympic Marathon',
  'Athletics (Race Walk)': 'Race Walking',
  'Athletics (Track & Field)': 'Track & Field',
  Climbing: 'Sport Climbing',
  'Cycling Road (Road Race)': 'Road Cycling',
  'Cycling Road (Time Trial)': 'Road Cycling Time Trial',
  'Cycling Track': 'Track Cycling',
  'Football (Soccer)': 'Football',
  'Rowing Coastal Beach Sprints': 'Coastal Rowing',
  'Sailing (Dinghy, Skiff & Multihull)': 'Sailing - Dinghy & Skiff',
  'Sailing (Windsurfing & Kite)': 'Sailing - Windsurfing & Kite',
  'Shooting (Rifle & Pistol)': 'Shooting - Rifle & Pistol',
  'Shooting (Shotgun)': 'Shooting - Shotgun',
  'Skateboarding (Park)': 'Skateboarding Park',
  'Skateboarding (Street)': 'Skateboarding Street',
  'Slalom Paddle': 'Canoe Slalom',
  'Sprint Paddle': 'Canoe Sprint & Kayak'
};

const SPORT_CATEGORY_ORDER = [
  'Aquatics',
  'Archery',
  'Athletics',
  'Combat sports',
  'Cycling',
  'Equestrian',
  'Gymnastics',
  'Team sports',
  'Racket sports',
  'Sailing',
  'Shooting',
  'Board sports',
  'Other sports'
];

const SPORT_CATEGORIES = {
  'Artistic Swimming': 'Aquatics',
  Diving: 'Aquatics',
  'Open Water Swimming': 'Aquatics',
  Swimming: 'Aquatics',
  'Water Polo': 'Aquatics',
  Archery: 'Archery',
  'Athletics (Marathon)': 'Athletics',
  'Athletics (Race Walk)': 'Athletics',
  'Athletics (Track & Field)': 'Athletics',
  Boxing: 'Combat sports',
  Fencing: 'Combat sports',
  Judo: 'Combat sports',
  Taekwondo: 'Combat sports',
  Wrestling: 'Combat sports',
  'BMX Freestyle': 'Cycling',
  'BMX Racing': 'Cycling',
  'Cycling Road (Road Race)': 'Cycling',
  'Cycling Road (Time Trial)': 'Cycling',
  'Cycling Track': 'Cycling',
  'Mountain Bike': 'Cycling',
  Equestrian: 'Equestrian',
  'Artistic Gymnastics': 'Gymnastics',
  'Rhythmic Gymnastics': 'Gymnastics',
  'Trampoline Gymnastics': 'Gymnastics',
  '3x3 Basketball': 'Team sports',
  Baseball: 'Team sports',
  Basketball: 'Team sports',
  'Beach Volleyball': 'Team sports',
  Cricket: 'Team sports',
  'Flag Football': 'Team sports',
  'Football (Soccer)': 'Team sports',
  Handball: 'Team sports',
  Hockey: 'Team sports',
  Lacrosse: 'Team sports',
  'Rugby Sevens': 'Team sports',
  Softball: 'Team sports',
  Volleyball: 'Team sports',
  Badminton: 'Racket sports',
  Squash: 'Racket sports',
  'Table Tennis': 'Racket sports',
  Tennis: 'Racket sports',
  'Sailing (Dinghy, Skiff & Multihull)': 'Sailing',
  'Sailing (Windsurfing & Kite)': 'Sailing',
  'Shooting (Rifle & Pistol)': 'Shooting',
  'Shooting (Shotgun)': 'Shooting',
  'Skateboarding (Park)': 'Board sports',
  'Skateboarding (Street)': 'Board sports'
};

const QUALIFICATION_STATUS_LABELS = {
  watching: 'Being monitored; no confirmed allocation records yet',
  rules_published: 'Qualification rules published; allocations await official confirmation',
  review_required: 'Official confirmation records are under review',
  structured_live: 'Official allocation feed is live',
  final_entries_live: 'Final entries are live'
};

function sportSeoName(sport) {
  return SPORT_SEO_NAMES[sport] || sport;
}

function sportCategory(sport) {
  return SPORT_CATEGORIES[sport] || 'Other sports';
}

function findQualificationSystem(runtime, sport) {
  return (
    (runtime?.qualificationSystems || runtime?.meta?.qualificationSystems || []).find((system) => {
      const labels = [...(system.sports || []), ...(system.coveredSports || [])].map(getSportGroup);
      return labels.includes(sport);
    }) || null
  );
}

function qualificationSystemSection(runtime, sport) {
  const system = findQualificationSystem(runtime, sport);
  if (!system) return null;

  const name = sportSeoName(sport);
  const status = QUALIFICATION_STATUS_LABELS[system.status] || system.status || 'Being monitored';
  const documents = (system.iocDocuments || []).slice(0, 2);
  const items = [
    { text: `Status: ${status}` },
    { text: `Governing body: ${system.governingBody || 'International Federation'}` },
    ...(system.qualificationEvents?.length
      ? [{ text: `Qualification events: ${system.qualificationEvents.map((event) => event.label).join(', ')}` }]
      : []),
    ...documents.map((document) => ({
      text: `Official IOC qualification document: ${document.title}`,
      links: [{ href: document.url, label: 'Open IOC document' }]
    })),
    ...(!documents.length && system.rulesUrl
      ? [
          {
            text: `Official ${system.governingBody || 'International Federation'} qualification source`,
            links: [{ href: system.rulesUrl, label: 'Open official source' }]
          }
        ]
      : []),
    { text: `Games28 publishes a ${name} quota only after an official IOC, IF or NOC source confirms it.` }
  ];

  return { heading: `${name} qualification system and official sources`, items };
}

function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url
    }))
  };
}

function qualificationSections(groups, sport, noc) {
  return groups
    .map((group) => ({
      heading: `${sport}: ${group.label}`,
      items: group.cards
        .filter((card) => !noc || card.noc === noc)
        .map((card) => ({
          text: `${card.country.name}: ${card.status === 'quota' ? `${card.quotaCount || 1} quota place(s)${card.quotaOccupants?.length ? `; selected: ${card.quotaOccupants.map((person) => person.name).join(', ')}` : '; athletes not yet selected'}` : `${card.name || 'Confirmed entry'} (${card.state || 'selected'})`}`,
          links: [
            { href: `/countries/${card.noc}`, label: card.country.name },
            { href: getSportPath(sport), label: sport },
            ...(card.sourceUrl ? [{ href: card.sourceUrl, label: 'Official source' }] : []),
            ...(card.quotaOccupants || [])
              .filter((person) => person.sourceUrl)
              .map((person) => ({ href: person.sourceUrl, label: `Selection source: ${person.name}` }))
          ]
        }))
    }))
    .filter((section) => section.items.length);
}

function countrySports(cards) {
  return [...new Set(cards.map((card) => card.sport).filter(Boolean))];
}

function countryQuotaPlaces(cards) {
  return cards.reduce(
    (total, card) => total + (Number.isInteger(card.quotaCount) && card.quotaCount > 0 ? card.quotaCount : 1),
    0
  );
}

function eventJsonLd(entry, url) {
  const venue = findVenue(entry.venue);
  return venue &&
    Number.isFinite(Date.parse(entry.startAtUtc)) &&
    entry.eventName &&
    entry.sport &&
    entry.venue &&
    !/^(tbd|tbc|n\/a|unknown)$/i.test(entry.venue.trim())
    ? {
        '@context': 'https://schema.org',
        '@type': 'Event',
        name: `${entry.sport}: ${entry.eventName}`,
        startDate: entry.startAtUtc,
        endDate:
          Number.isFinite(Date.parse(entry.endAtUtc)) && Date.parse(entry.endAtUtc) > Date.parse(entry.startAtUtc)
            ? entry.endAtUtc
            : undefined,
        organizer: eventOrganizer,
        url,
        eventStatus:
          entry.status === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        location: {
          '@type': 'Place',
          name: venue.name,
          address: { '@type': 'PostalAddress', ...venue.address }
        },
        description: compact(`${entry.eventName} for ${entry.sport} at LA 2028. Source data is tracked by Games28.`)
      }
    : null;
}

/**
 * Derived session data shared by the route builders. Sessions with at least
 * one row with a confirmed start time are content-eligible: they get an
 * indexable canonical session page. There is no cap on eligible sessions.
 */
function buildSessionIndex(scheduleEntries) {
  const groups = new Map();
  for (const group of groupEntriesBySession(scheduleEntries)) {
    const key = getSessionKey(group[0]) || group[0].id;
    if (key) groups.set(key, group);
  }
  const representatives = new Map();
  for (const entry of selectSeoSessionEntries(scheduleEntries)) {
    const key = getSessionKey(entry) || entry.id;
    if (key) representatives.set(key, entry);
  }
  return { groups, representatives };
}

/**
 * Lazy per-runtime context. Each getter computes only what the current route
 * needs and memoizes it, so a browser route never builds the complete site
 * page collection while buildSeoPages can still share work across routes.
 */
function createSeoContext(runtime) {
  const memo = new Map();
  const remember = (key, build) => {
    if (!memo.has(key)) memo.set(key, build());
    return memo.get(key);
  };
  const ctx = {
    runtime,
    sports: () =>
      remember('sports', () =>
        [...new Set((runtime.scheduleEntries || []).map((entry) => getSportGroup(entry.sport)).filter(Boolean))].sort(
          (left, right) => left.localeCompare(right)
        )
      ),
    sessionIndex: () => remember('sessionIndex', () => buildSessionIndex(runtime.scheduleEntries || [])),
    overview: (sport) => remember(`overview:${sport}`, () => buildSportQualificationOverview(runtime, sport)),
    quotaLeaderboard: () =>
      remember('quotaLeaderboard', () => buildQuotaLeaderboard(runtime, { limit: QUOTA_LEADERBOARD_LIMIT })),
    sessionCount: () => remember('sessionCount', () => countUniqueSessions(runtime.scheduleEntries || [])),
    relatedSessions: (entry) =>
      remember(`related:${getSessionKey(entry) || entry?.id}`, () => {
        const sport = getSportGroup(entry.sport);
        const key = getSessionKey(entry) || entry.id;
        const { representatives } = ctx.sessionIndex();
        const related = [];
        const seen = new Set([key]);
        for (const item of runtime.scheduleEntries || []) {
          if (!item.id || !item.startAtUtc || !item.sport) continue;
          if (getSportGroup(item.sport) !== sport) continue;
          const itemKey = getSessionKey(item) || item.id;
          if (seen.has(itemKey) || !representatives.has(itemKey)) continue;
          seen.add(itemKey);
          related.push(item);
          if (related.length >= 4) break;
        }
        return related;
      })
  };
  return ctx;
}

const seoContextCache = new WeakMap();

function getSeoContext(runtime) {
  let ctx = seoContextCache.get(runtime);
  if (!ctx) {
    ctx = createSeoContext(runtime);
    seoContextCache.set(runtime, ctx);
  }
  return ctx;
}

/**
 * Canonical session URL (with event anchor) for an entry whose session is
 * content-eligible, or null when the session has no indexable page yet.
 */
function sessionEventHref(ctx, entry) {
  const key = getSessionKey(entry) || entry?.id;
  if (!key) return null;
  return ctx.sessionIndex().representatives.has(key) ? getSessionEventPath(entry) : null;
}

function keyFinalsSection(entries, sport, ctx) {
  const finals = entries
    .filter(
      (entry) =>
        entry.startAtUtc && /\b(final|medal|gold|bronze)\b/i.test(`${entry.eventName} ${entry.description || ''}`)
    )
    .slice(0, 5);

  if (!finals.length) return null;

  return {
    heading: `Key ${sportSeoName(sport)} finals and medal sessions`,
    items: finals.map((entry) => {
      const href = sessionEventHref(ctx, entry);
      return {
        text: `${entry.eventName} - ${formatDateTime(entry.startAtUtc)} - ${entry.venue || 'Venue TBC'}`,
        links: href
          ? [{ href, label: 'Session details' }]
          : [{ href: getSportPath(sport), label: `${sportSeoName(sport)} schedule` }]
      };
    })
  };
}

function buildHomePage(ctx) {
  const { runtime } = ctx;
  const sports = ctx.sports();
  const sessionCount = ctx.sessionCount();
  const quotaLeaderboard = ctx.quotaLeaderboard();
  return {
    url: routeUrl('/'),
    title: seoTitle('LA 2028 Schedule, Qualification & Country Dashboards'),
    description: `Explore ${sessionCount} LA 2028 sessions across ${sports.length} sport categories, confirmed qualification records by country, local-time schedules and calendar exports.`,
    heading: 'LA 2028 schedule, qualification and country dashboards',
    facts: [
      `${runtime.countries.length} country dashboards`,
      `${sports.length} sport categories tracked`,
      'Times shown in each visitor local timezone'
    ],
    sections: quotaLeaderboard.length
      ? [
          {
            heading: `Top ${quotaLeaderboard.length} countries by confirmed quota places`,
            items: quotaLeaderboard.map((entry) => ({
              text: `${entry.name} (${entry.noc}): ${entry.quotaCount} confirmed quota ${entry.quotaCount === 1 ? 'place' : 'places'} across ${entry.sportCount} ${entry.sportCount === 1 ? 'sport category' : 'sport categories'}`,
              links: [{ href: `/countries/${entry.noc}`, label: `${entry.name} dashboard` }]
            }))
          }
        ]
      : [],
    links: [
      { href: '/schedule', label: 'Full LA 2028 schedule' },
      { href: '/changes', label: 'Recent schedule changes' },
      { href: '/countries/NED', label: 'Netherlands dashboard' }
    ],
    structuredData: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        url: routeUrl('/'),
        description: 'Independent LA 2028 schedule explorer with country dashboards and calendar exports.'
      }
    ]
  };
}

function buildSchedulePage(ctx) {
  const { runtime } = ctx;
  const sports = ctx.sports();
  return {
    url: routeUrl('/schedule'),
    title: seoTitle('LA 2028 Olympic Schedule: All Sessions & Times'),
    description:
      'Browse the full LA 2028 competition schedule by sport, date, venue, and session code, with local-time display, qualification links and calendar export.',
    heading: 'LA 2028 competition schedule',
    facts: [
      `${runtime.scheduleEntries.length} schedule entries`,
      'Local time plus LA reference time',
      'Export filtered sessions to calendar'
    ],
    links: sports.slice(0, 12).map((sport) => ({ href: getSportPath(sport), label: `${sport} schedule` }))
  };
}

function buildSportsPage(ctx) {
  const sports = ctx.sports();
  const sportSections = SPORT_CATEGORY_ORDER.flatMap((category) => {
    const categorySports = sports.filter((sport) => sportCategory(sport) === category);
    return categorySports.length
      ? [
          {
            heading: `${category} at LA 2028`,
            items: categorySports.map((sport) => ({
              text: sportSeoName(sport),
              links: [{ href: getSportPath(sport), label: `${sportSeoName(sport)} schedule and qualification` }]
            }))
          }
        ]
      : [];
  });
  return {
    url: routeUrl('/sports'),
    title: seoTitle('LA 2028 Sport Categories: Full List & Schedules'),
    description: `All ${sports.length} sport categories in the LA 2028 schedule, with session times, venues and confirmed qualification records by country. Find your sport and see who has qualified.`,
    heading: 'LA 2028 sport categories: full list',
    facts: [
      `${sports.length} sport categories tracked`,
      'Schedule and confirmed qualification information in one place',
      'Times shown in each visitor local timezone'
    ],
    sections: sportSections,
    links: sports
      .slice(0, 12)
      .map((sport) => ({ href: getSportPath(sport), label: `${sport} schedule and qualification` }))
  };
}

function buildChangesPage(ctx) {
  const { runtime } = ctx;
  return {
    url: routeUrl('/changes'),
    title: seoTitle('LA 2028 Qualification & Schedule Changes'),
    description:
      'Track verified changes to the LA 2028 schedule and qualification records, including new quotas, selections, withdrawals and official source updates.',
    heading: 'Recent LA 2028 schedule and qualification changes',
    facts: [`${runtime.changes.length} tracked changes`, `Last checked ${runtime.checkedAt || 'pending'}`],
    sections: [
      {
        heading: 'What the change feed tracks',
        items: [
          { text: 'New official quota allocations by country and sport.' },
          { text: 'Named athlete and team selections after an NOC confirms them.' },
          { text: 'Schedule, session-time and venue corrections from the official LA28 source.' },
          { text: 'Withdrawals, replacements and other lifecycle changes without deleting history.' }
        ]
      }
    ],
    links: [{ href: '/schedule', label: 'Browse schedule' }]
  };
}

function buildSourcesPage(ctx) {
  const { runtime } = ctx;
  const qualificationSourceCount = (runtime.meta?.qualificationSources || []).length;
  return {
    url: routeUrl('/sources'),
    title: seoTitle('LA 2028 Data Sources & Verification'),
    description:
      'See which official IOC, International Federation and NOC sources Games28 uses for LA 2028 schedule and qualification data, and how records are verified.',
    heading: 'Games28 data and sources',
    facts: [
      'Official sources only for published qualification records',
      `${qualificationSourceCount} qualification sources tracked`,
      `${runtime.qualificationSystems?.length || 0} qualification systems covered`,
      `Last checked ${runtime.checkedAt || 'pending'}`
    ],
    sections: [
      {
        heading: 'How verification works',
        items: [
          { text: 'Schedule data comes from the official LA28 By Event and By Session PDFs.' },
          {
            text: 'Qualification cards require an official IOC, IF, NOC or national-federation source URL and a source date.'
          },
          { text: 'Rankings, projections and media reports never create a published qualification card.' },
          { text: 'Pending and rejected review candidates stay auditable but are not published.' }
        ]
      }
    ],
    links: [
      { href: '/schedule', label: 'Browse schedule' },
      { href: '/countries', label: 'Browse country dashboards' }
    ]
  };
}

function buildReportPage() {
  return {
    url: routeUrl('/report'),
    title: 'Report a Games28 Update | Games28',
    description:
      'Report a possible LA 2028 schedule correction or missing qualification to Games28. Every report is checked before anything is published.',
    heading: 'Report a Games28 update',
    indexable: false,
    facts: ['Reports stay private until reviewed', 'Official sources are required before publication'],
    links: [
      { href: '/schedule', label: 'Browse schedule' },
      { href: '/sources', label: 'Data and sources' }
    ]
  };
}

function buildAdminPage() {
  return {
    url: routeUrl('/admin'),
    title: 'Private Review Console | Games28',
    description: 'Private Games28 qualification review console.',
    heading: 'Private review console',
    indexable: false
  };
}

function buildCountriesPage(ctx) {
  const { runtime } = ctx;
  const countryDirectorySections = [...new Set(runtime.countries.map((country) => country.continent).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right))
    .map((continent) => ({
      heading: `${continent} country dashboards`,
      items: runtime.countries
        .filter((country) => country.continent === continent)
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((country) => ({
          text: country.name,
          links: [{ href: `/countries/${country.noc}`, label: `${country.name} dashboard` }]
        }))
    }));
  return {
    url: routeUrl('/countries'),
    title: seoTitle('LA 2028 Countries: Qualification & Schedule'),
    description:
      'Follow every country at LA 2028 with confirmed qualification records, quota places, session schedules, official sources and local-time calendar exports.',
    heading: 'LA 2028 country dashboards',
    facts: [
      `${runtime.countries.length} countries tracked`,
      'Confirmed quotas and selections only',
      'Times shown in each visitor local timezone'
    ],
    sections: countryDirectorySections,
    links: runtime.countries.slice(0, 12).map((country) => ({
      href: `/countries/${country.noc}`,
      label: `${country.name} dashboard`
    }))
  };
}

function buildCountryPage(ctx, country) {
  const { runtime } = ctx;
  const indexable = isCountryDashboardIndexable(runtime, country.noc);
  const countryCards = runtime.athleteCards.filter((card) => card.noc === country.noc);
  const dashboard = buildCountryDashboard(runtime, country.noc);
  const confirmed = dashboard.confirmedSessions;
  const confirmedSessionCount = dashboard.stats.confirmedSessionCount;
  // Only sports with cards for this country can produce sections; overviews
  // for other sports would filter down to empty sections anyway.
  const relevantSports = new Set(countryCards.flatMap((card) => getQualificationSportLabels(runtime, card)));
  const countrySections = ctx
    .sports()
    .filter((sport) => relevantSports.has(sport))
    .flatMap((sport) => qualificationSections(ctx.overview(sport).groups, sport, country.noc));
  const countrySportList = countrySports(countryCards);
  const quotaPlaces = countryQuotaPlaces(countryCards);
  const sportNames = countrySportList.map(sportSeoName);
  return {
    url: routeUrl(`/countries/${country.noc}`),
    title: seoTitle(`${country.name} LA 2028: Qualification & Schedule`),
    sections: [
      ...countrySections,
      ...(confirmed.length
        ? [
            {
              heading: 'Confirmed sessions (Los Angeles time)',
              items: confirmed.map((entry) => {
                const href = sessionEventHref(ctx, entry);
                return {
                  text: `${entry.eventName} - ${formatDateTime(entry.startAtUtc)}`,
                  links: href
                    ? [{ href, label: 'Session details' }]
                    : [{ href: getSportPath(entry.sport), label: `${entry.sport} schedule` }]
                };
              })
            }
          ]
        : [])
    ],
    description: countryCards.length
      ? `${country.name} has ${quotaPlaces} confirmed LA 2028 quota place${quotaPlaces === 1 ? '' : 's'} in ${joinList(sportNames)}. See the schedule, official sources and qualification details.`
      : `Follow ${country.name} at LA 2028. Confirmed quotas, selections and sessions appear here only after official confirmation.`,
    heading: `${country.name} LA 2028 qualification and schedule`,
    facts: [
      `NOC ${country.noc}`,
      country.continent,
      `${countryCards.length} verified qualification record${countryCards.length === 1 ? '' : 's'} across ${countrySportList.length} ${countrySportList.length === 1 ? 'sport category' : 'sport categories'}`,
      `${quotaPlaces} quota place${quotaPlaces === 1 ? '' : 's'}`,
      `${confirmedSessionCount} confirmed session${confirmedSessionCount === 1 ? '' : 's'}`,
      'A quota does not confirm an athlete selection or an appearance in a specific session.'
    ],
    indexable,
    links: [
      { href: '/schedule', label: 'Full schedule' },
      { href: '/changes', label: 'Recent changes' },
      ...countrySportList.slice(0, 4).map((sport) => ({
        href: getSportPath(sport),
        label: `${sportSeoName(sport)} schedule`
      }))
    ],
    structuredData: [
      breadcrumbJsonLd([
        { name: 'Games28', url: routeUrl('/') },
        { name: 'Countries', url: routeUrl('/countries') },
        { name: country.name, url: routeUrl(`/countries/${country.noc}`) }
      ])
    ]
  };
}

function buildSportPage(ctx, sport) {
  const { runtime } = ctx;
  const entries = runtime.scheduleEntries.filter((entry) => getSportGroup(entry.sport) === sport);
  const entrySessionCount = countUniqueSessions(entries);
  const overview = ctx.overview(sport);
  const { quotaCount, countryCount, recordCount } = overview.stats;
  const hasQualifications = recordCount > 0;
  const sportName = sportSeoName(sport);
  const venueCount = new Set(entries.map((entry) => entry.venue).filter(Boolean)).size;
  const system = findQualificationSystem(runtime, sport);
  const systemSection = qualificationSystemSection(runtime, sport);
  const keyFinals = keyFinalsSection(entries, sport, ctx);
  // Aggregate actual quota places and countries from the overview stats
  // instead of counting qualification cards (one card can hold several
  // quota places, and named selections are not quota places).
  const qualificationSummary = `${quotaCount} confirmed quota place${quotaCount === 1 ? '' : 's'} across ${countryCount} ${countryCount === 1 ? 'country' : 'countries'}`;
  return {
    url: routeUrl(getSportPath(sport)),
    title: seoTitle(`${sportName} LA 2028: ${hasQualifications ? 'Qualification & Schedule' : 'Full Schedule'}`),
    sections: [
      ...qualificationSections(overview.groups, sport),
      ...(systemSection ? [systemSection] : []),
      ...(keyFinals ? [keyFinals] : []),
      {
        heading: 'Schedule preview (Los Angeles time)',
        items: entries.slice(0, 8).map((entry) => {
          const href = sessionEventHref(ctx, entry);
          return {
            text: `${entry.eventName} — ${formatDateTime(entry.startAtUtc)} — ${entry.venue || 'Venue TBC'}`,
            links: href ? [{ href, label: 'Session details' }] : []
          };
        })
      }
    ],
    description: hasQualifications
      ? `${sportName} at LA 2028: full schedule plus ${qualificationSummary}. Session times, venues and official sources.`
      : `Full ${sportName} schedule for LA 2028 with session times, venues and calendar export. Qualification records are added only after official confirmation.`,
    heading: `${sportName} at LA 2028`,
    facts: [
      `${entrySessionCount} session${entrySessionCount === 1 ? '' : 's'} tracked`,
      `${venueCount} venue${venueCount === 1 ? '' : 's'}`,
      hasQualifications ? qualificationSummary : 'No confirmed quota places yet',
      system
        ? `Qualification rules: ${system.governingBody}`
        : 'Qualification records publish only after official confirmation',
      'Times convert to each visitor local timezone'
    ],
    links: [
      ...entries
        .filter((entry) => sessionEventHref(ctx, entry))
        .slice(0, 8)
        .map((entry) => ({
          href: getSessionEventPath(entry),
          label: compact(`${entry.eventName} ${entry.sessionCode || ''}`)
        })),
      { href: '/sports', label: 'All LA 2028 sport categories' },
      { href: '/schedule', label: 'Full LA 2028 schedule' },
      ...(system?.rulesUrl ? [{ href: system.rulesUrl, label: 'Official qualification source' }] : [])
    ],
    structuredData: [
      breadcrumbJsonLd([
        { name: 'Games28', url: routeUrl('/') },
        { name: 'Sports', url: routeUrl('/sports') },
        { name: sport, url: routeUrl(getSportPath(sport)) }
      ])
    ]
  };
}

/**
 * Canonical session page: one indexable page per content-eligible
 * sessionCode, covering every event row in the session. Each event row gets
 * an anchor so event-specific links can target the canonical URL.
 */
function buildCanonicalSessionPage(ctx, key) {
  const index = ctx.sessionIndex();
  const sessionEntries = index.groups.get(key) || [];
  const entry = index.representatives.get(key) || sessionEntries[0];
  if (!entry) return null;
  const indexable = index.representatives.has(key);
  const url = routeUrl(getCanonicalSessionPath(entry));
  const venue = findVenue(entry.venue);
  const eventNames = [...new Set(sessionEntries.map((item) => item.eventName).filter(Boolean))];
  const sportName = sportSeoName(entry.sport);
  const sessionCode = entry.sessionCode || key;
  const shortDate = formatShortDate(entry.startAtUtc);
  const fullDate = formatDateTime(entry.startAtUtc);
  const venueName = entry.venue || 'Venue TBC';
  const multiEvent = sessionEntries.length > 1;
  const related = ctx.relatedSessions(entry);

  return {
    url,
    title: multiEvent
      ? seoTitle(`Session ${sessionCode} - ${shortDate}`, `LA 2028 ${sportName}`)
      : seoTitle(`${entry.eventName} - ${shortDate}`, `LA 2028 ${sportName}`),
    description: compact(
      multiEvent
        ? `Session ${sessionCode}: ${joinList(eventNames)} at ${venueName} on ${fullDate}. All ${sessionEntries.length} events in this ${sportName} session, with start times, venue and the full LA 2028 schedule.`
        : `Session ${sessionCode}: ${entry.eventName} at ${venueName} on ${fullDate}. Start time, venue, related events and the full ${sportName} schedule.`
    ),
    heading: multiEvent ? `${entry.sport}: Session ${sessionCode}` : `${entry.sport}: ${entry.eventName}`,
    ...(!indexable ? { indexable: false } : {}),
    sections: [
      {
        heading: 'Session overview',
        items: [
          {
            text: multiEvent
              ? `${joinList(eventNames)} are part of the ${sportName} programme at the LA 2028 Olympic Games.`
              : `${entry.eventName} is part of the ${sportName} programme at the LA 2028 Olympic Games.`
          },
          { text: `Date and time: ${fullDate}` },
          { text: `Venue: ${venueName}` },
          { text: `Session code: ${entry.sessionCode || 'TBD'}` }
        ]
      },
      ...(multiEvent
        ? [
            {
              heading: `All events in session ${sessionCode}`,
              items: sessionEntries.map((item) => ({
                text: `${item.eventName} - ${formatDateTime(item.startAtUtc)} - ${item.venue || 'Venue TBC'}`,
                anchor: item.id
              }))
            }
          ]
        : []),
      ...(related.length
        ? [
            {
              heading: `Related ${sportName} sessions`,
              items: related.map((item) => ({
                text: `${item.eventName} - ${formatDateTime(item.startAtUtc)} - ${item.venue || 'Venue TBC'}`,
                links: [{ href: getSessionEventPath(item), label: 'Session details' }]
              }))
            }
          ]
        : [])
    ],
    facts: [
      `Session ${entry.sessionCode || 'TBD'}`,
      sportName,
      ...(multiEvent ? [`${sessionEntries.length} events in this session`] : []),
      venueName,
      ...(venue ? [venueAddress(venue)] : []),
      'Organized by LA28; Games28 is an independent guide',
      fullDate
    ],
    links: [
      { href: eventOrganizer.url, label: 'Official organizer: LA28' },
      ...(venue ? [{ href: venue.sourceUrl, label: 'Venue address source' }] : []),
      { href: getSportPath(entry.sport), label: `${sportName} schedule` },
      { href: '/schedule', label: 'Full LA 2028 schedule' },
      ...related.map((item) => ({ href: getSessionEventPath(item), label: item.eventName }))
    ],
    structuredData: [
      breadcrumbJsonLd([
        { name: 'Games28', url: routeUrl('/') },
        { name: entry.sport, url: routeUrl(getSportPath(entry.sport)) },
        { name: multiEvent ? `Session ${sessionCode}` : entry.eventName, url }
      ]),
      ...sessionEntries.map((item) => eventJsonLd(item, url))
    ].filter(Boolean)
  };
}

/**
 * Alias page for an older event-row URL. The event details stay
 * understandable, but the page is noindex and canonicalizes to the session
 * page so search engines consolidate ranking signals on one URL per session.
 */
function buildSessionAliasPage(ctx, entry) {
  const index = ctx.sessionIndex();
  const key = getSessionKey(entry) || entry.id;
  const sessionEntries = index.groups.get(key) || [entry];
  const canonicalPath = getCanonicalSessionPath(entry);
  const canonicalUrl = routeUrl(canonicalPath);
  const ownUrl = routeUrl(getSessionPath(entry.id));
  const venue = findVenue(entry.venue);
  const sportName = sportSeoName(entry.sport);
  const sessionCode = entry.sessionCode || key;
  const shortDate = formatShortDate(entry.startAtUtc);
  const fullDate = formatDateTime(entry.startAtUtc);
  const venueName = entry.venue || 'Venue TBC';
  const siblings = sessionEntries.filter((item) => item.id !== entry.id);
  const related = ctx.relatedSessions(entry);

  return {
    url: ownUrl,
    canonicalUrl,
    indexable: false,
    title: seoTitle(`${entry.eventName} - ${shortDate}`, `LA 2028 ${sportName}`),
    description: compact(
      `${entry.eventName} at ${venueName} on ${fullDate} is one event in ${sportName} session ${sessionCode} at LA 2028. Open the canonical session page for every event, start time and venue detail.`
    ),
    heading: `${entry.sport}: ${entry.eventName}`,
    sections: [
      {
        heading: 'Event overview',
        items: [
          { text: `${entry.eventName} is part of the ${sportName} programme at the LA 2028 Olympic Games.` },
          { text: `Date and time: ${fullDate}` },
          { text: `Venue: ${venueName}` },
          { text: `Session code: ${entry.sessionCode || 'TBD'}` },
          {
            text: `This page covers a single event row. Session ${sessionCode} has a canonical page listing every event in the session.`,
            links: [{ href: canonicalPath, label: `Open session ${sessionCode}` }]
          }
        ]
      },
      ...(siblings.length
        ? [
            {
              heading: `More events in session ${sessionCode}`,
              items: siblings.map((item) => ({
                text: `${item.eventName} - ${formatDateTime(item.startAtUtc)} - ${item.venue || 'Venue TBC'}`,
                links: [{ href: getSessionEventPath(item), label: 'Open in session page' }]
              }))
            }
          ]
        : []),
      ...(related.length
        ? [
            {
              heading: `Related ${sportName} sessions`,
              items: related.map((item) => ({
                text: `${item.eventName} - ${formatDateTime(item.startAtUtc)} - ${item.venue || 'Venue TBC'}`,
                links: [{ href: getSessionEventPath(item), label: 'Session details' }]
              }))
            }
          ]
        : [])
    ],
    facts: [
      `Session ${entry.sessionCode || 'TBD'}`,
      sportName,
      venueName,
      ...(venue ? [venueAddress(venue)] : []),
      'Organized by LA28; Games28 is an independent guide',
      fullDate
    ],
    links: [
      { href: canonicalPath, label: `Full session ${sessionCode} page` },
      { href: getSportPath(entry.sport), label: `${sportName} schedule` },
      { href: '/schedule', label: 'Full LA 2028 schedule' },
      { href: eventOrganizer.url, label: 'Official organizer: LA28' },
      ...(venue ? [{ href: venue.sourceUrl, label: 'Venue address source' }] : [])
    ],
    structuredData: [
      breadcrumbJsonLd([
        { name: 'Games28', url: routeUrl('/') },
        { name: entry.sport, url: routeUrl(getSportPath(entry.sport)) },
        { name: `Session ${sessionCode}`, url: canonicalUrl },
        { name: entry.eventName, url: ownUrl }
      ]),
      eventJsonLd(entry, canonicalUrl)
    ].filter(Boolean)
  };
}

/**
 * The complete canonical page collection for prerendering and the sitemap:
 * static routes, country dashboards, sport pages and one canonical session
 * page per sessionCode (indexable only when content-eligible).
 */
export function buildSeoPages(runtime) {
  const ctx = getSeoContext(runtime);
  const index = ctx.sessionIndex();
  const pages = [
    buildHomePage(ctx),
    buildSchedulePage(ctx),
    buildSportsPage(ctx),
    buildChangesPage(ctx),
    buildSourcesPage(ctx),
    buildReportPage(),
    buildCountriesPage(ctx),
    buildAdminPage()
  ];
  for (const country of runtime.countries || []) {
    pages.push(buildCountryPage(ctx, country));
  }
  for (const sport of ctx.sports()) {
    pages.push(buildSportPage(ctx, sport));
  }
  for (const key of index.groups.keys()) {
    const page = buildCanonicalSessionPage(ctx, key);
    if (page) pages.push(page);
  }
  return pages;
}

/**
 * Noindex alias pages for every older event-row URL whose path differs from
 * its canonical session URL. Each alias canonicalizes to the session page.
 */
export function buildSessionAliasPages(runtime) {
  const ctx = getSeoContext(runtime);
  const pages = [];
  for (const entry of runtime.scheduleEntries || []) {
    if (!entry.id) continue;
    if (canonicalRoutePath(getSessionPath(entry.id)) === canonicalRoutePath(getCanonicalSessionPath(entry))) {
      continue;
    }
    pages.push(buildSessionAliasPage(ctx, entry));
  }
  return pages;
}

const seoPageCache = new WeakMap();

function notFoundPage(pathname) {
  const path = String(pathname || '/').replace(/\/+$/, '') || '/';
  return {
    url: routeUrl(path),
    title: 'Page Not Found | Games28',
    description: 'Find LA 2028 country dashboards, sports and the competition schedule on Games28.',
    indexable: false
  };
}

function buildRoutePage(ctx, route, pathname) {
  const { runtime } = ctx;
  switch (route.name) {
    case 'home':
      return buildHomePage(ctx);
    case 'schedule':
      return buildSchedulePage(ctx);
    case 'sports':
      return buildSportsPage(ctx);
    case 'changes':
      return buildChangesPage(ctx);
    case 'sources':
      return buildSourcesPage(ctx);
    case 'report':
      return buildReportPage();
    case 'admin':
      return buildAdminPage();
    case 'countries':
      return buildCountriesPage(ctx);
    case 'country': {
      const country = (runtime.countries || []).find((item) => item.noc === route.noc);
      return country ? buildCountryPage(ctx, country) : notFoundPage(pathname);
    }
    case 'sport': {
      const sport = findSportBySlug(runtime.scheduleEntries || [], route.sportSlug);
      return sport ? buildSportPage(ctx, sport) : notFoundPage(pathname);
    }
    case 'session': {
      const resolved = resolveSessionRoute(runtime.scheduleEntries || [], route.sessionId);
      if (!resolved) return notFoundPage(pathname);
      if (resolved.isCanonical) {
        const page = buildCanonicalSessionPage(ctx, resolved.key);
        if (page) return page;
      }
      return buildSessionAliasPage(ctx, resolved.entry);
    }
    default:
      return notFoundPage(pathname);
  }
}

/**
 * Metadata for one browser route. Only the current route's page is built;
 * use buildSeoPages for the full prerender collection.
 */
export function getSeoPage(runtime, pathname) {
  let pages = seoPageCache.get(runtime);
  if (!pages) {
    pages = new Map();
    seoPageCache.set(runtime, pages);
  }
  const cacheKey = String(pathname || '/');
  if (!pages.has(cacheKey)) {
    pages.set(cacheKey, buildRoutePage(getSeoContext(runtime), parseRoute(pathname), pathname));
  }
  return pages.get(cacheKey);
}

export function seoHeadElements(page) {
  const meta = (key, value, property = false) => ({
    tag: 'meta',
    attributes: { [property ? 'property' : 'name']: key, content: value }
  });
  const canonicalUrl = page.canonicalUrl || page.url;
  return [
    { tag: 'title', content: page.title },
    meta('description', page.description),
    meta('robots', page.indexable === false ? 'noindex,follow' : 'index,follow'),
    { tag: 'link', attributes: { rel: 'canonical', href: canonicalUrl } },
    meta('og:title', page.title, true),
    meta('og:description', page.description, true),
    meta('og:type', 'website', true),
    meta('og:url', canonicalUrl, true),
    meta('og:image', SOCIAL_IMAGE_URL, true),
    meta('twitter:card', 'summary_large_image'),
    meta('twitter:title', page.title),
    meta('twitter:description', page.description),
    meta('twitter:image', SOCIAL_IMAGE_URL),
    ...(page.structuredData || []).map((data) => ({
      tag: 'script',
      attributes: { type: 'application/ld+json' },
      content: JSON.stringify(data).replace(/</g, '\\u003c')
    }))
  ];
}

export function applySeoPage(page, doc = document) {
  doc.head
    .querySelectorAll(
      'title,meta[name="description"],meta[name="robots"],meta[property^="og:"],meta[name^="twitter:"],link[rel="canonical"],script[type="application/ld+json"]'
    )
    .forEach((node) => node.remove());
  for (const { tag, attributes = {}, content } of seoHeadElements(page)) {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    doc.head.appendChild(node);
  }
}
