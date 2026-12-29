// Firebase Realtime Database 版。SDK は使うときだけ読み込む
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';

export async function createFirebaseStore(config, { emulatorPort } = {}) {
  const [{ initializeApp }, db] = await Promise.all([
    import(`${SDK}firebase-app.js`),
    import(`${SDK}firebase-database.js`),
  ]);
  const database = db.getDatabase(initializeApp(config));
  if (emulatorPort) db.connectDatabaseEmulator(database, '127.0.0.1', emulatorPort);

  const at = (path) => db.ref(database, path);
  let offset = 0;
  db.onValue(at('.info/serverTimeOffset'), (snap) => { offset = snap.val() || 0; });

  return {
    kind: 'firebase',
    async get(path) { return (await db.get(at(path))).val(); },
    async set(path, value) { await db.set(at(path), value); },
    async update(path, obj) { await db.update(at(path), obj); },
    async push(path, value) {
      const child = db.push(at(path));
      await db.set(child, value);
      return child.key;
    },
    async transact(path, fn) {
      // fn が undefined を返すと中止。確定前の値は画面に出さない
      const { committed, snapshot } = await db.runTransaction(at(path), (current) => fn(current), { applyLocally: false });
      return { committed, value: snapshot.val() };
    },
    subscribe(path, cb, { limitToLast } = {}) {
      const target = limitToLast ? db.query(at(path), db.limitToLast(limitToLast)) : at(path);
      return db.onValue(target, (snap) => cb(snap.val()), (error) => console.error(error));
    },
    now() { return Date.now() + offset; },
  };
}
