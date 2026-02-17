import type { TaskForMap, Reservation, TaskStatus } from '@/types';
import type { CalendarEvent } from './CalendarView';

interface DayDetailModalProps {
  isOpen: boolean;
  date: Date | null;
  events: CalendarEvent[];
  onClose: () => void;
  onTaskClick: (task: TaskForMap) => void;
  onPublishTask?: (task: TaskForMap) => void;
}

// タスクステータスの表示設定
const TASK_STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; bgColor: string }> = {
  draft: { label: '下書き', color: 'text-gray-700', bgColor: 'bg-gray-100' },
  open: { label: '募集中', color: 'text-[#00BF00]', bgColor: 'bg-[#00BF00]/10' },
  matched: { label: '確定', color: 'text-teal-700', bgColor: 'bg-teal-100' },
  in_progress: { label: '清掃中', color: 'text-blue-700', bgColor: 'bg-blue-100' },
  reviewing: { label: 'レビュー待ち', color: 'text-purple-700', bgColor: 'bg-purple-100' },
  completed: { label: '完了', color: 'text-orange-700', bgColor: 'bg-orange-100' },
  cancelled: { label: 'キャンセル', color: 'text-red-700', bgColor: 'bg-red-100' },
};

export function DayDetailModal({
  isOpen,
  date,
  events,
  onClose,
  onTaskClick,
  onPublishTask,
}: DayDetailModalProps) {
  if (!isOpen || !date) return null;

  const formatDate = (d: Date) => {
    return d.toLocaleDateString('ja-JP', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    });
  };

  // イベントをタイプ別に分類
  const reservations = events.filter(e => e.type === 'reservation');
  const upcomingReservations = events.filter(e => e.type === 'reservation_upcoming');
  const checkouts = events.filter(e => e.type === 'checkout');
  const cleaningTasks = events.filter(e => e.type === 'cleaning');

  return (
    <div className="fixed inset-0 bg-black/50 z-[9999] flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-xl overflow-hidden" style={{ maxHeight: '85vh' }}>
        {/* ヘッダー */}
        <div className="px-4 py-3 border-b flex items-center justify-between bg-white">
          <h2 className="text-lg font-bold text-gray-800">
            {formatDate(date)}
          </h2>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center text-gray-500 hover:bg-gray-100 rounded-full"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>

        {/* コンテンツ */}
        <div className="overflow-y-auto p-4 pb-6 space-y-4" style={{ maxHeight: 'calc(85vh - 60px)' }}>
          {/* チェックアウト */}
          {checkouts.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-orange-600 mb-2 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-orange-400"></div>
                チェックアウト ({checkouts.length}件)
              </h3>
              <div className="space-y-2">
                {checkouts.map((event, idx) => {
                  const reservation = event.data as Reservation;
                  return (
                    <div key={idx} className="bg-orange-50 rounded-lg p-3 border border-orange-200">
                      <p className="font-medium text-gray-800">{event.propertyName}</p>
                      {reservation.guestName && (
                        <p className="text-sm text-gray-600 mt-1">
                          ゲスト: {reservation.guestName}
                          {reservation.guestCount && ` (${reservation.guestCount}名)`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 宿泊中 */}
          {reservations.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-rose-600 mb-2 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-rose-400"></div>
                宿泊中 ({reservations.length}件)
              </h3>
              <div className="space-y-2">
                {reservations.map((event, idx) => {
                  const reservation = event.data as Reservation;
                  const checkIn = reservation.checkIn?.seconds
                    ? new Date(reservation.checkIn.seconds * 1000)
                    : null;
                  const checkOut = reservation.checkOut?.seconds
                    ? new Date(reservation.checkOut.seconds * 1000)
                    : null;

                  return (
                    <div key={idx} className="bg-rose-50 rounded-lg p-3 border border-rose-200">
                      <p className="font-medium text-gray-800">{event.propertyName}</p>
                      {reservation.guestName && (
                        <p className="text-sm text-gray-600 mt-1">
                          ゲスト: {reservation.guestName}
                          {reservation.guestCount && ` (${reservation.guestCount}名)`}
                        </p>
                      )}
                      {checkIn && checkOut && (
                        <p className="text-xs text-gray-500 mt-1">
                          {checkIn.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                          {' → '}
                          {checkOut.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 宿泊予定 */}
          {upcomingReservations.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-purple-600 mb-2 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-purple-400"></div>
                宿泊予定 ({upcomingReservations.length}件)
              </h3>
              <div className="space-y-2">
                {upcomingReservations.map((event, idx) => {
                  const reservation = event.data as Reservation;
                  const checkIn = reservation.checkIn?.seconds
                    ? new Date(reservation.checkIn.seconds * 1000)
                    : null;
                  const checkOut = reservation.checkOut?.seconds
                    ? new Date(reservation.checkOut.seconds * 1000)
                    : null;

                  return (
                    <div key={idx} className="bg-purple-50 rounded-lg p-3 border border-purple-200">
                      <p className="font-medium text-gray-800">{event.propertyName}</p>
                      {reservation.guestName && (
                        <p className="text-sm text-gray-600 mt-1">
                          ゲスト: {reservation.guestName}
                          {reservation.guestCount && ` (${reservation.guestCount}名)`}
                        </p>
                      )}
                      {checkIn && checkOut && (
                        <p className="text-xs text-gray-500 mt-1">
                          {checkIn.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                          {' → '}
                          {checkOut.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 清掃タスク */}
          {cleaningTasks.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-blue-600 mb-2 flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-blue-500"></div>
                清掃タスク ({cleaningTasks.length}件)
              </h3>
              <div className="space-y-2">
                {cleaningTasks.map((event, idx) => {
                  const task = event.data as TaskForMap;
                  const statusConfig = TASK_STATUS_CONFIG[task.status];

                  return (
                    <div
                      key={idx}
                      onClick={() => onTaskClick(task)}
                      className="bg-orange-50 rounded-lg p-3 border border-orange-200 hover:shadow-md transition-shadow cursor-pointer"
                    >
                      {/* ヘッダー: 物件名 + ステータス */}
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium text-gray-800 flex-1">{event.propertyName}</p>
                        <span className={`shrink-0 px-2 py-0.5 rounded text-xs font-medium ${statusConfig.bgColor} ${statusConfig.color}`}>
                          {statusConfig.label}
                        </span>
                      </div>

                      {/* 時間情報 + 金額 */}
                      <div className="flex items-center justify-between mt-1">
                        <div className="flex items-center gap-3 text-sm text-gray-600">
                          {task.checkoutTime && (
                            <span>C/O {task.checkoutTime}</span>
                          )}
                          {task.cleaningStartTime && (
                            <span>清掃 {task.cleaningStartTime}</span>
                          )}
                        </div>
                        <p className="text-lg font-bold text-emerald-600">
                          ¥{task.pricing.amount.toLocaleString()}
                        </p>
                      </div>

                      {/* 下書きの場合は公開ボタンを表示 */}
                      {task.status === 'draft' && onPublishTask && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onPublishTask(task);
                          }}
                          className="mt-3 w-full py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 transition-colors"
                        >
                          募集を開始
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* イベントがない場合 */}
          {events.length === 0 && (
            <div className="text-center py-8 text-gray-500">
              この日の予定はありません
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
