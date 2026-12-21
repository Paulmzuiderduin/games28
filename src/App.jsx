import { applySeoPage, getSeoPage } from './lib/seo-pages.js';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import AppLink from './components/AppLink.jsx';
import { SiteNavigation, SiteFooter, SupportCta, ThemeToggle } from './components/AppChrome.jsx';
import EmptyState from './components/EmptyState.jsx';
import { downloadCalendarEntries, getExportableEntries } from './lib/ics.js';
import { prioritizeScheduleEntries } from './lib/schedule-order.js';
import { trackEvent } from './lib/analytics.js';
import { getCurrentScrollPosition, NAVIGATION_EVENT, parseRoute, scrollToPosition } from './lib/router.js';
import { loadRuntimeDataset, runtimeFallback } from './lib/runtime-data.js';
import { findSportBySlug, resolveSessionRoute } from './lib/seo.js';
import {
  buildCountryDashboard,
  buildHomeStats,
  buildQuotaLeaderboard,
  buildScheduleOptions,
  buildSportDirectory,
  filterCountries,
  filterScheduleEntries
} from './lib/view-models.js';

const AdminReviewConsole = lazy(() => import('./components/AdminReviewConsole.jsx'));
const ReportUpdateForm = lazy(() => import('./components/ReportUpdateForm.jsx'));
const HomeView = lazy(() => import('./pages/HomeView.jsx'));
const CountriesView = lazy(() => import('./pages/CountriesView.jsx'));
const ScheduleView = lazy(() => import('./pages/ScheduleView.jsx'));
const SessionView = lazy(() => import('./pages/SessionView.jsx'));
const SourcesView = lazy(() => import('./pages/SourcesView.jsx'));
const ChangesView = lazy(() => import('./pages/ChangesView.jsx'));
const NotFoundView = lazy(() => import('./pages/NotFoundView.jsx'));
const CountryView = lazy(() => import('./pages/CountryView.jsx'));
const SportsView = lazy(() => import('./pages/SportsView.jsx'));
const SportView = lazy(() => import('./pages/SportView.jsx'));

function RouteLoading({ label }) {
  return (
    <section className="panel page-section">
      <EmptyState titleTag="h1" title={`Loading ${label}`} description="Please wait while this section loads." />
    </section>
  );
}

const DEFAULT_SCHEDULE_FILTERS = {
  sport: 'all',
  dayKey: 'all',
  searchText: ''
};

const DEFAULT_COUNTRY_FILTERS = {
  searchText: '',
  favoriteOnly: false,
  favorites: []
};

const THEME_PREFERENCE_KEY = 'games28-theme-preference';

function useStoredState(key, fallbackValue) {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key);
      return stored ? JSON.parse(stored) : fallbackValue;
    } catch (error) {
      return fallbackValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.warn(`Unable to persist ${key}`, error);
    }
  }, [key, value]);

  return [value, setValue];
}

function getSystemTheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function withInstantScroll(callback) {
  const root = document.documentElement;
  const shell = /** @type {HTMLElement | null} */ (document.querySelector('.page-shell'));
  const previousBehavior = root.style.scrollBehavior;
  const previousShellBehavior = shell?.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  if (shell) shell.style.scrollBehavior = 'auto';
  try {
    callback();
  } finally {
    root.style.scrollBehavior = previousBehavior;
    if (shell) shell.style.scrollBehavior = previousShellBehavior || '';
  }
}

function useThemePreference() {
  const [preference, setPreference] = useStoredState(THEME_PREFERENCE_KEY, 'system');
  const [systemTheme, setSystemTheme] = useState(getSystemTheme);
  const theme = preference === 'system' ? systemTheme : preference;

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const updateTheme = () => setSystemTheme(mediaQuery.matches ? 'dark' : 'light');

    mediaQuery.addEventListener('change', updateTheme);
    return () => mediaQuery.removeEventListener('change', updateTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setPreference(nextTheme);
    trackEvent('theme_change', { theme: nextTheme, preference: 'manual' });
  }

  function followDeviceTheme() {
    setPreference('system');
    trackEvent('theme_change', { theme: getSystemTheme(), preference: 'system' });
  }

  return { theme, preference, toggleTheme, followDeviceTheme };
}

