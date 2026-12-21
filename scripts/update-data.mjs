import { fetchRestIdPages } from '../src/lib/pagination.js';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCountryRegistry } from './country-registry.mjs';
import {
  asComparableCountMap,
  buildChangeId,
  dayKeyFromDateLabel,
  parseCsv,
  readBuffer,
  readJson,
  readJsonIfExists,
  readJsonRequired,
  readText,
  sha256Hex,
  writeBufferIfChanged,
  writeJsonIfChanged,
  writeTextIfChanged
} from './dataset-utils.mjs';
import { buildScheduleCandidate } from './schedule-candidate.mjs';
import { buildQualificationPipeline, toQualificationCards } from './qualification-records.mjs';
import { buildQualificationSystemIndex, toQualificationSources } from './qualification-systems.mjs';
import { buildCountrySelectionRegistry, toCountrySelectionSources } from './country-selection-registry.mjs';
import { ingestQualificationSources } from './qualification-ingestion.mjs';
import { buildIocQualificationRulesIndex } from './ioc-qualification-documents.mjs';
import { applyEntryLists } from './schedule-entry-lists.mjs';
import { dedupeReviewQueue, reconcileConfirmedTrackerRecords } from './tracker-reconciliation.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const dataDir = resolve(rootDir, 'src/data');

const scheduleSnapshotPath = resolve(dataDir, 'community-schedule.csv');
const officialPageSnapshotPath = resolve(dataDir, 'official-page.html');
const officialPdfSnapshotPath = resolve(dataDir, 'official-schedule-by-event.snapshot.pdf');
const runtimePath = resolve(dataDir, 'runtime.json');
const sourceCheckPath = resolve(dataDir, 'source-check.json');
const qualificationSourcesPath = resolve(dataDir, 'qualification-sources.source.json');
const countrySelectionOverridesPath = resolve(dataDir, 'country-selection-source-overrides.json');
const registrySourcePath = resolve(dataDir, 'noc-registry.source.json');
const isoOverridesPath = resolve(dataDir, 'noc-iso-overrides.json');
const officialCandidatePath = resolve(dataDir, 'schedule-official-candidate.json');
const communityReferencePath = resolve(dataDir, 'schedule-community-reference.json');
const countryRegistryPath = resolve(dataDir, 'countries.registry.json');
const countrySelectionRegistryPath = resolve(dataDir, 'country-selection.registry.json');
const qualificationIngestionPath = resolve(dataDir, 'qualification-ingestion.json');
const scheduleEntryListsPath = resolve(dataDir, 'schedule-entry-lists.source.json');

const OFFICIAL_PAGE_URL = 'https://la28.org/en/games-plan/olympics.html#olympic-competition-schedule';
const COMMUNITY_SCHEDULE_URL =
  'https://docs.google.com/spreadsheets/d/1N8y_tcoS54UFA20kW2Sg3E1lGjupyoHC8c0KZ3WCfvs/export?format=csv&gid=1622079921';
const COMMUNITY_REFERENCE_URL =
  'https://docs.google.com/spreadsheets/d/1N8y_tcoS54UFA20kW2Sg3E1lGjupyoHC8c0KZ3WCfvs/edit?gid=1622079921#gid=1622079921';
const OFFICIAL_PDF_FALLBACK_URL =
  'https://la28.org/content/dam/latwentyeight/competition-schedule-imagery/uploaded-oct-25-oly-4-1/LA28OlympicGamesCompetitionScheduleByEventV4.1.pdf';
const OFFICIAL_SESSION_PDF_URL =
  'https://la28.org/content/dam/latwentyeight/competition-schedule-imagery/uploaded-oct-25-oly-4-1/LA28OlympicGamesCompetitionScheduleBySessionV4.1.pdf';
const IOC_NOC_LIST_URL = 'https://www.olympics.com/ioc/national-olympic-committees';
const OFFICIAL_PROMOTION_STREAK = 3;
const MAX_PUBLIC_CHANGES = 500;
// A stalled upstream must never hold the daily workflow open indefinitely.
const FETCH_TIMEOUT_MS = Math.max(1, Number(process.env.GAMES28_OFFICIAL_FETCH_TIMEOUT_MS) || 30000);

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent': 'games28-data-bot/0.2'
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  return {
    body: await response.text(),
    headers: Object.fromEntries(response.headers.entries())
  };
}

async function fetchBuffer(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent': 'games28-data-bot/0.2'
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  return {
    body: Buffer.from(await response.arrayBuffer()),
    headers: Object.fromEntries(response.headers.entries())
  };
}

