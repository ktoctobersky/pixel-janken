// 判定だけを行う純粋関数（画面にも通信にも依存しない。衛星側へ移す部分）

const BEATS = { r: 's', s: 'p', p: 'r' };

export function duel(attacker, defender) {
  if (attacker === defender) return 'draw';
  return BEATS[attacker] === defender ? 'win' : 'lose';
}

// 塗り（battle・coop）。battle 以外は手を見ず、誰のマスでも上書きする
export function judgePaint(current, attempt, mode) {
  if (mode !== 'battle') return { result: 'painted', next: { c: attempt.c, u: attempt.u, t: attempt.t } };
  const next = { c: attempt.c, h: attempt.h, u: attempt.u, t: attempt.t };
  if (!current) return { result: 'painted', next };
  if (current.u === attempt.u) return { result: 'repainted', next };
  const opponentUid = current.u;
  if (current.c === attempt.c) return { result: 'same', opponentUid };
  const theirHand = current.h;
  const outcome = duel(attempt.h, theirHand);
  if (outcome === 'win') return { result: 'won', next, theirHand, opponentUid };
  return { result: outcome === 'lose' ? 'lost' : 'draw', theirHand, opponentUid };
}

// 覆いを取る（guess）。手はなく、覆われていれば取れる
export function judgeReveal(current, attempt) {
  if (current) return { result: 'already' };
  return { result: 'revealed', next: { u: attempt.u, t: attempt.t } };
}

export function tally(cells) {
  const counts = {};
  for (const cell of Object.values(cells || {})) {
    if (cell && typeof cell.c === 'number') counts[cell.c] = (counts[cell.c] || 0) + 1;
  }
  return counts;
}

export function guessScore(revealed, total) {
  return Math.max(10, Math.round(100 * (1 - revealed / total)));
}

// 色ごとに、いる人が全員ギブアップしたか。{ 色の番号: true | false }（人のいない色は入らない）
function teamsOut(players) {
  const out = {};
  for (const p of Object.values(players || {})) {
    if (p.color === undefined) continue;
    out[p.color] = (out[p.color] ?? true) && Boolean(p.out);
  }
  return out;
}

// 終わりの判定。battle は時間切れかギブアップ、coop は全マスが埋まる、guess は誰かが当てる
export function isFinished(mode, { players, cells, guesses, total, timeLeft }) {
  if (mode === 'coop') return Object.keys(cells || {}).length >= total;
  if (mode === 'guess') return Object.values(guesses || {}).some((g) => g.correct);
  if (timeLeft <= 0) return true;
  const teams = Object.values(teamsOut(players));
  const active = teams.filter((out) => !out).length;
  // 1 チームだけで遊んでいるときは、全員がギブアップするまで続ける
  return teams.some((out) => out) && active <= 1;
}

// 勝った色の番号（同数なら複数、だれも塗っていなければ空）。全員がギブアップした色は勝てない
export function battleWinners(players, cells) {
  const counts = tally(cells);
  const out = teamsOut(players);
  const all = [...new Set([...Object.keys(counts), ...Object.keys(out)])].map(Number);
  const alive = all.filter((c) => !out[c]);
  if (alive.length === 1 && alive.length < all.length) return alive;
  const rivals = alive.length ? alive : all;
  const best = Math.max(0, ...rivals.map((c) => counts[c] || 0));
  return best ? rivals.filter((c) => counts[c] === best) : [];
}

// 秒数を「残り」の表示にする
export function formatTime(totalSec) {
  const sec = Math.max(0, Math.ceil(totalSec));
  const two = (v) => String(v).padStart(2, '0');
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  if (days) return `${days}日 ${hours}時間 ${minutes}分`;
  return hours ? `${hours}:${two(minutes)}:${two(sec % 60)}` : `${minutes}:${two(sec % 60)}`;
}

// 制限時間の名前（90 分・1 日・1 週間）
export function durationLabel(sec) {
  if (sec % 604800 === 0) return `${sec / 604800} 週間`;
  return sec % 86400 === 0 ? `${sec / 86400} 日` : `${sec / 60} 分`;
}
