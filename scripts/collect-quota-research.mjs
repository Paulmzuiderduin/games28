// Collector for the deep-search quota research agents.
// Reads research-results/agents/*.json, dedupes against the currently published
// dataset, validates every candidate with the same rules as the real pipeline
// (scripts/qualification-records.mjs) and writes pending review-queue entries.
//
// Usage: node scripts/collect-quota-research.mjs
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCountryRegistry } from './country-registry.mjs';
import { buildQualificationSystemIndex, toQualificationSources } from './qualification-systems.mjs';
import { buildCountrySelectionRegistry, toCountrySelectionSources } from './country-selection-registry.mjs';
import { normalizeQualificationRecords } from './qualification-records.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const dataDir = resolve(rootDir, 'src/data');
const resultsDir = resolve(rootDir, 'research-results');
const agentsDir = resolve(resultsDir, 'agents');
const outDir = resolve(resultsDir, 'validated');

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

const countries = await buildCountryRegistry({
  registrySourcePath: resolve(dataDir, 'noc-registry.source.json'),
  isoOverridesPath: resolve(dataDir, 'noc-iso-overrides.json')
});
const runtime = await readJson(resolve(dataDir, 'runtime.json'));
const qualificationInput = await readJson(resolve(dataDir, 'qualification-sources.source.json'));
const ingestion = await readJson(resolve(dataDir, 'qualification-ingestion.json'));
const countrySelectionRegistry = buildCountrySelectionRegistry(
  countries,
  await readJson(resolve(dataDir, 'country-selection-source-overrides.json'))
);
const systemIndex = buildQualificationSystemIndex(runtime.scheduleEntries || []);
const baseSources = [
  ...toQualificationSources(systemIndex.systems),
  ...toCountrySelectionSources(countrySelectionRegistry)
];
// Proposed extra trusted source slots (e.g. new USA host-country slots) that the
// review package wants to introduce. Mirrors the existing override pattern.
const loadProposedSources = async () => {
  try {
    const proposed = JSON.parse(await readFile(resolve(resultsDir, 'proposed-sources.json'), 'utf8'));
    return (proposed.sources || []).map((s) => ({
      id: s.id,
      qualificationSystemKey: null,
      label: s.label || s.id,
      governingBody: s.label || s.id,
      sport: null,
      sports: [],
      sourceTier: s.sourceTier,
      kind: 'host_quota_slot',
      status: 'proposed',
      url: s.url,
      rulesUrl: s.url,
      allocationUrl: s.url,
      entryUrl: null
    }));
  } catch {
    return [];
  }
};
const proposedSources = await loadProposedSources();
const sources = [...baseSources, ...proposedSources];
const sourceById = new Map(sources.map((s) => [s.id, s]));
const validNocs = new Set(countries.map((c) => c.noc));
const scheduleSports = new Set((runtime.scheduleEntries || []).map((e) => e.sport).filter(Boolean));

// --- Existing published/known keys, for dedupe -------------------------------
const norm = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const existingKeys = new Set();
const addExisting = (noc, sport, scope) => existingKeys.add([norm(noc), norm(sport), norm(scope)].join('::'));
for (const card of runtime.athleteCards || []) {
  addExisting(card.noc, card.sport, card.canonicalEventKey || (card.disciplines || []).join('|'));
}
for (const rec of [...(qualificationInput.structuredRecords || []), ...(qualificationInput.records || [])]) {
  addExisting(rec.noc, rec.sport, rec.canonicalEventKey || (rec.disciplines || []).join('|'));
}
for (const entry of [...(qualificationInput.reviewQueue || []), ...(ingestion.reviewQueue || [])]) {
  const rec = entry.suggestedRecord || entry.record || {};
  if (rec.noc) addExisting(rec.noc, rec.sport, rec.canonicalEventKey || (rec.disciplines || []).join('|'));
}

// --- Read agent outputs --------------------------------------------------------
const loadAgentFiles = async () => {
  try {
    return (await readdir(agentsDir)).filter((f) => f.endsWith('.json')).sort();
  } catch {
    return [];
  }
};
const agentFiles = await loadAgentFiles();

const allCandidates = [];
const uncertain = [];
const agentSummaries = [];
for (const file of agentFiles) {
  const data = await readJson(resolve(agentsDir, file));
  const agent = data.agent || file.replace(/\.json$/, '');
  for (const c of data.candidates || []) allCandidates.push({ ...c, _agent: agent, _file: file });
  for (const u of data.uncertain || []) uncertain.push({ ...u, _agent: agent });
  agentSummaries.push({ agent, summary: data.summary || '', monitoringSources: data.monitoringSources || [], file });
}

// --- Dedupe + enrich + validate -------------------------------------------------
const seenKeys = new Set();
const deduped = [];
const duplicates = [];
for (const c of allCandidates) {
  const scope = c.canonicalEventKey || (c.disciplines || []).join('|') || c.events?.join('|') || 'all';
  const key = [norm(c.noc), norm(c.sport), norm(scope)].join('::');
  if (existingKeys.has(key) || seenKeys.has(key)) {
    duplicates.push({
      id: c.id,
      noc: c.noc,
      sport: c.sport,
      reason: 'already published or already proposed',
      _agent: c._agent
    });
    continue;
  }
  seenKeys.add(key);
  deduped.push(c);
}

