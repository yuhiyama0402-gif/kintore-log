# 筋トレ記録

前回の重量・回数を見ながら記録し、Obsidianに残すための自分専用PWA（iPhone向け）。
ビルド不要の静的ファイルだけで動き、記録は端末内（IndexedDB）に保存します。

## 公開（GitHub Pages）
1. このフォルダの中身をリポジトリの直下に置いて push する
2. Settings → Pages → Deploy from a branch → `main` / `(root)`
3. iPhoneのSafariで開き、共有 → ホーム画面に追加
4. **ホーム画面のアイコンから開いて**、設定 → CSVを読み込む（Safari側とは保存場所が別）

記録CSVは `.gitignore` で除外しています。リポジトリに入れないでください。

## 変更したとき
```bash
npm run stamp
npm test
```
`stamp` はオフライン用キャッシュの版番号（`sw.js` の `VERSION`）を更新します。忘れると端末に変更が届きません（`npm test` が検出します）。更新は、公開後に一度開いた次の起動から反映されます。

手元で動かすには `npm start` → http://localhost:8000

## 構成
- `js/core.js` 計算・Markdown・CSV・Obsidian URI（画面に依存しない。テスト対象）
- `js/app.js` 画面と操作
- `js/db.js` IndexedDB
- `sw.js` オフライン対応

## 決めごと
- 記録がある日付×種目で1件。Obsidianのノートは日付ごとに1つ
- Obsidianへの初回送信は上書きしない。同じ日の2回目以降は確認のうえ上書きする
- 本文を含むURIが8,000文字を超えるときはクリップボード経由
- 日付をまたいでも、最後の入力から4時間以内なら同じ日の記録として続ける
- 補助つきの重量は保存時に固定せず、その日（無ければ直前）の体重から計算する
- CSVの先頭8列は過去記録CSVと同じ。後ろの列に有酸素・補助・体重・種目設定が入る
