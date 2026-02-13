import { useState, useEffect, useRef } from 'react';
import { ChatMessage } from './ChatMessage';
import { ChatInput } from './ChatInput';

interface Message {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  timestamp: { seconds: number };
  type?: 'text' | 'image' | 'system';
  imageUrl?: string;
}

interface ChatRoomProps {
  taskId: string;
  currentUserId: string;
  currentUserName: string;
  currentUserAvatar?: string;
  otherUserName: string;
  otherUserAvatar?: string;
  onClose: () => void;
}

// デモ用のモックメッセージ
const MOCK_MESSAGES: Message[] = [
  {
    id: '1',
    text: '清掃の件、ご依頼ありがとうございます。',
    senderId: 'other',
    senderName: 'ホストさん',
    timestamp: { seconds: Date.now() / 1000 - 3600 },
    type: 'text',
  },
  {
    id: '2',
    text: '鍵はポストの中にあります。暗証番号は1234です。',
    senderId: 'other',
    senderName: 'ホストさん',
    timestamp: { seconds: Date.now() / 1000 - 3500 },
    type: 'text',
  },
  {
    id: 'sys-1',
    text: 'タスクが開始されました',
    senderId: 'system',
    senderName: 'システム',
    timestamp: { seconds: Date.now() / 1000 - 3000 },
    type: 'system',
  },
];

export function ChatRoom({
  taskId,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  otherUserName,
  otherUserAvatar,
  onClose,
}: ChatRoomProps) {
  const [messages, setMessages] = useState<Message[]>(MOCK_MESSAGES);
  const [isLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // スクロールを最下部に
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // TODO: Firestoreリアルタイム購読
  // useEffect(() => {
  //   const q = query(
  //     collection(db, 'chats', taskId, 'messages'),
  //     orderBy('timestamp', 'asc')
  //   );
  //   return onSnapshot(q, (snapshot) => {
  //     const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  //     setMessages(msgs);
  //   });
  // }, [taskId]);

  const handleSend = (text: string) => {
    const newMessage: Message = {
      id: `msg-${Date.now()}`,
      text,
      senderId: currentUserId,
      senderName: currentUserName,
      senderAvatar: currentUserAvatar,
      timestamp: { seconds: Date.now() / 1000 },
      type: 'text',
    };

    setMessages((prev) => [...prev, newMessage]);

    // TODO: Firestoreに保存
    // await addDoc(collection(db, 'chats', taskId, 'messages'), newMessage);
  };

  const handleSendImage = async (file: File) => {
    // TODO: Firebase Storageにアップロード
    const previewUrl = URL.createObjectURL(file);

    const newMessage: Message = {
      id: `msg-${Date.now()}`,
      text: '画像を送信しました',
      senderId: currentUserId,
      senderName: currentUserName,
      senderAvatar: currentUserAvatar,
      timestamp: { seconds: Date.now() / 1000 },
      type: 'image',
      imageUrl: previewUrl,
    };

    setMessages((prev) => [...prev, newMessage]);
  };

  // クイック返信テンプレート
  const quickReplies = [
    '了解しました！',
    '今から向かいます',
    '到着しました',
    '完了しました',
  ];

  return (
    <div className="fixed inset-0 z-50 bg-gray-50 flex flex-col">
      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center gap-3 safe-top">
        <button
          onClick={onClose}
          className="p-1 text-gray-500 hover:text-gray-700"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        {otherUserAvatar ? (
          <img
            src={otherUserAvatar}
            alt={otherUserName}
            className="w-10 h-10 rounded-full"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center">
            👤
          </div>
        )}
        <div className="flex-1">
          <p className="font-bold text-gray-800">{otherUserName}</p>
          <p className="text-xs text-gray-500">タスク #{taskId.slice(0, 8)}</p>
        </div>
        <button className="p-2 text-gray-400 hover:text-gray-600">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
          </svg>
        </button>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {isLoading ? (
          <div className="flex justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-blue-500 border-t-transparent" />
          </div>
        ) : (
          <>
            {messages.map((message) => (
              <ChatMessage
                key={message.id}
                message={message}
                isOwn={message.senderId === currentUserId}
              />
            ))}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Quick Replies */}
      <div className="px-4 py-2 bg-white border-t border-gray-100 overflow-x-auto hide-scrollbar">
        <div className="flex gap-2">
          {quickReplies.map((reply) => (
            <button
              key={reply}
              onClick={() => handleSend(reply)}
              className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-full text-sm whitespace-nowrap hover:bg-gray-200"
            >
              {reply}
            </button>
          ))}
        </div>
      </div>

      {/* Input */}
      <div className="safe-bottom">
        <ChatInput onSend={handleSend} onSendImage={handleSendImage} />
      </div>
    </div>
  );
}
