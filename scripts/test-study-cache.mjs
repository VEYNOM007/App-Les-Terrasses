import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const worker = await readFile(new URL('../apps/web/public/sw.js', import.meta.url), 'utf8');
const origin = 'http://127.0.0.1:3112';
const legacyCaches = ['immo-les-terrasses-api-v6', 'immo-les-terrasses-html-v6',
  'immo-les-terrasses-asset-v6', 'immo-les-terrasses-precache-v6'];

function simulateWorker(fetch) {
  const events = new Map();
  const deleted = [];
  const fallbackReads = [];
  const offline = new Response('Hors ligne');
  const self = {
    addEventListener: (name, handler) => events.set(name, handler),
    location: { origin },
    clients: { claim() {} },
  };
  const caches = {
    keys: async () => legacyCaches,
    delete: async (name) => deleted.push(name),
    match: async (path) => {
      fallbackReads.push(path);
      return path === '/offline' ? offline : new Response('ancienne réponse commerciale');
    },
    open: async () => ({ keys: async () => [] }),
  };
  runInNewContext(worker, { Response, URL, caches, fetch, self });
  return { events, deleted, fallbackReads };
}

test('la nouvelle activation supprime les caches pouvant contenir l’ancien mode', async () => {
  const { events, deleted } = simulateWorker();
  let activation;
  events.get('activate')({ waitUntil: (promise) => { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, legacyCaches);
});

test('la réponse réseau en étude remplace une lecture commerciale antérieure', async () => {
  const paths = [
    'http://127.0.0.1:3111/v1/catalog/projects',
    'http://127.0.0.1:3111/v1/construction/blocks/demo/updates',
    origin + '/api/catalog/typologies',
    origin + '/catalog/typologies',
    origin + '/catalogue?unit=demo',
    origin + '/suivi',
    origin + '/',
  ];
  for (const url of paths) {
    const { events, fallbackReads } = simulateWorker(async (request, init) => {
      assert.equal(request.url, url);
      assert.equal(init.cache, 'no-store');
      return new Response('lecture interdite', { status: 403 });
    });
    let result;
    events.get('fetch')({
      request: { url, method: 'GET', mode: 'cors' },
      respondWith: (response) => { result = response; }, waitUntil() {},
    });
    assert.equal((await result).status, 403);
    assert.deepEqual(fallbackReads, []);
  }
});

test('hors ligne, une navigation ne restitue pas la page commerciale et l’API échoue', async () => {
  const { events, fallbackReads } = simulateWorker(async () => { throw new Error('Réseau coupé'); });
  const request = async (path, mode) => {
    let result;
    events.get('fetch')({
      request: { url: origin + path, method: 'GET', mode },
      respondWith: (response) => { result = response; }, waitUntil() {},
    });
    return result;
  };
  assert.equal((await request('/v1/catalog/typologies', 'cors')).type, 'error');
  assert.equal(await (await request('/catalogue', 'navigate')).text(), 'Hors ligne');
  assert.deepEqual(fallbackReads, ['/offline']);
});
