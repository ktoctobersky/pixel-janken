// 画面と進行（部屋の作成・参加・送信・結果表示・終了）
import {
  SIZES, COOLDOWN_MS, TEAM_COLORS, PALETTE, THEMES, MODES, HANDS,
  BATTLE_DURATIONS, MAX_TRIES, GUESS_PLACES, guessImageUrl,
} from './config.js';
import {
  judgePaint, judgeReveal, tally, guessScore, isFinished, battleWinners, formatTime, durationLabel,
} from './judge.js';
import { createStore, emulatorPort } from './store.js';
import { drawBoard, pointToCell, savePng } from './render.js';

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SEND_FAILED = '通信に失敗しました。もう一度送ってください';

const $ = (id) => document.getElementById(id);
const show = (id, visible = true) => { $(id).hidden = !visible; };

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('aria-')) node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children);
  return node;
}

function randomText(chars, length) {
  return Array.from(crypto.getRandomValues(new Uint32Array(length)), (v) => chars[v % chars.length]).join('');
}
const pick = (list) => list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const params = new URLSearchParams(location.search);
const roomId = params.get('room');
let store;
let uid;
let playerStorage;

function pageUrl(room) {
  const url = new URL(location.pathname, location.origin);
  if (room) url.searchParams.set('room', room);
  if (params.has('emu')) url.searchParams.set('emu', params.get('emu'));
  return url.href;
}

function showPage(id) {
  for (const page of ['loading', 'home', 'join', 'missing', 'room']) show(page, page === id);
}

function showMissing(text) {
  $('missing-text').textContent = text;
  showPage('missing');
}

function setError(id, text) {
  $(id).textContent = text;
  show(id, Boolean(text));
}

const savedName = () => playerStorage.getItem('pj-name') || '';
function saveName(name) {
  playerStorage.setItem('pj-name', name);
  localStorage.setItem('pj-name', name);
}

function colorButton(index, selected, onClick) {
  const { name, hex } = TEAM_COLORS[index];
  const swatch = el('span', { className: 'swatch' });
  swatch.style.background = hex;
  return el('button', { type: 'button', 'aria-pressed': String(selected), onclick: onClick }, swatch, name);
}

// ---------- ホーム ----------

