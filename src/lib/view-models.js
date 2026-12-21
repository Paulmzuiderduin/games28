import { annotateQuotaLinks } from './quota-links.js';
import { formatDayKey } from './format.js';
import { getSportGroup } from './sport-groups.js';
import { formatCanonicalEventLabel, resolveCanonicalQualificationEvent } from './qualification-events.js';
import { countUniqueSessions } from './schedule-events.js';

const EMPTY_COUNTRY = {
  noc: 'TBD',
  name: 'Unknown country',
  flag: 'TBD',
  continent: 'Unknown',
  medals: { gold: 0, silver: 0, bronze: 0, total: 0 }
};

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function sortByDate(items) {
  return [...items].sort((left, right) => {
    const a = left.startAtUtc || left.changedAt || '';
    const b = right.startAtUtc || right.changedAt || '';
    return String(a).localeCompare(String(b));
  });
}

export function getScheduleFilterDay(entry, timeZone) {
  // A date without a start time cannot safely be converted to the viewer's day.
  if (!entry.startAtUtc || !Number.isFinite(Date.parse(entry.startAtUtc))) return 'time-tbd';
  return formatDayKey(entry.startAtUtc, { timeZone });
}

/** @param {Array<any>} scheduleEntries @param {{ timeZone?: string }} [options] */
export function buildScheduleOptions(scheduleEntries, { timeZone } = {}) {
  const sportOptions = [...new Set(scheduleEntries.map((entry) => getSportGroup(entry.sport)).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b)
  );
  const dayOptions = [
    ...new Set(scheduleEntries.map((entry) => getScheduleFilterDay(entry, timeZone)).filter(Boolean))
  ].sort((a, b) => a.localeCompare(b));

  return { sportOptions, dayOptions };
}

export function getQualificationSportLabels(runtime, card) {
  const sources = runtime.meta?.qualificationSources || [];
  const matchingSources = sources.filter((source) => source.id === card.sourceId || source.sport === card.sport);
  const directSports = [
    ...new Set(
      matchingSources
        .flatMap((source) => {
          const qualificationEvents = source.qualificationEvents || [];
          return qualificationEvents
            .filter((event) => (event.sports || []).includes(card.sport))
            .flatMap((event) => event.sports || []);
        })
        .filter(Boolean)
    )
  ];

  // Some governing bodies cover related Olympic sports. Prefer the record's
  // explicit sport when the source directly lists it; only inherit the whole
  // governing-body group when the record uses a broader system label.
  if (directSports.length) return [...new Set(directSports.map(getSportGroup))];
  const cardSport = getSportGroup(card.sport);
  const sourceCoversCardSport = matchingSources.some((source) =>
    (source.sports || []).filter(Boolean).map(getSportGroup).includes(cardSport)
  );
  if (sourceCoversCardSport) return cardSport ? [cardSport] : [];

  const groupedSports = [
    ...new Set(
      matchingSources
        .flatMap((source) => source.sports || [])
        .filter(Boolean)
        .map(getSportGroup)
    )
  ];
  return groupedSports.length ? groupedSports : cardSport ? [cardSport] : [];
}

export function buildSportDirectory(runtime) {
  const sports = new Map();

  (runtime.scheduleEntries || []).forEach((entry) => {
    if (!entry.sport) return;
    const sport = getSportGroup(entry.sport);
    const summary = sports.get(sport) || {
      sport,
      sessionCount: 0,
      sessionKeys: new Set(),
      venues: new Set(),
      qualificationRecordCount: 0,
      qualificationCountries: new Set()
    };
    const sessionKey = entry.sessionCode || entry.id;
    if (sessionKey) summary.sessionKeys.add(sessionKey);
    if (entry.venue) summary.venues.add(entry.venue);
    sports.set(sport, summary);
  });

  (runtime.athleteCards || []).forEach((card) => {
    getQualificationSportLabels(runtime, card).forEach((sport) => {
      const summary = sports.get(sport);
      if (!summary) return;
      summary.qualificationRecordCount += 1;
      if (card.noc) summary.qualificationCountries.add(card.noc);
    });
  });

  return [...sports.values()]
    .map(({ sessionKeys, ...summary }) => ({
      ...summary,
      sessionCount: sessionKeys.size,
      venueCount: summary.venues.size,
      qualificationCountryCount: summary.qualificationCountries.size
    }))
    .sort((left, right) => left.sport.localeCompare(right.sport));
}