export async function fetchApprovedReviewQueue() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Local builds deliberately do not have the private key. Treat that as an
  // unavailable source, never as proof that the approved queue is empty.
  if (!supabaseUrl || !serviceRoleKey) return { available: false, entries: [], statusesById: {} };

  // Fetch every candidate status, not only approved rows. A published record
  // may be removed only when Supabase explicitly says its review changed.
  const url = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/qualification_review_candidates?select=id,status,source_id,source_url,extracted_evidence,reason,detected_at,confirmation_record`;
  try {
    const rows = await fetchRestIdPages(url, {
      headers: { apikey: serviceRoleKey, authorization: `Bearer ${serviceRoleKey}` }
    });
    const statusesById = Object.fromEntries(rows.map((row) => [row.id, row.status]));
    return {
      available: true,
      statusesById,
      entries: rows
        .filter((row) => row.status === 'approved' && row.confirmation_record)
        .map((row) => ({
          id: row.id,
          resolution: 'approved',
          detectedAt: row.detected_at,
          sourceUrl: row.source_url,
          extractedEvidence: row.extracted_evidence,
          reason: row.reason,
          record: row.confirmation_record
        }))
    };
  } catch (error) {
    // Supabase is private review infrastructure, not a schedule source. A
    // temporary outage must not block the public dataset refresh or erase
    // previously approved records.
    console.warn(`Approved review queue unavailable; retaining previous approvals. ${error.message}`);
    return { available: false, entries: [], statusesById: {} };
  }
}

export function approvedRecordsFromRuntime(runtime) {
  return (runtime?.qualificationHistory || []).filter((record) => record.sourceRecordType === 'review_approved');
}

function reviewCandidateIdFor(record) {
  if (record?.reviewCandidateId) return record.reviewCandidateId;
  return String(record?.id || '').startsWith('approved-') ? record.id.slice('approved-'.length) : null;
}

export function retainedApprovedRecords(previousRuntime, reviewResult, currentReviewQueue = []) {
  const rebuiltCandidateIds = new Set(
    currentReviewQueue
      .filter((entry) => entry?.resolution === 'approved')
      .map((entry) => entry.id)
      .filter(Boolean)
  );
  const previous = approvedRecordsFromRuntime(previousRuntime).filter((record) => {
    const reviewCandidateId = reviewCandidateIdFor(record);
    // The current queue rebuilds this approval. Retaining the old history copy
    // as a direct record as well would duplicate it on every offline refresh.
    return !reviewCandidateId || !rebuiltCandidateIds.has(reviewCandidateId);
  });
  if (!reviewResult?.available) return previous;
  const statusesById = reviewResult.statusesById || {};
  return previous.filter((record) => {
    const reviewCandidateId = reviewCandidateIdFor(record);
    // An omitted row is not evidence of removal. Only an explicit status
    // change in Supabase is allowed to remove a public approval.
    // An explicit approved row is rebuilt from its current Supabase record.
    // A non-approved status removes it. Only an omitted row is retained.
    return !reviewCandidateId || !Object.hasOwn(statusesById, reviewCandidateId);
  });
}

export function preserveQualificationSourceHealth(currentChecks, previousSources = []) {
  const previousById = new Map(previousSources.map((source) => [source.id, source]));

  return currentChecks.map((source) => {
    const previous = previousById.get(source.id);
    if (source.checkStatus === 'reference_only') {
      return {
        ...source,
        lastSuccessfulAt: previous?.lastSuccessfulAt || (previous?.available ? previous.checkedAt : null),
        healthCheckFailedAt: null
      };
    }
    const requiresValidatedData = ['structured_live', 'final_entries_live'].includes(source.status);
    const healthy = source.available === true && (!requiresValidatedData || source.dataValidated === true);
    const previouslyHealthy =
      previous?.available === true && (!requiresValidatedData || previous?.dataValidated === true);
    return {
      ...source,
      lastSuccessfulAt: healthy
        ? source.checkedAt
        : previous?.lastSuccessfulAt || (previouslyHealthy ? previous.checkedAt : null),
      healthCheckFailedAt: healthy ? null : source.checkedAt
    };
  });
}

export function preserveUnavailableIngestion(current, previous = {}) {
  const scans = current.scans || [];
  const invalidSourceIds = new Set(
    current.sourceChecks
      .filter(
        (source) =>
          !source.available ||
          !scans.some((scan) => scan.sourceId === source.id && scan.dataValidated === true && !scan.truncated)
      )
      .map((source) => source.id)
  );
  const previousRecordsById = new Map((previous.structuredRecords || []).map((record) => [record.id, record]));
  const previousReviewsById = new Map((previous.reviewQueue || []).map((entry) => [entry.id, entry]));
  // An omitted row is not an official withdrawal. Preserve evidence history;
  // newer explicit records are resolved by the qualification lifecycle layer.
  const recordsById = new Map(previousRecordsById);
  for (const record of current.structuredRecords) {
    if (invalidSourceIds.has(record.sourceId)) continue;
    const previousRecord = previousRecordsById.get(record.id);
    recordsById.set(record.id, previousRecord ? { ...record, verifiedAt: previousRecord.verifiedAt } : record);
  }
  const reviewsById = new Map(previousReviewsById);
  for (const entry of current.reviewQueue) {
    const previousReview = previousReviewsById.get(entry.id);
    reviewsById.set(entry.id, previousReview ? { ...entry, detectedAt: previousReview.detectedAt } : entry);
  }
  return {
    ...current,
    structuredRecords: [...recordsById.values()],
    reviewQueue: [...reviewsById.values()]
  };
}

/**
 * @param {string} url
 * @param {string} snapshotPath
 * @param {{ validate?: (body: string) => boolean }} [options]
 */
async function fetchTextWithFallback(url, snapshotPath, { validate } = {}) {
  try {
    const result = await fetchText(url);
    if (validate && !validate(result.body)) {
      throw new Error('Fetched content did not pass snapshot validation');
    }
    await writeTextIfChanged(snapshotPath, result.body.endsWith('\n') ? result.body : `${result.body}\n`);
    return { ...result, fallbackUsed: false };
  } catch (error) {
    console.warn(`Falling back to snapshot for ${url}`, error.message);
    const snapshot = await readText(snapshotPath, '');
    if (!snapshot) {
      throw error;
    }
    return { body: snapshot, headers: {}, fallbackUsed: true };
  }
}

/**
 * @param {string} url
 * @param {string} snapshotPath
 * @param {{ persist?: boolean }} [options]
 */
async function fetchBufferWithFallback(url, snapshotPath, { persist = true } = {}) {
  try {
    const result = await fetchBuffer(url);
    if (persist) {
      await writeBufferIfChanged(snapshotPath, result.body);
    }
    return { ...result, fallbackUsed: false };
  } catch (error) {
    console.warn(`Falling back to snapshot for ${url}`, error.message);
    const snapshot = await readBuffer(snapshotPath, null);
    if (!snapshot) {
      throw error;
    }
    return { body: snapshot, headers: {}, fallbackUsed: true };
  }
}

function extractSchedulePdfUrl(html, scheduleKind) {
  const pattern = new RegExp(
    `href=["']([^"']*LA28OlympicGamesCompetitionScheduleBy${scheduleKind}V[^"'#?]+\\.pdf)["']`,
    'i'
  );
  const match = String(html || '').match(pattern);
  if (!match) {
    return null;
  }

  if (match[1].startsWith('http')) {
    return match[1];
  }

  return new URL(match[1], 'https://la28.org').toString();
}

