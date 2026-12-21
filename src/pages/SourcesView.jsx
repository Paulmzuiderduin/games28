import { officialCheckStatus } from '../lib/source-status.js';
import { formatUpdatedLabel } from '../lib/format.js';
import SummaryCard from '../components/SummaryCard.jsx';
import { SourceLink } from '../components/ContentLinks.jsx';

export default function SourcesView({ runtime }) {
  const authorityLabel =
    runtime.meta.scheduleAuthority === 'official_pdf'
      ? 'Official PDF is live'
      : runtime.meta.scheduleAuthority === 'stale_official'
        ? 'Last good official schedule'
        : 'Community fallback is live';
  const officialCheck = officialCheckStatus(runtime.meta);
  const qualificationCoverage = runtime.meta.qualificationCoverage || {};
  const countrySelectionCoverage = runtime.meta.countrySelectionCoverage || {};
  const iocQualificationRules = runtime.meta.iocQualificationRules || {};
  const qualificationSources = runtime.meta.qualificationSources || [];
  const confirmedTrackerSources = qualificationSources.filter((source) =>
    ['structured_live', 'final_entries_live'].includes(source.status)
  );
  const confirmedTrackerIds = new Set(confirmedTrackerSources.map((source) => source.id));
  const activeQualificationSources = qualificationSources.filter(
    (source) => source.status !== 'watching' && !confirmedTrackerIds.has(source.id)
  );
  const validatedTrackerCount = confirmedTrackerSources.filter((source) => source.dataValidated === true).length;

  return (
    <section className="page-section sources-page">
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">Data & sources</p>
          <h1>How Games28 verifies its data</h1>
          <p className="section-intro section-intro--flush">
            We publish confirmed information, not predictions. Detailed source health stays here so the schedule and
            country dashboards can remain easy to scan.
          </p>
        </div>
        <span className="status-pill">{authorityLabel}</span>
      </div>
      <div className="source-summary">
        <SummaryCard
          label="Published schedule"
          value={runtime.meta.scheduleAuthority?.replace(/_/g, ' ') || 'unknown'}
        />
        <SummaryCard label="Official PDF check" value={officialCheck.value} detail={officialCheck.detail} />
        <SummaryCard
          label="Qualification systems"
          value={`${qualificationCoverage.coveredSportCount || 0} schedule labels covered`}
          detail={`${qualificationCoverage.systemCount || 0} official sport groups are checked daily. No predictions are published.`}
        />
        <SummaryCard
          label="IOC qualification rules"
          value={`${iocQualificationRules.publishedSystemCount || 0}/${iocQualificationRules.expectedSystemCount || qualificationCoverage.systemCount || 0} published`}
          detail={`${iocQualificationRules.listedDocumentCount || 0} direct IOC documents listed; sports without a document stay clearly marked as waiting.`}
        />
        <SummaryCard
          label="Country selection sources"
          value={`${countrySelectionCoverage.configuredCount || 0}/${countrySelectionCoverage.countryCount || runtime.countries.length || 0} configured`}
          detail="Every IOC NOC has a source slot; unavailable endpoints stay explicitly unavailable."
        />
        <SummaryCard
          label="Confirmed quota trackers"
          value={
            confirmedTrackerSources.length
              ? `${validatedTrackerCount}/${confirmedTrackerSources.length} validated`
              : 'None configured'
          }
          detail={`${runtime.meta.qualificationTrackerCandidateCount || 0} official allocation rows read; ${runtime.meta.qualificationTrackerDuplicateCount || 0} exact duplicates skipped. ${runtime.meta.qualificationSourceScanCount || 0} automated source checks across qualification monitoring.`}
        />
      </div>
      <div className="source-list">
        {runtime.sources.map((source) => (
          <article key={source.id} className="source-card">
            <div className="source-card-top">
              <span className={`tag ${source.kind === 'official' ? 'official' : 'secondary'}`}>{source.kind}</span>
              <span className="source-updated">{formatUpdatedLabel(source.checkedAt || runtime.checkedAt)}</span>
            </div>
            <h2 className="source-card__title">{source.label}</h2>
            <p>{source.description}</p>
            {source.fallbackUsed ? (
              <p className="source-fallback">Using local snapshot fallback on this refresh.</p>
            ) : null}
            <SourceLink href={source.url} context={{ sourceId: source.id }}>
              Open source
            </SourceLink>
          </article>
        ))}
      </div>
      {confirmedTrackerSources.length ? (
        <div className="qualification-source-list confirmed-tracker-list">
          <div className="section-heading compact">
            <div>
              <p className="eyebrow">Confirmed quota trackers</p>
              <h2>Direct official allocation trackers</h2>
            </div>
          </div>
          <p className="supporting-copy">
            These federation trackers are parsed directly. Only explicit confirmed allocations are eligible; open
            places, provisional rankings, and host places already covered by IOC evidence are excluded or deduplicated.
          </p>
          <div className="source-list">
            {confirmedTrackerSources.map((source) => {
              const tracker = source.tracker || {};
              const validationLabel =
                source.dataValidated === true
                  ? 'Validated'
                  : source.dataValidated === false
                    ? 'Validation failed'
                    : 'Not checked';
              return (
                <article key={source.id} className="source-card tracker-card">
                  <div className="source-card-top">
                    <span className={`tag ${source.dataValidated === true ? 'official' : 'secondary'}`}>
                      {validationLabel}
                    </span>
                    <span className="source-updated">
                      Checked {formatUpdatedLabel(source.checkedAt || runtime.checkedAt)}
                    </span>
                  </div>
                  <h3 className="source-card__title">{source.label}</h3>
                  <p>{source.governingBody}</p>
                  <dl className="tracker-facts">
                    <div>
                      <dt>Version</dt>
                      <dd>{tracker.sourcePublishedAt?.slice(0, 10) || 'Unknown'}</dd>
                    </div>
                    <div>
                      <dt>Allocation rows</dt>
                      <dd>{tracker.rowCount ?? 0}</dd>
                    </div>
                    <div>
                      <dt>Validated records</dt>
                      <dd>{tracker.structuredRecordCount ?? 0}</dd>
                    </div>
                    <div>
                      <dt>Review rows</dt>
                      <dd>{tracker.reviewRowCount ?? 0}</dd>
                    </div>
                    {Number.isInteger(tracker.openRowsExcluded) ? (
                      <div>
                        <dt>Open rows excluded</dt>
                        <dd>{tracker.openRowsExcluded}</dd>
                      </div>
                    ) : null}
                    {Number.isInteger(tracker.hostRowsExcluded) ? (
                      <div>
                        <dt>Host rows deduplicated</dt>
                        <dd>{tracker.hostRowsExcluded}</dd>
                      </div>
                    ) : null}
                  </dl>
                  {source.dataValidated === true ? (
                    <p className="tracker-validation tracker-validation--valid">
                      Document structure and row totals passed validation. Exact duplicates never create another public
                      quota card.
                    </p>
                  ) : (
                    <p className="tracker-validation tracker-validation--invalid">
                      No new rows from this response were published. The last validated evidence is retained.
                      {tracker.reason || source.checkError ? ` ${tracker.reason || source.checkError}` : ''}
                    </p>
                  )}
                  <div className="tracker-links">
                    <SourceLink href={source.url} context={{ sourceId: source.id }}>
                      Open official tracker
                    </SourceLink>
                    {source.rulesUrl && source.rulesUrl !== source.url ? (
                      <SourceLink href={source.rulesUrl} context={{ sourceId: source.id }}>
                        Qualification hub
                      </SourceLink>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
      {activeQualificationSources.length ? (
        <div className="qualification-source-list">
          <div className="section-heading compact">
            <div>
              <p className="eyebrow">Qualification monitoring</p>
              <h2>Qualification source coverage</h2>
            </div>
          </div>
          <p className="supporting-copy">
            A source being watched is not a qualification record. Only dated, official allocations, selections, and
            final entries appear on country dashboards.
          </p>
          <div className="source-list">
            {activeQualificationSources.map((source) => (
              <article key={source.id} className="source-card">
                <div className="source-card-top">
                  <span className="tag official">{source.status.replace(/_/g, ' ')}</span>
                  <span className="source-updated">
                    {source.sports?.length || 1} sport{source.sports?.length === 1 ? '' : 's'}
                  </span>
                </div>
                <h3 className="source-card__title">{source.label}</h3>
                <p>
                  {source.status === 'review_required'
                    ? 'Official announcements are queued for human review before publication.'
                    : 'Records publish only after an explicit allocation, selection, or final entry.'}
                </p>
                <SourceLink href={source.url} context={{ sourceId: source.id }}>
                  Open source
                </SourceLink>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
