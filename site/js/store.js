import { firebaseConfig } from './firebase-config.js';
import { createLocalStore } from './store-local.js';
import { createFirebaseStore } from './store-firebase.js';

// 手元の試験用: localhost で ?emu=<port> が付いているときだけ、エミュレータのポートを返す
export function emulatorPort(loc = window.location) {
  const value = new URLSearchParams(loc.search).get('emu');
  const isLocal = loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';
  return isLocal && /^\d{1,5}$/.test(value || '') ? Number(value) : null;
}

export async function createStore() {
  const port = emulatorPort();
  if (port) {
    return createFirebaseStore({
      apiKey: 'demo-key',
      projectId: 'demo-pixel-janken',
      databaseURL: 'https://demo-pixel-janken-default-rtdb.firebaseio.com',
    }, { emulatorPort: port });
  }
  return firebaseConfig ? createFirebaseStore(firebaseConfig) : createLocalStore();
}
