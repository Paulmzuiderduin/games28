import { getSportGroup } from './sport-groups.js';
import { getSessionKey, groupEntriesBySession } from './schedule-events.js';

export const SITE_ORIGIN = 'https://games28.paulzuiderduin.com';
export const SITE_NAME = 'Games28';
export const SOCIAL_IMAGE_URL = `${SITE_ORIGIN}/social-card.png`;

export function slugify(value) {
  return (
    String(value || '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

export function getSportSlug(sport) {
  return slugify(getSportGroup(sport));
}

export function getSportPath(sport) {
  return `/sports/${getSportSlug(sport)}`;
}

export function findSportBySlug(scheduleEntries, sportSlug) {
  return (
    [...new Set((scheduleEntries || []).map((entry) => entry.sport).filter(Boolean))]
      .map(getSportGroup)
      .find(
        (sport) =>
          getSportSlug(sport) === sportSlug ||
          (sport === 'Boxing' && ['boxing-final-stages', 'boxing-preliminary-stages'].includes(sportSlug))
      ) || null
  );
}

/**
 * Event-row path (`/sessions/<entry id>`). These URLs predate canonical
 * session URLs and stay reachable as noindex aliases of the session page.
 */
export function getSessionPath(sessionId) {
  return `/sessions/${encodeURIComponent(sessionId)}`;
}

/** URL slug for a session key: 'ATH02' -> 'ath02'. */
export function getSessionCodeSlug(sessionKey) {
  return slugify(sessionKey);
}

/**
 * One canonical session URL per sessionCode (`/sessions/ath02`), shared by
 * every event row in the session. Entries without a sessionCode use their id.
 */
export function getCanonicalSessionPath(entry) {
  const key = getSessionKey(entry) || entry?.id;
  return `/sessions/${encodeURIComponent(getSessionCodeSlug(key))}`;
}

/**
 * Canonical session path plus an event anchor (`/sessions/ath02#<entry id>`),
 * so links can target the canonical session URL while preserving
 * event-specific navigation.
 */
export function getSessionEventPath(entry) {
  const path = getCanonicalSessionPath(entry);
  return entry?.id ? `${path}#${entry.id}` : path;
}

export function isCountryDashboardIndexable(runtime, noc) {
  const qualificationCount = (runtime?.athleteCards || []).filter((card) => card.noc === noc).length;
  const hasConfirmedSession = (runtime?.scheduleEntries || []).some(
    (entry) => Array.isArray(entry.nocs) && entry.nocs.includes(noc)
  );

  // Country dashboards with only one or two records are too similar to each
  // other to earn a search result. Keep them available to visitors, but wait
  // for enough confirmed data (or a confirmed session) before indexing them.
  return qualificationCount >= 3 || hasConfirmedSession;
}

export function selectSeoSessionEntries(scheduleEntries, limit = Number.POSITIVE_INFINITY) {
  const priorityPattern = /\b(final|gold medal|bronze medal|medal|marathon|opening|closing)\b/i;
  const withTimes = (scheduleEntries || []).filter((entry) => entry.startAtUtc);
  const priority = withTimes.filter((entry) => priorityPattern.test(`${entry.eventName} ${entry.description}`));
  const remaining = withTimes.filter((entry) => !priority.includes(entry));
  const byStart = (left, right) => String(left.startAtUtc).localeCompare(String(right.startAtUtc));
  const ordered = [...priority.sort(byStart), ...remaining.sort(byStart)];
  const selected = [];
  const seenSessions = new Set();

  // A session can contain many event rows. Publish one canonical page per
  // session code instead of near-duplicate pages for every row. Every
  // content-eligible session (at least one row with a confirmed start time)
  // gets a canonical page; there is no arbitrary cap on the number of pages.
  for (const entry of ordered) {
    const sessionKey = entry.sessionCode || entry.id;
    if (seenSessions.has(sessionKey)) continue;
    seenSessions.add(sessionKey);
    selected.push(entry);
    if (selected.length >= limit) break;
  }

  return selected;
}

/**
 * Resolves a `/sessions/<id>` route to its session group.
 *
 * Returns `{ key, entries, entry, canonicalPath, isCanonical }`:
 * - `isCanonical: true` when the route is the canonical session URL; `entry`
 *   is then the session representative.
 * - `isCanonical: false` for older event-row URLs; `entry` is the matched
 *   event row and the page should render as a noindex alias with a canonical
 *   link to `canonicalPath`.
 *
 * Returns null when no session matches.
 */
export function resolveSessionRoute(scheduleEntries, sessionId) {
  const entries = scheduleEntries || [];
  const id = String(sessionId || '');
  if (!id) return null;

  const direct = entries.find((item) => item.id === id || (item.aliasIds || []).includes(id));
  if (direct) {
    const key = getSessionKey(direct) || direct.id;
    return {
      key,
      entries: entries.filter((item) => (getSessionKey(item) || item.id) === key),
      entry: direct,
      canonicalPath: getCanonicalSessionPath(direct),
      isCanonical: getSessionCodeSlug(key) === id
    };
  }

  for (const group of groupEntriesBySession(entries)) {
    const key = getSessionKey(group[0]) || group[0].id;
    if (getSessionCodeSlug(key) !== id) continue;
    const representative = selectSeoSessionEntries(group, 1)[0] || group[0];
    return {
      key,
      entries: group,
      entry: representative,
      canonicalPath: getCanonicalSessionPath(representative),
      isCanonical: true
    };
  }

  return null;
}

export function canonicalRoutePath(path) {
  const value = String(path || '/');
  const suffixIndex = value.search(/[?#]/);
  const pathname = suffixIndex === -1 ? value : value.slice(0, suffixIndex);
  const suffix = suffixIndex === -1 ? '' : value.slice(suffixIndex);
  const normalizedPath = pathname === '/' ? '/' : `${pathname.replace(/\/+$/, '')}/`;
  return `${normalizedPath}${suffix}`;
}

export function routeUrl(path) {
  return `${SITE_ORIGIN}${canonicalRoutePath(path)}`;
}
