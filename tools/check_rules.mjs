// database.rules.json の許可と拒否を、手元のエミュレータで確かめる（本物の Firebase にはつながない）
// 先に別の端末で: npx -y firebase-tools@13.35.1 emulators:start --only database --project demo-pixel-janken
// 実行: node tools/check_rules.mjs
const BASE = 'http://127.0.0.1:9000';
const NS = 'ns=demo-pixel-janken-default-rtdb';
let failed = 0;

async function call(method, path, body, admin = false) {
  const res = await fetch(`${BASE}/${path}.json?${NS}`, {
    method,
    headers: admin ? { Authorization: 'Bearer owner' } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.status;
}
async function check(label, allowed, method, path, body) {
  const status = await call(method, path, body);
  const ok = allowed ? status === 200 : status === 401 || status === 403;
  if (!ok) failed++;
  console.log(`${ok ? 'OK' : 'NG'} ${allowed ? '許可' : '拒否'} ${status} ${label}`);
}

const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = () => Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
const meta = (mode, over = {}) => ({ mode, size: 'S', w: 8, h: 8, hostUid: 'host', createdAt: 1, state: mode === 'battle' ? 'lobby' : 'playing', ...over });
const PASS = 'test-pass';

await call('PUT', 'config/pass', PASS, true);
await check('config を読む', false, 'GET', 'config');
await check('config を書く', false, 'PUT', 'config/pass', 'x');
await check('違う合言葉の鍵', false, 'PUT', `keys/${newId()}`, 'bad');
await check('鍵のない部屋の meta', false, 'PUT', `rooms/${newId()}/meta`, meta('coop'));

const b = newId();
const room = `rooms/${b}`;
await check('正しい合言葉の鍵', true, 'PUT', `keys/${b}`, PASS);
await check('鍵の上書き', false, 'PUT', `keys/${b}`, PASS);
await check('鍵の削除', false, 'DELETE', `keys/${b}`);
await check('知らない mode の meta', false, 'PUT', `${room}/meta`, meta('other'));
await check('battle の meta を作る', true, 'PUT', `${room}/meta`, meta('battle', { durationSec: 180 }));
await check('meta の作り直し', false, 'PUT', `${room}/meta`, meta('coop'));
await check('meta の削除', false, 'DELETE', `${room}/meta`);
await check('部屋の削除', false, 'DELETE', room);
for (const key of ['mode', 'hostUid', 'w', 'durationSec']) await check(`meta/${key} の書きかえ`, false, 'PUT', `${room}/meta/${key}`, key === 'w' ? 4 : key === 'durationSec' ? 1 : 'coop');
await check('meta/state の削除', false, 'DELETE', `${room}/meta/state`);
await check('lobby から ended', false, 'PUT', `${room}/meta/state`, 'ended');
await check('lobby のあいだの塗り', false, 'PUT', `${room}/cells/0_0`, { c: 0, h: 'r', u: 'a', t: 1 });
await check('endsAt が文字列のスタート', false, 'PATCH', `${room}/meta`, { state: 'playing', startedAt: 1, endsAt: 'x' });
await check('スタート（state・startedAt・endsAt）', true, 'PATCH', `${room}/meta`, { state: 'playing', startedAt: 1, endsAt: 2 });
await check('endsAt の書きかえ', false, 'PUT', `${room}/meta/endsAt`, 9);
await check('startedAt の削除', false, 'DELETE', `${room}/meta/startedAt`);
await check('playing から lobby', false, 'PUT', `${room}/meta/state`, 'lobby');
await check('空のマスを塗る', true, 'PUT', `${room}/cells/0_0`, { c: 0, h: 'r', u: 'a', t: 1 });
await check('手のない塗り', false, 'PUT', `${room}/cells/0_1`, { c: 0, u: 'a', t: 1 });
await check('負ける手の上書き', false, 'PUT', `${room}/cells/0_0`, { c: 1, h: 's', u: 'b', t: 2 });
await check('あいこの上書き', false, 'PUT', `${room}/cells/0_0`, { c: 1, h: 'r', u: 'b', t: 2 });
await check('マスの削除', false, 'DELETE', `${room}/cells/0_0`);
await check('マス全部の削除', false, 'DELETE', `${room}/cells`);
await check('勝つ手の上書き', true, 'PUT', `${room}/cells/0_0`, { c: 1, h: 'p', u: 'b', t: 2 });
await check('中断せずに leftMs を書く', false, 'PUT', `${room}/meta/leftMs`, 5);
await check('中断', true, 'PATCH', `${room}/meta`, { state: 'paused', leftMs: 1000 });
await check('中断中の塗り', false, 'PUT', `${room}/cells/3_3`, { c: 0, h: 'r', u: 'a', t: 1 });
await check('中断中に endsAt だけ書きかえ', false, 'PUT', `${room}/meta/endsAt`, 9);
await check('中断中に endsAt を消して再開', false, 'PATCH', `${room}/meta`, { state: 'playing', endsAt: null });
await check('再開', true, 'PATCH', `${room}/meta`, { state: 'playing', endsAt: 99 });
await check('再開後の endsAt の書きかえ', false, 'PUT', `${room}/meta/endsAt`, 9);
await check('ギブアップ', true, 'PATCH', `${room}/players/a`, { name: 'a', out: true });
await check('終了', true, 'PUT', `${room}/meta/state`, 'ended');
await check('終了後の塗り', false, 'PUT', `${room}/cells/2_2`, { c: 0, h: 'r', u: 'a', t: 1 });
await check('終了からの再開', false, 'PUT', `${room}/meta/state`, 'playing');

for (const mode of ['coop', 'guess']) {
  const id = newId();
  const cell = mode === 'coop' ? { c: 1, u: 'a', t: 1 } : { u: 'a', t: 1 };
  await check(`${mode} の鍵`, true, 'PUT', `keys/${id}`, PASS);
  await check(`${mode} の meta を作る`, true, 'PUT', `rooms/${id}/meta`, meta(mode));
  await check(`${mode} の塗り`, true, 'PUT', `rooms/${id}/cells/0_0`, cell);
  await check(`${mode} の別の人の上書き`, true, 'PUT', `rooms/${id}/cells/0_0`, { ...cell, u: 'b' });
  await check(`${mode} のマスの削除`, false, 'DELETE', `rooms/${id}/cells/0_0`);
  await check(`${mode} の中断`, true, 'PATCH', `rooms/${id}/meta`, { state: 'paused' });
  await check(`${mode} の中断中の塗り`, false, 'PUT', `rooms/${id}/cells/2_2`, cell);
  await check(`${mode} の再開`, true, 'PATCH', `rooms/${id}/meta`, { state: 'playing' });
  await check(`${mode} の完成・答え`, true, 'PATCH', `rooms/${id}/meta`, { state: 'ended' });
  await check(`${mode} の終了後の塗り`, false, 'PUT', `rooms/${id}/cells/1_1`, cell);
}
console.log(failed ? `食い違い ${failed} 件` : 'すべて期待どおり');
process.exit(failed ? 1 : 0);
