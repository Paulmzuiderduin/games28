import { createElement, useId } from 'react';
import AppLink from './AppLink.jsx';
import SportIcon from './SportIcon.jsx';
import { ShareButton, SourceLink } from './ContentLinks.jsx';
import { getExportableEntries } from '../lib/ics.js';
import { formatDateTimeLabel, formatLaReference, formatScheduleDate, formatStatusLabel } from '../lib/format.js';
import { getSessionEventPath, getSportPath } from '../lib/seo.js';
import { isMedalEvent } from '../lib/schedule-events.js';

export default function ScheduleCard({ entry, countryMode = false, onCalendarExport, titleTag: TitleTag = 'h3' }) {
  const medalEvent = isMedalEvent(entry);
  const calendarNoteId = useId();
  const canExportToCalendar = getExportableEntries([entry]).length > 0;

  return (
    <article className={`schedule-card ${countryMode ? 'schedule-card--country' : ''}`.trim()}>
      <div className="schedule-card-top">
        <div>
          <p className="eyebrow">
            <AppLink href={getSportPath(entry.sport)} className="eyebrow-link sport-label">
              <SportIcon sport={entry.sport} size={18} />
              {entry.sport}
            </AppLink>
          </p>
          {createElement(TitleTag, { className: 'schedule-card__title' }, entry.eventName)}
          <p className="schedule-meta">{entry.venue || 'Venue TBC'}</p>
        </div>
        <div className="schedule-card-badges">
          {medalEvent ? (
            <span className="medal-badge" title="Medal event" aria-label="Medal event">
              <span className="medal-badge__icon" aria-hidden="true" />
              <span>Medal</span>
            </span>
          ) : null}
          <span
            className={`tag ${entry.derivedStatus === 'confirmed' ? 'confirmed' : entry.derivedStatus === 'pending' ? 'pending' : 'scheduled'}`}
          >
            {formatStatusLabel(entry.derivedStatus || entry.status)}
          </span>
        </div>
      </div>
      {countryMode && entry.linkedQualificationLabel ? (
        <p className="linked-note">Matched from {entry.linkedQualificationLabel}</p>
      ) : null}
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
      <div className="schedule-card-details">
        <span>{entry.sessionCode || 'Session TBD'}</span>
        <span>{formatScheduleDate(entry)}</span>
      </div>
      <div className="schedule-card-footer">
        <div className="schedule-card-actions">
          <button
            type="button"
            className="text-button schedule-card-action"
            aria-label={`Add to calendar for ${entry.eventName}`}
            aria-describedby={canExportToCalendar ? undefined : calendarNoteId}
            onClick={() =>
              onCalendarExport?.([entry], `${entry.sessionCode || 'session'}-games28`, 'calendar_export_session', {
                sessionId: entry.id,
                sport: entry.sport
              })
            }
            disabled={!canExportToCalendar}
          >
            Add to calendar
          </button>
          <AppLink
            href={getSessionEventPath(entry)}
            className="text-link schedule-card-action"
            aria-label={`Details for ${entry.eventName}`}
          >
            Details
          </AppLink>
          <ShareButton
            title={`${entry.eventName} | Games28`}
            text={`${entry.sport} at LA 2028: ${entry.eventName}.`}
            path={getSessionEventPath(entry)}
            context={{ entityType: 'session', sessionId: entry.id, sport: entry.sport }}
            className="text-button schedule-card-action"
            aria-label={`Share ${entry.eventName}`}
          />
          <SourceLink
            href={entry.sourceUrl}
            context={{ sessionId: entry.id, sport: entry.sport }}
            className="schedule-card-action schedule-card-source-link"
            aria-label={`Source for ${entry.eventName} (opens in a new tab)`}
          />
          {!canExportToCalendar ? (
            <p className="control-note" id={calendarNoteId}>
              No confirmed start time yet, so this session cannot be added to a calendar.
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
