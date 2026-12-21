import test from 'node:test';
import assert from 'node:assert/strict';
import { NAVIGATION_EVENT, navigate, parseRoute } from '../../src/lib/router.js';

test('navigate saves scroll position and emits an explicit push navigation', (t) => {
  const originalWindow = globalThis.window;
  const originalPopStateEvent = globalThis.PopStateEvent;
  const originalCustomEvent = globalThis.CustomEvent;
  t.after(() => {
    globalThis.window = originalWindow;
    globalThis.PopStateEvent = originalPopStateEvent;
    globalThis.CustomEvent = originalCustomEvent;
  });

  const events = [];
  const calls = [];
  const history = {
    state: { existing: true },
    replaceState(state, _unused, url) {
      this.state = state;
      calls.push({ method: 'replaceState', state, url });
    },
    pushState(state, _unused, url) {
      this.state = state;
      calls.push({ method: 'pushState', state, url });
    }
  };
  globalThis.window = {
    history,
    scrollY: 420,
    location: { href: 'https://games28.test/schedule/' },
    dispatchEvent(event) {
      events.push(event);
    }
  };
  globalThis.PopStateEvent = class PopStateEvent {
    constructor(type, init) {
      this.type = type;
      this.state = init?.state;
    }
  };
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  };

  navigate('/countries/NED/');

  assert.equal(calls[0].method, 'replaceState');
  assert.equal(calls[0].state.games28ScrollY, 420);
  assert.equal(calls[1].method, 'pushState');
  assert.equal(calls[1].state.games28ScrollY, 0);
  assert.equal(calls[1].state.games28NavigationType, 'PUSH');
  assert.deepEqual(
    events.map((event) => event.type),
    ['popstate', NAVIGATION_EVENT]
  );
  assert.equal(events[1].detail.type, 'PUSH');
});

test('parseRoute accepts trailing slashes on wired routes', () => {
  assert.deepEqual(parseRoute('/countries/AFG/'), {
    name: 'country',
    noc: 'AFG'
  });

  assert.deepEqual(parseRoute('/schedule/'), {
    name: 'schedule'
  });

  assert.deepEqual(parseRoute('/sports/'), {
    name: 'sports'
  });

  assert.deepEqual(parseRoute('/admin/'), {
    name: 'admin'
  });

  assert.deepEqual(parseRoute('/sources/'), {
    name: 'sources'
  });
  assert.deepEqual(parseRoute('/report/'), {
    name: 'report'
  });

  assert.deepEqual(parseRoute('/sessions/swim-01/'), {
    name: 'session',
    sessionId: 'swim-01'
  });
});