/** @param {Array<any>} scheduleEntries @param {any} filters @param {{ timeZone?: string }} [options] */
export function filterScheduleEntries(scheduleEntries, filters, { timeZone } = {}) {
  const query = normalizeText(filters.searchText);
  const exactRoundQuery = new Set(['final', 'finals', 'semifinal', 'semifinals', 'quarterfinal', 'quarterfinals']).has(
    query
  );

  return scheduleEntries.filter((entry) => {
    if (filters.sport !== 'all' && getSportGroup(entry.sport) !== getSportGroup(filters.sport)) {
      return false;
    }

    if (filters.dayKey !== 'all' && getScheduleFilterDay(entry, timeZone) !== filters.dayKey) {
      return false;
    }

    if (!query) {
      return true;
    }

    const haystack = normalizeText(`${entry.sport} ${entry.eventName} ${entry.venue} ${entry.sessionCode}`);
    if (exactRoundQuery) {
      return new RegExp(`\\b${query}\\b`).test(haystack);
    }
    return haystack.includes(query);
  });
}

export function filterCountries(countries, athleteCards, filters) {
  const favoriteSet = new Set(filters.favorites || []);
  const cardsByNoc = athleteCards.reduce((accumulator, card) => {
    accumulator.set(card.noc, (accumulator.get(card.noc) || 0) + 1);
    return accumulator;
  }, new Map());
  const query = normalizeText(filters.searchText);

  return countries
    .filter((country) => {
      if (filters.favoriteOnly && !favoriteSet.has(country.noc)) {
        return false;
      }

      if (!query) {
        return true;
      }

      const haystack = normalizeText(`${country.noc} ${country.name} ${country.continent}`);
      return haystack.includes(query);
    })
    .sort((left, right) => {
      const favoriteDelta = Number(favoriteSet.has(right.noc)) - Number(favoriteSet.has(left.noc));
      if (favoriteDelta !== 0) {
        return favoriteDelta;
      }

      const cardDelta = (cardsByNoc.get(right.noc) || 0) - (cardsByNoc.get(left.noc) || 0);
      if (cardDelta !== 0) {
        return cardDelta;
      }

      return left.name.localeCompare(right.name);
    });
}

function sessionMatchesQualificationEvent(runtime, entry, card) {
  if (!getQualificationSportLabels(runtime, card).includes(getSportGroup(entry.sport))) return false;
  if (entry.canonicalEventKey && card.canonicalEventKey) return entry.canonicalEventKey === card.canonicalEventKey;
  const disciplines = (card.disciplines || []).map(normalizeText).filter(Boolean);
  if (disciplines.length > 1) return false;
  if ((entry.athleteIds || []).includes(card.id)) return true;
  // Match exact event fields only. A sport match or fuzzy round-name match is
  // not evidence that another event (or another athlete) has a confirmed draw.
  const eventLabels = [entry.discipline, entry.eventName].map(normalizeText).filter(Boolean);
  return (
    disciplines.length === 1 && disciplines[0] !== normalizeText(card.sport) && eventLabels.includes(disciplines[0])
  );
}

