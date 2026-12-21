import { useEffect, useState } from 'react';
import AppLink from '../components/AppLink.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { SourceLink, TrustLine } from '../components/ContentLinks.jsx';
import { formatCount, formatUpdatedLabel } from '../lib/format.js';
import { formatChangeEntityLabel } from '../lib/change-label.js';

const PAGE_SIZE = 50;

export default function ChangesView({ runtime, changes }) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [changes]);

  const visibleChanges = changes.slice(0, visibleCount);
  const hasHiddenChanges = visibleChanges.length < changes.length;

  return (
    <section className="page-section changes-page">
      <div className="section-heading section-heading--flush">
        <div>
          <p className="eyebrow">Change feed</p>
          <h1>Recent schedule and qualification changes</h1>
        </div>
        <span className="supporting-copy" role="status" aria-live="polite">
          {formatCount(changes.length)} tracked changes
        </span>
      </div>
      <TrustLine runtime={runtime} className="trust-line--section" />
      {changes.length ? (
        <>
          <div className="stacked-list">
            {visibleChanges.map((change) => (
              <article key={change.id} className="change-card large">
                <div>
                  <p className="eyebrow">{formatChangeEntityLabel(change)}</p>
                  <h2 className="change-card__title">{change.summary}</h2>
                  <p>
                    {change.changeType} · {formatUpdatedLabel(change.changedAt)}
                  </p>
                </div>
                <div className="change-card-actions">
                  {change.noc ? (
                    <AppLink href={`/countries/${change.noc}`} className="text-link">
                      Open country
                    </AppLink>
                  ) : null}
                  <SourceLink href={change.sourceUrl} context={{ changeId: change.id }} />
                </div>
              </article>
            ))}
          </div>
          {hasHiddenChanges ? (
            <div className="section-actions">
              <button
                type="button"
                className="button-secondary"
                onClick={() => setVisibleCount((current) => current + PAGE_SIZE)}
              >
                Show {Math.min(PAGE_SIZE, changes.length - visibleChanges.length)} more
              </button>
              <p className="supporting-copy">
                Showing {visibleChanges.length} of {changes.length} changes.
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <EmptyState
          titleTag="h2"
          title="No changes recorded yet"
          description="Once the updater sees a real delta in the schedule or confirmed qualification records, this feed will populate."
        />
      )}
    </section>
  );
}
