# 決済統合実装ガイド

## 📋 実装済み

### バックエンド（完了✅）
- `stripe-create-payment.php` - 仮売上作成
- `stripe-capture-payment.php` - 売上確定
- `stripe-cancel-payment.php` - キャンセル
- `stripe-send-meter-event.php` - 使用量メーター送信（NEW✨）
- `src/lib/stripe.ts` - フロントエンド決済ユーティリティ

### スキーマ（完了✅）
- `TaskPayment` 型定義済み
- `PLATFORM_FEE_RATE = 0.20` (20%)

### メーター送信（完了✅）
- 決済確定時に自動でStripe Billing Meter Eventを送信
- プラットフォーム手数料（20%）を記録
- 本番環境での従量課金に対応

## 🔧 統合方法

### 1. マッチング時（仮売上作成）

```typescript
import { createPaymentIntent } from '@/lib/stripe';

// クルーが案件に応募したとき
const handleApply = async (taskId: string) => {
  const task = tasks.find(t => t.id === taskId);
  if (!task) return;

  // Stripe仮売上作成
  const paymentResult = await createPaymentIntent(
    task.pricing.amount,
    taskId,
    `${task.propertyName || '物件'} 清掃代金`
  );

  if (!paymentResult.success) {
    alert('決済処理に失敗しました');
    return;
  }

  // Firestoreタスク更新
  await updateDoc(doc(db, 'tasks', taskId), {
    status: 'matched',
    assignedCrewId: currentUserId,
    matchedAt: Timestamp.now(),
    payment: {
      stripePaymentIntentId: paymentResult.paymentIntentId,
      capturedAt: null,
      platformFee: paymentResult.platformFee,
      crewPayout: paymentResult.crewAmount,
    },
  });
};
```

### 2. AI検品完了時（売上確定）

```typescript
import { capturePayment } from '@/lib/stripe';

// AI検品が合格したとき
const handleInspectionPass = async (taskId: string) => {
  const task = tasks.find(t => t.id === taskId);
  if (!task?.payment?.stripePaymentIntentId) return;

  // Stripe売上確定
  const captureResult = await capturePayment(
    task.payment.stripePaymentIntentId
  );

  if (!captureResult.success) {
    alert('決済確定に失敗しました');
    return;
  }

  // Firestoreタスク更新
  await updateDoc(doc(db, 'tasks', taskId), {
    status: 'completed',
    'payment.capturedAt': Timestamp.now(),
  });

  // 通知送信
  alert('検品合格！決済が完了しました');
};
```

### 3. 検品失敗時（キャンセル）

```typescript
import { cancelPayment } from '@/lib/stripe';

// AI検品が不合格のとき
const handleInspectionFail = async (taskId: string) => {
  const task = tasks.find(t => t.id === taskId);
  if (!task?.payment?.stripePaymentIntentId) return;

  // Stripe仮売上キャンセル
  const cancelResult = await cancelPayment(
    task.payment.stripePaymentIntentId,
    'AI検品不合格'
  );

  if (!cancelResult.success) {
    alert('決済キャンセルに失敗しました');
    return;
  }

  // Firestoreタスク更新
  await updateDoc(doc(db, 'tasks', taskId), {
    status: 'cancelled',
    cancelInfo: {
      cancelledAt: Timestamp.now(),
      cancelledBy: 'system',
      reason: 'AI検品不合格',
      wasGracePeriod: false,
      penaltyApplied: true,
    },
  });

  alert('検品不合格のため、決済をキャンセルしました');
};
```

## 📱 UI表示

### 決済ステータス表示
```typescript
{task.payment && (
  <div className="payment-status">
    {task.payment.capturedAt ? (
      <span className="text-green-600">✓ 決済完了</span>
    ) : task.payment.stripePaymentIntentId ? (
      <span className="text-orange-600">⏳ 仮売上（確定待ち）</span>
    ) : null}
    <div className="text-sm text-gray-500">
      清掃代: ¥{task.pricing.amount.toLocaleString()}
      （手数料20%: ¥{task.payment.platformFee?.toLocaleString()}）
      クルー受取: ¥{task.payment.crewPayout?.toLocaleString()}
    </div>
  </div>
)}
```

## 📊 使用量メーター送信（Billing Meter Events）

AI検品合格→決済確定時に、プラットフォーム手数料を自動記録します。

### 送信タイミング
- **AI検品合格時**: 決済確定直後に自動送信
- **イベント名**: `cleaning_task_completed`
- **記録値**: プラットフォーム手数料（円単位）

### データ構造
```json
{
  "event_name": "cleaning_task_completed",
  "timestamp": 1770974172,
  "payload": {
    "stripe_customer_id": "cus_xxxxx",
    "value": 1000,  // 手数料20%（例: 5000円の案件なら1000円）
    "task_id": "task-xxx"
  }
}
```

### 本番運用
- **テスト環境**: 固定金額（5000円、10000円など）でテスト
- **本番環境**: 仕事金額の20%を自動計算して送信
- **用途**: 従量課金、レポート、分析

### 確認方法
1. Stripe Dashboard → **Billing** → **Meters**
2. イベント履歴で `cleaning_task_completed` を確認
3. 金額が正しく記録されているか確認

## 🧪 テスト方法

### Stripeテストカード
```
カード番号: 4242 4242 4242 4242
有効期限: 任意の未来日付
CVC: 任意の3桁
郵便番号: 任意
```

### 確認方法
1. **Payment Intents** (https://dashboard.stripe.com/test/payments)
   - Status: `requires_capture` → 仮売上成功
   - Status: `succeeded` → 確定成功
   - Status: `canceled` → キャンセル成功

2. **Billing Meters** (https://dashboard.stripe.com/test/billing/meters)
   - `cleaning_task_completed` イベントが記録されているか確認
   - プラットフォーム手数料の金額が正しいか確認