export function buildCountryDashboard(runtime, noc) {
  const country = runtime.countries.find((entry) => entry.noc === noc);
  if (!country) return null;
  const athleteCards = annotateQuotaLinks(runtime.athleteCards.filter((card) => card.noc === noc));
  const namedAthletes = athleteCards.filter((card) => card.status === 'named');
  const quotaPlaces = athleteCards.filter((card) => card.status === 'quota');
  const confirmedSessions = sortByDate(
    runtime.scheduleEntries
      .filter(
        (entry) =>
          (entry.nocs || []).includes(noc) ||
          (entry.athleteIds || []).some((id) => athleteCards.some((card) => card.id === id))
      )
      .map((entry) => {
        const linkedCards = athleteCards.filter((card) => (entry.athleteIds || []).includes(card.id));
        return {
          ...entry,
          derivedStatus: 'confirmed',
          linkedQualificationId: linkedCards.length === 1 ? linkedCards[0].id : null,
          linkedQualificationLabel: linkedCards.length ? linkedCards.map((card) => card.name).join(', ') : country.name
        };
      })
  );
  const awaitingScheduleGroups = [
    ...athleteCards
      .map((card) => {
        if ((card.disciplines || []).length <= 1) return card;
        const disciplines = card.disciplines.filter(
          (discipline) =>
            !confirmedSessions.some((entry) =>
              sessionMatchesQualificationEvent(runtime, entry, {
                ...card,
                canonicalEventKey: null,
                disciplines: [discipline],
                id: null
              })
            )
        );
        return { ...card, disciplines, canonicalEventKey: null, hasPendingDisciplines: disciplines.length > 0 };
      })
      .filter(
        (card) =>
          card.hasPendingDisciplines ??
          !confirmedSessions.some((entry) => sessionMatchesQualificationEvent(runtime, entry, card))
      )
      .reduce((groups, card) => {
        const disciplines = [...new Set(card.disciplines || [])].sort();
        const key = `${card.sport}::${disciplines.join('|')}`;
        const group = groups.get(key) || {
          id: key,
          sport: card.sport,
          disciplines,
          entryCount: 0,
          sourceUrl: card.sourceUrl || null
        };
        group.entryCount += 1;
        groups.set(key, group);
        return groups;
      }, new Map())
      .values()
  ].sort((left, right) => left.sport.localeCompare(right.sport));
  const changes = sortByDate(
    runtime.changes.filter((change) => change.noc === noc || athleteCards.some((card) => card.id === change.entityId))
  ).reverse();

  const latestUpdateAt =
    athleteCards
      .map((card) => card.lastUpdatedAt)
      .filter(Boolean)
      .sort((a, b) => String(b).localeCompare(String(a)))[0] || runtime.checkedAt;

  return {
    country,
    athleteCards,
    namedAthletes,
    quotaPlaces,
    confirmedSessions,
    awaitingScheduleGroups,
    changes,
    latestUpdateAt,
    stats: {
      namedAthleteCount: namedAthletes.length,
      quotaCount: quotaPlaces.reduce(
        (total, card) => total + (Number.isInteger(card.quotaCount) && card.quotaCount > 0 ? card.quotaCount : 0),
        0
      ),
      confirmedSessionCount: countUniqueSessions(confirmedSessions),
      awaitingScheduleGroupCount: awaitingScheduleGroups.length
    }
  };
}

function qualificationStatusRank(card) {
  const state = String(card.state || '').toLowerCase();
  const status = String(card.status || '').toLowerCase();

  if (state === 'entered') return 0;
  if (state === 'selected') return 1;
  if (status === 'named') return 2;
  if (state === 'earned') return 3;
  if (state === 'allocated' || status === 'quota') return 4;
  return 5;
}

