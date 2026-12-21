import { findVenue, venueAddress, eventOrganizer } from '../lib/venues.js';
import AppLink from '../components/AppLink.jsx';
import EmptyState from '../components/EmptyState.jsx';
import SummaryCard from '../components/SummaryCard.jsx';
import { ShareButton, SourceLink, TrustLine } from '../components/ContentLinks.jsx';
import { getExportableEntries } from '../lib/ics.js';
import { formatDateTimeLabel, formatLaReference, formatScheduleDate } from '../lib/format.js';
import { canonicalRoutePath, getCanonicalSessionPath, getSessionEventPath, getSportPath } from '../lib/seo.js';

export default function SessionView({ runtime, entry, onCalendarExport }) {
  if (!entry) {
    return (
      <section className="page-section">
        <EmptyState
          titleTag="h1"
          title="Session not found"
          description="Open the schedule explorer to choose a currently indexed session."
        />
      </section>
    );
  }

  const venue = findVenue(entry.venue);
  const sessionEntries = entry.sessionCode
    ? (runtime.scheduleEntries || []).filter((item) => item.sessionCode === entry.sessionCode)
    : [entry];
  const sessionSiblings = sessionEntries.filter((item) => item.id !== entry.id);
  const canonicalPath = getCanonicalSessionPath(entry);
  const currentPath = typeof window === 'undefined' ? canonicalPath : window.location.pathname;
  // Older event-row URLs stay usable, but the canonical session URL is the
  // one shared page per sessionCode.
  const isCanonicalView = canonicalRoutePath(currentPath) === canonicalRoutePath(canonicalPath);
  const hasEventAnchor = typeof window !== 'undefined' && Boolean(window.location.hash);
  const multiEvent = sessionEntries.length > 1;
  const canExportToCalendar = getExportableEntries([entry]).length > 0;
  return (
    <section className="page-section session-detail">
      <div className="section-heading section-heading--flush">
        <div>
          <p className="eyebrow">{entry.sport}</p>
          <h1>
            {isCanonicalView && multiEvent && !hasEventAnchor
              ? `Session ${entry.sessionCode || entry.id}`
              : entry.eventName}
          </h1>
        </div>
        <div className="heading-meta">
          <span className="status-pill">{entry.sessionCode || 'Session TBD'}</span>
          <button
            type="button"
            className="button-secondary"
            onClick={() =>
              onCalendarExport([entry], `${entry.sessionCode || entry.id}-games28`, 'calendar_export_session', {
                route: 'session',
                sessionId: entry.id,
                sport: entry.sport
              })
            }
            disabled={!canExportToCalendar}
            title={!canExportToCalendar ? 'Available when the start time is announced.' : undefined}
          >
            Add to calendar
          </button>
        </div>
      </div>
      <TrustLine runtime={runtime} className="trust-line--section" />
      {!isCanonicalView ? (
        <p className="timezone-note">
          This URL covers one event{entry.sessionCode ? ` in session ${entry.sessionCode}` : ''}.{' '}
          <AppLink href={canonicalPath} className="text-link">
            Open the full session page
          </AppLink>{' '}
          for every event, time and venue detail.
        </p>
      ) : null}
      <div className="session-detail-body">
        <div className="time-grid">
          <div>
            <span className="time-label">Your time</span>
            <strong>{entry.startAtUtc ? formatDateTimeLabel(entry.startAtUtc) : 'Time not announced'}</strong>
          </div>
          <div>
            <span className="time-label">LA reference</span>
            <strong>{entry.startAtUtc ? formatLaReference(entry.startAtUtc) : 'Time not announced'}</strong>
          </div>
        </div>
        <div className="session-facts">
          <SummaryCard label="Venue" value={entry.venue || 'Venue TBC'} />
          <SummaryCard label="Date" value={formatScheduleDate(entry)} />
        </div>
        <p>
          Organizer: <a href={eventOrganizer.url}>LA28</a>. Games28 is an independent guide.
        </p>
        {venue && (
          <p>
            Address: {venueAddress(venue)} · <a href={venue.sourceUrl}>Venue source</a>
          </p>
        )}
        <div className="session-links">
          <AppLink href={getSportPath(entry.sport)} className="text-link">
            Open {entry.sport} schedule
          </AppLink>
          <AppLink href="/schedule" className="text-link">
            Browse all sessions
          </AppLink>
          <ShareButton
            title={`${entry.eventName} | Games28`}
            text={`${entry.sport} at LA 2028: ${entry.eventName}.`}
            path={getSessionEventPath(entry)}
            context={{ entityType: 'session', sessionId: entry.id, sport: entry.sport }}
          >
            Share this event
          </ShareButton>
          <SourceLink href={entry.sourceUrl} context={{ sessionId: entry.id, sport: entry.sport }} />
        </div>
        {sessionSiblings.length ? (
          <section className="panel session-siblings">
            <div className="section-heading compact">
              <div>
                <p className="eyebrow">Session {entry.sessionCode}</p>
                <h2>All events in this session</h2>
              </div>
            </div>
            <div className="stacked-list">
              {sessionEntries.map((item) => (
                <article className="info-card" key={item.id} id={item.id} tabIndex={-1}>
                  <h3>{item.eventName}</h3>
                  <p>
                    {item.startAtUtc ? formatDateTimeLabel(item.startAtUtc) : 'Time not announced'} ·{' '}
                    {item.venue || 'Venue TBC'}
                  </p>
                  {!isCanonicalView ? (
                    item.id === entry.id ? (
                      <span className="supporting-copy">Current event</span>
                    ) : (
                      <AppLink href={getSessionEventPath(item)} className="text-link">
                        Open event details
                      </AppLink>
                    )
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </section>
  );
}