export function extractOfficialPdfUrl(html) {
  return extractSchedulePdfUrl(html, 'Event') || OFFICIAL_PDF_FALLBACK_URL;
}

export function extractOfficialSessionPdfUrl(html) {
  return extractSchedulePdfUrl(html, 'Session') || OFFICIAL_SESSION_PDF_URL;
}

function hasOfficialScheduleLink(html) {
  return Boolean(extractSchedulePdfUrl(html, 'Event') || extractSchedulePdfUrl(html, 'Session'));
}

export function detectSourceVersion(pdfUrl, pdfBytes) {
  const fromUrl = /CompetitionScheduleByEvent(V\d+(?:\.\d+)*)\.pdf/i.exec(pdfUrl)?.[1];
  if (fromUrl) {
    return fromUrl.toUpperCase();
  }

  const text = Buffer.isBuffer(pdfBytes) ? pdfBytes.toString('latin1') : Buffer.from(pdfBytes || '').toString('latin1');
  const fromBytes = /Version\s+(\d+(?:\.\d+)*)/i.exec(text)?.[1];
  return fromBytes ? `V${fromBytes}` : 'UNKNOWN';
}

function normalizeCommunityReference(rows, sourceUrl) {
  return rows
    .map((row, index) => ({
      athleteIds: [],
      competitionDay: Number(row['Games Day']) || null,
      dateLabel: row.Date?.trim() || null,
      dayKey: row.Date?.trim() ? dayKeyFromDateLabel(row.Date.trim()) : null,
      description: row.Event?.trim() || '',
      discipline: row.Event?.trim() || row.Sport?.trim() || '',
      endTimeLocal: row['End Time']?.trim() || null,
      endAtUtc: null,
      eventName: row.Event?.trim() || '',
      gamesDay: Number(row['Games Day']) || null,
      id: `${row['Session Code']?.trim() || 'row'}--community--${index}`,
      nocs: [],
      phase: row['Session Type']?.trim() || 'Session',
      sessionCode: row['Session Code']?.trim() || null,
      sourcePdfHash: null,
      sourceUrl,
      sourceVersion: null,
      sport: row.Sport?.trim() || '',
      startTimeLocal: row['Start Time']?.trim() || null,
      startAtUtc: null,
      status: 'scheduled',
      timezone: 'PT',
      venue: row.Venue?.trim() || 'Venue TBC',
      zone: row.Zone?.trim() || ''
    }))
    .filter((entry) => entry.sessionCode && entry.sport && entry.eventName);
}

