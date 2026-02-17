import { useState, useEffect, useRef, useCallback } from 'react';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  writeBatch,
  Timestamp,
  where,
  getDocs,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { ChatThread, ChatMessage } from '@/types/schema';

interface ChatThreadViewProps {
  thread: ChatThread;
  userId: string;
  userRole: 'host' | 'crew';
  onBack: () => void;
}

export function ChatThreadView({ thread, userId, userRole, onBack }: ChatThreadViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // メッセージ取得
  useEffect(() => {
    const q = query(
      collection(db, 'chatMessages'),
      where('threadId', '==', thread.id),
      orderBy('timestamp', 'asc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const messageList: ChatMessage[] = [];
        snapshot.forEach((docSnap) => {
          messageList.push({ id: docSnap.id, ...docSnap.data() } as ChatMessage);
        });
        setMessages(messageList);
        setLoading(false);

        // 新着メッセージがあればスクロール
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 100);
      },
      (error) => {
        console.error('[ChatThreadView] Messages listener error:', error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [thread.id]);

  // 既読処理
  useEffect(() => {
    const markAsRead = async () => {
      // 未読メッセージを既読に
      const unreadQuery = query(
        collection(db, 'chatMessages'),
        where('threadId', '==', thread.id),
        where('senderId', '!=', userId),
        where('read', '==', false)
      );

      const snapshot = await getDocs(unreadQuery);
      if (snapshot.empty) return;

      const batch = writeBatch(db);
      snapshot.forEach((docSnap) => {
        batch.update(docSnap.ref, { read: true });
      });

      // スレッドの未読カウントをリセット
      const threadRef = doc(db, 'chatThreads', thread.id);
      const unreadField = userRole === 'host' ? 'unreadCountHost' : 'unreadCountCrew';
      batch.update(threadRef, { [unreadField]: 0 });

      await batch.commit();
    };

    markAsRead();
  }, [thread.id, userId, userRole]);

  // メッセージ送信
  const handleSend = useCallback(async () => {
    const text = newMessage.trim();
    if (!text || sending) return;

    setSending(true);
    try {
      const now = Timestamp.now();

      // メッセージ追加
      await addDoc(collection(db, 'chatMessages'), {
        taskId: thread.taskId,
        threadId: thread.id,
        senderId: userId,
        senderName: userRole === 'host' ? 'オーナー' : thread.crewName,
        senderRole: userRole,
        text,
        type: 'text',
        read: false,
        timestamp: now,
      });

      // スレッド更新（最後のメッセージ、未読カウント）
      const unreadField = userRole === 'host' ? 'unreadCountCrew' : 'unreadCountHost';
      const currentUnread = userRole === 'host' ? thread.unreadCountCrew : thread.unreadCountHost;

      await updateDoc(doc(db, 'chatThreads', thread.id), {
        lastMessage: text.length > 50 ? text.substring(0, 50) + '...' : text,
        lastMessageAt: now,
        lastMessageSenderId: userId,
        [unreadField]: currentUnread + 1,
        updatedAt: now,
      });

      setNewMessage('');
      inputRef.current?.focus();
    } catch (error) {
      console.error('Failed to send message:', error);
      alert('メッセージの送信に失敗しました');
    } finally {
      setSending(false);
    }
  }, [newMessage, sending, thread, userId, userRole]);

  // Enter キーで送信 (Shift+Enter で改行)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // 日付ヘッダー表示判定
  const shouldShowDateHeader = (index: number): boolean => {
    if (index === 0) return true;
    const current = messages[index].timestamp.toDate();
    const prev = messages[index - 1].timestamp.toDate();
    return current.toDateString() !== prev.toDateString();
  };

  // 日付フォーマット
  const formatDateHeader = (timestamp: Timestamp): string => {
    const date = timestamp.toDate();
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return '今日';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return '昨日';
    } else {
      return date.toLocaleDateString('ja-JP', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    }
  };

  // 時刻フォーマット
  const formatTime = (timestamp: Timestamp): string => {
    return timestamp.toDate().toLocaleTimeString('ja-JP', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="h-full flex flex-col bg-gray-50">
      {/* ヘッダー */}
      <div className="shrink-0 bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3">
        <button
          onClick={onBack}
          className="p-1 -ml-1 text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
        >
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        {/* 相手の情報 */}
        {(() => {
          // ホストが見る場合はクルー情報、クルーが見る場合はホスト情報
          const avatarUrl = userRole === 'host' ? thread.crewAvatar : (thread as any).hostAvatar;
          const name = userRole === 'host' ? thread.crewName : ((thread as any).hostName || 'オーナー');

          return avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name}
              className="w-10 h-10 rounded-full object-cover"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center">
              <span className="text-emerald-600 font-medium">
                {name.charAt(0)}
              </span>
            </div>
          );
        })()}

        <div className="flex-1 min-w-0">
          <h3 className="font-medium text-gray-900 truncate">
            {userRole === 'host' ? thread.crewName : thread.propertyName}
          </h3>
          <p className="text-xs text-gray-500">
            {thread.taskDate.toDate().toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}の清掃
          </p>
        </div>
      </div>

      {/* メッセージエリア */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <div className={`animate-spin rounded-full h-8 w-8 border-b-2 ${userRole === 'crew' ? 'border-blue-600' : 'border-emerald-600'}`}></div>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-500 text-center">
            <div>
              <svg className="w-12 h-12 mx-auto mb-3 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              <p>メッセージを送って会話を始めましょう</p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message, index) => {
              // 同一アカウントでホスト/クルー両方を使う場合を考慮し、senderRoleで判定
              const isOwn = message.senderRole === userRole;
              const showDateHeader = shouldShowDateHeader(index);

              // クルーの場合はブルー、ホストの場合はグリーン
              const ownBubbleColor = userRole === 'crew' ? 'bg-blue-600' : 'bg-emerald-600';
              const readColor = userRole === 'crew' ? 'text-blue-500' : 'text-emerald-500';

              return (
                <div key={message.id}>
                  {/* 日付ヘッダー */}
                  {showDateHeader && (
                    <div className="flex justify-center my-4">
                      <span className="px-3 py-1 bg-gray-200 text-gray-600 text-xs rounded-full">
                        {formatDateHeader(message.timestamp)}
                      </span>
                    </div>
                  )}

                  {/* メッセージバブル */}
                  <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[75%] ${isOwn ? 'order-2' : ''}`}>
                      {/* 送信者名（自分以外） */}
                      {!isOwn && (
                        <p className="text-xs text-gray-500 mb-1 ml-1">
                          {message.senderRole === 'host' ? 'ホスト' : message.senderName}
                        </p>
                      )}

                      <div className={`flex items-end gap-1 ${isOwn ? 'flex-row-reverse' : ''}`}>
                        <div
                          className={`px-4 py-2 rounded-2xl ${
                            isOwn
                              ? `${ownBubbleColor} text-white rounded-br-sm`
                              : 'bg-white text-gray-900 rounded-bl-sm shadow-sm'
                          }`}
                        >
                          {message.type === 'image' && message.imageUrl ? (
                            <img
                              src={message.imageUrl}
                              alt="送信画像"
                              className="max-w-full rounded-lg"
                            />
                          ) : (
                            <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
                          )}
                        </div>

                        {/* 時刻と既読 */}
                        <div className={`flex items-center gap-1 text-xs text-gray-400 ${isOwn ? 'flex-row-reverse' : ''}`}>
                          <span>{formatTime(message.timestamp)}</span>
                          {isOwn && message.read && (
                            <span className={readColor}>既読</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* 入力エリア */}
      <div className="shrink-0 bg-white border-t border-gray-200 px-4 py-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="メッセージを入力..."
            rows={1}
            className={`flex-1 px-4 py-2 border border-gray-300 rounded-2xl resize-none focus:outline-none focus:ring-2 focus:border-transparent max-h-32 ${
              userRole === 'crew' ? 'focus:ring-blue-500' : 'focus:ring-emerald-500'
            }`}
            style={{ minHeight: '40px' }}
          />
          <button
            onClick={handleSend}
            disabled={!newMessage.trim() || sending}
            className={`p-2 text-white rounded-full disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
              userRole === 'crew'
                ? 'bg-blue-600 hover:bg-blue-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {sending ? (
              <div className="w-6 h-6 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
            ) : (
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            )}
          </button>
        </div>
        <p className="text-xs text-gray-400 mt-1 text-center">
          Enter: 送信 / Shift+Enter: 改行
        </p>
      </div>
    </div>
  );
}
