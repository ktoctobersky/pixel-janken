// canvas の盤面描画・タップ位置からマスへの変換・PNG 書き出し
const EMPTY = '#151b3d';
const GRID = '#2a3370';
const COVER = ['#26305c', '#2b3666'];
const MAX_BACKING = 4096; // これより大きい canvas はスマホで表示できないことがある

export function drawBoard(canvas, { n, cssSize, cells = {}, colors, cover = false, image = null, showAll = false, selected = null }) {
  if (!cssSize) return;
  const size = Math.min(MAX_BACKING, Math.round(cssSize * (window.devicePixelRatio || 1)));
  canvas.style.width = `${cssSize}px`;
  canvas.style.height = `${cssSize}px`;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const edge = (i) => Math.round((i * size) / n); // すき間から下の画像が見えないよう整数にそろえる
  const unit = size / n;

  ctx.fillStyle = EMPTY;
  ctx.fillRect(0, 0, size, size);
  if (image) ctx.drawImage(image, 0, 0, size, size);

  if (!showAll) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const cell = cells[`${x}_${y}`];
        if (cover) {
          if (cell) continue;
          ctx.fillStyle = COVER[(x + y) % 2];
        } else {
          if (!cell) continue;
          ctx.fillStyle = colors[cell.c] || EMPTY;
        }
        ctx.fillRect(edge(x), edge(y), edge(x + 1) - edge(x), edge(y + 1) - edge(y));
      }
    }
  }

  if (!cover) {
    ctx.fillStyle = GRID;
    for (let i = 1; i < n; i++) {
      ctx.fillRect(edge(i), 0, 1, size);
      ctx.fillRect(0, edge(i), size, 1);
    }
  }

  if (selected) {
    const line = Math.max(2, unit * 0.12);
    const left = edge(selected.x);
    const top = edge(selected.y);
    ctx.lineWidth = line * 2;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(left, top, unit, unit);
    ctx.lineWidth = line;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(left, top, unit, unit);
  }
}

// 拡大やスクロールをしていても、画面上の位置からマスを求める
export function pointToCell(canvas, clientX, clientY, n) {
  const rect = canvas.getBoundingClientRect();
  const clamp = (v) => Math.max(0, Math.min(n - 1, v));
  return {
    x: clamp(Math.floor(((clientX - rect.left) / rect.width) * n)),
    y: clamp(Math.floor(((clientY - rect.top) / rect.height) * n)),
  };
}

export function savePng(cells, n, colors, filename) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n * 16;
  const ctx = canvas.getContext('2d');
  for (const [key, cell] of Object.entries(cells || {})) {
    const [x, y] = key.split('_').map(Number);
    ctx.fillStyle = colors[cell.c];
    ctx.fillRect(x * 16, y * 16, 16, 16);
  }
  canvas.toBlob((blob) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }, 'image/png');
}