const enriched = deduped.map((c) => ({
  id: c.id || `research-${norm(c.noc)}-${norm(c.sport)}-${norm((c.disciplines || []).join('-') || 'all')}`,
  noc: c.noc,
  sport: c.sport,
  disciplines: c.disciplines || [],
  subjectType: c.subjectType || 'noc_quota',
  state: c.state || 'allocated',
  athleteName: c.athleteName || null,
  teamName: c.teamName || null,
  quotaCount: c.quotaCount ?? null,
  teamSizeMax: c.teamSizeMax ?? null,
  qualificationRoute: c.qualificationRoute || null,
  sourceId: c.sourceId || null,
  sourceTier: c.sourceTier || sourceById.get(c.sourceId)?.sourceTier || null,
  sourceUrl: c.sourceUrl,
  sourcePublishedAt: c.sourcePublishedAt,
  verifiedAt: c.verifiedAt || '2026-12-01',
  profileUrl: c.profileUrl || null,
  notes: [c.notes, c.evidence ? `Evidence: ${c.evidence}` : null].filter(Boolean).join(' | ') || null,
  sourceRecordType: 'research_candidate'
}));

const { records, rejected } = normalizeQualificationRecords(enriched, sources);

// Extra research-specific checks: known NOC, known schedule sport, trusted sourceId.
const extraRejected = [];
const validated = [];
for (const rec of records) {
  const problems = [];
  if (!validNocs.has(rec.noc)) problems.push('unknown NOC code');
  if (!scheduleSports.has(rec.sport)) problems.push('sport not in LA28 schedule');
  if (!sourceById.has(rec.sourceId)) problems.push('unknown sourceId');
  if (problems.length) extraRejected.push({ id: rec.id, problems });
  else validated.push(rec);
}

// --- Build pending review-queue entries -----------------------------------------
const now = new Date().toISOString();
const pendingEntries = validated.map((rec) => ({
  id: `review-research-${rec.id}`,
  resolution: 'pending',
  detectedAt: now,
  sourceUrl: rec.sourceUrl,
  extractedEvidence: rec.notes || rec.qualificationRoute || 'Research candidate from deep-search agent',
  reason: `Deep-search quota research (${rec.sourceId}). Review the pre-filled record before publication.`,
  suggestedRecord: { ...rec, id: `approved-${rec.id}` }
}));

// --- Report ----------------------------------------------------------------------
const bySport = {};
const byNoc = {};
const byAgent = {};
for (const rec of validated) {
  bySport[rec.sport] = (bySport[rec.sport] || 0) + 1;
  byNoc[rec.noc] = (byNoc[rec.noc] || 0) + 1;
  const agent = allCandidates.find((c) => c.id === rec.id)?._agent || 'unknown';
  byAgent[agent] = (byAgent[agent] || 0) + 1;
}

const report = {
  generatedAt: now,
  agents: agentSummaries.map((a) => a.agent),
  totals: {
    rawCandidates: allCandidates.length,
    afterDedupe: deduped.length,
    validated: validated.length,
    duplicatesSkipped: duplicates.length,
    rejected: rejected.length + extraRejected.length,
    uncertain: uncertain.length,
    pendingReviewEntries: pendingEntries.length
  },
  bySport,
  byNoc,
  byAgent,
  duplicates,
  rejected: [...rejected, ...extraRejected],
  uncertain
};

await mkdir(outDir, { recursive: true });
await writeFile(resolve(outDir, 'pending-review-candidates.json'), JSON.stringify(pendingEntries, null, 2) + '\n');
await writeFile(resolve(outDir, 'validated-candidates.json'), JSON.stringify(validated, null, 2) + '\n');
await writeFile(resolve(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');

const md = [
  '# Quota research report',
  '',
  `Gegenereerd: ${now}`,
  '',
  '## Totalen',
  '',
  `- Ruwe candidates: ${report.totals.rawCandidates}`,
  `- Na dedupe (tegen published + elkaar): ${report.totals.afterDedupe}`,
  `- Gevalideerd (pipeline-regels OK): **${report.totals.validated}**`,
  `- Duplicaten overgeslagen: ${report.totals.duplicatesSkipped}`,
  `- Afgekeurd: ${report.totals.rejected}`,
  `- Onzeker (niet als candidate): ${report.totals.uncertain}`,
  `- Pending review-entries aangemaakt: ${report.totals.pendingReviewEntries}`,
  '',
  '## Per sport',
  '',
  ...Object.entries(bySport)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => `- ${s}: ${n}`),
  '',
  '## Per agent',
  '',
  ...Object.entries(byAgent)
    .sort((a, b) => b[1] - a[1])
    .map(([a, n]) => `- ${a}: ${n}`),
  '',
  '## Top NOCs',
  '',
  ...Object.entries(byNoc)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([n, c]) => `- ${n}: ${c}`),
  '',
  '## Afgekeurde items',
  '',
  ...(rejected.length + extraRejected.length
    ? [...rejected, ...extraRejected].map((r) => `- \`${r.id}\`: ${r.problems.join('; ')}`)
    : ['- geen']),
  '',
  '## Agent-samenvattingen',
  '',
  ...agentSummaries.map((a) => `### ${a.agent}\n\n${a.summary}\n`)
].join('\n');
await writeFile(resolve(outDir, 'report.md'), md + '\n');

console.log(JSON.stringify(report.totals, null, 2));
console.log(`Validated ${validated.length} candidates -> ${resolve(outDir, 'pending-review-candidates.json')}`);
