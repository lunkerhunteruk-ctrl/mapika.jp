import { loadStripe, type Stripe } from '@stripe/stripe-js';

let stripePromise: Promise<Stripe | null>;

/**
 * Stripe.js インスタンスを取得
 */
export function getStripe(): Promise<Stripe | null> {
  if (!stripePromise) {
    const key = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
    if (!key) {
      console.warn('[Stripe] VITE_STRIPE_PUBLISHABLE_KEY is not set');
      return Promise.resolve(null);
    }
    stripePromise = loadStripe(key);
  }
  return stripePromise;
}

/**
 * Stripe Connect Express アカウント作成用のURLを取得
 * Cloud Functions経由で取得
 */
export async function createConnectAccountLink(userId: string): Promise<string | null> {
  try {
    const response = await fetch('/api/stripe/create-account-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    const data = await response.json();
    return data.url || null;
  } catch (error) {
    console.error('[Stripe] Failed to create account link:', error);
    return null;
  }
}

/**
 * Payment Intent を作成（Auth / Hold）
 */
export async function createPaymentIntent(params: {
  taskId: string;
  amount: number;
  hostId: string;
  crewId: string;
}): Promise<{ clientSecret: string; paymentIntentId: string } | null> {
  try {
    const response = await fetch('/api/stripe/create-payment-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('[Stripe] Failed to create payment intent:', error);
    return null;
  }
}

/**
 * Payment を確定（Capture）
 */
export async function capturePayment(paymentIntentId: string): Promise<boolean> {
  try {
    const response = await fetch('/api/stripe/capture-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentIntentId }),
    });
    const data = await response.json();
    return data.success || false;
  } catch (error) {
    console.error('[Stripe] Failed to capture payment:', error);
    return false;
  }
}

/**
 * Payment をキャンセル（Cancel Authorization）
 */
export async function cancelPaymentIntent(paymentIntentId: string): Promise<boolean> {
  try {
    const response = await fetch('/api/stripe/cancel-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentIntentId }),
    });
    const data = await response.json();
    return data.success || false;
  } catch (error) {
    console.error('[Stripe] Failed to cancel payment:', error);
    return false;
  }
}
