export const NAVIGATION_EVENT = 'games28:navigation';

export function parseRoute(pathname) {
  const normalizedPath = normalizePathname(pathname);

  if (!normalizedPath || normalizedPath === '/') {
    return { name: 'home' };
  }

  if (normalizedPath === '/schedule') {
    return { name: 'schedule' };
  }

  if (normalizedPath === '/sports') {
    return { name: 'sports' };
  }

  if (normalizedPath === '/countries') {
    return { name: 'countries' };
  }

  if (normalizedPath === '/changes') {
    return { name: 'changes' };
  }

  if (normalizedPath === '/sources') {
    return { name: 'sources' };
  }

  if (normalizedPath === '/report') {
    return { name: 'report' };
  }

  if (normalizedPath === '/admin') {
    return { name: 'admin' };
  }

  const sportMatch = normalizedPath.match(/^\/sports\/([A-Za-z0-9-]+)\/?$/);
  if (sportMatch) {
    return {
      name: 'sport',
      sportSlug: sportMatch[1].toLowerCase()
    };
  }

  const sessionMatch = normalizedPath.match(/^\/sessions\/([A-Za-z0-9-]+)\/?$/);
  if (sessionMatch) {
    return {
      name: 'session',
      sessionId: decodeURIComponent(sessionMatch[1])
    };
  }

  const countryMatch = normalizedPath.match(/^\/countries\/([A-Za-z0-9-]+)\/?$/);
  if (countryMatch) {
    return {
      name: 'country',
      noc: countryMatch[1].toUpperCase()
    };
  }

  return { name: 'not-found' };
}

function normalizePathname(pathname) {
  if (!pathname) {
    return '/';
  }

  if (pathname === '/') {
    return pathname;
  }

  return pathname.replace(/\/+$/, '') || '/';
}

export function usesContainedScroll() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 899px)').matches;
}

export function getCurrentScrollPosition() {
  if (usesContainedScroll() && typeof document !== 'undefined') {
    return document.querySelector('.page-shell')?.scrollTop || 0;
  }
  return window.scrollY;
}

export function scrollToPosition(top) {
  const shell = usesContainedScroll() && typeof document !== 'undefined' ? document.querySelector('.page-shell') : null;
  if (shell) {
    shell.scrollTo({ top, left: 0, behavior: 'auto' });
    return;
  }
  window.scrollTo({ top, left: 0, behavior: 'auto' });
}

export function navigate(path, options = {}) {
  const method = options.replace ? 'replaceState' : 'pushState';
  const navigationType = options.replace ? 'REPLACE' : 'PUSH';
  const state = { ...(window.history.state || {}) };

  if (method === 'pushState') {
    window.history.replaceState({ ...state, games28ScrollY: getCurrentScrollPosition() }, '', window.location.href);
  }

  window.history[method]({ ...state, games28NavigationType: navigationType, games28ScrollY: 0 }, '', path);
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  window.dispatchEvent(new CustomEvent(NAVIGATION_EVENT, { detail: { type: navigationType } }));
}
