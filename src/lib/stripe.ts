/**
 * Stripe決済ユーティリティ
 * エスクロー決済（仮売上→確定）の管理
 */

import { loadStripe } from '@stripe/stripe-js';

const stripePublicKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';

// Stripeインスタンスを初期化
export const stripePromise = loadStripe(stripePublicKey);

/**
 * Payment Intent作成（仮売上）
 * マッチング時に呼び出す
 *
 * Note: この関数は使用されていません。代わりに Cloud Functions の createPaymentIntent を使用してください。
 * @deprecated Use Cloud Functions createPaymentIntent instead
 */
export async function createPaymentIntent(
  _amount: number,
  _taskId: string,
  _description: string = '清掃代金'
): Promise<{
  success: boolean;
  paymentIntentId?: string;
  clientSecret?: string;
  platformFee?: number;
  crewAmount?: number;
  error?: string;
}> {
  console.warn('[Stripe] This function is deprecated. Payment Intent should be created via matchTask Cloud Function.');
  return {
    success: false,
    error: '決済処理は matchTask Cloud Function で自動的に行われます',
  };
}

/**
 * Payment Capture（売上確定）
 * AI検品完了時に呼び出す
 */
export async function capturePayment(
  paymentIntentId: string
): Promise<{
  success: boolean;
  status?: string;
  amountCaptured?: number;
  platformFee?: number;
  crewAmount?: number;
  error?: string;
}> {
  try {
    const response = await fetch('https://mapika.jp/api/stripe-capture-payment.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        payment_intent_id: paymentIntentId,
      }),
    });

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('[Stripe] Capture payment error:', error);
    return {
      success: false,
      error: '売上確定に失敗しました',
    };
  }
}

/**
 * Payment Cancel（仮売上キャンセル）
 * 検品失敗時やキャンセル時に呼び出す
 */
export async function cancelPayment(
  paymentIntentId: string,
  reason: string = '検品不合格'
): Promise<{
  success: boolean;
  status?: string;
  error?: string;
}> {
  try {
    const response = await fetch('https://mapika.jp/api/stripe-cancel-payment.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        payment_intent_id: paymentIntentId,
        reason,
      }),
    });

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('[Stripe] Cancel payment error:', error);
    return {
      success: false,
      error: 'キャンセルに失敗しました',
    };
  }
}

/**
 * Send Billing Meter Event（使用量メーター送信）
 * 決済確定時にプラットフォーム手数料を記録
 */
export async function sendMeterEvent(
  stripeCustomerId: string,
  platformFee: number,
  taskId: string,
  eventName: string = 'cleaning_task_completed'
): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const response = await fetch('https://mapika.jp/api/stripe-send-meter-event.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        event_name: eventName,
        stripe_customer_id: stripeCustomerId,
        platform_fee: platformFee,
        task_id: taskId,
      }),
    });

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('[Stripe] Send meter event error:', error);
    return {
      success: false,
      error: 'メーター送信に失敗しました',
    };
  }
}