export function validateOfficialCandidate(candidate, communityReference, previousRuntime) {
  const duplicateIds = candidate.length - new Set(candidate.map((entry) => entry.id)).size;
  const missingRequired = candidate.filter(
    (entry) => !entry.sport || !entry.sessionCode || !entry.dateLabel || !entry.eventName
  ).length;
  const invalidTimes = candidate.filter(
    (entry) => entry.startAtUtc && entry.endAtUtc && entry.startAtUtc >= entry.endAtUtc
  ).length;
  const missingVenueRate = candidate.length
    ? candidate.filter((entry) => !entry.venue || entry.venue === 'Venue TBC').length / candidate.length
    : 1;
  const communityCount = communityReference.length;
  const countDeltaRatio = communityCount ? Math.abs(candidate.length - communityCount) / communityCount : 1;
  const previousCount =
    previousRuntime?.meta?.officialCandidateCount || previousRuntime?.scheduleEntries?.length || communityCount;
  const previousDeltaRatio = previousCount ? Math.abs(candidate.length - previousCount) / previousCount : 0;

  const candidateBySportDay = asComparableCountMap(
    candidate,
    (entry) => `${entry.sport}::${entry.dayKey || entry.dateLabel || 'unknown'}`
  );
  const communityBySportDay = asComparableCountMap(
    communityReference,
    (entry) => `${entry.sport}::${entry.dayKey || entry.dateLabel || 'unknown'}`
  );
  let maxBucketDelta = 0;

  new Set([...candidateBySportDay.keys(), ...communityBySportDay.keys()]).forEach((key) => {
    maxBucketDelta = Math.max(
      maxBucketDelta,
      Math.abs((candidateBySportDay.get(key) || 0) - (communityBySportDay.get(key) || 0))
    );
  });

  const issues = [];
  if (candidate.length < 1500) issues.push('candidate row count too low');
  if (duplicateIds > 0) issues.push('duplicate schedule ids detected');
  if (missingRequired > 0) issues.push('required fields missing');
  if (invalidTimes > 0) issues.push('invalid start/end ordering');
  if (missingVenueRate > 0.12) issues.push('venue null rate too high');
  if (countDeltaRatio > 0.25) issues.push('candidate/community row count delta too large');
  if (previousDeltaRatio > 0.3) issues.push('candidate/previous row count delta too large');
  if (maxBucketDelta > 20) issues.push('sport/day bucket delta too large');

  return {
    passed: issues.length === 0,
    issues,
    metrics: {
      candidateCount: candidate.length,
      communityCount,
      countDeltaRatio: Number(countDeltaRatio.toFixed(4)),
      previousCount,
      previousDeltaRatio: Number(previousDeltaRatio.toFixed(4)),
      duplicateIds,
      invalidTimes,
      maxBucketDelta,
      missingRequired,
      missingVenueRate: Number(missingVenueRate.toFixed(4))
    }
  };
}

export function choosePublishedSchedule({
  validation,
  candidate,
  communityReference,
  previousRuntime,
  sourceCheck,
  officialFetchUsedFallback = false
}) {
  const previousMeta = previousRuntime?.meta || {};
  const previousAuthority = previousMeta.scheduleAuthority || null;
  const previousPublished = Array.isArray(previousRuntime?.scheduleEntries) ? previousRuntime.scheduleEntries : [];
  const previousStreak = Number(sourceCheck?.officialShadowSuccessStreak || 0);
  const nextStreak = validation.passed && !officialFetchUsedFallback ? previousStreak + 1 : 0;
  const alreadyOfficial =
    ['official_pdf', 'stale_official'].includes(previousAuthority) && previousPublished.length > 0;

  if (validation.passed && !officialFetchUsedFallback && (alreadyOfficial || nextStreak >= OFFICIAL_PROMOTION_STREAK)) {
    return {
      publishedSchedule: candidate,
      scheduleAuthority: 'official_pdf',
      officialShadowSuccessStreak: nextStreak,
      promotionAchieved: previousAuthority !== 'official_pdf'
    };
  }

  if ((!validation.passed || officialFetchUsedFallback) && alreadyOfficial) {
    return {
      publishedSchedule: previousPublished,
      scheduleAuthority: 'stale_official',
      staleWarning: officialFetchUsedFallback
        ? 'The latest official schedule could not be fetched. Games28 is keeping the last verified official schedule; a cached PDF passing validation is not a fresh source check.'
        : 'Official parser validation failed on this refresh, so Games28 is serving the last known good official schedule.',
      officialShadowSuccessStreak: 0,
      promotionAchieved: false
    };
  }

  return {
    publishedSchedule: communityReference,
    scheduleAuthority: 'community_reference',
    officialShadowSuccessStreak: nextStreak,
    promotionAchieved: false
  };
}

