// Regression coverage for the Service Worker app-shell URL and offline navigation.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const swSource = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

function createWorker(options = {}) {
  const scope = options.scope || 'http://127.0.0.1:4173/';
  const origin = new URL(scope).origin;
  const entries = new Map(Object.entries(options.entries || {}));
  const listeners = Object.create(null);
  let fetchCalls = 0;

  function keyOf(key) {
    return typeof key === 'string' ? new URL(key, origin + '/').href : key.url;
  }

  const cache = {
    async match(key) { return entries.get(keyOf(key)) || undefined; },
    async put(key, response) { entries.set(keyOf(key), response); },
    async keys() { return [...entries.keys()].map(url => new Request(url)); },
  };
  const cachesApi = {
    async open() { return cache; },
    async match(key) { return cache.match(key); },
    async keys() { return ['juzamma-v1.0.972']; },
  };

  const self = {
    APP_VERSION: '1.0.972',
    location: new URL('sw.js', scope),
    registration: { scope },
    navigator: { onLine: options.online === true },
    addEventListener(type, callback) { listeners[type] = callback; },
  };

  const context = {
    self,
    caches: cachesApi,
    URL,
    Request,
    Response,
    Promise,
    setTimeout,
    clearTimeout,
    fetch: async () => {
      fetchCalls++;
      if (options.fetch) return options.fetch();
      throw new Error('Unexpected network fetch in test');
    },
    importScripts() {},
    console,
  };
  vm.runInNewContext(swSource + '\n;globalThis.__assetUrl = assetUrl;', context, {
    filename: 'sw.js',
    timeout: 2_000,
  });

  return {
    context,
    listeners,
    get fetchCalls() { return fetchCalls; },
    async dispatchNavigation(url = scope) {
      let responsePromise;
      const request = {
        method: 'GET',
        url,
        mode: 'navigate',
        destination: 'document',
        headers: { get: () => 'text/html' },
      };
      await listeners.fetch({
        request,
        respondWith(promise) { responsePromise = promise; },
        waitUntil() {},
      });
      assert.ok(responsePromise, 'fetch handler must call respondWith');
      return responsePromise;
    },
  };
}

test('assetUrl resolves ./ to the app scope directory, not sw.js', () => {
  const worker = createWorker();
  assert.equal(worker.context.__assetUrl('./'), 'http://127.0.0.1:4173/');
  assert.equal(worker.context.__assetUrl('./index.html'), 'http://127.0.0.1:4173/index.html');
});

test('offline app-shell navigation returns the cached shell without a network request', async () => {
  const shell = new Response('<!doctype html><title>cached app shell</title>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  const worker = createWorker({
    entries: { 'http://127.0.0.1:4173/': shell },
  });

  const response = await worker.dispatchNavigation();
  assert.equal(response.status, 200);
  assert.match(await response.text(), /cached app shell/);
  assert.equal(worker.fetchCalls, 0, 'offline navigation must not start network-first fetch');
});

test('offline app-shell navigation resolves correctly under a GitHub Pages subpath', async () => {
  const scope = 'https://example.test/mushaf-ruku/';
  const shell = new Response('<!doctype html><title>subpath shell</title>', { status: 200 });
  const worker = createWorker({ scope, entries: { [scope]: shell } });

  assert.equal(worker.context.__assetUrl('./'), scope);
  const response = await worker.dispatchNavigation();
  assert.equal(response.status, 200);
  assert.match(await response.text(), /subpath shell/);
  assert.equal(worker.fetchCalls, 0);
});

test('online navigation falls back to the cached shell when the network request fails', async () => {
  const shell = new Response('<!doctype html><title>network fallback shell</title>', { status: 200 });
  const worker = createWorker({
    online: true,
    entries: { 'http://127.0.0.1:4173/': shell },
    fetch: async () => { throw new Error('simulated network failure'); },
  });

  const response = await worker.dispatchNavigation();
  assert.equal(response.status, 200);
  assert.match(await response.text(), /network fallback shell/);
  assert.equal(worker.fetchCalls, 1);
});

test('offline app-shell navigation returns an explicit 503 response when no shell is cached', async () => {
  const worker = createWorker();
  const response = await worker.dispatchNavigation();
  assert.equal(response.status, 503);
  assert.match(await response.text(), /لا يمكن فتح المصحف دون اتصال/);
  assert.equal(worker.fetchCalls, 0);
});
