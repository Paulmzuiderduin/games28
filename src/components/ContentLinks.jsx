import { useState } from 'react';
import AppLink from './AppLink.jsx';
import { trackEvent, trackOutboundClick } from '../lib/analytics.js';
import { getShareUrl, sharePage } from '../lib/share.js';
import { formatUpdatedLabel } from '../lib/format.js';

export function SourceLink({ href, children = 'Source', context = {}, className = '', ...rest }) {
  if (!href || !/^https?:\/\//i.test(String(href))) {
    return null;
  }

  return (
    <a
      href={href}
      className={className}
      target="_blank"
      rel="noreferrer"
      {...rest}
      onClick={() => trackOutboundClick('source_click', href, context)}
    >
      {children}
    </a>
  );
}

export function ShareButton({
  title,
  text,
  path,
  context = {},
  className = 'text-button',
  children = 'Share',
  ...rest
}) {
  const [feedback, setFeedback] = useState('');

  async function handleShare() {
    setFeedback('');

    let result;
    try {
      result = await sharePage({ title, text, url: getShareUrl(path) });
    } catch (error) {
      setFeedback('Sharing failed. Copy the link from the address bar instead.');
      return;
    }

    if (result.status === 'shared') {
      trackEvent('page_share', { ...context, method: result.method });
      setFeedback(result.method === 'copy' ? 'Link copied' : 'Shared');
      window.setTimeout(() => setFeedback(''), 2200);
      return;
    }

    if (result.status === 'unavailable') {
      setFeedback('Sharing is unavailable in this browser. Copy the link from the address bar instead.');
    }
  }

  return (
    <span className="share-control">
      <button type="button" className={className} {...rest} onClick={handleShare}>
        {children}
      </button>
      <span className="share-feedback" role="status">
        {feedback}
      </span>
    </span>
  );
}

function getScheduleAuthorityLabel(runtime) {
  return runtime.meta.scheduleAuthority === 'official_pdf'
    ? 'Official schedule'
    : runtime.meta.scheduleAuthority === 'stale_official'
      ? 'Last verified official schedule'
      : 'Community schedule reference';
}

export function TrustLine({ runtime, className = '' }) {
  return (
    <div className={`trust-line ${className}`.trim()}>
      <span className="trust-line__dot" aria-hidden="true" />
      <span>{getScheduleAuthorityLabel(runtime)}</span>
      <span aria-hidden="true">·</span>
      <span>{formatUpdatedLabel(runtime.checkedAt)}</span>
      <AppLink href="/sources" className="trust-line__link">
        Data & sources
      </AppLink>
    </div>
  );
}
