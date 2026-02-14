# Xserver デプロイ設定メモ

## SSH接続情報

| 項目 | 値 |
|------|-----|
| ホスト | sv16731.xserver.jp |
| ポート | **10022** (※22ではない) |
| ユーザー | skawasaki |
| SSHキー | /Users/mari/Desktop/SSH/skawasaki.key |
| デプロイ先 | /home/skawasaki/mapika.jp/public_html/ |

## デプロイコマンド

### 1. ビルド
```bash
cd /Users/mari/Desktop/mapika.jp
npm run build
```

### 2. デプロイ (SCP)
```bash
scp -P 10022 -i /Users/mari/Desktop/SSH/skawasaki.key -r dist/* skawasaki@sv16731.xserver.jp:/home/skawasaki/mapika.jp/public_html/
```

### 3. 確認 (SSH接続)
```bash
ssh -p 10022 -i /Users/mari/Desktop/SSH/skawasaki.key skawasaki@sv16731.xserver.jp "ls -la /home/skawasaki/mapika.jp/public_html/"
```

## 本番URL

https://mapika.jp

## 注意事項

- ポート22はタイムアウトする。必ず **ポート10022** を使用すること
- SSHキーのパーミッションは600 (`chmod 600 skawasaki.key`)