export default function App() {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const [runtime, setRuntime] = useState(runtimeFallback);
  const [isLoadingRuntime, setIsLoadingRuntime] = useState(true);
  const [runtimeLoadError, setRuntimeLoadError] = useState('');
  const [runtimeReloadKey, setRuntimeReloadKey] = useState(0);
  const [showSupportCta, setShowSupportCta] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [scheduleFilters, setScheduleFilters] = useStoredState('games28-schedule-filters', DEFAULT_SCHEDULE_FILTERS);
  const [favoriteCountries, setFavoriteCountries] = useStoredState('games28-favorite-countries', []);
  const [countryFiltersState, setCountryFiltersState] = useStoredState(
    'games28-country-filters',
    DEFAULT_COUNTRY_FILTERS
  );
  const themePreference = useThemePreference();
  const mainRef = useRef(null);
  const navigationTypeRef = useRef('INITIAL');
  const isFirstRouteRef = useRef(true);
  const isRestoringNavigationRef = useRef(false);

  useEffect(() => {
    const previousScrollRestoration = window.history.scrollRestoration;
    const scrollShell = mainRef.current;
    window.history.scrollRestoration = 'manual';

    const onPopState = () => {
      navigationTypeRef.current = 'POP';
      isRestoringNavigationRef.current = true;
      setRoute(parseRoute(window.location.pathname));
    };
    const onNavigate = (event) => {
      navigationTypeRef.current = event.detail?.type || 'PUSH';
      isRestoringNavigationRef.current = true;
      setRoute(parseRoute(window.location.pathname));
    };
    let scrollFrame = null;
    const saveScrollPosition = () => {
      if (isRestoringNavigationRef.current || scrollFrame !== null) return;
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = null;
        const state = window.history.state || {};
        const scrollPosition = getCurrentScrollPosition();
        if (state.games28ScrollY !== scrollPosition) {
          window.history.replaceState({ ...state, games28ScrollY: scrollPosition }, '');
        }
      });
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener(NAVIGATION_EVENT, onNavigate);
    window.addEventListener('scroll', saveScrollPosition, { passive: true });
    scrollShell?.addEventListener('scroll', saveScrollPosition, { passive: true });
    return () => {
      window.history.scrollRestoration = previousScrollRestoration;
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener(NAVIGATION_EVENT, onNavigate);
      window.removeEventListener('scroll', saveScrollPosition);
      scrollShell?.removeEventListener('scroll', saveScrollPosition);
      if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
    };
  }, []);

  useEffect(() => {
    if (isLoadingRuntime) return undefined;
    if (isFirstRouteRef.current && !window.location.hash) {
      isFirstRouteRef.current = false;
      return undefined;
    }
    isFirstRouteRef.current = false;

    let cancelled = false;
    let frame = null;
    let attempts = 0;
    const restoreNavigation = () => {
      if (cancelled) return;
      let anchor;
      try {
        anchor = decodeURIComponent(window.location.hash.replace(/^#/, ''));
      } catch {
        anchor = window.location.hash.replace(/^#/, '');
      }
      const anchorTarget = anchor ? document.getElementById(anchor) : null;
      const waitingForAnchor = anchor && !anchorTarget && attempts < 60;
      const waitingForRoute = !anchor && attempts < 2;
      if (waitingForAnchor || waitingForRoute) {
        attempts += 1;
        frame = window.requestAnimationFrame(restoreNavigation);
        return;
      }

      if (anchorTarget) {
        anchorTarget.focus({ preventScroll: true });
        withInstantScroll(() => anchorTarget.scrollIntoView({ block: 'start', behavior: 'auto' }));
      } else {
        mainRef.current?.focus({ preventScroll: true });
        const savedTop = navigationTypeRef.current === 'POP' ? Number(window.history.state?.games28ScrollY) : 0;
        withInstantScroll(() => scrollToPosition(Number.isFinite(savedTop) ? savedTop : 0));
      }
      isRestoringNavigationRef.current = false;
    };
    frame = window.requestAnimationFrame(restoreNavigation);

    return () => {
      cancelled = true;
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [route, isLoadingRuntime]);

  useEffect(() => {
    let cancelled = false;

    async function hydrateRuntime() {
      setIsLoadingRuntime(true);
      setRuntimeLoadError('');
      try {
        const dataset = await loadRuntimeDataset();
        if (!cancelled) setRuntime(dataset);
      } catch (error) {
        console.error('Unable to load the Games28 runtime dataset.', error);
        if (!cancelled)
          setRuntimeLoadError(
            'The latest Games28 data could not be loaded. Your connection may be offline, or the data service may be temporarily unavailable.'
          );
      } finally {
        if (!cancelled) setIsLoadingRuntime(false);
      }
    }

    hydrateRuntime();
    return () => {
      cancelled = true;
    };
  }, [runtimeReloadKey]);

  useEffect(() => {
    if (isLoadingRuntime) {
      document.documentElement.dataset.appStatus = 'loading';
      return;
    }
    document.documentElement.dataset.appStatus = runtimeLoadError ? 'error' : 'ready';
    if (!runtimeLoadError) document.getElementById('static-fallback')?.remove();
  }, [isLoadingRuntime, runtimeLoadError]);

  useEffect(() => {
    if (!isLoadingRuntime && !runtimeLoadError) applySeoPage(getSeoPage(runtime, window.location.pathname));
  }, [runtime, isLoadingRuntime, runtimeLoadError, route]);

  const scheduleEntries = useMemo(() => {
    return prioritizeScheduleEntries(filterScheduleEntries(runtime.scheduleEntries || [], scheduleFilters));
  }, [runtime.scheduleEntries, scheduleFilters]);

  const scheduleOptions = useMemo(() => buildScheduleOptions(runtime.scheduleEntries || []), [runtime.scheduleEntries]);
  const homeStats = useMemo(() => buildHomeStats(runtime), [runtime]);
  const quotaLeaderboard = useMemo(() => buildQuotaLeaderboard(runtime), [runtime]);
  const sports = useMemo(() => buildSportDirectory(runtime), [runtime]);

  const countryFilters = useMemo(
    () => ({
      ...countryFiltersState,
      favorites: favoriteCountries
    }),
    [countryFiltersState, favoriteCountries]
  );

  const countries = useMemo(() => {
    return filterCountries(runtime.countries || [], runtime.athleteCards || [], countryFilters);
  }, [runtime.countries, runtime.athleteCards, countryFilters]);

  const currentDashboard = useMemo(() => {
    if (route.name !== 'country') {
      return null;
    }
    return buildCountryDashboard(runtime, route.noc);
  }, [runtime, route]);

  const currentSport = useMemo(() => {
    if (route.name !== 'sport') {
      return null;
    }
    return findSportBySlug(runtime.scheduleEntries || [], route.sportSlug);
  }, [runtime.scheduleEntries, route]);

  const currentSportEntries = useMemo(() => {
    if (!currentSport) {
      return [];
    }

    return prioritizeScheduleEntries(
      filterScheduleEntries(runtime.scheduleEntries || [], {
        ...scheduleFilters,
        sport: currentSport
      })
    );
  }, [runtime.scheduleEntries, scheduleFilters, currentSport]);

  const currentSession = useMemo(() => {
    if (route.name !== 'session') {
      return null;
    }
    const resolved = resolveSessionRoute(runtime.scheduleEntries || [], route.sessionId);
    if (!resolved) return null;
    let anchor;
    try {
      anchor = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    } catch {
      anchor = window.location.hash.replace(/^#/, '');
    }
    return resolved.entries.find((entry) => entry.id === anchor) || resolved.entry;
  }, [runtime.scheduleEntries, route]);

  const changes = useMemo(() => {
    return [...(runtime.changes || [])].sort((left, right) =>
      String(right.changedAt).localeCompare(String(left.changedAt))
    );
  }, [runtime.changes]);

  function toggleFavoriteCountry(noc) {
    setFavoriteCountries((current) => {
      const next = current.includes(noc) ? current.filter((entry) => entry !== noc) : [...current, noc].sort();
      trackEvent('country_save', { noc, saved: next.includes(noc) });
      return next;
    });
  }

  function handleCalendarExport(entries, title, eventName, eventData = {}) {
    const valid = getExportableEntries(entries);
    const calendar = downloadCalendarEntries(valid, title);
    const skipped = entries.length - valid.length;
    const grouped = calendar?.collapsedCount || 0;
    setExportNotice(
      calendar
        ? `Exported ${calendar.exportedCount} calendar event${calendar.exportedCount === 1 ? '' : 's'}.${grouped ? ` Grouped ${grouped} extra schedule ${grouped === 1 ? 'entry' : 'entries'} from the same session.` : ''}${skipped ? ` Skipped ${skipped} entries with unavailable or invalid times.` : ''}`
        : 'No entries with confirmed times are available to export.'
    );
    if (calendar) {
      trackEvent(eventName, { ...eventData, count: calendar.exportedCount, skipped, grouped });
      setShowSupportCta(true);
    }
    return Boolean(calendar);
  }

  return (
    <div className="app-shell">
      <div className="backdrop backdrop-top" />
      <div className="backdrop backdrop-bottom" />
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="site-header">
        <AppLink href="/" className="site-brand">
          <span className="site-brand-mark">G28</span>
          <span>
            <strong>Games28</strong>
            <small>LA 2028 schedule and country dashboards</small>
          </span>
        </AppLink>
        <div className="site-header-actions">
          <SiteNavigation routeName={route.name} />
          <ThemeToggle
            theme={themePreference.theme}
            preference={themePreference.preference}
            onToggle={themePreference.toggleTheme}
            onFollowDevice={themePreference.followDeviceTheme}
          />
        </div>
        <ThemeToggle
          theme={themePreference.theme}
          preference={themePreference.preference}
          onToggle={themePreference.toggleTheme}
          onFollowDevice={themePreference.followDeviceTheme}
          compact
        />
      </header>

      <main ref={mainRef} id="main-content" tabIndex={-1} className="page-shell">
        <div className="page-content">
          {exportNotice ? (
            <p className="timezone-note" role="status">
              {exportNotice}
            </p>
          ) : null}
          {isLoadingRuntime ? (
            <section className="panel page-section">
              <EmptyState
                titleTag="h1"
                title="Loading the latest Games28 snapshot"
                description="The app is fetching the generated runtime dataset."
              />
            </section>
          ) : null}

          {!isLoadingRuntime && runtimeLoadError ? (
            <section className="panel page-section" role="alert">
              <EmptyState titleTag="h1" title="Games28 data is temporarily unavailable" description={runtimeLoadError}>
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => setRuntimeReloadKey((current) => current + 1)}
                >
                  Try loading again
                </button>
              </EmptyState>
            </section>
          ) : null}

          <Suspense fallback={<RouteLoading label="this page" />}>
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'home' ? (
              <HomeView
                runtime={runtime}
                scheduleFilters={scheduleFilters}
                onScheduleFiltersChange={setScheduleFilters}
                onCalendarExport={handleCalendarExport}
                scheduleEntries={scheduleEntries}
                scheduleOptions={scheduleOptions}
                homeStats={homeStats}
                quotaLeaderboard={quotaLeaderboard}
                countryFilters={countryFilters}
                onCountryFiltersChange={setCountryFiltersState}
                countries={countries}
                favorites={favoriteCountries}
              />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'countries' ? (
              <CountriesView
                runtime={runtime}
                countryFilters={countryFilters}
                onCountryFiltersChange={setCountryFiltersState}
                countries={countries}
                favorites={favoriteCountries}
                onToggleFavorite={toggleFavoriteCountry}
              />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'schedule' ? (
              <ScheduleView
                runtime={runtime}
                scheduleEntries={scheduleEntries}
                scheduleFilters={scheduleFilters}
                onScheduleFiltersChange={setScheduleFilters}
                scheduleOptions={scheduleOptions}
                onCalendarExport={handleCalendarExport}
              />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'sports' ? <SportsView sports={sports} /> : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'sport' && !currentSport ? (
              <NotFoundView />
            ) : null}
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'sport' && currentSport ? (
              <SportView
                runtime={runtime}
                sport={currentSport}
                entries={currentSportEntries}
                scheduleFilters={scheduleFilters}
                onScheduleFiltersChange={setScheduleFilters}
                scheduleOptions={scheduleOptions}
                onCalendarExport={handleCalendarExport}
              />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'session' && !currentSession ? (
              <NotFoundView />
            ) : null}
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'session' && currentSession ? (
              <SessionView runtime={runtime} entry={currentSession} onCalendarExport={handleCalendarExport} />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'country' && currentDashboard ? (
              <CountryView
                runtime={runtime}
                dashboard={currentDashboard}
                favoriteCountries={favoriteCountries}
                onToggleFavorite={toggleFavoriteCountry}
                onCalendarExport={handleCalendarExport}
              />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'country' && !currentDashboard ? (
              <NotFoundView />
            ) : null}

            {!isLoadingRuntime && !runtimeLoadError && route.name === 'changes' ? (
              <ChangesView runtime={runtime} changes={changes} />
            ) : null}
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'sources' ? (
              <SourcesView runtime={runtime} />
            ) : null}
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'report' ? (
              <Suspense fallback={<RouteLoading label="the report form" />}>
                <ReportUpdateForm countries={runtime.countries} scheduleEntries={runtime.scheduleEntries} />
              </Suspense>
            ) : null}
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'admin' ? (
              <Suspense fallback={<RouteLoading label="the review console" />}>
                <AdminReviewConsole
                  countries={runtime.countries}
                  qualificationSources={runtime.meta.qualificationSources}
                  qualificationCards={runtime.athleteCards}
                />
              </Suspense>
            ) : null}
            {!isLoadingRuntime && !runtimeLoadError && route.name === 'not-found' ? <NotFoundView /> : null}
          </Suspense>
          {!isLoadingRuntime && !runtimeLoadError && route.name !== 'admin' && showSupportCta ? (
            <SupportCta onDismiss={() => setShowSupportCta(false)} />
          ) : null}
          {!isLoadingRuntime && route.name !== 'admin' ? (
            <SiteFooter
              theme={themePreference.theme}
              themePreference={themePreference.preference}
              onToggleTheme={themePreference.toggleTheme}
              onFollowDeviceTheme={themePreference.followDeviceTheme}
            />
          ) : null}
        </div>
      </main>
      <SiteNavigation routeName={route.name} mobile />
    </div>
  );
}
