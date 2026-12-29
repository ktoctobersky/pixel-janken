import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  duel, judgePaint, judgeReveal, tally, guessScore, isFinished, battleWinners, formatTime, durationLabel,
} from '../site/js/judge.js';
import { SIZES, GUESS_PLACES, guessImageUrl } from '../site/js/config.js';

const attempt = (over = {}) => ({ x: 1, y: 2, c: 1, h: 'r', u: 'me', t: 100, ...over });
const written = { c: 1, h: 'r', u: 'me', t: 100 };

test('duel の 9 通り', () => {
  const table = [
    ['r', 'r', 'draw'], ['r', 's', 'win'], ['r', 'p', 'lose'],
    ['s', 'r', 'lose'], ['s', 's', 'draw'], ['s', 'p', 'win'],
    ['p', 'r', 'win'], ['p', 's', 'lose'], ['p', 'p', 'draw'],
  ];
  for (const [a, d, expected] of table) assert.equal(duel(a, d), expected, `${a} 対 ${d}`);
});

test('judgePaint: 空のマスは painted', () => {
  assert.deepEqual(judgePaint(null, attempt(), 'battle'), { result: 'painted', next: written });
});

test('judgePaint: 自分のマスは repainted', () => {
  assert.deepEqual(judgePaint({ c: 1, h: 'p', u: 'me', t: 1 }, attempt(), 'battle'), { result: 'repainted', next: written });
});

test('judgePaint: 別人で同じ色は same（書かない）', () => {
  const r = judgePaint({ c: 1, h: 's', u: 'you', t: 1 }, attempt(), 'battle');
  assert.equal(r.result, 'same');
  assert.equal(r.next, undefined);
});

test('judgePaint: 勝てば won', () => {
  assert.deepEqual(judgePaint({ c: 2, h: 's', u: 'you', t: 1 }, attempt(), 'battle'),
    { result: 'won', next: written, theirHand: 's', opponentUid: 'you' });
});

test('judgePaint: 負ければ lost（書かない）', () => {
  assert.deepEqual(judgePaint({ c: 2, h: 'p', u: 'you', t: 1 }, attempt(), 'battle'),
    { result: 'lost', theirHand: 'p', opponentUid: 'you' });
});

test('judgePaint: 同じ手は draw（書かない）', () => {
  assert.deepEqual(judgePaint({ c: 2, h: 'r', u: 'you', t: 1 }, attempt(), 'battle'),
    { result: 'draw', theirHand: 'r', opponentUid: 'you' });
});

test('judgePaint: battle の手の 9 通り', () => {
  const table = [
    ['r', 'r', 'draw'], ['r', 's', 'won'], ['r', 'p', 'lost'],
    ['s', 'r', 'lost'], ['s', 's', 'draw'], ['s', 'p', 'won'],
    ['p', 'r', 'won'], ['p', 's', 'lost'], ['p', 'p', 'draw'],
  ];
  for (const [mine, theirs, expected] of table) {
    const r = judgePaint({ c: 2, h: theirs, u: 'you', t: 1 }, attempt({ h: mine }), 'battle');
    assert.equal(r.result, expected, `${mine} 対 ${theirs}`);
    assert.equal(Boolean(r.next), expected === 'won');
  }
});

test('judgePaint: coop は手を見ず、誰のマスも上書きする', () => {
  const paint = { x: 1, y: 2, c: 5, u: 'me', t: 100 };
  const expected = { result: 'painted', next: { c: 5, u: 'me', t: 100 } };
  for (const current of [null, { c: 2, u: 'you', t: 1 }, { c: 5, u: 'you', t: 1 }, { c: 0, u: 'me', t: 1 }]) {
    assert.deepEqual(judgePaint(current, paint, 'coop'), expected);
  }
});

