import React, { useState, useEffect, useCallback } from 'react';
import { collection, query, where, orderBy, limit, onSnapshot, doc, updateDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  read: boolean;
  createdAt: Timestamp;
}

interface NotificationBellProps {
  userId: string;
  onNotificationClick?: (notification: Notification) => void;
  onOpenStripeRegistration?: () => void;
}

// ローカルストレージキー
const LOCAL_STORAGE_KEY = 'mapika_notifications';
const MAX_LOCAL_NOTIFICATIONS = 10;

// 通知タイプ別のアイコン設定
interface IconConfig {
  bgColor: string;
  iconColor: string;
  icon: React.ReactNode;
}

function getNotificationIconConfig(type: string): IconConfig {
  switch (type) {
    case 'task_matched':
      return {
        bgColor: 'bg-green-100',
        iconColor: 'text-green-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
      };
    case 'cleaning_started':
      return {
        bgColor: 'bg-blue-100',
        iconColor: 'text-blue-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
      };
    case 'photos_submitted':
      return {
        bgColor: 'bg-purple-100',
        iconColor: 'text-purple-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        ),
      };
    case 'task_completed':
      return {
        bgColor: 'bg-emerald-100',
        iconColor: 'text-emerald-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        ),
      };
    case 'payment_received':
      return {
        bgColor: 'bg-yellow-100',
        iconColor: 'text-yellow-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        ),
      };
    case 'payout_initiated':
      return {
        bgColor: 'bg-indigo-100',
        iconColor: 'text-indigo-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" />
          </svg>
        ),
      };
    case 'payout_completed':
      return {
        bgColor: 'bg-green-100',
        iconColor: 'text-green-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
          </svg>
        ),
      };
    case 'task_reposted':
      return {
        bgColor: 'bg-orange-100',
        iconColor: 'text-orange-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        ),
      };
    case 'review_received':
      return {
        bgColor: 'bg-amber-100',
        iconColor: 'text-amber-600',
        icon: (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
          </svg>
        ),
      };
    case 'emergency_task':
      return {
        bgColor: 'bg-red-100',
        iconColor: 'text-red-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        ),
      };
    case 'new_task':
      return {
        bgColor: 'bg-teal-100',
        iconColor: 'text-teal-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        ),
      };
    case 'issue_reported':
      return {
        bgColor: 'bg-orange-100',
        iconColor: 'text-orange-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        ),
      };
    case 'task_cancelled':
      return {
        bgColor: 'bg-red-100',
        iconColor: 'text-red-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ),
      };
    case 'account_action_required':
    case 'account_verified':
      return {
        bgColor: 'bg-blue-100',
        iconColor: 'text-blue-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
        ),
      };
    default:
      return {
        bgColor: 'bg-gray-100',
        iconColor: 'text-gray-600',
        icon: (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
          </svg>
        ),
      };
  }
}

// SVGアイコンコンポーネント
function NotificationIcon({ type }: { type: string }) {
  const config = getNotificationIconConfig(type);
  return (
    <div className={`w-8 h-8 rounded-full ${config.bgColor} ${config.iconColor} flex items-center justify-center flex-shrink-0`}>
      {config.icon}
    </div>
  );
}

// 相対時間表示
function formatRelativeTime(timestamp: Timestamp): string {
  const now = new Date();
  const date = timestamp.toDate();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 1) return 'たった今';
  if (diffMins < 60) return `${diffMins}分前`;
  if (diffHours < 24) return `${diffHours}時間前`;
  if (diffDays < 7) return `${diffDays}日前`;
  return date.toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' });
}

// ローカルストレージに保存
function saveToLocalStorage(notifications: Notification[]) {
  try {
    const toStore = notifications.slice(0, MAX_LOCAL_NOTIFICATIONS).map(n => ({
      ...n,
      createdAt: n.createdAt.toDate().toISOString(),
    }));
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(toStore));
  } catch (e) {
    console.warn('Failed to save notifications to localStorage:', e);
  }
}

