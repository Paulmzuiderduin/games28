import { createHash } from 'node:crypto';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

function text(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function key(value) {
  return text(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function stripHtml(value) {
  return text(
    String(value || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&(nbsp|#160);/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&(quot|#34);/gi, '"')
      .replace(/&#x27;|&#39;/gi, "'")
  );
}

function htmlRows(body) {
  const tables = String(body || '').match(/<table\b[\s\S]*?<\/table>/gi) || [];
  return tables.flatMap((table) => {
    const rows = table.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
    return rows.map((row) => ({
      cells: (row.match(/<t[hd]\b[\s\S]*?<\/t[hd]>/gi) || []).map((cell) => ({
        html: cell,
        text: stripHtml(cell),
        colspan: Number(cell.match(/colspan\s*=\s*["']?(\d+)/i)?.[1] || 1)
      }))
    }));
  });
}

function spanTexts(html) {
  return (String(html).match(/<span\b[\s\S]*?<\/span\s*>/gi) || []).map(stripHtml).filter(Boolean);
}

function reviewCandidate(source, record, reason, evidence, checkedAt) {
  // A manual decision applies to this document version only. A newer tracker
  // version must be able to reopen the evidence instead of inheriting a rejection.
  const id = `review-${source.id}-${hash(
    JSON.stringify({
      noc: record.noc,
      disciplines: record.disciplines,
      athleteName: record.athleteName,
      qualificationRoute: record.qualificationRoute,
      sourcePublishedAt: record.sourcePublishedAt,
      reason
    })
  )}`;
  return {
    id,
    sourceId: source.id,
    resolution: 'pending',
    detectedAt: checkedAt,
    sourceUrl: record.sourceUrl,
    extractedEvidence: evidence,
    reason,
    suggestedRecord: {
      ...record,
      id: record.id.replace(/^auto-/, 'approved-'),
      sourceRecordType: 'review_approved',
      reviewCandidateId: id
    }
  };
}

function issfVersion(body) {
  const visible = stripHtml(body);
  const match = visible.match(/Version:\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[.-]\d{1,2}[.-]\d{4})/i);
  if (!match) return null;
  const value = match[1];
  if (/^\d{4}-/.test(value)) return `${value}T00:00:00.000Z`;
  const [day, month, year] = value.split(/[.-]/).map(Number);
  if (!day || !month || !year) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00.000Z`;
}

export function parseIssfQuotaTracker({ body, source, knownNocs, checkedAt, resolvedUrl }) {
  const adapter = {
    name: 'issf_quota_tracker',
    resolvedUrl,
    rowCount: 0,
    eligible: false
  };
  const fail = (reason, details = {}) => ({
    records: [],
    reviewCandidates: [],
    adapter: { ...adapter, ...details, eligible: false, reason }
  });
  const visible = stripHtml(body);
  if (!/\b(?:LA\s*2028|LA28|Los Angeles\s*2028)\b/i.test(visible.slice(0, 5000))) {
    return fail('The tracker does not explicitly identify LA28.');
  }
  const sourcePublishedAt = issfVersion(body);
  if (!sourcePublishedAt || !Number.isFinite(Date.parse(sourcePublishedAt))) {
    return fail('The tracker has no readable version date.');
  }
  if (new Date(sourcePublishedAt) > new Date(checkedAt)) {
    return fail('The tracker version is dated after the refresh timestamp.', { sourcePublishedAt });
  }

  const errors = [];
  const allocatedRows = [];
  const expectedCountryCounts = new Map();
  const actualCountryCounts = new Map();
  let mode = 'allocated';
  let currentNoc = null;
  let currentCountry = null;
  let hostRowsExcluded = 0;
  let openRowsExcluded = 0;
  let expectedOpenRows = null;

  for (const row of htmlRows(body)) {
    const { cells } = row;
    if (cells.length === 1 && cells[0].colspan >= 5) {
      const spans = spanTexts(cells[0].html);
      const first = spans[0] || '';
      if (key(first) === 'open' || /not yet allocated/i.test(cells[0].text)) {
        mode = 'open';
        currentNoc = null;
        currentCountry = null;
        expectedOpenRows = Number(spans.at(-1)) || null;
        continue;
      }
      const noc = first.toUpperCase();
      if (!/^[A-Z]{3}$/.test(noc)) {
        errors.push(`Unreadable country group: ${cells[0].text}`);
        continue;
      }
      mode = 'allocated';
      currentNoc = noc;
      currentCountry = spans[1] || null;
      expectedCountryCounts.set(noc, Number(spans.at(-1)));
      actualCountryCounts.set(noc, 0);
      continue;
    }
    if (cells.length !== 5) continue;
    const [event, athleteName, year, championship, city] = cells.map((cell) => cell.text);
    if (key(event) === 'event' && key(athleteName) === 'name') continue;
    if (mode === 'open') {
      openRowsExcluded += 1;
      continue;
    }
    if (!currentNoc) {
      errors.push(`Allocation row appears before a country group: ${event}`);
      continue;
    }
    actualCountryCounts.set(currentNoc, (actualCountryCounts.get(currentNoc) || 0) + 1);
    if (!athleteName && !year && !championship && key(city) === 'host country') {
      hostRowsExcluded += 1;
      continue;
    }
    allocatedRows.push({
      noc: currentNoc,
      country: currentCountry,
      event,
      athleteName,
      year,
      championship,
      city
    });
  }

  for (const [noc, expected] of expectedCountryCounts) {
    if (!Number.isInteger(expected) || expected < 1 || actualCountryCounts.get(noc) !== expected) {
      errors.push(`${noc} country total ${expected} does not match parsed rows ${actualCountryCounts.get(noc) || 0}.`);
    }
  }
  if (expectedOpenRows !== null && expectedOpenRows !== openRowsExcluded) {
    errors.push(`Open-place total ${expectedOpenRows} does not match parsed rows ${openRowsExcluded}.`);
  }
  if (!allocatedRows.length && !hostRowsExcluded) errors.push('No allocated tracker rows were found.');

  const currentYear = new Date(checkedAt).getUTCFullYear();
  for (const row of allocatedRows) {
    if (
      !row.event ||
      !row.athleteName ||
      !/^\d{4}$/.test(row.year) ||
      Number(row.year) > currentYear ||
      !row.championship ||
      !row.city
    ) {
      errors.push(`Incomplete allocated row for ${row.noc}: ${JSON.stringify(row)}`);
    }
  }
  if (errors.length) {
    return fail(errors.join(' '), {
      rowCount: allocatedRows.length + hostRowsExcluded,
      hostRowsExcluded,
      openRowsExcluded,
      sourcePublishedAt
    });
  }

  const records = [];
  const reviewCandidates = [];
  for (const row of allocatedRows) {
    const eventMatches = (source.qualificationEvents || []).filter((event) => key(event.label) === key(row.event));
    const sports = [...new Set(eventMatches.flatMap((event) => event.sports || []))];
    const qualificationRoute = `${row.year} ${row.championship}, ${row.city}`;
    const identity = {
      noc: row.noc,
      event: row.event,
      athleteName: row.athleteName,
      year: row.year,
      championship: row.championship,
      city: row.city
    };
    const record = {
      id: `auto-${source.id}-${hash(JSON.stringify(identity))}`,
      noc: row.noc,
      sport: sports.length === 1 ? sports[0] : source.sport,
      disciplines: [row.event],
      subjectType: 'noc_quota',
      state: 'allocated',
      quotaCount: 1,
      teamSizeMax: null,
      athleteName: row.athleteName,
      teamName: null,
      qualificationRoute,
      sourceId: source.id,
      sourceTier: source.sourceTier,
      sourceUrl: resolvedUrl,
      sourcePublishedAt,
      verifiedAt: checkedAt,
      sourceRecordType: 'structured_allocation',
      notes: `Official ISSF LA28 quota tracker, version ${sourcePublishedAt.slice(0, 10)}. The place belongs to the NOC; the named athlete is not confirmed as selected.`
    };
    const evidence = `${row.noc} · ${row.event} · ${row.athleteName} · ${qualificationRoute} · tracker version ${sourcePublishedAt.slice(0, 10)}`;
    if (!knownNocs.has(row.noc)) {
      reviewCandidates.push(
        reviewCandidate(
          source,
          record,
          'Official ISSF allocation found for a code outside the Games28 NOC registry. Review the registry before publication.',
          evidence,
          checkedAt
        )
      );
      continue;
    }
    if (eventMatches.length !== 1 || sports.length !== 1) {
      reviewCandidates.push(
        reviewCandidate(
          source,
          record,
          'Official ISSF allocation needs an unambiguous sport/event mapping before publication.',
          evidence,
          checkedAt
        )
      );
      continue;
    }
    records.push(record);
  }

  const eligible = records.length + reviewCandidates.length === allocatedRows.length;
  return {
    records: eligible ? records : [],
    reviewCandidates: eligible ? reviewCandidates : [],
    adapter: {
      ...adapter,
      rowCount: allocatedRows.length + hostRowsExcluded,
      allocatedRowCount: allocatedRows.length + hostRowsExcluded,
      namedRowCount: allocatedRows.length,
      hostRowsExcluded,
      openRowsExcluded,
      reviewRowCount: reviewCandidates.length,
      sourcePublishedAt,
      eligible,
      reason: eligible ? null : 'Not every allocated row could be normalized or routed to review.'
    }
  };
}

function feiDisciplineLabel(discipline, team) {
  const label = `${discipline.charAt(0)}${discipline.slice(1).toLowerCase()}`;
  return `${label} - ${team ? 'Team' : 'Individual'}`;
}

export async function parseFeiQuotaTracker({ bytes, source, knownNocs, checkedAt, resolvedUrl }) {
  const adapter = {
    name: 'fei_quota_tracker_pdf',
    resolvedUrl,
    rowCount: 0,
    eligible: false
  };
  const fail = (reason, details = {}) => ({
    records: [],
    reviewCandidates: [],
    adapter: { ...adapter, ...details, eligible: false, reason }
  });
  if (!bytes?.length) return fail('The FEI tracker response is empty.');

  let document;
  try {
    document = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  } catch (error) {
    return fail(`The FEI tracker PDF could not be parsed: ${error.message}`);
  }

  const rows = [];
  const errors = [];
  const versions = new Set();
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    let discipline = null;
    let inTable = false;
    let activePathway = '';
    let pendingPathway = [];
    let currentRow = null;
    const finalizeRow = () => {
      if (currentRow) rows.push(currentRow);
      currentRow = null;
    };

    for (const item of content.items) {
      const value = text(item.str);
      if (!value) continue;
      const x = item.transform[4];
      const version = value.match(/Version:\s*(\d{4}-\d{2}-\d{2})/i);
      if (version) versions.add(version[1]);
      const upper = value.toUpperCase();
      if (['JUMPING', 'DRESSAGE', 'EVENTING'].includes(upper)) {
        finalizeRow();
        discipline = upper;
        inTable = false;
        activePathway = '';
        pendingPathway = [];
        continue;
      }
      if (key(value) === 'qualification pathway') {
        finalizeRow();
        inTable = true;
        activePathway = '';
        pendingPathway = [];
        continue;
      }
      if (!inTable || !discipline || key(value) === 'noc') continue;
      if (x < 300) {
        finalizeRow();
        pendingPathway.push(value);
        continue;
      }
      if (x >= 300 && x < 400 && /^[A-Z]{3}$/.test(value)) {
        finalizeRow();
        const pathway = text(pendingPathway.join(' ')) || activePathway;
        if (pendingPathway.length) activePathway = pathway;
        pendingPathway = [];
        currentRow = {
          noc: value,
          discipline,
          pathway,
          country: '',
          quotaCount: null,
          team: false
        };
        continue;
      }
      if (!currentRow) continue;
      if (x >= 400 && x < 600) currentRow.country = text(`${currentRow.country} ${value}`);
      else if (x >= 600 && x < 700 && /^\d+$/.test(value)) currentRow.quotaCount = Number(value);
      else if (x >= 700 && value.includes('✓')) currentRow.team = true;
    }
    finalizeRow();
  }

  if (versions.size !== 1) errors.push(`Expected one PDF version, found ${[...versions].join(', ') || 'none'}.`);
  const version = [...versions][0];
  const sourcePublishedAt = version ? `${version}T00:00:00.000Z` : null;
  if (sourcePublishedAt && new Date(sourcePublishedAt) > new Date(checkedAt)) {
    errors.push('The FEI tracker version is dated after the refresh timestamp.');
  }
  if (!rows.length) errors.push('No FEI allocation rows were found.');
  for (const row of rows) {
    if (!row.discipline || !row.pathway || !Number.isInteger(row.quotaCount) || row.quotaCount < 1) {
      errors.push(`Incomplete FEI allocation row: ${JSON.stringify(row)}`);
    }
  }
  if (errors.length) return fail(errors.join(' '), { rowCount: rows.length, sourcePublishedAt });

  const records = [];
  const reviewCandidates = [];
  for (const row of rows) {
    const discipline = feiDisciplineLabel(row.discipline, row.team);
    const identity = {
      noc: row.noc,
      discipline,
      pathway: row.pathway,
      subjectType: row.team ? 'team_quota' : 'noc_quota'
    };
    const record = {
      id: `auto-${source.id}-${hash(JSON.stringify(identity))}`,
      noc: row.noc,
      sport: source.sport,
      disciplines: [discipline],
      subjectType: row.team ? 'team_quota' : 'noc_quota',
      state: 'allocated',
      quotaCount: row.team ? 1 : row.quotaCount,
      teamSizeMax: row.team ? row.quotaCount : null,
      athleteName: null,
      teamName: null,
      qualificationRoute: row.pathway,
      sourceId: source.id,
      sourceTier: source.sourceTier,
      sourceUrl: resolvedUrl,
      sourcePublishedAt,
      verifiedAt: checkedAt,
      sourceRecordType: 'structured_allocation',
      notes: row.team
        ? `Official FEI LA28 tracker PDF ${version}. One team quota with at most ${row.quotaCount} athletes; the PDF column reports athlete places.`
        : `Official FEI LA28 tracker PDF ${version}. Individual NOC quota allocation.`
    };
    if (!knownNocs.has(row.noc)) {
      reviewCandidates.push(
        reviewCandidate(
          source,
          record,
          'Official FEI allocation found for a code outside the Games28 NOC registry. Review the registry before publication.',
          `${row.noc} · ${row.country} · ${discipline} · ${row.quotaCount} · ${row.pathway} · PDF ${version}`,
          checkedAt
        )
      );
      continue;
    }
    records.push(record);
  }

  const eligible = records.length + reviewCandidates.length === rows.length;
  return {
    records: eligible ? records : [],
    reviewCandidates: eligible ? reviewCandidates : [],
    adapter: {
      ...adapter,
      rowCount: rows.length,
      reviewRowCount: reviewCandidates.length,
      sourcePublishedAt,
      eligible,
      reason: eligible ? null : 'Not every FEI allocation row could be normalized or routed to review.'
    }
  };
}
