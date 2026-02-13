/**
 * Firebase Cloud Messaging - プッシュ通知
 */

import { getMessaging, getToken, onMessage, type MessagePayload } from 'firebase/messaging';
import { doc, updateDoc, arrayUnion, serverTimestamp } from 'firebase/firestore';
import { app } from './firebase';
import { db } from './firebase';

let messaging: ReturnType<typeof getMessaging> | null = null;

/**
 * FCMを初期化
 */
function initializeMessaging() {
  if (typeof window === 'undefined') return null;
  if (!('Notification' in window)) return null;

  try {
    messaging = getMessaging(app);
    return messaging;
  } catch (error) {
    console.error('[FCM] Failed to initialize:', error);
    return null;
  }
}

/**
 * 通知の許可を要求し、FCMトークンを取得
 */
export async function requestNotificationPermission(userId: string): Promise<string | null> {
  if (!('Notification' in window)) {
    console.warn('[FCM] Notifications not supported');
    return null;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    console.warn('[FCM] Notification permission denied');
    return null;
  }

  const fcm = initializeMessaging();
  if (!fcm) return null;

  try {
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
    if (!vapidKey) {
      console.warn('[FCM] VAPID key not configured');
      return null;
    }

    const token = await getToken(fcm, { vapidKey });

    // トークンをユーザードキュメントに保存
    if (token && userId) {
      const userRef = doc(db, 'users', userId);
      await updateDoc(userRef, {
        fcmTokens: arrayUnion(token),
        updatedAt: serverTimestamp(),
      });
    }

    console.log('[FCM] Token obtained:', token?.slice(0, 20) + '...');
    return token;
  } catch (error) {
    console.error('[FCM] Error getting token:', error);
    return null;
  }
}

/**
 * フォアグラウンドでのメッセージ受信をリッスン
 */
export function onForegroundMessage(
  callback: (payload: MessagePayload) => void
): (() => void) | null {
  const fcm = initializeMessaging();
  if (!fcm) return null;

  return onMessage(fcm, (payload) => {
    console.log('[FCM] Foreground message received:', payload);
    callback(payload);
  });
}

/**
 * 通知を表示（フォアグラウンド用）
 */
export function showNotification(title: string, options?: NotificationOptions): void {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  new Notification(title, {
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    ...options,
  });
}

/**
 * 通知タイプに応じたメッセージを生成
 */
export function getNotificationContent(
  type: string,
  data?: Record<string, string>
): { title: string; body: string } {
  switch (type) {
    case 'task_matched':
      return {
        title: '🎉 マッチングしました！',
        body: `${data?.crewName || 'Crew'}さんが案件を受諾しました`,
      };
    case 'task_cancelled':
      return {
        title: '⚠️ キャンセルがありました',
        body: '案件がキャンセルされました',
      };
    case 'task_reposted':
      return {
        title: '🔄 再募集中',
        body: 'キャンセルされた案件を再募集しています',
      };
    case 'task_completed':
      return {
        title: '✅ 清掃完了',
        body: '清掃が完了し、品質チェックを通過しました',
      };
    case 'payment_received':
      return {
        title: '💰 報酬が確定しました',
        body: `¥${data?.amount || '0'}の報酬が確定しました`,
      };
    case 'review_received':
      return {
        title: '⭐ レビューが届きました',
        body: '新しいレビューが投稿されました',
      };
    case 'emergency_task':
      return {
        title: '🚨 緊急案件！',
        body: `近くに緊急の清掃案件があります（¥${data?.amount || '0'}）`,
      };
    case 'new_message':
      return {
        title: '💬 新着メッセージ',
        body: data?.message || 'メッセージが届きました',
      };
    default:
      return {
        title: 'Mapika',
        body: '新着通知があります',
      };
  }
}