function setupHome() {
  let mode = 'battle';
  let size = 'S';

  $('home-name').value = savedName() || localStorage.getItem('pj-name') || '';
  show('trial-note', store.kind === 'local');
  // 合言葉はルールが確かめる。お試しモードにはルールが無いので欄を出さない
  show('pass-field', store.kind !== 'local');
  $('home-pass').value = localStorage.getItem('pj-pass') || '';
  $('duration').replaceChildren(...BATTLE_DURATIONS.map((sec) => el('option', { value: String(sec) }, durationLabel(sec))));

  function refresh() {
    $('mode-cards').replaceChildren(...Object.entries(MODES).map(([key, info]) => el('button', {
      type: 'button', 'aria-pressed': String(key === mode), onclick: () => { mode = key; refresh(); },
    }, el('strong', {}, info.name), el('small', {}, info.summary))));
    $('size-buttons').replaceChildren(...Object.entries(SIZES).map(([key, n]) => {
      const minutes = Math.max(1, Math.round((n * n * COOLDOWN_MS[mode]) / 4 / 60000));
      return el('button', {
        type: 'button', 'aria-pressed': String(key === size), onclick: () => { size = key; refresh(); },
      }, el('strong', {}, key), el('small', {}, `${n * n} マス`), ...(mode === 'battle' ? [] : [el('small', {}, `4人で約${minutes}分`)]));
    }));
    for (const key of Object.keys(MODES)) show(`${key}-options`, key === mode);
  }
  refresh();

  $('theme-random').onclick = () => { $('theme').value = pick(THEMES.filter((t) => t !== $('theme').value)); };
  const useFile = () => document.querySelector('input[name="source"]:checked').value === 'file';
  for (const radio of document.querySelectorAll('input[name="source"]')) {
    radio.onchange = () => show('file-options', useFile());
  }

  $('create-form').onsubmit = async (event) => {
    event.preventDefault();
    setError('create-error', '');
    const name = $('home-name').value.trim();
    if (!name) return setError('create-error', '名前を入れてください');

    const id = randomText(ROOM_CHARS, 8);
    const n = SIZES[size];
    const now = store.now();
    const meta = { mode, size, w: n, h: n, hostUid: uid, createdAt: now, state: mode === 'battle' ? 'lobby' : 'playing' };
    let image = null;

    $('create-button').disabled = true;
    try {
      if (mode === 'battle') meta.durationSec = Number($('duration').value);
      if (mode === 'coop') meta.theme = $('theme').value.trim() || pick(THEMES);
      if (mode === 'guess') {
        if (useFile()) {
          const file = $('image-file').files[0];
          const answer = $('answer').value.trim();
          if (!file || !answer) return setError('create-error', '画像と答えの地名を入れてください');
          try {
            image = await shrinkImage(file);
          } catch {
            return setError('create-error', 'この画像は読み込めませんでした。別の画像を選んでください');
          }
          meta.answer = answer;
          meta.hasImage = true;
        } else {
          const target = pick(GUESS_PLACES);
          meta.answer = target.name;
          meta.imageUrl = guessImageUrl(target);
        }
        const others = shuffle(GUESS_PLACES.map((p) => p.name).filter((p) => p !== meta.answer)).slice(0, 5);
        meta.choices = shuffle([meta.answer, ...others]);
      }
      if (store.kind !== 'local') {
        const pass = $('home-pass').value.trim();
        if (!pass) return setError('create-error', '合言葉を入れてください');
        try {
          // 合っていれば部屋の鍵ができる。鍵のある部屋にだけ書き込める
          await store.set(`keys/${id}`, pass);
        } catch (error) {
          if (!/permission/i.test(`${error.code} ${error.message}`)) throw error;
          return setError('create-error', '合言葉がちがいます');
        }
        localStorage.setItem('pj-pass', pass);
      }
      saveName(name);
      await store.set(`rooms/${id}/meta`, meta);
      if (image) await store.set(`rooms/${id}/image`, image);
      location.href = pageUrl(id);
    } catch (error) {
      console.error(error);
      setError('create-error', '部屋を作れませんでした。もう一度ためしてください');
    } finally {
      $('create-button').disabled = false;
    }
    return undefined;
  };
  showPage('home');
}

// 中央を正方形に切り出し、512px 以下の JPEG にする（ルールの上限 40 万文字より小さくする）
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    for (let size = Math.min(512, side); size >= 64; size = Math.floor(size * 0.8)) {
      canvas.width = canvas.height = size;
      canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      const data = canvas.toDataURL('image/jpeg', 0.85);
      if (data.length < 390000) return data;
    }
    throw new Error('image too large');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(src, crossOrigin) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

// ---------- 参加 ----------

function leastUsedColor(players) {
  const used = TEAM_COLORS.map(() => 0);
  for (const p of Object.values(players)) if (used[p.color] !== undefined) used[p.color]++;
  return used.indexOf(Math.min(...used));
}

async function enterRoom() {
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(roomId)) return showMissing('この部屋は見つかりません。URL を確かめてください。');
  const base = `rooms/${roomId}`;
  const meta = await store.get(`${base}/meta`);
  if (!meta) return showMissing('この部屋は見つかりません。URL を確かめてください。');
  const players = (await store.get(`${base}/players`)) || {};
  const me = players[uid];

  async function join(name, color) {
    const player = { name, joinedAt: me?.joinedAt ?? store.now() };
    if (meta.mode === 'battle') player.color = me?.color ?? color;
    if (me?.out) player.out = true;
    await store.set(`${base}/players/${uid}`, player);
    startRoom(meta);
  }

  if (me) return join(savedName() || me.name, leastUsedColor(players));
  // 対戦の途中参加は、ここで色を選んでから入る
  const midBattle = meta.mode === 'battle' && (meta.state === 'playing' || meta.state === 'paused');
  if (savedName() && !midBattle) return join(savedName(), leastUsedColor(players));

  let color = leastUsedColor(players);
  $('join-mode').textContent = `「${MODES[meta.mode].name}」の部屋です。`;
  $('join-name').value = savedName() || localStorage.getItem('pj-name') || '';
  show('join-team', meta.mode === 'battle');
  const drawColors = () => $('join-colors').replaceChildren(
    ...TEAM_COLORS.map((_, i) => colorButton(i, i === color, () => { color = i; drawColors(); })),
  );
  drawColors();
  $('join-form').onsubmit = async (event) => {
    event.preventDefault();
    const name = $('join-name').value.trim();
    if (!name) return setError('join-error', '名前を入れてください');
    saveName(name);
    try {
      await join(name, color);
    } catch (error) {
      console.error(error);
      setError('join-error', '通信に失敗しました。もう一度ためしてください');
    }
    return undefined;
  };
  showPage('join');
  return undefined;
}

