# Mapika 画像API - Xserverセットアップ

## 概要
Firebase Storageの代わりにXserverを画像ストレージとして使用します。

## ディレクトリ構成
```
images.mapika.jp/
├── upload.php      # アップロードAPI
├── delete.php      # 削除API
├── config.php      # 設定ファイル
├── .htaccess       # Apache設定
└── uploads/        # 画像保存ディレクトリ（自動作成）
    ├── tasks/
    │   └── {taskId}/
    │       ├── cleaning-before/
    │       ├── cleaning-after/
    │       └── cleaning-issue/
    └── users/
        └── {userId}/
            ├── profile/
            └── property/
```

## セットアップ手順

### 1. Xserverでサブドメイン作成
1. Xserverのサーバーパネルにログイン
2. 「サブドメイン設定」を開く
3. `mapika.jp` を選択
4. サブドメイン `images` を追加
5. ドキュメントルート: `/home/username/mapika.jp/public_html/images`

### 2. ファイルをアップロード
xserver-api/ 内のファイルをFTPでアップロード:
```
ローカル: xserver-api/*
リモート: /home/username/mapika.jp/public_html/images/
```

### 3. パーミッション設定
```bash
# SSH接続後
cd /home/username/mapika.jp/public_html/images
chmod 755 upload.php delete.php config.php
chmod 644 .htaccess
mkdir -p uploads
chmod 755 uploads
```

### 4. 動作確認
```bash
# アップロードテスト
curl -X POST https://images.mapika.jp/upload.php \
  -H "Authorization: Bearer 38d4b22bb540b650ebedda062b7e70f27d9d67180d6d129ab264cd227b54d385" \
  -F "file=@test.jpg" \
  -F "category=profile" \
  -F "userId=test123"
```

## DNS設定（すでにXserverを使っている場合は不要）
サブドメインを作成すると自動的にDNSが設定されます。

## セキュリティ
- APIキーによる認証
- ファイルタイプ検証（画像のみ）
- ファイルサイズ制限（10MB）
- ディレクトリトラバーサル防止
- アップロードディレクトリへの直接PHPアクセス禁止

## トラブルシューティング

### 403エラー
- .htaccessの設定を確認
- パーミッションを確認

### 413エラー (Request Entity Too Large)
Xserverのphp.iniで以下を確認:
```ini
upload_max_filesize = 10M
post_max_size = 12M
```

### CORSエラー
upload.phpのCORS設定でオリジンを確認
