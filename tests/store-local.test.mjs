import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStore } from '../site/js/store-local.js';

// localStorage と BroadcastChannel の代用
function fakes() {
  const data = new Map();
  const storage = {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
  const channels = [];
  class Channel {
    constructor(name) { this.name = name; this.onmessage = null; channels.push(this); }
    postMessage(message) {
      for (const other of channels) {
        if (other !== this && other.name === this.name) other.onmessage?.({ data: message });
      }
    }
  }
  return { storage, ChannelCtor: Channel };
}

const path = 'rooms/AB12CD34/cells/3_4';

test('set と get。無い値は null', async () => {
  const store = createLocalStore(fakes());
  assert.equal(store.kind, 'local');
  assert.equal(await store.get(path), null);
  await store.set(path, { u: 'a', t: 1 });
  assert.deepEqual(await store.get(path), { u: 'a', t: 1 });
  await store.set(path, null);
  assert.equal(await store.get('rooms'), null);
});

test('update は子の浅いマージ', async () => {
  const store = createLocalStore(fakes());
  await store.set('rooms/A/meta', { mode: 'battle', state: 'lobby' });
  await store.update('rooms/A/meta', { state: 'playing', endsAt: 5 });
  assert.deepEqual(await store.get('rooms/A/meta'), { mode: 'battle', state: 'playing', endsAt: 5 });
});

test('push は時刻順に並ぶ新しいキーを返す', async () => {
  const store = createLocalStore(fakes());
  const keys = [];
  for (let i = 0; i < 40; i++) keys.push(await store.push('rooms/A/events', { i }));
  assert.equal(new Set(keys).size, 40);
  assert.deepEqual([...keys].sort(), keys);
  assert.deepEqual(await store.get(`rooms/A/events/${keys[3]}`), { i: 3 });
});

test('transact は中止と確定', async () => {
  const store = createLocalStore(fakes());
  const aborted = await store.transact(path, (current) => {
    assert.equal(current, null);
    return undefined;
  });
  assert.deepEqual(aborted, { committed: false, value: null });
  const done = await store.transact(path, () => ({ u: 'a' }));
  assert.deepEqual(done, { committed: true, value: { u: 'a' } });
  const kept = await store.transact(path, () => undefined);
  assert.deepEqual(kept, { committed: false, value: { u: 'a' } });
});

test('subscribe は登録直後と変更時に呼ぶ。解除できる', async () => {
  const store = createLocalStore(fakes());
  const seen = [];
  const stop = store.subscribe('rooms/A/meta/state', (v) => seen.push(v));
  assert.deepEqual(seen, [null]);
  await store.set('rooms/A/meta/state', 'lobby');
  await store.set('rooms/A/players/x', { name: 'x' });
  await store.set('rooms/A/meta/state', 'playing');
  assert.deepEqual(seen, [null, 'lobby', 'playing']);
  stop();
  await store.set('rooms/A/meta/state', 'ended');
  assert.equal(seen.length, 3);
});

test('subscribe の limitToLast はオブジェクトのまま末尾だけ渡す', async () => {
  const store = createLocalStore(fakes());
  let latest;
  store.subscribe('rooms/A/events', (v) => { latest = v; }, { limitToLast: 2 });
  const keys = [];
  for (let i = 0; i < 4; i++) keys.push(await store.push('rooms/A/events', { i }));
  assert.deepEqual(latest, { [keys[2]]: { i: 2 }, [keys[3]]: { i: 3 } });
});

test('2 つのストアの間で変更が伝わる', async () => {
  const shared = fakes();
  const one = createLocalStore(shared);
  const two = createLocalStore(shared);
  const seen = [];
  two.subscribe(path, (v) => seen.push(v));
  await one.set(path, { u: 'a' });
  await one.transact(path, (current) => ({ ...current, u: 'b' }));
  assert.deepEqual(seen, [null, { u: 'a' }, { u: 'b' }]);
  assert.deepEqual(await two.get(path), { u: 'b' });
});