export function detectChanges(previousRuntime, nextRuntime) {
  if (!previousRuntime) {
    return [
      {
        id: buildChangeId(['initial-import', nextRuntime.checkedAt]),
        entityId: 'schedule-import',
        entityType: 'schedule_entry',
        changeType: 'initial-import',
        changedAt: nextRuntime.checkedAt,
        noc: null,
        sourceUrl:
          nextRuntime.meta.scheduleAuthority === 'official_pdf'
            ? nextRuntime.meta.officialEventPdfUrl
            : nextRuntime.meta.communityScheduleUrl,
        summary: `Published ${nextRuntime.scheduleEntries.length} schedule rows into Games28.`
      }
    ];
  }

  const changes = [];
  const previousScheduleById = new Map(previousRuntime.scheduleEntries.map((entry) => [entry.id, entry]));

  nextRuntime.scheduleEntries.forEach((entry) => {
    const previous = previousScheduleById.get(entry.id);
    if (!previous) {
      changes.push({
        id: buildChangeId(['schedule-added', entry.id, nextRuntime.checkedAt]),
        entityId: entry.id,
        entityType: 'schedule_entry',
        changeType: 'schedule-added',
        changedAt: nextRuntime.checkedAt,
        noc: null,
        sourceUrl: entry.sourceUrl,
        summary: `Added session ${entry.sessionCode} for ${entry.eventName}.`
      });
      return;
    }

    const fields = ['startAtUtc', 'endAtUtc', 'dayKey', 'venue', 'eventName', 'sport', 'status'];
    const changedFields = fields.filter((field) => (previous[field] ?? null) !== (entry[field] ?? null));
    for (const field of ['nocs', 'athleteIds']) {
      if (JSON.stringify([...(previous[field] || [])].sort()) !== JSON.stringify([...(entry[field] || [])].sort()))
        changedFields.push(field);
    }

    if (changedFields.length) {
      changes.push({
        id: buildChangeId(['schedule-updated', entry.id, nextRuntime.checkedAt]),
        entityId: entry.id,
        entityType: 'schedule_entry',
        changeType: 'schedule-updated',
        changedAt: nextRuntime.checkedAt,
        noc: null,
        sourceUrl: entry.sourceUrl,
        summary: `Updated ${entry.eventName} (${entry.sessionCode}): ${changedFields.join(', ')}.`
      });
    }
  });

  const nextScheduleIds = new Set(
    nextRuntime.scheduleEntries.flatMap((entry) => [entry.id, ...(entry.aliasIds || [])])
  );
  for (const entry of previousRuntime.scheduleEntries) {
    if (nextScheduleIds.has(entry.id)) continue;
    changes.push({
      id: buildChangeId(['schedule-removed', entry.id, nextRuntime.checkedAt]),
      entityId: entry.id,
      entityType: 'schedule_entry',
      changeType: 'schedule-removed',
      changedAt: nextRuntime.checkedAt,
      noc: null,
      sourceUrl: entry.sourceUrl,
      summary: `Removed ${entry.eventName} (${entry.sessionCode}) from the published schedule.`
    });
  }
  const beforeHash = previousRuntime.meta?.officialPdfHash;
  const afterHash = nextRuntime.meta?.officialPdfHash;
  if (beforeHash && afterHash && beforeHash !== afterHash) {
    changes.push({
      id: buildChangeId(['schedule-source-updated', afterHash]),
      entityId: 'official-schedule-source',
      entityType: 'source',
      changeType: 'schedule-source-updated',
      changedAt: nextRuntime.checkedAt,
      noc: null,
      sourceUrl: nextRuntime.meta.officialEventPdfUrl,
      summary: 'The official schedule source was revised. Session changes are listed separately.'
    });
  }

  const previousCardsById = new Map(previousRuntime.athleteCards.map((card) => [card.id, card]));
  nextRuntime.athleteCards.forEach((card) => {
    const previous = previousCardsById.get(card.id);
    if (!previous) {
      changes.push({
        id: buildChangeId(['qualification-added', card.id, nextRuntime.checkedAt]),
        entityId: card.id,
        entityType: 'athlete_card',
        changeType: card.status === 'quota' ? 'quota-added' : 'named-athlete-added',
        changedAt: card.lastUpdatedAt || nextRuntime.checkedAt,
        noc: card.noc,
        sourceUrl: card.sourceUrl,
        summary: `${card.noc}: ${card.name} is now tracked as ${card.status}.`
      });
      return;
    }

    if (
      previous.status !== card.status ||
      previous.state !== card.state ||
      previous.subjectType !== card.subjectType ||
      previous.quotaCount !== card.quotaCount ||
      previous.name !== card.name ||
      previous.sourceUrl !== card.sourceUrl ||
      previous.canonicalEventKey !== card.canonicalEventKey ||
      JSON.stringify([...(previous.disciplines || [])].sort()) !== JSON.stringify([...(card.disciplines || [])].sort())
    ) {
      changes.push({
        id: buildChangeId(['qualification-updated', card.id, nextRuntime.checkedAt]),
        entityId: card.id,
        entityType: 'athlete_card',
        changeType: 'qualification-updated',
        changedAt: card.lastUpdatedAt || nextRuntime.checkedAt,
        noc: card.noc,
        sourceUrl: card.sourceUrl,
        summary: `${card.noc}: ${card.name} is now ${card.state || card.status}.`
      });
    }
  });

  const nextCardIds = new Set(nextRuntime.athleteCards.map((card) => card.id));
  previousRuntime.athleteCards.forEach((card) => {
    if (nextCardIds.has(card.id)) return;
    changes.push({
      id: buildChangeId(['qualification-removed', card.id, nextRuntime.checkedAt]),
      entityId: card.id,
      entityType: 'athlete_card',
      changeType: 'qualification-removed',
      changedAt: nextRuntime.checkedAt,
      noc: card.noc,
      sourceUrl: card.sourceUrl,
      summary: `${card.noc}: ${card.name} is no longer an active qualification record.`
    });
  });

  const merged = [...changes, ...(Array.isArray(previousRuntime.changes) ? previousRuntime.changes : [])];
  const seen = new Set();

  return merged
    .sort((left, right) => String(right.changedAt).localeCompare(String(left.changedAt)))
    .filter((change) => {
      if (seen.has(change.id)) return false;
      seen.add(change.id);
      return true;
    })
    .slice(0, MAX_PUBLIC_CHANGES);
}

