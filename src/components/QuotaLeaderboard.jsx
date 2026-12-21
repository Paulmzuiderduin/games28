import AppLink from './AppLink.jsx';
import CountryFlag from './CountryFlag.jsx';
import EmptyState from './EmptyState.jsx';
import { formatCount } from '../lib/format.js';
import { QUOTA_LEADERBOARD_LIMIT } from '../lib/view-models.js';

export default function QuotaLeaderboard({ entries = [], limit = QUOTA_LEADERBOARD_LIMIT }) {
  return (
    <section className="page-section quota-leaderboard" aria-labelledby="quota-leaderboard-heading">
      <div className="section-heading section-heading--flush">
        <div>
          <p className="eyebrow">Leaderboard · top {limit}</p>
          <h2 id="quota-leaderboard-heading">Countries by confirmed quota places</h2>
        </div>
        <div className="heading-meta">
          <AppLink href="/countries" className="text-link">
            View all countries
          </AppLink>
        </div>
      </div>
      {entries.length ? (
        <ol className="quota-leaderboard-list">
          {entries.map((entry) => (
            <li key={entry.noc} className="quota-leaderboard-item">
              <AppLink href={`/countries/${entry.noc}`} className="quota-leaderboard-row">
                <span
                  className={`quota-leaderboard-rank${entry.rank <= 3 ? ' quota-leaderboard-rank--top' : ''}`}
                  aria-label={`Rank ${entry.rank}`}
                >
                  {entry.rank}
                </span>
                <div className="row-main">
                  <CountryFlag country={entry.country} size="sm" />
                  <div className="quota-leaderboard-country">
                    <h3>{entry.name}</h3>
                    <p>
                      {entry.noc} · {entry.sportCount} {entry.sportCount === 1 ? 'sport category' : 'sport categories'}
                    </p>
                  </div>
                </div>
                <span className="quota-leaderboard-count">
                  <strong>{formatCount(entry.quotaCount)}</strong>
                  <small>{entry.quotaCount === 1 ? 'place' : 'places'}</small>
                </span>
              </AppLink>
            </li>
          ))}
        </ol>
      ) : (
        <div className="quota-leaderboard-empty">
          <EmptyState
            title="No confirmed quota places yet"
            description="This leaderboard updates automatically as official federation, NOC, or IOC sources confirm quota places."
            compact
          />
        </div>
      )}
    </section>
  );
}
