#!/usr/bin/env python3
"""GUESS_PLACES の全件を guessImageUrl の URL で取得し、名前つきで 1 枚に並べる（要 node・Pillow）。

使い方: python3 tools/make_guess_sheet.py output/<名前>.jpg
"""
import io
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
TILE, LABEL, COLS = 256, 24, 7
FONT = '/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc'
JS = ("import { GUESS_PLACES, guessImageUrl } from './site/js/config.js';"
      "console.log(JSON.stringify(GUESS_PLACES.map((p) => [p.name, guessImageUrl(p)])));")


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'guess-sheet/1.0'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return Image.open(io.BytesIO(response.read())).convert('RGB')


def main(out):
    places = json.loads(subprocess.run(['node', '--input-type=module', '-e', JS], cwd=ROOT,
                                       check=True, capture_output=True, text=True).stdout)
    rows = -(-len(places) // COLS)
    sheet = Image.new('RGB', (TILE * COLS, (TILE + LABEL) * rows), 'white')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype(FONT, 16)
    failed = []
    for i, (name, url) in enumerate(places):
        x, y = (i % COLS) * TILE, (i // COLS) * (TILE + LABEL)
        for attempt in (1, 2):
            time.sleep(1)
            try:
                sheet.paste(fetch(url).resize((TILE, TILE), Image.LANCZOS), (x, y + LABEL))
                break
            except Exception as error:  # 再試行は 1 回だけ
                print(f'{i + 1} {name}: {error} (試行 {attempt})', file=sys.stderr)
                if attempt == 2:
                    failed.append(name)
        label = f'{i + 1} {name}'
        size = 16
        while size > 9 and draw.textlength(label, font=ImageFont.truetype(FONT, size)) > TILE - 8:
            size -= 1
        draw.text((x + 4, y + 3), label, fill='black', font=ImageFont.truetype(FONT, size) if size < 16 else font)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, quality=88)
    print(f'{len(places) - len(failed)}/{len(places)} 件を {out} に保存。失敗: {failed or "なし"}')


if __name__ == '__main__':
    main(sys.argv[1])
