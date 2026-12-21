import AppLink from '../components/AppLink.jsx';
import EmptyState from '../components/EmptyState.jsx';

export default function NotFoundView() {
  return (
    <section className="page-section">
      <div className="section-heading section-heading--flush">
        <div>
          <p className="eyebrow">404</p>
          <h1>That route is not wired yet</h1>
        </div>
      </div>
      <EmptyState
        titleTag="h2"
        title="Try the main routes"
        description="Open the home page, sports directory, schedule explorer, change feed, or a country dashboard from the directory."
      >
        <div className="section-actions" aria-label="Popular destinations">
          <AppLink href="/" className="button-primary">
            Home
          </AppLink>
          <AppLink href="/countries" className="button-secondary">
            Countries
          </AppLink>
          <AppLink href="/sports" className="button-secondary">
            Sports
          </AppLink>
          <AppLink href="/schedule" className="button-secondary">
            Schedule
          </AppLink>
        </div>
      </EmptyState>
    </section>
  );
}
