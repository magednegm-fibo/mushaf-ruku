'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

test('PWA manifest identity and launch paths work on root and subpath hosting', () => {
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(Object.prototype.hasOwnProperty.call(manifest, 'orientation'), false,
    'manifest must not force a screen orientation');

  const deployments = [
    ['root hosting', 'https://example.workers.dev/manifest.json', 'https://example.workers.dev/'],
    ['GitHub Pages project path', 'https://magednegm-fibo.github.io/mushaf-ruku/manifest.json', 'https://magednegm-fibo.github.io/mushaf-ruku/']
  ];

  deployments.forEach(([label, manifestHref, expectedBase]) => {
    const appId = new URL(manifest.id, manifestHref);
    const startUrl = new URL(manifest.start_url, manifestHref);
    const scopeUrl = new URL(manifest.scope, manifestHref);

    assert.equal(appId.href, expectedBase, label + ': id');
    assert.equal(startUrl.href, expectedBase + 'index.html', label + ': start_url');
    assert.equal(scopeUrl.href, expectedBase, label + ': scope');
    assert.ok(startUrl.pathname.startsWith(scopeUrl.pathname), label + ': start_url stays in scope');
  });
});