test('judgeReveal: 覆われていれば取れ、取れていれば already', () => {
  const tap = { x: 3, y: 4, u: 'me', t: 100 };
  assert.deepEqual(judgeReveal(null, tap), { result: 'revealed', next: { u: 'me', t: 100 } });
  assert.deepEqual(judgeReveal({ u: 'you', t: 1 }, tap), { result: 'already' });
});

test('大きさは 8・16・32', () => {
  assert.deepEqual(SIZES, { S: 8, M: 16, L: 32 });
});

test('guessImageUrl の bbox は 西,南,東,北 の順', () => {
  const bbox = new URL(guessImageUrl({ lat: 0, lon: 100, span: 2 })).searchParams.get('bbox');
  assert.equal(bbox, '99.0000,-1.0000,101.0000,1.0000');
  assert.equal(GUESS_PLACES.length, 25);
});

test('tally は色の番号ごとに数える', () => {
  assert.deepEqual(tally({ '0_0': { c: 0 }, '0_1': { c: 3 }, '1_1': { c: 3 } }), { 0: 1, 3: 2 });
  assert.deepEqual(tally(null), {});
});

test('guessScore の下限は 10', () => {
  assert.equal(guessScore(0, 256), 100);
  assert.equal(guessScore(128, 256), 50);
  assert.equal(guessScore(250, 256), 10);
  assert.equal(guessScore(256, 256), 10);
});

const player = (color, out) => ({ name: 'x', color, ...(out ? { out: true } : {}) });

test('isFinished: battle は時間切れで終わり、全マスが埋まっても続く', () => {
  const state = { players: { a: player(0), b: player(1) }, cells: { '0_0': { c: 0 } }, total: 1 };
  assert.equal(isFinished('battle', { ...state, timeLeft: 1 }), false);
  assert.equal(isFinished('battle', { ...state, timeLeft: 0 }), true);
});

test('isFinished: ギブアップで残り 1 チームになったら終わる', () => {
  const over = (...list) => isFinished('battle', { players: { ...list }, cells: {}, total: 64, timeLeft: 1 });
  assert.equal(over(player(0, true), player(1)), true);
  assert.equal(over(player(0, true), player(1), player(2)), false);
  assert.equal(over(player(0, true), player(0), player(1)), false);
  assert.equal(over(player(0, true), player(0)), false);
  assert.equal(over(player(0, true)), true);
  assert.equal(over(player(0)), false);
  assert.equal(isFinished('battle', { players: {}, cells: {}, total: 64, timeLeft: 1 }), false);
});

test('isFinished: coop は全マス、guess は正解で終わる', () => {
  assert.equal(isFinished('coop', { cells: { '0_0': {} }, total: 2 }), false);
  assert.equal(isFinished('coop', { cells: { '0_0': {}, '0_1': {} }, total: 2 }), true);
  assert.equal(isFinished('guess', { guesses: { a: { correct: false } } }), false);
  assert.equal(isFinished('guess', { guesses: { a: { correct: false }, b: { correct: true } } }), true);
});

test('battleWinners: 多い色が勝ち、ギブアップした色は勝てない', () => {
  const cells = { a: { c: 0 }, b: { c: 0 }, c: { c: 1 }, d: { c: 2 } };
  assert.deepEqual(battleWinners([player(0), player(1), player(2)], cells), [0]);
  assert.deepEqual(battleWinners([player(0, true), player(1), player(2)], cells), [1, 2]);
  assert.deepEqual(battleWinners([player(0, true), player(1)], { a: { c: 0 } }), [1]);
  assert.deepEqual(battleWinners([player(0, true), player(1, true)], { a: { c: 0 } }), [0]);
  assert.deepEqual(battleWinners([player(0), player(1)], {}), []);
});

test('時間の表示', () => {
  assert.equal(formatTime(5), '0:05');
  assert.equal(formatTime(5400), '1:30:00');
  assert.equal(formatTime(604800), '7日 0時間 0分');
  assert.deepEqual([5400, 86400, 604800].map(durationLabel), ['90 分', '1 日', '1 週間']);
});
