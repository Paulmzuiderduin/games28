import { createHash } from 'node:crypto';
import { normalizeQualificationRecords } from './qualification-records.mjs';

const STATE_PRECEDENCE = { allocated: 1, earned: 2, selected: 3, entered: 4 };
const ROUTE_STOP_WORDS = new Set([
  'about',
  'after',
  'allocation',
  'allocated',
  'americas',
  'athlete',
  'athletes',
  'championship',
  'continent',
  'continental',
  'country',
  'event',
  'fei',
  'games',
  'highest',
  'host',
  'individual',
  'issf',
  'la28',
  'los',
  'angeles',
  'olympic',
  'olympics',
  'place',
  'places',
  'quota',
  'quotas',
  'ranked',
  'team',
  'teams',
  'the',
  'their',
  'with',
  '2025',
  '2026',
  '2027',
  '2028',
  '2029'
]);

function hash(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function key(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function uniqueById(records) {
  const byId = new Map();
  for (const record of records || []) {
    if (!record?.id || byId.has(record.id)) continue;
    byId.set(record.id, record);
  }
  return [...byId.values()];
}

function routeTokens(value) {
  return new Set(
    key(value)
      .split(' ')
      .filter((word) => word.length >= 4 && !ROUTE_STOP_WORDS.has(word))
  );
}

function sharesRouteEvidence(left, right) {
  const leftDisciplines = new Set((left.disciplines || []).map(key));
  const rightDisciplines = new Set((right.disciplines || []).map(key));
  if ([...leftDisciplines].some((discipline) => discipline && rightDisciplines.has(discipline))) return true;
  const leftRoute = routeTokens(left.qualificationRoute);
  const rightRoute = routeTokens(right.qualificationRoute);
  return [...leftRoute].some((word) => rightRoute.has(word));
}

function isAggregateRecord(record) {
  return (
    (Number.isInteger(record.quotaCount) && record.quotaCount > 1) ||
    (record.disciplines || []).length > 1 ||
    !record.canonicalEventKey
  );
}

function overlapsAggregate(incoming, existing) {
  return (
    incoming.id !== existing.id &&
    incoming.recordKey !== existing.recordKey &&
    incoming.noc === existing.noc &&
    incoming.sport === existing.sport &&
    incoming.subjectType === existing.subjectType &&
    isAggregateRecord(existing) &&
    sharesRouteEvidence(incoming, existing)
  );
}

function hasConflict(incoming, existing) {
  const differentNumber = (left, right) =>
    Number.isInteger(left) && Number.isInteger(right) && left > 0 && right > 0 && left !== right;
  if (differentNumber(incoming.quotaCount, existing.quotaCount)) return 'quotaCount';
  if (differentNumber(incoming.teamSizeMax, existing.teamSizeMax)) return 'teamSizeMax';
  if (incoming.athleteName && existing.athleteName && key(incoming.athleteName) !== key(existing.athleteName))
    return 'athleteName';
  if (incoming.teamName && existing.teamName && key(incoming.teamName) !== key(existing.teamName)) return 'teamName';
  return null;
}

function reviewFor(incoming, existing, reasonCode, reason, checkedAt) {
  // Keep manual resolutions scoped to the tracker version that was reviewed.
  const id = `review-tracker-${hash(
    JSON.stringify({
      incoming: incoming.id,
      existing: existing.id,
      reasonCode,
      sourcePublishedAt: incoming.sourcePublishedAt
    })
  )}`;
  const suggestion = { ...incoming };
  // Approval must recompute derived event mappings and identity from the current
  // registry rather than persisting a reconciliation-time shortcut.
  delete suggestion.recordKey;
  delete suggestion.canonicalEventKey;
  delete suggestion.canonicalEventLabel;
  return {
    id,
    sourceId: incoming.sourceId,
    resolution: 'pending',
    detectedAt: checkedAt,
    sourceUrl: incoming.sourceUrl,
    extractedEvidence: `${incoming.sourceId}: ${incoming.noc} · ${(incoming.disciplines || []).join(', ')} · ${incoming.qualificationRoute || 'route not specified'} · overlaps ${existing.id}`,
    reason,
    suggestedRecord: {
      ...suggestion,
      id: incoming.id.replace(/^auto-/, 'approved-'),
      sourceRecordType: 'review_approved',
      reviewCandidateId: id
    }
  };
}

export function dedupeReviewQueue(entries) {
  const byId = new Map();
  for (const entry of entries || []) {
    if (!entry?.id) continue;
    const previous = byId.get(entry.id);
    if (!previous || (entry.resolution === 'approved' && previous.resolution !== 'approved')) {
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()];
}

export function reconcileConfirmedTrackerRecords({ records, existingRecords, sources, checkedAt }) {
  const incoming = normalizeQualificationRecords(uniqueById(records), sources);
  const existing = normalizeQualificationRecords(uniqueById(existingRecords), sources).records;
  const existingByKey = new Map();
  for (const record of existing) {
    const recordsForKey = existingByKey.get(record.recordKey) || [];
    recordsForKey.push(record);
    existingByKey.set(record.recordKey, recordsForKey);
  }

  const publishable = [];
  const reviewQueue = [];
  const duplicates = [];
  for (const record of incoming.records) {
    const exactMatches = existingByKey.get(record.recordKey) || [];
    const conflict = exactMatches.find((existingRecord) => hasConflict(record, existingRecord));
    if (conflict) {
      const field = hasConflict(record, conflict);
      reviewQueue.push(
        reviewFor(
          record,
          conflict,
          `conflict-${field}`,
          `Official tracker evidence conflicts with ${conflict.id} on ${field}. Review before changing the published quota.`,
          checkedAt
        )
      );
      continue;
    }

    const aggregate = existing.find((existingRecord) => overlapsAggregate(record, existingRecord));
    if (aggregate) {
      reviewQueue.push(
        reviewFor(
          record,
          aggregate,
          'possible-aggregate-duplicate',
          `Official tracker evidence may overlap aggregate or event-unresolved record ${aggregate.id}. Review to prevent double counting.`,
          checkedAt
        )
      );
      continue;
    }

    if (exactMatches.length) {
      const strongestExisting = Math.max(
        ...exactMatches.map((existingRecord) => STATE_PRECEDENCE[existingRecord.state] || 0)
      );
      if ((STATE_PRECEDENCE[record.state] || 0) <= strongestExisting) {
        duplicates.push({ id: record.id, existingIds: exactMatches.map((match) => match.id) });
        continue;
      }
    }
    publishable.push(record);
  }

  return {
    records: publishable,
    reviewQueue: dedupeReviewQueue(reviewQueue),
    duplicates,
    rejected: incoming.rejected,
    stats: {
      input: uniqueById(records).length,
      publishable: publishable.length,
      duplicates: duplicates.length,
      reviews: reviewQueue.length,
      rejected: incoming.rejected.length
    }
  };
}
