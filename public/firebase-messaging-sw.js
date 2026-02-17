/**
 * Firebase Messaging Service Worker
 * バックグラウンドでのプッシュ通知を処理
 */

importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');

// Firebase初期化 (mapika-487214 - 統一プロジェクト)
firebase.initializeApp({
  apiKey: 'AIzaSyDIY0c1NsnuaavzMqi52d54UtS9Wj7yz8g',
  authDomain: 'mapika-487214.firebaseapp.com',
  projectId: 'mapika-487214',
  storageBucket: 'mapika-487214.firebasestorage.app',
  messagingSenderId: '409667331812',
  appId: '1:409667331812:web:c1d30159d56e15abbdeef1',
});

const messaging = firebase.messaging();

// バックグラウンドメッセージ処理
messaging.onBackgroundMessage((payload) => {
  console.log('[SW] Background message received:', payload);

  const notificationTitle = payload.notification?.title || 'Mapika';
  const notificationOptions = {
    body: payload.notification?.body || '',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: payload.data?.type || 'default',
    data: payload.data,
    actions: getNotificationActions(payload.data?.type),
    requireInteraction: payload.data?.type === 'emergency_task',
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// 通知タイプに応じたアクションボタン
function getNotificationActions(type) {
  switch (type) {
    case 'task_matched':
    case 'emergency_task':
      return [
        { action: 'view', title: '詳細を見る' },
        { action: 'dismiss', title: '後で' },
      ];
    case 'new_message':
      return [
        { action: 'reply', title: '返信' },
        { action: 'view', title: '開く' },
      ];
    default:
      return [
        { action: 'view', title: '開く' },
      ];
  }
}

// 通知クリック処理
self.addEventListener('notificationclick', (event) => {
  console.log('[SW] Notification clicked:', event);
  event.notification.close();

  const data = event.notification.data || {};
  let url = '/';

  // タイプに応じてリダイレクト先を決定
  if (data.taskId) {
    url = data.role === 'host' ? `/host/tasks/${data.taskId}` : `/crew`;
  } else if (data.type === 'new_message' && data.taskId) {
    url = `/chat/${data.taskId}`;
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // 既存のウィンドウがあればフォーカス
      for (const client of clientList) {
        if (client.url.includes('mapika') && 'focus' in client) {
          client.focus();
          client.postMessage({
            type: 'NOTIFICATION_CLICK',
            data: data,
            url: url,
          });
          return;
        }
      }
      // なければ新しいウィンドウを開く
      if (clients.openWindow) {
        return clients.openWindow(url);
      }
    })
  );
});
