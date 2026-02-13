interface ChatMessageProps {
  message: {
    id: string;
    text: string;
    senderId: string;
    senderName: string;
    senderAvatar?: string;
    timestamp: { seconds: number };
    type?: 'text' | 'image' | 'system';
    imageUrl?: string;
  };
  isOwn: boolean;
}

export function ChatMessage({ message, isOwn }: ChatMessageProps) {
  const formatTime = (timestamp: { seconds: number }) => {
    const date = new Date(timestamp.seconds * 1000);
    return date.toLocaleTimeString('ja-JP', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // System message
  if (message.type === 'system') {
    return (
      <div className="flex justify-center my-4">
        <span className="px-3 py-1 bg-gray-100 text-gray-500 text-xs rounded-full">
          {message.text}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex gap-2 mb-3 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}
    >
      {/* Avatar */}
      {!isOwn && (
        message.senderAvatar ? (
          <img
            src={message.senderAvatar}
            alt={message.senderName}
            className="w-8 h-8 rounded-full flex-shrink-0"
          />
        ) : (
          <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
            👤
          </div>
        )
      )}

      {/* Message Content */}
      <div className={`max-w-[75%] ${isOwn ? 'items-end' : 'items-start'}`}>
        {/* Sender Name (for received messages) */}
        {!isOwn && (
          <p className="text-xs text-gray-500 mb-1 ml-1">
            {message.senderName}
          </p>
        )}

        {/* Message Bubble */}
        {message.type === 'image' && message.imageUrl ? (
          <img
            src={message.imageUrl}
            alt="送信画像"
            className="max-w-full rounded-xl"
          />
        ) : (
          <div
            className={`
              px-4 py-2 rounded-2xl
              ${isOwn
                ? 'bg-blue-500 text-white rounded-br-sm'
                : 'bg-white text-gray-800 rounded-bl-sm border border-gray-100'
              }
            `}
          >
            <p className="text-sm whitespace-pre-wrap break-words">
              {message.text}
            </p>
          </div>
        )}

        {/* Timestamp */}
        <p
          className={`text-xs text-gray-400 mt-1 ${
            isOwn ? 'text-right mr-1' : 'text-left ml-1'
          }`}
        >
          {formatTime(message.timestamp)}
        </p>
      </div>
    </div>
  );
}