// ローカルストレージから読み込み
function loadFromLocalStorage(): Notification[] {
  try {
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return parsed.map((n: any) => ({
      ...n,
      createdAt: Timestamp.fromDate(new Date(n.createdAt)),
    }));
  } catch (e) {
    console.warn('Failed to load notifications from localStorage:', e);
    return [];
  }
}

export function NotificationBell({ userId, onNotificationClick, onOpenStripeRegistration }: NotificationBellProps) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedNotification, setSelectedNotification] = useState<Notification | null>(null);

  // Stripe登録アクションハンドラ
  const handleStripeRegistration = useCallback(() => {
    setSelectedNotification(null);
    setIsOpen(false);
    onOpenStripeRegistration?.();
  }, [onOpenStripeRegistration]);

  // Firestoreリスナー + ローカルストレージ
  useEffect(() => {
    if (!userId) return;

    // 初期ロード（ローカルストレージから）
    const localNotifications = loadFromLocalStorage();
    if (localNotifications.length > 0) {
      setNotifications(localNotifications);
      setUnreadCount(localNotifications.filter(n => !n.read).length);
    }

    // Firestoreリスナー
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(MAX_LOCAL_NOTIFICATIONS)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const newNotifications: Notification[] = [];
      snapshot.forEach((doc) => {
        newNotifications.push({
          id: doc.id,
          ...doc.data(),
        } as Notification);
      });

      setNotifications(newNotifications);
      setUnreadCount(newNotifications.filter(n => !n.read).length);

      // ローカルストレージに保存
      saveToLocalStorage(newNotifications);
    }, (error) => {
      console.error('Notification listener error:', error);
      // エラー時はローカルストレージのデータを使用
    });

    return () => unsubscribe();
  }, [userId]);

  // 通知を既読にする
  const markAsRead = useCallback(async (notificationId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notificationId), {
        read: true,
      });
    } catch (e) {
      console.error('Failed to mark notification as read:', e);
    }
  }, []);

  // 通知クリック - 詳細モーダルを表示
  const handleNotificationClick = useCallback((notification: Notification) => {
    if (!notification.read) {
      markAsRead(notification.id);
    }
    setSelectedNotification(notification);
  }, [markAsRead]);

  // 詳細モーダルを閉じる
  const closeDetailModal = useCallback(() => {
    setSelectedNotification(null);
  }, []);

  // 詳細モーダルからアクションを実行（タスク詳細を開くなど）
  const handleDetailAction = useCallback(() => {
    if (selectedNotification) {
      onNotificationClick?.(selectedNotification);
      setSelectedNotification(null);
      setIsOpen(false);
    }
  }, [selectedNotification, onNotificationClick]);

  // 全て既読にする
  const markAllAsRead = useCallback(async () => {
    const unreadNotifications = notifications.filter(n => !n.read);
    await Promise.all(
      unreadNotifications.map(n => markAsRead(n.id))
    );
  }, [notifications, markAsRead]);

  return (
    <div className="relative">
      {/* ベルアイコン */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 text-gray-600 hover:text-gray-900 transition-colors"
        aria-label="通知"
      >
        <svg
          className="w-6 h-6"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>

        {/* 未読バッジ */}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* ドロップダウン */}
      {isOpen && (
        <>
          {/* オーバーレイ */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />

          {/* 通知パネル */}
          <div className="absolute right-0 top-full mt-2 w-80 max-h-[70vh] bg-white rounded-xl shadow-xl border border-gray-200 overflow-hidden z-50">
            {/* ヘッダー */}
            <div className="px-4 py-3 bg-gray-50 border-b flex items-center justify-between">
              <h3 className="font-bold text-gray-800">通知</h3>
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="text-sm text-emerald-600 hover:text-emerald-700"
                >
                  すべて既読
                </button>
              )}
            </div>

            {/* 通知リスト */}
            <div className="overflow-y-auto max-h-[calc(70vh-56px)]">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-gray-500">
                  <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-3">
                    <svg className="w-6 h-6 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                    </svg>
                  </div>
                  通知はありません
                </div>
              ) : (
                notifications.map((notification) => (
                  <button
                    key={notification.id}
                    onClick={() => handleNotificationClick(notification)}
                    className={`
                      w-full px-4 py-3 flex items-start gap-3 text-left border-b border-gray-100
                      hover:bg-gray-50 transition-colors
                      ${!notification.read ? 'bg-emerald-50/50' : ''}
                    `}
                  >
                    {/* アイコン */}
                    <NotificationIcon type={notification.type} />

                    {/* コンテンツ */}
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${!notification.read ? 'font-bold text-gray-900' : 'text-gray-800'}`}>
                        {notification.title}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                        {notification.body}
                      </p>
                      <p className="text-xs text-gray-400 mt-1">
                        {formatRelativeTime(notification.createdAt)}
                      </p>
                    </div>

                    {/* 未読インジケーター */}
                    {!notification.read && (
                      <span className="w-2 h-2 bg-emerald-500 rounded-full flex-shrink-0 mt-2" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* 通知詳細モーダル */}
      {selectedNotification && (
        <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center p-4" onClick={closeDetailModal}>
          <div
            className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* ヘッダー */}
            <div className="px-4 py-3 bg-gray-50 border-b flex items-center justify-between">
              <div className="flex items-center gap-3">
                <NotificationIcon type={selectedNotification.type} />
                <span className="text-xs text-gray-500">
                  {formatRelativeTime(selectedNotification.createdAt)}
                </span>
              </div>
              <button
                onClick={closeDetailModal}
                className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* コンテンツ */}
            <div className="p-4 space-y-4">
              {/* タイトル */}
              <h3 className="text-lg font-bold text-gray-900">
                {selectedNotification.title}
              </h3>

              {/* 本文 */}
              <p className="text-gray-700 whitespace-pre-wrap">
                {selectedNotification.body}
              </p>

              {/* 追加データ（スコア、金額など） */}
              {selectedNotification.data && (
                <div className="bg-gray-50 rounded-lg p-3 space-y-2">
                  {selectedNotification.data.overallScore && (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600">AI評価スコア</span>
                      <span className="font-bold text-lg" style={{
                        color: Number(selectedNotification.data.overallScore) >= 80 ? '#10b981' :
                               Number(selectedNotification.data.overallScore) >= 60 ? '#f59e0b' : '#ef4444'
                      }}>
                        {selectedNotification.data.overallScore}点
                      </span>
                    </div>
                  )}
                  {selectedNotification.data.amount && (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600">金額</span>
                      <span className="font-bold text-emerald-600">
                        ¥{Number(selectedNotification.data.amount).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selectedNotification.data.photoCount && (
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-gray-600">写真枚数</span>
                      <span className="font-medium text-gray-800">
                        {selectedNotification.data.photoCount}枚
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* フッター - アクションボタンを表示 */}
            {selectedNotification.data?.taskId && (
              <div className="px-4 py-3 bg-gray-50 border-t">
                <button
                  onClick={handleDetailAction}
                  className="w-full py-3 bg-emerald-500 text-white rounded-xl font-medium hover:bg-emerald-600 transition-colors"
                >
                  詳細を確認する
                </button>
              </div>
            )}

            {/* Stripe登録アクション */}
            {selectedNotification.type === 'account_action_required' && onOpenStripeRegistration && (
              <div className="px-4 py-3 bg-gray-50 border-t">
                <button
                  onClick={handleStripeRegistration}
                  className="w-full py-3 bg-blue-500 text-white rounded-xl font-medium hover:bg-blue-600 transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                  本人確認を完了する
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
