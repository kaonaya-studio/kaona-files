// node --test tests/services.test.mjs: service addresses come from the configuration, never from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadServices, cleanUrl, cleanHosts } = require('../electron/services.cjs');
const none = '/nonexistent/services.json';

test('without any value everything is empty: the features stay off', () => {
  assert.deepEqual(loadServices({ env: {}, file: none }), {
    api: '', site: '', approvePage: '', downloadsUrl: '', bugRelay: '', updateHosts: [], shareUrl: '',
  });
});

test('values from the environment, derived addresses built from the site', () => {
  const s = loadServices({
    env: {
      KAONA_API: 'https://api.example.com/',
      KAONA_SITE: 'https://www.example.com',
      KAONA_BUG_RELAY: 'https://relay.example.com/api/bug-report',
      KAONA_UPDATE_HOSTS: 'example.com, Downloads.Example.org',
    },
    file: none,
  });
  assert.equal(s.api, 'https://api.example.com');
  assert.equal(s.approvePage, 'www.example.com/id/approve');
  assert.equal(s.downloadsUrl, 'https://www.example.com/downloads#kaona-files');
  assert.equal(s.bugRelay, 'https://relay.example.com/api/bug-report');
  assert.deepEqual(s.updateHosts, ['example.com', 'downloads.example.org']);
});

test('an unusable address is dropped, never widened', () => {
  for (const bad of ['http://api.example.com', 'ftp://api.example.com', 'https://u:p@api.example.com', 'not a url', '']) {
    assert.equal(cleanUrl(bad), '', bad);
  }
  assert.equal(cleanUrl('http://localhost:8080/'), 'http://localhost:8080');
  assert.deepEqual(cleanHosts('*.example.com,com,exa mple.com,,evil.com/x'), []);
  assert.deepEqual(cleanHosts('Example.com'), ['example.com']);
});

test('services: the share service origin', () => {
  assert.equal(loadServices({ env: { KAONA_SHARE_URL: 'https://share.example.com/' }, file: 'none.json' }).shareUrl, 'https://share.example.com');
  assert.equal(loadServices({ env: { KAONA_SHARE_URL: 'http://share.example.com' }, file: 'none.json' }).shareUrl, '');
});
