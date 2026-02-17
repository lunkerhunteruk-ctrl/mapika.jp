# 認証エラー修復サマリー

## 問題
- ユーザー認証が失敗: "User must be authenticated"
- Cloud Function `createFirebaseToken` が失敗

## 根本原因
APIキーをmapika-487214プロジェクトに移行した際、Firebase Authenticationの設定が不完全だった。

## 修復内容

### ✅ 完了した修復

1. **IAM権限の追加**
   ```bash
   gcloud projects add-iam-policy-binding mapika-487214 \
     --member="serviceAccount:409667331812-compute@developer.gserviceaccount.com" \
     --role="roles/iam.serviceAccountTokenCreator"
   ```
   - これにより `iam.serviceAccounts.signBlob` 権限が付与され、カスタムトークンの作成が可能に

2. **環境変数の確認**
   - すべての環境変数がmapika-487214プロジェクトを指すことを確認
   - `.env` ファイルは正しく設定済み

3. **アプリの再デプロイ**
   - 最新の設定でアプリをビルド・デプロイ完了
   - https://mapika.jp/

### ⚠️ 手動で完了が必要な作業

#### Firebase Authentication 承認済みドメインの追加

**手順:**

1. Firebase Consoleを開く:
   https://console.firebase.google.com/project/mapika-487214/authentication/settings

2. **「Authorized domains」** セクションで以下を確認:
   - ✅ localhost (既にあるはず)
   - ✅ mapika-487214.firebaseapp.com (既にあるはず)
   - ⚠️ **mapika.jp** (追加必要)
   - ⚠️ **liff.line.me** (追加必要)

3. 追加方法:
   - 「Add domain」ボタンをクリック
   - ドメイン名を入力 (例: `mapika.jp`)
   - 「Add」をクリック
   - `liff.line.me` についても同様に追加

## テスト方法

承認済みドメインを追加した後:

1. LINEアプリでMapikaを開く
2. ログインを試行
3. エラーなく認証が完了することを確認
4. タスクの作成・公開が正常に動作することを確認

## トラブルシューティング

### まだ認証エラーが出る場合

1. ブラウザのキャッシュをクリア
2. アプリを完全にリロード (LINEアプリを再起動)
3. Firebase Consoleで承認済みドメインが正しく追加されているか再確認

### ログの確認

```bash
# Cloud Functionsのログを確認
firebase functions:log --project mapika-487214 --only createFirebaseToken

# エラーがまだ出ている場合、以下を確認:
# - "Permission denied" エラー → IAM権限を再確認
# - "CORS" エラー → 承認済みドメインを再確認
```

## 関連リンク

- Firebase Console (Authentication): https://console.firebase.google.com/project/mapika-487214/authentication
- Firebase Console (IAM): https://console.firebase.google.com/project/mapika-487214/iam-admin/iam
- Cloud Functions: https://console.firebase.google.com/project/mapika-487214/functions/list

## 確認事項

- [x] IAM権限追加
- [x] 環境変数設定
- [x] アプリ再デプロイ
- [ ] mapika.jp を承認済みドメインに追加
- [ ] liff.line.me を承認済みドメインに追加
- [ ] 認証テスト完了

---
作成日時: 2026-02-14