function qualificationGroupLabel(runtime, card, sport) {
  const canonicalEvent = card.canonicalEventLabel
    ? { label: card.canonicalEventLabel }
    : resolveCanonicalQualificationEvent(card, runtime.meta?.qualificationSources || []);
  if (canonicalEvent?.label) {
    return formatCanonicalEventLabel(canonicalEvent.label, sport);
  }

  const disciplines = [...new Set(card.disciplines || [])]
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
  if (!disciplines.length) return 'All qualification events';

  // Official announcements use both "Women's beach volleyball" and
  // "Beach Volleyball - Women's tournament" for the same Olympic event.
  // Present one concise, consistent event label on the sport page.
  if (sport === 'Beach Volleyball' && disciplines.length === 1) {
    const discipline = normalizeText(disciplines[0]);
    if (
      discipline.includes('women') &&
      (discipline.includes('beach volleyball') || discipline.includes('tournament'))
    ) {
      return "Women's tournament";
    }
    if (discipline.includes('men') && (discipline.includes('beach volleyball') || discipline.includes('tournament'))) {
      return "Men's tournament";
    }
  }

  return disciplines.join(' / ');
}

export function buildCountryQualificationOverview(runtime, cards) {
  const groups = new Map();

  (cards || []).forEach((card) => {
    const sport = getSportGroup(card.sport) || card.sport || 'Other sport';
    const group = groups.get(sport) || {
      id: sport,
      sport,
      cards: [],
      quotaCount: 0
    };
    group.cards.push({
      ...card,
      eventLabel: qualificationGroupLabel(runtime, card, sport)
    });
    group.quotaCount += Number.isInteger(card.quotaCount) && card.quotaCount > 0 ? card.quotaCount : 0;
    groups.set(sport, group);
  });

  const qualificationGroups = [...groups.values()]
    .map((group) => ({
      ...group,
      cards: group.cards.sort((left, right) => left.eventLabel.localeCompare(right.eventLabel))
    }))
    .sort((left, right) => left.sport.localeCompare(right.sport));

  return {
    groups: qualificationGroups,
    stats: {
      sportCount: qualificationGroups.length,
      eventCount: qualificationGroups.reduce((total, group) => total + group.cards.length, 0),
      quotaCount: qualificationGroups.reduce((total, group) => total + group.quotaCount, 0)
    }
  };
}

export function buildCountryScheduleStatusOverview(groups) {
  const sports = new Map();

  (groups || []).forEach((group) => {
    const sport = getSportGroup(group.sport) || group.sport || 'Other sport';
    const overview = sports.get(sport) || {
      id: sport,
      sport,
      disciplines: new Set(),
      entryCount: 0,
      sourceUrls: new Set()
    };
    (group.disciplines || []).forEach((discipline) => overview.disciplines.add(discipline));
    overview.entryCount += Number.isInteger(group.entryCount) && group.entryCount > 0 ? group.entryCount : 0;
    if (group.sourceUrl) overview.sourceUrls.add(group.sourceUrl);
    sports.set(sport, overview);
  });

  return [...sports.values()]
    .map((group) => ({
      ...group,
      disciplines: [...group.disciplines].sort(),
      sourceUrls: [...group.sourceUrls]
    }))
    .sort((left, right) => left.sport.localeCompare(right.sport));
}