function hasCommunityScheduleHeaders(body) {
  const header = String(body || '').split(/\r?\n/, 1)[0];
  return ['Session Code', 'Sport', 'Event'].every((column) => header.includes(column));
}

async function main() {
  const checkedAt = new Date().toISOString();
  const [
    sourceCheck,
    previousRuntime,
    qualificationInput,
    countrySelectionOverrides,
    previousIngestion,
    approvedReviewResult,
    entryListInput
  ] = await Promise.all([
    readJson(sourceCheckPath, {}),
    readJsonIfExists(runtimePath, null),
    readJsonRequired(qualificationSourcesPath),
    readJsonRequired(countrySelectionOverridesPath),
    readJsonIfExists(qualificationIngestionPath, { structuredRecords: [], reviewQueue: [] }),
    fetchApprovedReviewQueue(),
    readJsonIfExists(scheduleEntryListsPath, { entries: [] })
  ]);

  const officialPage = await fetchTextWithFallback(OFFICIAL_PAGE_URL, officialPageSnapshotPath, {
    validate: hasOfficialScheduleLink
  });
  const officialPdfUrl = extractOfficialPdfUrl(officialPage.body);
  const officialSessionPdfUrl = extractOfficialSessionPdfUrl(officialPage.body);
  const officialPdf = await fetchBufferWithFallback(officialPdfUrl, officialPdfSnapshotPath, { persist: false });
  const communitySchedule = await fetchTextWithFallback(COMMUNITY_SCHEDULE_URL, scheduleSnapshotPath, {
    validate: hasCommunityScheduleHeaders
  });

  const sourcePdfHash = sha256Hex(officialPdf.body);
  const sourceVersion = detectSourceVersion(officialPdfUrl, officialPdf.body);
  const countryRegistry = await buildCountryRegistry({ registrySourcePath, isoOverridesPath });
  const countrySelectionRegistry = buildCountrySelectionRegistry(countryRegistry, countrySelectionOverrides);
  const communityReference = normalizeCommunityReference(parseCsv(communitySchedule.body), COMMUNITY_REFERENCE_URL);
  const candidateResult = await buildScheduleCandidate(
    officialPdf.body,
    {
      sourcePdfHash,
      sourcePdfUrl: officialPdfUrl,
      sourceVersion,
      timezoneFallback: 'PT'
    },
    previousRuntime?.scheduleEntries || []
  );
  const officialCandidate = candidateResult.entries;

  const validation = validateOfficialCandidate(officialCandidate, communityReference, previousRuntime);
  if (candidateResult.parserError) {
    validation.passed = false;
    validation.issues.unshift(`Official PDF parsing failed: ${candidateResult.parserError}`);
  }
  const publication = choosePublishedSchedule({
    validation,
    candidate: officialCandidate,
    communityReference,
    previousRuntime,
    sourceCheck,
    officialFetchUsedFallback: officialPage.fallbackUsed || officialPdf.fallbackUsed
  });

  const publishedSchedule = publication.publishedSchedule;
  const entryListResult = applyEntryLists(publishedSchedule, entryListInput, { countries: countryRegistry });
  if (entryListResult.rejected.length) {
    throw new Error(
      `Invalid official draw/entry-list data: ${entryListResult.rejected.map((entry) => `${entry.id}: ${entry.problems.join(', ')}`).join('; ')}`
    );
  }
  const scheduleWithEntries = entryListResult.scheduleEntries;
  // Coverage must follow the schedule that is actually published. A candidate
  // that fails validation must not be able to block the last-good fallback.
  const qualificationSystemIndex = buildQualificationSystemIndex(publishedSchedule);
  const qualificationSources = [
    ...toQualificationSources(qualificationSystemIndex.systems),
    ...toCountrySelectionSources(countrySelectionRegistry)
  ];
  if (qualificationSystemIndex.missingSports.length) {
    throw new Error(`Qualification source coverage missing for: ${qualificationSystemIndex.missingSports.join(', ')}`);
  }
  const iocQualificationRules = buildIocQualificationRulesIndex({
    systems: qualificationSystemIndex.systems,
    checkedAt
  });
  const currentIngestion = await ingestQualificationSources({
    sources: qualificationSources,
    countries: countryRegistry,
    checkedAt,
    fetchAttempts: process.env.GAMES28_SOURCE_FETCH_ATTEMPTS
      ? Number(process.env.GAMES28_SOURCE_FETCH_ATTEMPTS)
      : undefined
  });
  const ingestion = preserveUnavailableIngestion(currentIngestion, previousIngestion);
  const qualificationSourceChecks = preserveQualificationSourceHealth(
    ingestion.sourceChecks,
    previousRuntime?.meta?.qualificationSources
  );
  const manualReviewQueue = qualificationInput.reviewQueue || [];
  const approvedReviewQueue = approvedReviewResult.entries;
  const retainedRecords = retainedApprovedRecords(previousRuntime, approvedReviewResult, [
    ...manualReviewQueue,
    ...approvedReviewQueue
  ]);
  const confirmedTrackerSourceIds = new Set(
    qualificationSources
      .filter((source) => ['structured_live', 'final_entries_live'].includes(source.status))
      .map((source) => source.id)
  );
  const confirmedTrackerRecords = ingestion.structuredRecords.filter((record) =>
    confirmedTrackerSourceIds.has(record.sourceId)
  );
  const otherStructuredRecords = ingestion.structuredRecords.filter(
    (record) => !confirmedTrackerSourceIds.has(record.sourceId)
  );
  const existingConfirmedRecords = [
    ...(qualificationInput.structuredRecords || []),
    ...(qualificationInput.records || []),
    ...manualReviewQueue
      .filter((entry) => entry.resolution === 'approved')
      .map((entry) => entry.record)
      .filter(Boolean),
    ...retainedRecords,
    ...approvedReviewQueue.map((entry) => entry.record).filter(Boolean)
  ].filter((record) => !String(record.id || '').startsWith('auto-'));
  const reconciliation = reconcileConfirmedTrackerRecords({
    records: confirmedTrackerRecords,
    existingRecords: existingConfirmedRecords,
    sources: qualificationSources,
    checkedAt
  });
  const reviewQueue = dedupeReviewQueue([
    ...manualReviewQueue,
    ...approvedReviewQueue,
    ...ingestion.reviewQueue,
    ...reconciliation.reviewQueue
  ]);
  const qualificationResult = buildQualificationPipeline(
    {
      structuredRecords: [
        ...(qualificationInput.structuredRecords || []),
        ...otherStructuredRecords,
        ...reconciliation.records
      ],
      records: [...(qualificationInput.records || []), ...retainedRecords],
      reviewQueue
    },
    qualificationSources
  );
  const qualificationRejected = [...qualificationResult.rejected, ...reconciliation.rejected];
  const qualificationRecords = qualificationResult.activeRecords;
  const athleteCards = toQualificationCards(qualificationRecords, qualificationResult.history);

  const sports = new Set(scheduleWithEntries.map((entry) => entry.sport).filter(Boolean));

  const nextRuntime = {
    version: 2,
    generatedAt: checkedAt,
    checkedAt,
    sources: [
      {
        id: 'official-la28-page',
        kind: 'official',
        label: 'Official LA28 schedule hub',
        description: 'Discovery page for the current By Event and By Session PDFs.',
        url: OFFICIAL_PAGE_URL,
        checkedAt,
        fallbackUsed: officialPage.fallbackUsed
      },
      {
        id: 'official-la28-event-pdf',
        kind: 'official',
        label: 'Official LA28 By Event PDF',
        description: 'Primary parser target for official schedule shadow mode.',
        url: officialPdfUrl,
        checkedAt,
        fallbackUsed: officialPdf.fallbackUsed
      },
      {
        id: 'official-la28-session-pdf',
        kind: 'official',
        label: 'Official LA28 By Session PDF',
        description: 'Visual audit reference only; not used for machine parsing.',
        url: officialSessionPdfUrl,
        checkedAt,
        fallbackUsed: officialPage.fallbackUsed
      },
      {
        id: 'community-la28-sheet',
        kind: 'secondary',
        label: 'Community schedule mirror',
        description: 'Structured comparison and fallback source during shadow mode.',
        url: COMMUNITY_REFERENCE_URL,
        checkedAt,
        fallbackUsed: communitySchedule.fallbackUsed
      },
      {
        id: 'ioc-noc-list',
        kind: 'official',
        label: 'IOC NOC list authority',
        description:
          'Canonical authority URL for the maintained NOC registry snapshot; the registry is curated rather than fetched on every refresh.',
        url: IOC_NOC_LIST_URL,
        checkedAt,
        fallbackUsed: false
      }
    ],
    countries: countryRegistry,
    countrySelectionRegistry,
    qualificationSystems: qualificationSystemIndex.systems,
    qualificationRecords,
    qualificationHistory: qualificationResult.history,
    // Evidence lives in the private review console, never in a committed runtime.
    athleteCards,
    scheduleEntries: scheduleWithEntries,
    changes: [],
    meta: {
      communityReferenceCount: communityReference.length,
      communityScheduleUrl: COMMUNITY_REFERENCE_URL,
      countryCount: countryRegistry.length,
      flagPack: 'flag-icons',
      hasSecondaryScheduleSource: true,
      lastChangedAt: checkedAt,
      officialCandidateCount: officialCandidate.length,
      officialEventPdfUrl: officialPdfUrl,
      officialPageUrl: OFFICIAL_PAGE_URL,
      officialPdfHash: sourcePdfHash,
      officialSessionPdfUrl: officialSessionPdfUrl,
      officialSourceVersion: sourceVersion,
      officialValidation: validation,
      officialShadowSuccessStreak: publication.officialShadowSuccessStreak,
      qualificationCount: athleteCards.length,
      qualificationRecordCount: qualificationRecords.length,
      qualificationHistoryCount: qualificationResult.history.length,
      qualificationApprovalSync: {
        available: approvedReviewResult.available,
        fetchedApprovedCount: approvedReviewQueue.length,
        retainedApprovedCount: retainedRecords.length
      },
      qualificationRejectedCount: qualificationRejected.length,
      qualificationReviewCount: qualificationResult.reviewQueue.filter((entry) => entry.resolution === 'pending')
        .length,
      qualificationAutoRecordCount: qualificationRecords.filter((record) => String(record.id).startsWith('auto-'))
        .length,
      qualificationTrackerCandidateCount: reconciliation.stats.input,
      qualificationTrackerDuplicateCount: reconciliation.duplicates.length,
      qualificationSourceScanCount: ingestion.scans.filter((scan) => scan.format !== 'reference_only').length,
      qualificationReferenceSourceCount: ingestion.scans.filter((scan) => scan.format === 'reference_only').length,
      qualificationPolicy: 'confirmation_only',
      iocQualificationRules,
      qualificationCoverage: {
        coveredSportCount: qualificationSystemIndex.systems.flatMap((system) => system.coveredSports).length,
        missingSports: qualificationSystemIndex.missingSports,
        systemCount: qualificationSystemIndex.systems.length,
        configuredSystemCount: qualificationSystemIndex.systems.filter((system) => system.status !== 'watching').length
      },
      countrySelectionCoverage: {
        countryCount: countrySelectionRegistry.length,
        configuredCount: countrySelectionRegistry.filter((entry) => entry.status === 'configured').length,
        awaitingEndpointCount: countrySelectionRegistry.filter((entry) => entry.status === 'awaiting_endpoint').length
      },
      qualificationSources: qualificationSourceChecks.map((source) => ({
        id: source.id,
        qualificationSystemKey: source.qualificationSystemKey,
        label: source.label,
        governingBody: source.governingBody,
        sport: source.sport,
        sports: source.sports,
        qualificationEvents: source.qualificationEvents || [],
        sourceTier: source.sourceTier,
        kind: source.kind,
        status: source.status,
        url: source.url,
        rulesUrl: source.rulesUrl,
        iocDocuments: source.iocDocuments || [],
        allocationUrl: source.allocationUrl,
        entryUrl: source.entryUrl,
        refreshPolicy: source.refreshPolicy,
        sourceCheckMode: source.sourceCheckMode,
        sourceCheckReason: source.sourceCheckReason,
        checkStatus: source.checkStatus,
        checkedAt: source.checkedAt,
        available: source.available,
        httpStatus: source.httpStatus,
        resolvedUrl: source.resolvedUrl,
        lastSuccessfulAt: source.lastSuccessfulAt,
        healthCheckFailedAt: source.healthCheckFailedAt,
        checkError: source.checkError || null,
        adapter: source.tracker?.name || null,
        dataValidated: source.dataValidated ?? null,
        tracker: source.tracker || null
      })),
      refreshCadence: 'Daily',
      scheduleAuthority: publication.scheduleAuthority,
      scheduleCount: scheduleWithEntries.length,
      entryListCount: entryListInput.entries?.length || 0,
      entryListAppliedCount: entryListResult.appliedCount,
      shadowMode: true,
      sportCount: sports.size,
      staleWarning: publication.staleWarning || null
    }
  };

  nextRuntime.changes = detectChanges(previousRuntime, nextRuntime);
  nextRuntime.meta.lastChangedAt = nextRuntime.changes[0]?.changedAt || checkedAt;

  const nextSourceCheck = {
    checkedAt,
    officialPageUrl: OFFICIAL_PAGE_URL,
    officialPdfUrl,
    officialPdfHash: sourcePdfHash,
    officialSourceVersion: sourceVersion,
    officialShadowSuccessStreak: publication.officialShadowSuccessStreak,
    officialFetchUsedFallback: officialPage.fallbackUsed || officialPdf.fallbackUsed,
    officialLastSuccessfulAt:
      !officialPage.fallbackUsed && !officialPdf.fallbackUsed && validation.passed
        ? checkedAt
        : sourceCheck.officialLastSuccessfulAt || null,
    officialValidationPassed: validation.passed,
    officialValidationIssues: validation.issues,
    officialParserError: candidateResult.parserError,
    promotionAchieved: publication.promotionAchieved
  };

  await Promise.all([
    writeJsonIfChanged(runtimePath, nextRuntime),
    writeJsonIfChanged(sourceCheckPath, nextSourceCheck),
    // Only persist a snapshot that passed every publication gate. A transient
    // 200 error page or a corrupt PDF must never replace the last good copy.
    ...(validation.passed && !officialPdf.fallbackUsed
      ? [writeBufferIfChanged(officialPdfSnapshotPath, officialPdf.body)]
      : []),
    // Preserve the previous candidate artifact when no complete parse exists.
    ...(candidateResult.parserError ? [] : [writeJsonIfChanged(officialCandidatePath, officialCandidate)]),
    writeJsonIfChanged(communityReferencePath, communityReference),
    writeJsonIfChanged(countryRegistryPath, countryRegistry),
    writeJsonIfChanged(countrySelectionRegistryPath, countrySelectionRegistry),
    writeJsonIfChanged(qualificationIngestionPath, {
      checkedAt,
      scans: ingestion.scans,
      structuredRecords: ingestion.structuredRecords,
      reviewQueue: dedupeReviewQueue([...ingestion.reviewQueue, ...reconciliation.reviewQueue]),
      rejected: qualificationRejected
    })
  ]);

  console.log(
    `Updated Games28 runtime with ${scheduleWithEntries.length} published schedule entries (${publication.scheduleAuthority}).`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
