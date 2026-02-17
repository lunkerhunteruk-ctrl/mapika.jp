# Stripe 本番環境移行チェックリスト

## 現在の状態: サンドボックス (テスト環境)

作成日: 2026-02-14

---

## 本番移行時に差し替えが必要な項目

### 1. Stripe API キー
- [ ] `STRIPE_SECRET_KEY` - Firebase Secrets に保存
  ```bash
  firebase functions:secrets:set STRIPE_SECRET_KEY
  # sk_live_... の本番キーを入力
  ```

### 2. Stripe Webhook シークレット
- [ ] `STRIPE_WEBHOOK_SECRET` - Firebase Secrets に保存
  ```bash
  firebase functions:secrets:set STRIPE_WEBHOOK_SECRET
  # whsec_... の本番シークレットを入力
  ```

### 3. Stripe Webhook エンドポイント (8イベント)
本番用のWebhookエンドポイントを https://dashboard.stripe.com/webhooks で新規作成

**エンドポイントURL:** `https://asia-northeast1-mapika-487214.cloudfunctions.net/stripeWebhook`

**リッスン対象イベント:**
1. `checkout.session.completed` - オーナーの仮払い完了
2. `payment_intent.succeeded` - エスクロー決済の最終確定
3. `payment_intent.amount_capturable_updated` - キャプチャ可能額の更新
4. `transfer.created` - Connectアカウントへの送金開始
5. `payout.paid` - クルーの銀行口座への入金完了
6. `account.updated` - クルーの本人確認完了
7. `capability.updated` - 支払い能力の有効化

### 4. フロントエンドの Stripe Publishable Key
- [ ] `src/lib/stripe.ts` または環境変数で `pk_live_...` に変更

---

## 本番移行手順

1. Stripe ダッシュボードで本番モードに切り替え
2. 本番用 API キーを取得
3. 本番用 Webhook エンドポイントを作成
4. Firebase Secrets を更新
5. Cloud Functions を再デプロイ
6. フロントエンドの Publishable Key を更新
7. テスト決済で動作確認

---

## 現在のサンドボックス設定 (参考)

```
STRIPE_WEBHOOK_SECRET: whsec_qt8oktqGSbWEgEsFx4KPoCMIWeXwH6En (sandbox)
```
