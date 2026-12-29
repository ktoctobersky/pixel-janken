export const SIZES = { S: 8, M: 16, L: 32 };
export const COOLDOWN_MS = { battle: 2000, coop: 300, guess: 2000 };

export const TEAM_COLORS = [
  { name: 'あか', hex: '#ff4d4d' },
  { name: 'あお', hex: '#3d8bff' },
  { name: 'みどり', hex: '#2ecc71' },
  { name: 'きいろ', hex: '#ffd23f' },
  { name: 'むらさき', hex: '#a55eea' },
  { name: 'オレンジ', hex: '#ff9f43' },
];

export const PALETTE = [
  '#ffffff', '#c2c3c7', '#83769c', '#000000', '#ff004d', '#ffa300', '#ffec27', '#00e436',
  '#008751', '#29adff', '#1d2b53', '#7e2553', '#ff77a8', '#ffccaa', '#ab5236', '#5f574f',
];

export const THEMES = ['りんご', 'ねこ', 'ロケット', '人工衛星', '富士山', '地球', 'おにぎり', 'さかな', '木', '家', 'ハート', '雪だるま'];

export const MODES = {
  battle: {
    name: '陣取りバトル',
    summary: 'チームの色でマスを取り合います',
    howto: ['マスを選んで、手のボタンを押すと塗れます。', '相手のマスは、じゃんけんに勝つと取れます。', '時間が終わったとき、マスが多い色の勝ちです。', 'ギブアップすると塗れなくなります。残りが 1 チームになったら、そのチームの勝ちです。'],
  },
  coop: {
    name: 'お題でお絵かき',
    summary: 'みんなで 1 枚の絵を描きます',
    howto: ['色を選んでマスをタップすると、すぐ塗れます。', 'ほかの人のマスも塗りかえられます。', '全部のマスが埋まるか、部屋を作った人が「完成！」を押すと終わりです。'],
  },
  guess: {
    name: '場所当て',
    summary: '覆いを取って、地球のどこかを当てます',
    howto: ['覆われたマスをタップすると、覆いが取れて衛星画像が見えます。', 'わかったら下の 6 つから答えます。答えられるのは 2 回までです。', 'だれかが当てると終わりです。', '少ししか取れていないうちに当てるほど、点が高くなります。'],
  },
};

export const HANDS = {
  r: { icon: '✊', name: 'グー' },
  s: { icon: '✌️', name: 'チョキ' },
  p: { icon: '✋', name: 'パー' },
};

// 陣取りの制限時間（秒）。最初の項目が既定
export const BATTLE_DURATIONS = [90 * 60, 24 * 60 * 60, 7 * 24 * 60 * 60];
export const MAX_TRIES = 2;

const place = (name, lat, lon, span) => ({ name, lat, lon, span });
export const GUESS_PLACES = [
  place('富士山', 35.36, 138.73, 0.4),
  place('東京湾', 35.45, 139.85, 0.7),
  place('桜島', 31.58, 130.65, 0.5),
  place('琵琶湖', 35.25, 136.08, 0.8),
  place('大阪湾と関西空港', 34.50, 135.25, 0.6),
  place('函館', 41.78, 140.75, 0.3),
  place('佐渡島', 38.05, 138.38, 0.8),
  place('種子島', 30.60, 130.98, 0.7),
  place('香港', 22.30, 114.17, 0.4),
  place('シンガポール', 1.30, 103.82, 0.5),
  place('ドバイの人工島', 25.12, 55.13, 0.25),
  place('イスタンブールとボスポラス海峡', 41.05, 29.03, 0.4),
  place('ベネチア', 45.43, 12.33, 0.25),
  place('ジブラルタル海峡', 36.00, -5.60, 0.8),
  place('カイロとナイル川', 30.00, 31.20, 0.4),
  place('サハラの目（リシャット構造）', 21.12, -11.40, 0.6),
  place('キリマンジャロ', -3.07, 37.35, 0.5),
  place('ウルル', -25.34, 131.03, 0.2),
  place('シドニー', -33.85, 151.20, 0.3),
  place('ニューヨークのマンハッタン', 40.75, -73.98, 0.3),
  place('サンフランシスコ湾', 37.70, -122.30, 0.8),
  place('グランドキャニオン', 36.10, -112.10, 0.6),
  place('ケネディ宇宙センター', 28.57, -80.65, 0.4),
  place('リオデジャネイロ', -22.90, -43.20, 0.4),
  place('オアフ島', 21.47, -157.97, 0.7),
];

// Sentinel-2 の雲なし合成（2016 年版・CC BY 4.0）。WMS 1.1.1 なので bbox は 西,南,東,北 の順
export function guessImageUrl({ lat, lon, span }) {
  const lonSpan = span / Math.cos((lat * Math.PI) / 180);
  // 日付変更線をまたぐときは、幅を変えずに内側へずらす
  const center = Math.max(-180 + lonSpan / 2, Math.min(180 - lonSpan / 2, lon));
  const bbox = [center - lonSpan / 2, lat - span / 2, center + lonSpan / 2, lat + span / 2]
    .map((v) => v.toFixed(4)).join(',');
  return 'https://tiles.maps.eox.at/wms?service=WMS&version=1.1.1&request=GetMap&layers=s2cloudless&styles=&srs=EPSG:4326'
    + `&bbox=${bbox}&width=640&height=640&format=image/jpeg`;
}
