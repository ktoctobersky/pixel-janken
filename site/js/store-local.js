// お試しモード: 木全体を localStorage の 1 キーに持ち、BroadcastChannel で他のタブへ知らせる
const KEY = 'pj-db';

const parts = (path) => path.split('/').filter(Boolean);

function lookup(tree, path) {
  let node = tree;
  for (const key of parts(path)) {
    if (node === null || typeof node !== 'object') return null;
    node = node[key];
  }
  return node ?? null;
}

// Firebase と同じく、null と空のオブジェクトは残さない
function assign(node, keys, value) {
  const [key, ...rest] = keys;
  const base = node !== null && typeof node === 'object' ? node : {};
  const child = rest.length ? assign(base[key], rest, value) : value;
  if (child === null || child === undefined) delete base[key];
  else base[key] = child;
  return Object.keys(base).length ? base : null;
}

function lastN(value, n) {
  if (!n || value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().slice(-n).map((k) => [k, value[k]]));
}

export function createLocalStore({ storage = window.localStorage, ChannelCtor = window.BroadcastChannel } = {}) {
  const listeners = new Set();
  const channel = new ChannelCtor(KEY);
  let seq = 0;

  const load = () => {
    try { return JSON.parse(storage.getItem(KEY)) || {}; } catch { return {}; }
  };

  function save(tree, path) {
    for (;;) {
      try {
        storage.setItem(KEY, JSON.stringify(tree));
        return;
      } catch (error) {
        // 容量が足りないときは、古い部屋から消してもう一度書く
        const writing = parts(path)[1];
        const [oldest] = Object.keys(tree.rooms || {})
          .filter((id) => id !== writing)
          .sort((a, b) => (tree.rooms[a].meta?.createdAt || 0) - (tree.rooms[b].meta?.createdAt || 0));
        if (!oldest) throw error;
        delete tree.rooms[oldest];
      }
    }
  }

  function emit(listener, force = false) {
    if (!listeners.has(listener)) return;
    const value = lastN(lookup(load(), listener.path), listener.limit);
    const text = JSON.stringify(value);
    if (!force && text === listener.last) return;
    listener.last = text;
    try { listener.cb(value); } catch (error) { console.error(error); }
  }

  const emitAll = () => { for (const listener of [...listeners]) emit(listener); };

  function write(path, value) {
    const tree = assign(load(), parts(path), value === undefined ? null : value) || {};
    save(tree, path);
    channel.postMessage({ path });
    emitAll();
  }

  channel.onmessage = () => {
    emitAll();
    // 別のタブの localStorage への反映が少し遅れることがあるので、もう一度確かめる
    setTimeout(emitAll, 80);
  };

  return {
    kind: 'local',
    async get(path) { return lookup(load(), path); },
    async set(path, value) { write(path, value); },
    async update(path, obj) {
      // 全部のキーを反映してから 1 回だけ保存・通知する（途中の状態を他のタブに見せない）
      let tree = load();
      for (const [key, value] of Object.entries(obj)) {
        tree = assign(tree, parts(`${path}/${key}`), value === undefined ? null : value) || {};
      }
      save(tree, path);
      channel.postMessage({ path });
      emitAll();
    },
    async push(path, value) {
      // 時刻順に並ぶキー
      const key = Date.now().toString(36).padStart(9, '0')
        + (seq++).toString(36).padStart(4, '0')
        + Math.random().toString(36).slice(2, 6).padEnd(4, '0');
      write(`${path}/${key}`, value);
      return key;
    },
    async transact(path, fn) {
      const current = lookup(load(), path);
      const next = fn(current);
      if (next === undefined) return { committed: false, value: lookup(load(), path) };
      write(path, next);
      return { committed: true, value: lookup(load(), path) };
    },
    subscribe(path, cb, { limitToLast } = {}) {
      const listener = { path, cb, limit: limitToLast, last: undefined };
      listeners.add(listener);
      emit(listener, true);
      return () => listeners.delete(listener);
    },
    now() { return Date.now(); },
  };
}
