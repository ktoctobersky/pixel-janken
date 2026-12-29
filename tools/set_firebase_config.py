#!/usr/bin/env python3
"""クリップボードにコピーした Firebase のコードから設定を取り出し、site/js/firebase-config.js に書く。

使い方: Firebase の画面でコードをコピーしてから、このファイルを python3 で実行する。
"""
import re
import subprocess
import sys
from pathlib import Path

TARGET = Path(__file__).resolve().parent.parent / "site" / "js" / "firebase-config.js"
REQUIRED = ["apiKey", "databaseURL", "projectId", "appId"]


def main() -> int:
    text = subprocess.run(["pbpaste"], capture_output=True, text=True).stdout
    found = re.search(r"firebaseConfig\s*=\s*(\{.*?\})\s*;", text, re.S)
    if not found:
        print("クリップボードに firebaseConfig が見つかりません。Firebase の画面でコードをコピーし直してください。")
        return 1
    body = found.group(1)
    missing = [key for key in REQUIRED if not re.search(rf"\b{key}\s*:", body)]
    if missing:
        print("設定に次の項目がありません: " + ", ".join(missing))
        return 1
    TARGET.write_text(
        "// Firebase の設定（tools/set_firebase_config.py が書きました）。\n"
        "// null に戻すと「お試しモード」になります。\n"
        f"export const firebaseConfig = {body};\n",
        encoding="utf-8",
    )
    print(f"書きました: {TARGET}")
    print("項目: " + ", ".join(re.findall(r"^\s*(\w+)\s*:", body, re.M)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
