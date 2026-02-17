# デプロイ情報

## Xserver SSH接続

```
ホスト: sv16731.xserver.jp
ユーザー: skawasaki
ポート: 10022
鍵: ~/Desktop/SSH/skawasaki.key
```

## デプロイコマンド

```bash
# ビルド
npm run build

# デプロイ (SSH configのエイリアス使用)
rsync -avz --delete -e "ssh -p 10022 -i ~/Desktop/SSH/skawasaki.key" dist/ skawasaki@sv16731.xserver.jp:mapika.jp/public_html/

# または短縮版
rsync -avz --delete -e ssh dist/ xserver:mapika.jp/public_html/
```

## SSH接続テスト

```bash
ssh xserver
```

## パス

- ローカル: `/Users/mari/Desktop/mapika.jp/dist/`
- リモート: `mapika.jp/public_html/`
