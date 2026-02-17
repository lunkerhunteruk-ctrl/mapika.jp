import { useState, useEffect, useMemo } from 'react';
import { getChatThreads, type ChatThreadData } from '@/lib/functions';
import { ChatThreadView } from './ChatThreadView';

interface ChatInboxProps {
  userId: string;
  userRole: 'host' | 'crew';
}

// Cloud Functionの型をChatThread風に変換
type ChatThread = ChatThreadData;

export function ChatInbox({ userId, userRole }: ChatInboxProps) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [selectedThread, setSelectedThread] = useState<ChatThread | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Cloud Function経由でスレッド取得
  useEffect(() => {
    console.log('[ChatInbox v2] useEffect triggered - userId:', userId, 'userRole:', userRole, 'retryCount:', retryCount);
    if (!userId) {
      console.log('[ChatInbox v2] No userId, skipping fetch');
      setThreads([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setError(null);

    const fetchData = async () => {
      try {
        console.log('[ChatInbox] Fetching via Cloud Function...', { userId, userRole });
        const data = await getChatThreads(userId, userRole);
        console.log('[ChatInbox] Raw response:', data);

        if (isMounted) {
          // 防御的なレスポンス処理
          const threadList = data?.threads || [];
          setThreads(threadList);
          setLoading(false);
          setError(null);
          console.log('[ChatInbox] Threads loaded:', threadList.length);

          // 初回: 最初の物件を選択
          if (threadList.length > 0 && !selectedPropertyId) {
            setSelectedPropertyId(threadList[0].propertyId);
          }
        }
      } catch (err) {
        console.error('[ChatInbox] Cloud Function error:', err);
        console.error('[ChatInbox] Error details:', JSON.stringify(err, Object.getOwnPropertyNames(err as object)));
        if (isMounted) {
          setThreads([]);
          setLoading(false);
          setError(err instanceof Error ? err.message : '読み込みに失敗しました');
        }
      }
    };

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [userId, userRole, retryCount]);

  // 物件ごとにスレッドをグループ化
  const threadsByProperty = useMemo(() => {
    const grouped: Record<string, ChatThread[]> = {};
    threads.forEach((thread) => {
      if (!grouped[thread.propertyId]) {
        grouped[thread.propertyId] = [];
      }
      grouped[thread.propertyId].push(thread);
    });
    return grouped;
  }, [threads]);

  // 物件タブのリスト (スレッドがある物件のみ)
  const propertyTabs = useMemo(() => {
    const tabsFromThreads = Object.keys(threadsByProperty).map((propertyId) => {
      const propertyThreads = threadsByProperty[propertyId];
      const firstThread = propertyThreads[0];
      const unreadCount = propertyThreads.reduce((sum, t) => {
        return sum + (userRole === 'host' ? t.unreadCountHost : t.unreadCountCrew);
      }, 0);
      return {
        propertyId,
        propertyName: firstThread.propertyName,
        unreadCount,
      };
    });
    return tabsFromThreads;
  }, [threadsByProperty, userRole]);

  // 選択中の物件のスレッド一覧
  const currentThreads = selectedPropertyId ? threadsByProperty[selectedPropertyId] || [] : [];

  // 未読バッジ取得
  const getUnreadCount = (thread: ChatThread) => {
    return userRole === 'host' ? thread.unreadCountHost : thread.unreadCountCrew;
  };

  // 日付フォーマット
  const formatDate = (timestamp: { seconds: number; nanoseconds: number } | undefined) => {
    if (!timestamp) return '';
    const date = new Date(timestamp.seconds * 1000);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));

    if (days === 0) {
      return date.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    } else if (days === 1) {
      return '昨日';
    } else if (days < 7) {
      return `${days}日前`;
    } else {
      return date.toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' });
    }
  };

  // タスク日付フォーマット
  const formatTaskDate = (timestamp: { seconds: number; nanoseconds: number }) => {
    const date = new Date(timestamp.seconds * 1000);
    return date.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
  };

  // スレッド選択時
  if (selectedThread) {
    return (
      <ChatThreadView
        thread={selectedThread as any}
        userId={userId}
        userRole={userRole}
        onBack={() => setSelectedThread(null)}
      />
    );
  }

  return (
    <div className="h-full flex flex-col bg-white">
      {/* ヘッダー */}
      <div className="shrink-0 px-4 py-3 border-b border-gray-200">
        <h2 className="text-lg font-bold text-gray-900">メッセージ</h2>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600 mx-auto"></div>
            <p className="text-sm text-gray-500 mt-2">読み込み中...</p>
          </div>
        </div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <svg className="w-12 h-12 mx-auto mb-3 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <p className="text-red-600 font-medium">エラーが発生しました</p>
            <p className="text-sm text-gray-500 mt-1">{error}</p>
            <button
              onClick={() => setRetryCount(c => c + 1)}
              className="mt-4 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm hover:bg-emerald-700 transition-colors"
            >
              再試行
            </button>
          </div>
        </div>
      ) : threads.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-gray-500">
          <div className="text-center">
            <svg className="w-12 h-12 mx-auto mb-3 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
            <p>メッセージはありません</p>
            <p className="text-sm mt-1">タスクがマッチングされると<br />チャットが開始されます</p>
          </div>
        </div>
      ) : (
        <>
          {/* 物件タブ (ホスト用) */}
          {userRole === 'host' && propertyTabs.length > 1 && (
            <div className="shrink-0 border-b border-gray-200 overflow-x-auto">
              <div className="flex px-2 py-2 gap-1">
                {propertyTabs.map((tab) => (
                  <button
                    key={tab.propertyId}
                    onClick={() => setSelectedPropertyId(tab.propertyId)}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                      selectedPropertyId === tab.propertyId
                        ? 'bg-emerald-600 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {tab.propertyName}
                    {tab.unreadCount > 0 && (
                      <span className={`ml-1 px-1.5 py-0.5 rounded-full text-xs ${
                        selectedPropertyId === tab.propertyId
                          ? 'bg-white text-emerald-600'
                          : 'bg-red-500 text-white'
                      }`}>
                        {tab.unreadCount}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* スレッド一覧 */}
          <div className="flex-1 overflow-y-auto">
            {currentThreads.length === 0 ? (
              <div className="p-4 text-center text-gray-500">
                この物件のメッセージはありません
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {currentThreads.map((thread) => {
                  const unread = getUnreadCount(thread);
                  return (
                    <button
                      key={thread.id}
                      onClick={() => setSelectedThread(thread)}
                      className="w-full px-4 py-3 flex items-start gap-3 hover:bg-gray-50 transition-colors text-left"
                    >
                      {/* アバター - ホストが見る場合はクルー、クルーが見る場合はホスト */}
                      <div className="shrink-0">
                        {(() => {
                          const avatarUrl = userRole === 'host' ? thread.crewAvatar : thread.hostAvatar;
                          const name = userRole === 'host' ? thread.crewName : (thread.hostName || 'ホスト');
                          return avatarUrl ? (
                            <img
                              src={avatarUrl}
                              alt={name}
                              className="w-12 h-12 rounded-full object-cover"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center">
                              <span className="text-emerald-600 font-medium text-lg">
                                {name.charAt(0)}
                              </span>
                            </div>
                          );
                        })()}
                      </div>

                      {/* コンテンツ */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`font-medium truncate ${unread > 0 ? 'text-gray-900' : 'text-gray-700'}`}>
                            {userRole === 'host' ? thread.crewName : thread.propertyName}
                          </span>
                          <span className="text-xs text-gray-400 shrink-0">
                            {formatDate(thread.lastMessageAt)}
                          </span>
                        </div>

                        {/* タスク日付 */}
                        <div className="text-xs text-gray-400 mt-0.5">
                          {formatTaskDate(thread.taskDate)}の清掃
                          <span className={`ml-2 px-1.5 py-0.5 rounded text-xs ${
                            thread.taskStatus === 'completed'
                              ? 'bg-gray-100 text-gray-500'
                              : thread.taskStatus === 'in_progress'
                              ? 'bg-blue-100 text-blue-600'
                              : 'bg-emerald-100 text-emerald-600'
                          }`}>
                            {thread.taskStatus === 'completed' ? '完了' :
                             thread.taskStatus === 'in_progress' ? '作業中' :
                             thread.taskStatus === 'matched' ? 'マッチング済' : thread.taskStatus}
                          </span>
                        </div>

                        {/* 最後のメッセージ */}
                        <div className="flex items-center justify-between mt-1">
                          <p className={`text-sm truncate ${unread > 0 ? 'text-gray-900 font-medium' : 'text-gray-500'}`}>
                            {thread.lastMessage || 'メッセージを開始しましょう'}
                          </p>
                          {unread > 0 && (
                            <span className="shrink-0 ml-2 w-5 h-5 rounded-full bg-red-500 text-white text-xs flex items-center justify-center">
                              {unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