// ---------- 部屋 ----------

function startRoom(firstMeta) {
  const base = `rooms/${roomId}`;
  const mode = firstMeta.mode;
  const n = firstMeta.w;
  const total = firstMeta.w * firstMeta.h;
  const cellColors = mode === 'battle' ? TEAM_COLORS.map((c) => c.hex) : PALETTE;

  let meta = firstMeta;
  let players = {};
  let cells = {};
  let guesses = {};
  let events = {};
  let seenEvents = null;
  let selected = null;
  let color = 4;
  let zoom = firstMeta.size === 'L' ? 2 : 1;
  let sending = false;
  let cooldownUntil = 0;
  let pending = null; // coop: 待っているあいだの最後のタップ
  let pendingTimer = 0;
  let waitNote = false; // 「あと○秒」の案内を出しているか
  let ending = false;
  let answering = false;
  let image = null;
  const wrongChoices = new Set();

  const isHost = meta.hostUid === uid;
  const playing = () => meta.state === 'playing';
  const paused = () => meta.state === 'paused';
  const gaveUp = () => Boolean(players[uid]?.out);
  const nameOf = (id) => players[id]?.name || 'だれか';
  const filled = () => Object.keys(cells).length;
  // 中断中は、中断したときの残り時間のまま止める
  const timeLeft = () => (paused() ? meta.leftMs || 0 : Math.max(0, (meta.endsAt || 0) - store.now()));

  function showResult(text, isWaitNote = false) {
    waitNote = isWaitNote;
    $('result').textContent = text;
    show('result', true);
  }

  function redraw() {
    drawBoard($('board'), {
      n,
      cssSize: $('board-wrap').clientWidth * zoom,
      cells,
      colors: cellColors,
      cover: mode === 'guess',
      image: mode === 'guess' ? image : null,
      showAll: mode === 'guess' && meta.state === 'ended',
      selected: playing() ? selected : null,
    });
  }

  function renderControls() {
    const wait = cooldownUntil - Date.now();
    const disabled = !playing() || gaveUp() || sending || wait > 0;
    for (const button of $('hands').children) button.disabled = disabled;
    // coop は待ち時間中のタップもためて送るので、残り時間は出さない
    $('cooldown').textContent = sending ? '送っています…'
      : wait > 0 && mode !== 'coop' ? `つぎは ${(wait / 1000).toFixed(1)} 秒後` : '';
    if (waitNote && wait <= 0) {
      waitNote = false;
      show('result', false);
    }
    if (paused()) {
      $('selected-text').textContent = isHost ? '中断しています。「再開」を押すと続きができます'
        : '中断しています。部屋を作った人が再開するまで待ってください';
    } else if (gaveUp()) $('selected-text').textContent = 'ギブアップしました。終わるまで見ていられます';
    else if (mode === 'coop') $('selected-text').textContent = 'マスをタップすると塗れます';
    else if (mode === 'guess') $('selected-text').textContent = '覆われたマスをタップすると取れます';
    else {
      $('selected-text').textContent = selected
        ? `選んだマス (${selected.x}, ${selected.y}) — 手を押すと送ります`
        : 'マスを選んでください';
    }
  }

  function renderPalette() {
    $('palette').replaceChildren(...PALETTE.map((hex, i) => {
      const button = el('button', {
        type: 'button', 'aria-label': `色 ${i + 1}`, 'aria-pressed': String(i === color),
        onclick: () => { color = i; renderPalette(); },
      });
      button.style.background = hex;
      return button;
    }));
  }

  function renderHeader() {
    $('room-mode').textContent = MODES[mode].name;
    let info = '';
    if (mode === 'coop') info = `お題: ${meta.theme}（塗ったマス ${filled()} / ${total}）`;
    if (mode === 'guess') info = `取れたマス ${Math.round((filled() / total) * 100)}%`;
    if (mode === 'battle') {
      if (meta.state === 'lobby') info = `制限時間 ${durationLabel(meta.durationSec)}（スタート前）`;
      else if (meta.state === 'ended') info = '終了';
      else info = `残り ${formatTime(timeLeft() / 1000)}`;
    }
    if (paused()) info = `中断中 ${info}`;
    $('room-info').textContent = info;
    $('room-count').textContent = `参加 ${Object.keys(players).length} 人`;
  }

  // 色ごとのマス数と参加者名（多い順）
  function teamRows() {
    const counts = tally(cells);
    return TEAM_COLORS
      .map((team, i) => ({
        team,
        count: counts[i] || 0,
        index: i,
        names: Object.values(players).filter((p) => p.color === i).map((p) => (p.out ? `${p.name}・ギブアップ` : p.name)),
      }))
      .filter((row) => row.count || row.names.length)
      .sort((a, b) => b.count - a.count);
  }

  function teamItem({ team, count, names }) {
    const swatch = el('span', { className: 'swatch' });
    swatch.style.background = team.hex;
    return el('li', {}, swatch, `${team.name} ${count} マス${names.length ? `（${names.join('、')}）` : ''}`);
  }

  function renderList() {
    if (mode === 'battle') {
      $('list-title').textContent = 'マスの数';
      $('list').replaceChildren(...teamRows().map(teamItem));
    } else if (mode === 'coop') {
      $('list-title').textContent = '参加している人';
      $('list').replaceChildren(...Object.values(players).map((p) => el('li', {}, p.name)));
    } else {
      $('list-title').textContent = 'みんなの回答';
      $('list').replaceChildren(...Object.entries(players).map(([id, p]) => {
        const g = guesses[id];
        const status = !g ? 'まだ答えていません'
          : g.correct ? `正解（${g.score} 点）`
            : g.tries >= MAX_TRIES ? '不正解' : `不正解（あと ${MAX_TRIES - g.tries} 回）`;
        return el('li', {}, `${p.name}: ${status}`);
      }));
    }
  }

  function renderEvents() {
    const latest = Object.keys(events).sort().slice(-8).reverse().map((key) => events[key]);
    $('events').replaceChildren(...(latest.length ? latest.map((e) => el('li', {}, e.r === 'revealed'
      ? `${nameOf(e.u)} が (${e.x}, ${e.y}) の覆いを取りました`
      : `${nameOf(e.u)} が (${e.x}, ${e.y}) を${e.vu ? ` ${nameOf(e.vu)} から` : ''}取りました`)) : [el('li', {}, 'まだありません')]));
  }

  function renderLobby() {
    const lobby = mode === 'battle' && meta.state === 'lobby';
    show('lobby', lobby);
    if (!lobby) return;
    $('lobby-colors').replaceChildren(...TEAM_COLORS.map((_, i) => colorButton(i, players[uid]?.color === i, async () => {
      try {
        await store.update(`${base}/players/${uid}`, { color: i });
      } catch (error) {
        console.error(error);
        showResult(SEND_FAILED);
      }
    })));
    show('start', isHost);
    show('waiting', !isHost);
  }

  function renderTeam() {
    const team = TEAM_COLORS[players[uid]?.color];
    show('my-team', mode === 'battle' && Boolean(team));
    if (!team) return;
    const swatch = el('span', { className: 'swatch' });
    swatch.style.background = team.hex;
    $('my-team').replaceChildren(swatch, `あなたのチーム: ${team.name}`);
  }

  function renderAnswers() {
    show('answer-panel', mode === 'guess' && playing());
    if (mode !== 'guess' || !playing()) return;
    const mine = guesses[uid] || { tries: 0, correct: false };
    const left = MAX_TRIES - mine.tries;
    $('tries').textContent = mine.correct ? `正解です！ ${mine.score} 点`
      : left <= 0 ? '不正解でした。答えの発表を待ってください。'
        : mine.tries ? `不正解です。あと ${left} 回答えられます。` : `あと ${left} 回答えられます。`;
    $('choices').replaceChildren(...meta.choices.map((choice) => el('button', {
      type: 'button',
      disabled: answering || mine.correct || left <= 0 || wrongChoices.has(choice),
      onclick: () => answer(choice),
    }, choice)));
  }

  function renderEnded() {
    const ended = meta.state === 'ended';
    show('ended', ended);
    show('controls', !ended);
    show('finish', !ended && isHost && (mode !== 'battle' || paused()));
    show('pause', isHost && (playing() || paused()));
    $('pause').textContent = paused() ? '再開' : '中断';
    show('give-up', mode === 'battle' && playing() && !gaveUp());
    show('save-png', mode === 'coop' && !ended);
    show('ended-png', mode !== 'guess');
    if (!ended) return;
    let title = '';
    let items = [];
    if (mode === 'battle') {
      const rows = teamRows();
      const winners = battleWinners(players, cells);
      title = winners.length === 1 ? `${TEAM_COLORS[winners[0]].name} の勝ち！` : '引き分けです';
      items = rows.map(teamItem);
    } else if (mode === 'coop') {
      title = `完成！ お題「${meta.theme}」（${filled()} / ${total} マス）`;
      items = Object.values(players).map((p) => el('li', {}, p.name));
    } else {
      title = `正解は「${meta.answer}」`;
      items = Object.entries(players)
        .map(([id, p]) => ({ name: p.name, score: guesses[id]?.score || 0 }))
        .sort((a, b) => b.score - a.score)
        .map((row, i, all) => el('li', {}, `${all.findIndex((r) => r.score === row.score) + 1} 位 ${row.name} ${row.score} 点`));
    }
    $('ended-title').textContent = title;
    $('ended-list').replaceChildren(...items);
  }

  function renderAll() {
    renderHeader();
    renderLobby();
    renderTeam();
    renderList();
    renderEvents();
    renderAnswers();
    renderEnded();
    renderControls();
    redraw();
  }

  // ためたタップを、待ち時間が終わったら送る（送信中なら、送り終えたときに呼び直す）
  function flushPending() {
    clearTimeout(pendingTimer);
    if (!pending || sending) return;
    pendingTimer = setTimeout(() => {
      if (!pending) return;
      const { cell, color: tapped } = pending;
      pending = null;
      send(cell, undefined, tapped);
    }, Math.max(0, cooldownUntil - Date.now()));
  }

  // battle は選んだマスに手を付けて送る。coop と guess はタップしたマスをそのまま送る
  async function send(cell, hand, paintColor = color) {
    if (!playing() || gaveUp()) return undefined;
    if (mode === 'guess') {
      if (cells[`${cell.x}_${cell.y}`]) return undefined;
      if (!image) return showResult('画像が出てからタップしてください');
    }
    const wait = cooldownUntil - Date.now();
    if (sending || wait > 0) {
      if (mode === 'coop') {
        pending = { cell, color: paintColor };
        flushPending();
      }
      if (mode === 'guess' && wait > 0) showResult(`あと ${Math.ceil(wait / 1000)} 秒待ってからタップしてください`, true);
      return undefined;
    }
    if (!cell) return showResult('先にマスを選んでください');
    if (mode === 'battle' && timeLeft() <= 0) return checkEnd();
    const { x, y } = cell;
    const attempt = { x, y, u: uid, t: store.now() };
    if (mode === 'battle') {
      attempt.c = players[uid]?.color ?? 0;
      attempt.h = hand;
    }
    if (mode === 'coop') attempt.c = paintColor;

    sending = true;
    cooldownUntil = Date.now() + COOLDOWN_MS[mode];
    show('result', false);
    renderControls();
    let outcome;
    try {
      const { committed } = await store.transact(`${base}/cells/${x}_${y}`, (current) => {
        const r = mode === 'guess' ? judgeReveal(current, attempt) : judgePaint(current, attempt, mode);
        outcome = r;
        return r.next;
      });
      if (outcome.next && !committed) throw new Error('not committed');
    } catch (error) {
      console.error(error);
      pending = null;
      // 送っているあいだに終わったときは、終了の画面だけを見せる
      if (playing()) showResult(SEND_FAILED);
      return undefined;
    } finally {
      sending = false;
      renderControls();
      flushPending();
    }
    // coop は塗れたことが盤面で分かるので、結果の帯を出さない
    if (outcome.result === 'already' || mode === 'coop') return undefined;
    showResult(resultText(outcome, hand, x, y));

    if (outcome.result === 'won' || outcome.result === 'revealed') {
      const record = { t: attempt.t, u: uid, x, y, r: outcome.result };
      if (attempt.c !== undefined) record.c = attempt.c;
      if (outcome.opponentUid) record.vu = outcome.opponentUid;
      // 塗りは終わっているので、記録に失敗しても結果はそのまま出す
      store.push(`${base}/events`, record).catch((error) => console.error(error));
    }
    return undefined;
  }

  function resultText({ result, theirHand }, hand, x, y) {
    const at = `(${x}, ${y})`;
    const versus = theirHand ? `${HANDS[hand].icon} 対 ${HANDS[theirHand].icon}` : '';
    switch (result) {
      case 'painted': return `${at} を塗りました`;
      case 'repainted': return `${at} を塗り直しました`;
      case 'same': return `${at} は味方のマスです`;
      case 'won': return `勝ち！ ${versus} — ${at} を塗りました`;
      case 'revealed': return `${at} の覆いが取れました`;
      case 'lost': return `負け… ${versus} — 塗れませんでした`;
      default: return `あいこ ${versus} — 塗れませんでした`;
    }
  }

  async function answer(choice) {
    if (!playing() || answering) return;
    answering = true;
    renderAnswers();
    const correct = choice === meta.answer;
    const score = correct ? guessScore(filled(), total) : 0;
    try {
      const { committed } = await store.transact(`${base}/guesses/${uid}`, (current) => {
        if (current && (current.correct || current.tries >= MAX_TRIES)) return undefined;
        return { tries: (current?.tries || 0) + 1, correct, score, at: store.now() };
      });
      if (committed) {
        if (!correct) wrongChoices.add(choice);
        showResult(correct ? `正解！ ${score} 点です` : '不正解…');
      }
    } catch (error) {
      console.error(error);
      showResult(SEND_FAILED);
    } finally {
      answering = false;
      renderAnswers();
    }
  }

  // 終わりの条件を満たしたら、誰の画面からでも終了にする
  async function checkEnd() {
    if (!playing() || ending) return;
    if (mode === 'battle' && !meta.endsAt) return;
    if (!isFinished(mode, { players, cells, guesses, total, timeLeft: timeLeft() })) return;
    ending = true;
    try {
      await store.transact(`${base}/meta/state`, (s) => (s === 'playing' ? 'ended' : undefined));
    } catch (error) {
      console.error(error);
    } finally {
      // 失敗したときに続けて送らないよう、少し待つ
      setTimeout(() => { ending = false; }, 1000);
    }
  }

  async function loadGuessImage() {
    show('image-retry', false);
    $('image-status').textContent = '画像を読み込み中…';
    show('image-status', true);
    try {
      image = meta.hasImage
        ? await loadImage(await store.get(`${base}/image`))
        : await loadImage(meta.imageUrl, 'anonymous');
      show('image-status', false);
    } catch (error) {
      console.error(error);
      $('image-status').textContent = '画像を読み込めませんでした';
      show('image-retry', true);
    }
    redraw();
  }

  async function hostUpdate(values) {
    try {
      await store.update(`${base}/meta`, values);
    } catch (error) {
      console.error(error);
      showResult(SEND_FAILED);
    }
  }

  $('hands').replaceChildren(...(mode === 'battle' ? Object.entries(HANDS) : []).map(([key, hand]) => el('button', {
    type: 'button', onclick: () => send(selected, key),
  }, el('span', {}, hand.icon), hand.name)));
  // battle は結果を手のボタンの上に置く（下に固定すると、スマホでボタンが隠れる）
  if (mode === 'battle') {
    $('hands').before($('result'));
    $('controls').classList.add('battle');
  }
  show('hands', mode === 'battle');
  show('events-panel', mode !== 'coop');
  show('credit', mode === 'guess' && !firstMeta.hasImage);
  $('zoom').replaceChildren(...[1, 2, 3].map((value) => el('button', {
    type: 'button',
    'aria-pressed': String(value === zoom),
    onclick: (event) => {
      zoom = value;
      for (const b of $('zoom').children) b.setAttribute('aria-pressed', String(b === event.currentTarget));
      redraw();
    },
  }, `${value}×`)));
  $('board').onclick = (event) => {
    if (!playing()) return;
    const cell = pointToCell($('board'), event.clientX, event.clientY, n);
    if (mode !== 'battle') {
      send(cell);
      return;
    }
    selected = cell;
    renderControls();
    redraw();
  };
  $('start').onclick = () => {
    const now = store.now();
    hostUpdate({ state: 'playing', startedAt: now, endsAt: now + meta.durationSec * 1000 });
  };
  $('pause').onclick = () => {
    if (playing()) hostUpdate(mode === 'battle' ? { state: 'paused', leftMs: timeLeft() } : { state: 'paused' });
    else if (paused()) hostUpdate(mode === 'battle' ? { state: 'playing', endsAt: store.now() + timeLeft() } : { state: 'playing' });
  };
  // 押しまちがいを防ぐため、2 回押したらギブアップにする
  let giveUpTimer = 0;
  const resetGiveUp = () => {
    clearTimeout(giveUpTimer);
    giveUpTimer = 0;
    $('give-up').textContent = 'ギブアップ';
  };
  resetGiveUp();
  $('give-up').onclick = async () => {
    if (!giveUpTimer) {
      $('give-up').textContent = 'もう一度押すとギブアップします';
      giveUpTimer = setTimeout(resetGiveUp, 4000);
      return;
    }
    resetGiveUp();
    try {
      await store.update(`${base}/players/${uid}`, { out: true });
    } catch (error) {
      console.error(error);
      showResult(SEND_FAILED);
    }
  };
  $('finish').textContent = { battle: 'ここで終わりにする', coop: '完成！', guess: '答えを見る' }[mode];
  $('finish').onclick = () => hostUpdate({ state: 'ended' });
  $('save-png').onclick = $('ended-png').onclick = () => savePng(cells, n, cellColors, `pixel-janken-${roomId}.png`);
  $('image-retry').onclick = loadGuessImage;
  $('share').onclick = async () => {
    const url = pageUrl(roomId);
    const note = (text) => { $('share-note').textContent = text; show('share-note', true); };
    try {
      if (navigator.share) return await navigator.share({ title: 'ピクセルじゃんけん', url });
      await navigator.clipboard.writeText(url);
      note('URL をコピーしました');
    } catch (error) {
      if (error.name !== 'AbortError') note(`この URL を送ってください: ${url}`);
    }
    return undefined;
  };
  $('howto').replaceChildren(...MODES[mode].howto.map((line) => el('p', {}, line)));
  show('palette', mode === 'coop');
  renderPalette();
  showPage('room');

  store.subscribe(`${base}/meta`, (value) => {
    if (!value) return;
    meta = value;
    renderAll();
  });
  store.subscribe(`${base}/players`, (value) => { players = value || {}; renderAll(); });
  store.subscribe(`${base}/cells`, (value) => {
    cells = value || {};
    renderHeader();
    renderList();
    renderEnded();
    redraw();
  });
  store.subscribe(`${base}/events`, (value) => {
    events = value || {};
    if (seenEvents) {
      for (const key of Object.keys(events).sort()) {
        const e = events[key];
        if (!seenEvents.has(key) && e.vu === uid) showResult(`(${e.x}, ${e.y}) のマスを ${nameOf(e.u)} に奪われました`);
      }
    }
    seenEvents = new Set([...(seenEvents || []), ...Object.keys(events)]);
    renderEvents();
  }, { limitToLast: 20 });
  if (mode === 'guess') {
    store.subscribe(`${base}/guesses`, (value) => {
      guesses = value || {};
      renderList();
      renderAnswers();
      renderEnded();
    });
    loadGuessImage();
  }

  new ResizeObserver(redraw).observe($('board-wrap'));
  setInterval(() => {
    renderControls();
    if (mode === 'battle') renderHeader();
    checkEnd();
  }, 200);
}

// ---------- 起動 ----------

async function main() {
  for (const link of document.querySelectorAll('.home-link')) link.href = pageUrl();
  store = await createStore();
  // お試しモードと手元の試験では、タブごとに別の参加者にする
  playerStorage = store.kind === 'local' || emulatorPort() ? sessionStorage : localStorage;
  uid = playerStorage.getItem('pj-uid');
  if (!uid) {
    uid = randomText(UID_CHARS, 16);
    playerStorage.setItem('pj-uid', uid);
  }
  if (roomId === null) setupHome();
  else await enterRoom();
}

main().catch((error) => {
  console.error(error);
  showMissing('通信に失敗しました。ページを読み込み直してください。');
});