export function buildSportQualificationOverview(runtime, sport) {
  const countryByNoc = new Map((runtime.countries || []).map((country) => [country.noc, country]));
  const cards = annotateQuotaLinks(runtime.athleteCards || [])
    .filter((card) => getQualificationSportLabels(runtime, card).includes(sport))
    .sort((left, right) => {
      const statusDelta = qualificationStatusRank(left) - qualificationStatusRank(right);
      if (statusDelta !== 0) return statusDelta;

      const countryDelta = String(countryByNoc.get(left.noc)?.name || left.noc).localeCompare(
        String(countryByNoc.get(right.noc)?.name || right.noc)
      );
      if (countryDelta !== 0) return countryDelta;

      return String(left.name).localeCompare(String(right.name));
    });
  const groups = new Map();

  cards.forEach((card) => {
    // A linked selection is rendered inside its quota row, not as a second place.
    if (
      card.allocationRecordId &&
      !card.allocationLinkProblem &&
      cards.some((quota) => quota.id === card.allocationRecordId)
    )
      return;
    const label = qualificationGroupLabel(runtime, card, sport);
    const group = groups.get(label) || {
      id: `${sport}::${label}`,
      label,
      cards: [],
      countries: new Set()
    };

    group.cards.push({
      ...card,
      country: countryByNoc.get(card.noc) || { ...EMPTY_COUNTRY, noc: card.noc, name: card.noc }
    });
    group.countries.add(card.noc);
    groups.set(label, group);
  });

  const groupedQualifications = [...groups.values()]
    .map((group) => ({
      ...group,
      countryCount: group.countries.size
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
  const namedCount = cards.filter(
    (card) => card.status === 'named' || ['selected', 'entered'].includes(card.state)
  ).length;
  const quotaCount = cards
    .filter((card) => card.status === 'quota')
    .reduce((total, card) => total + (Number.isInteger(card.quotaCount) ? card.quotaCount : 0), 0);

  return {
    cards,
    groups: groupedQualifications,
    stats: {
      countryCount: new Set(cards.map((card) => card.noc)).size,
      recordCount: cards.length,
      namedCount,
      quotaCount
    }
  };
}

export function buildHomeStats(runtime) {
  const sports = new Set(runtime.scheduleEntries.map((entry) => getSportGroup(entry.sport)).filter(Boolean));
  const countriesWithCards = new Set(runtime.athleteCards.map((card) => card.noc));

  return [
    {
      label: 'Sessions tracked',
      value: countUniqueSessions(runtime.scheduleEntries)
    },
    {
      label: 'Sport categories in schedule',
      value: sports.size
    },
    {
      label: 'Countries indexed',
      value: runtime.countries.length
    },
    {
      label: 'Countries with qualification data',
      value: countriesWithCards.size
    }
  ];
}

export const QUOTA_LEADERBOARD_LIMIT = 10;
const INACTIVE_LEADERBOARD_STATES = new Set(['withdrawn', 'replaced']);

/**
 * Ranks countries by confirmed quota places so the homepage
 * leaderboard stays in sync with the runtime dataset automatically.
 * Only active quota records count; linked named athletes never double-count.
 * @param {any} runtime @param {{ limit?: number }} [options]
 */
export function buildQuotaLeaderboard(runtime, { limit = QUOTA_LEADERBOARD_LIMIT } = {}) {
  const countryByNoc = new Map((runtime.countries || []).map((country) => [country.noc, country]));
  const totalsByNoc = new Map();

  (runtime.athleteCards || []).forEach((card) => {
    if (card.status !== 'quota' || !card.noc) return;
    if (INACTIVE_LEADERBOARD_STATES.has(String(card.state || '').toLowerCase())) return;
    const quotaCount = Number.isInteger(card.quotaCount) && card.quotaCount > 0 ? card.quotaCount : 0;
    if (!quotaCount) return;
    const entry = totalsByNoc.get(card.noc) || { noc: card.noc, quotaCount: 0, sports: new Set() };
    entry.quotaCount += quotaCount;
    const sport = getSportGroup(card.sport);
    if (sport) entry.sports.add(sport);
    totalsByNoc.set(card.noc, entry);
  });

  const ranked = [...totalsByNoc.values()]
    .map((entry) => {
      const country = countryByNoc.get(entry.noc);
      return {
        noc: entry.noc,
        name: country?.name || entry.noc,
        country: country || { noc: entry.noc, name: entry.noc },
        quotaCount: entry.quotaCount,
        sportCount: entry.sports.size
      };
    })
    .sort((left, right) => right.quotaCount - left.quotaCount || left.name.localeCompare(right.name))
    .slice(0, Math.max(0, limit));

  // Competition ranking: tied countries share a rank and the next rank skips.
  let previous = null;
  return ranked.map((entry, index) => {
    const withRank = {
      ...entry,
      rank: previous && previous.quotaCount === entry.quotaCount ? previous.rank : index + 1
    };
    previous = withRank;
    return withRank;
  });
}
