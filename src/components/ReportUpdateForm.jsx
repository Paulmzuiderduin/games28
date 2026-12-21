import { useMemo, useRef, useState } from 'react';
import { submitCommunityReport } from '../lib/supabase.js';
import { trackEvent } from '../lib/analytics.js';

const EMPTY_REPORT = {
  category: 'missing_qualification',
  noc: '',
  sport: '',
  sourceUrl: '',
  details: '',
  reporterEmail: '',
  website: ''
};

// Pure and self-contained so the unit tests can exercise the exact shipped validation rules.
export function validateReportSubmission(report) {
  const detailsMinLength = 20;
  const detailsMaxLength = 3000;
  const errors = {};

  const details = String(report.details || '').trim();
  if (details.length < detailsMinLength) {
    errors.details = `Please describe what we should check in at least ${detailsMinLength} characters.`;
  } else if (details.length > detailsMaxLength) {
    errors.details = `Please keep the details to ${detailsMaxLength} characters or fewer.`;
  }

  const sourceUrl = String(report.sourceUrl || '').trim();
  if (sourceUrl) {
    let parsedUrl;
    try {
      parsedUrl = new URL(sourceUrl);
    } catch {
      parsedUrl = null;
    }
    if (!parsedUrl) {
      errors.sourceUrl = 'Enter a complete link, including https://.';
    } else if (parsedUrl.protocol !== 'https:') {
      errors.sourceUrl = 'The source link must start with https://.';
    }
  }

  return errors;
}

export default function ReportUpdateForm({ countries = [], scheduleEntries = [] }) {
  const [report, setReport] = useState(EMPTY_REPORT);
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [submitError, setSubmitError] = useState('');
  const sourceUrlRef = useRef(null);
  const detailsRef = useRef(null);
  const sports = useMemo(
    () =>
      [...new Set(scheduleEntries.map((entry) => entry.sport).filter(Boolean))].sort((left, right) =>
        left.localeCompare(right)
      ),
    [scheduleEntries]
  );

  function update(changes) {
    setReport((current) => ({ ...current, ...changes }));
    // Clear the field-specific error as soon as the reporter edits that field.
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(changes)) {
        delete next[field];
      }
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    if (report.website) return;

    const validationErrors = validateReportSubmission(report);
    setErrors(validationErrors);
    setSuccessMessage('');
    setSubmitError('');

    // Focus the first invalid field in form order so keyboard and screen reader users land on the problem.
    const fieldRefs = { sourceUrl: sourceUrlRef, details: detailsRef };
    const firstInvalidField = ['sourceUrl', 'details'].find((field) => validationErrors[field]);
    if (firstInvalidField) {
      fieldRefs[firstInvalidField].current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      await submitCommunityReport({
        ...report,
        details: report.details.trim(),
        sourceUrl: report.sourceUrl.trim()
      });
      trackEvent('report_submitted', {
        category: report.category,
        hasCountry: Boolean(report.noc),
        hasSport: Boolean(report.sport),
        hasOfficialSource: Boolean(report.sourceUrl.trim())
      });
      setReport(EMPTY_REPORT);
      setSuccessMessage(
        'Thanks - your report is private and is now waiting for review. Games28 only publishes information confirmed by an official source.'
      );
    } catch (error) {
      console.error('Unable to send the Games28 community report.', error);
      setSubmitError('Your report could not be sent. Please try again later.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="panel page-section report-page">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Help improve Games28</p>
          <h1>Report an update</h1>
          <p>
            Spotted a schedule mistake or a qualification that Games28 has missed? Send the official link and the
            details you found.
          </p>
        </div>
      </div>
      <section className="report-guidance" aria-label="What happens next">
        <p>
          <strong>1. Send what you found.</strong> An official link is especially helpful.
        </p>
        <p>
          <strong>2. It stays private.</strong> A Games28 admin checks every report.
        </p>
        <p>
          <strong>3. No predictions.</strong> We only publish information confirmed by an IOC, LA28, federation, or NOC
          source.
        </p>
      </section>
      <form className="report-form" onSubmit={submit} noValidate>
        <label>
          <span>What are you reporting?</span>
          <select value={report.category} onChange={(event) => update({ category: event.target.value })}>
            <option value="missing_qualification">A qualification Games28 missed</option>
            <option value="schedule_correction">A schedule correction</option>
            <option value="qualification_correction">A qualification correction</option>
            <option value="other">Something else</option>
          </select>
        </label>
        <div className="report-form__row">
          <label>
            <span>Country (optional)</span>
            <select value={report.noc} onChange={(event) => update({ noc: event.target.value })}>
              <option value="">No country specified</option>
              {countries.map((country) => (
                <option key={country.noc} value={country.noc}>
                  {country.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Sport (optional)</span>
            <select value={report.sport} onChange={(event) => update({ sport: event.target.value })}>
              <option value="">No sport specified</option>
              {sports.map((sport) => (
                <option key={sport} value={sport}>
                  {sport}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          <span>Official source link (recommended)</span>
          <input
            ref={sourceUrlRef}
            type="url"
            value={report.sourceUrl}
            onChange={(event) => update({ sourceUrl: event.target.value })}
            placeholder="https://..."
            aria-invalid={errors.sourceUrl ? true : undefined}
            aria-describedby={
              errors.sourceUrl ? 'report-source-url-hint report-source-url-error' : 'report-source-url-hint'
            }
          />
          <small id="report-source-url-hint">
            Please link to LA28, the IOC, an international federation, an NOC, or a national federation where possible.
          </small>
          {errors.sourceUrl ? (
            <span className="field-error" id="report-source-url-error">
              {errors.sourceUrl}
            </span>
          ) : null}
        </label>
        <label>
          <span>What should we check?</span>
          <textarea
            ref={detailsRef}
            value={report.details}
            onChange={(event) => update({ details: event.target.value })}
            required
            aria-invalid={errors.details ? true : undefined}
            aria-describedby={errors.details ? 'report-details-hint report-details-error' : 'report-details-hint'}
            placeholder="For example: Country, athlete or team, event, and what the official source confirms."
          />
          <small id="report-details-hint">Between 20 and 3000 characters.</small>
          {errors.details ? (
            <span className="field-error" id="report-details-error">
              {errors.details}
            </span>
          ) : null}
        </label>
        <label className="report-form__honeypot" aria-hidden="true">
          <span>Leave this empty</span>
          <input
            tabIndex={-1}
            autoComplete="off"
            value={report.website}
            onChange={(event) => update({ website: event.target.value })}
          />
        </label>
        <label>
          <span>Email address (optional)</span>
          <input
            type="email"
            value={report.reporterEmail}
            onChange={(event) => update({ reporterEmail: event.target.value })}
            placeholder="Only if you want us to contact you"
          />
        </label>
        <div className="report-form__actions">
          <button className="button-primary" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Sending report...' : 'Send report'}
          </button>
          <p>Your details are only used to review this report. Nothing is published automatically.</p>
        </div>
      </form>
      {submitError ? (
        <p className="timezone-note report-form__alert" role="alert">
          {submitError}
        </p>
      ) : null}
      {successMessage ? (
        <p className="timezone-note" role="status">
          {successMessage}
        </p>
      ) : null}
    </section>
  );
}
