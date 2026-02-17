import { useState, useMemo } from 'react';
import type { TaskForMap, Reservation, TaskStatus } from '@/types';

interface CalendarViewProps {
  tasks: TaskForMap[];
  reservations: Reservation[];
  properties: Array<{ id: string; name: string }>;
  onDateClick: (date: Date, events: CalendarEvent[]) => void;
}

export interface CalendarEvent {
  type: 'reservation' | 'reservation_upcoming' | 'checkout' | 'cleaning';
  status?: TaskStatus;
  data: Reservation | TaskForMap;
  propertyName: string;
}

export function CalendarView({
  tasks,
  reservations,
  properties,
  onDateClick,
}: CalendarViewProps) {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);

  const getPropertyName = (propertyId: string) => {
    return properties.find(p => p.id === propertyId)?.name || '物件';
  };

  // 選択された物件でフィルタリング
  const filteredTasks = useMemo(() => {
    if (!selectedPropertyId) return tasks;
    return tasks.filter(t => t.propertyId === selectedPropertyId);
  }, [tasks, selectedPropertyId]);

  const filteredReservations = useMemo(() => {
    if (!selectedPropertyId) return reservations;
    return reservations.filter(r => r.propertyId === selectedPropertyId);
  }, [reservations, selectedPropertyId]);

  // カレンダー用のイベントデータを生成
  const calendarEvents = useMemo(() => {
    const events = new Map<string, CalendarEvent[]>();

    // 予約を追加（チェックイン〜チェックアウト前日）
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    filteredReservations.forEach(reservation => {
      if (!reservation?.checkIn?.seconds || !reservation?.checkOut?.seconds) return;
      const checkInDate = new Date(reservation.checkIn.seconds * 1000);
      const checkOutDate = new Date(reservation.checkOut.seconds * 1000);

      // 予約が現在進行中か、将来の予約かを判定
      // チェックイン日が今日以降 = 将来の予約（宿泊予定）
      // チェックイン日が今日より前 = 現在の宿泊（宿泊中）
      const checkInDateOnly = new Date(checkInDate);
      checkInDateOnly.setHours(0, 0, 0, 0);
      const isUpcoming = checkInDateOnly > today;

      // 予約期間中の各日付に追加（チェックアウト日は除く）
      const currentDate = new Date(checkInDate);
      while (currentDate < checkOutDate) {
        const key = `${currentDate.getFullYear()}-${currentDate.getMonth()}-${currentDate.getDate()}`;
        if (!events.has(key)) events.set(key, []);

        // 重複チェック
        const existing = events.get(key)!;
        const reservationType = isUpcoming ? 'reservation_upcoming' : 'reservation';
        if (!existing.some(e => (e.type === 'reservation' || e.type === 'reservation_upcoming') && (e.data as Reservation).id === reservation.id)) {
          events.get(key)!.push({
            type: reservationType,
            data: reservation,
            propertyName: getPropertyName(reservation.propertyId),
          });
        }

        currentDate.setDate(currentDate.getDate() + 1);
      }

      // チェックアウト日を追加
      const checkoutKey = `${checkOutDate.getFullYear()}-${checkOutDate.getMonth()}-${checkOutDate.getDate()}`;
      if (!events.has(checkoutKey)) events.set(checkoutKey, []);
      const checkoutExisting = events.get(checkoutKey)!;
      if (!checkoutExisting.some(e => e.type === 'checkout' && (e.data as Reservation).id === reservation.id)) {
        events.get(checkoutKey)!.push({
          type: 'checkout',
          data: reservation,
          propertyName: getPropertyName(reservation.propertyId),
        });
      }
    });

    // 清掃タスクを追加
    filteredTasks.forEach(task => {
      if (!task?.scheduledDate?.seconds) return;
      const taskDate = new Date(task.scheduledDate.seconds * 1000);
      const key = `${taskDate.getFullYear()}-${taskDate.getMonth()}-${taskDate.getDate()}`;
      if (!events.has(key)) events.set(key, []);
      events.get(key)!.push({
        type: 'cleaning',
        status: task.status,
        data: task,
        propertyName: getPropertyName(task.propertyId),
      });
    });

    return events;
  }, [filteredTasks, filteredReservations, properties]);

  // カレンダーの日付配列を生成
  const calendarDays = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();

    const firstDay = new Date(year, month, 1);
    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - firstDay.getDay());

    const days: Date[] = [];
    const currentDate = new Date(startDate);

    // 最大42日（6週間）でカレンダーを生成
    for (let i = 0; i < 42; i++) {
      days.push(new Date(currentDate));
      currentDate.setDate(currentDate.getDate() + 1);
    }

    return days;
  }, [currentMonth]);

  const handlePrevMonth = () => {
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1));
  };

  const handleToday = () => {
    setCurrentMonth(new Date());
  };

  const getEventsForDate = (date: Date): CalendarEvent[] => {
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    return calendarEvents.get(key) || [];
  };

  const isToday = (date: Date) => {
    const today = new Date();
    return (
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear()
    );
  };

  const isCurrentMonth = (date: Date) => {
    return date.getMonth() === currentMonth.getMonth();
  };

  // イベントの集計
  const getEventSummary = (events: CalendarEvent[]) => {
    const summary = {
      reservations: events.filter(e => e.type === 'reservation').length,
      reservationsUpcoming: events.filter(e => e.type === 'reservation_upcoming').length,
      checkouts: events.filter(e => e.type === 'checkout').length,
      draft: events.filter(e => e.type === 'cleaning' && e.status === 'draft').length,
      open: events.filter(e => e.type === 'cleaning' && e.status === 'open').length,
      matched: events.filter(e => e.type === 'cleaning' && e.status === 'matched').length,
      inProgress: events.filter(e => e.type === 'cleaning' && e.status === 'in_progress').length,
      completed: events.filter(e => e.type === 'cleaning' && e.status === 'completed').length,
    };
    return summary;
  };

  return (
    <div className="h-full w-full flex flex-col bg-white overflow-hidden">
      {/* ヘッダー */}
      <div className="shrink-0 border-b px-4 py-3 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-800">
            {currentMonth.getFullYear()}年 {currentMonth.getMonth() + 1}月
          </h2>
          <div className="flex items-center gap-2">
            <button
              onClick={handleToday}
              className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors"
            >
              今日
            </button>
            <button
              onClick={handlePrevMonth}
              className="w-8 h-8 flex items-center justify-center text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M15 19l-7-7 7-7"/>
              </svg>
            </button>
            <button
              onClick={handleNextMonth}
              className="w-8 h-8 flex items-center justify-center text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M9 5l7 7-7 7"/>
              </svg>
            </button>
          </div>
        </div>

        {/* 物件フィルター */}
        <div className="flex items-center gap-2">
          <select
            value={selectedPropertyId || ''}
            onChange={(e) => setSelectedPropertyId(e.target.value || null)}
            className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">全ての物件</option>
            {properties.map(property => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* カレンダーグリッド */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* 曜日ヘッダー */}
        <div className="grid grid-cols-7 border-b bg-gray-50 sticky top-0 z-10">
          {['日', '月', '火', '水', '木', '金', '土'].map((day, i) => (
            <div
              key={day}
              className={`text-center py-2 text-sm font-medium ${
                i === 0 ? 'text-red-600' : i === 6 ? 'text-blue-600' : 'text-gray-700'
              }`}
            >
              {day}
            </div>
          ))}
        </div>

        {/* 日付グリッド */}
        <div className="grid grid-cols-7">
          {calendarDays.map((date, index) => {
            const events = getEventsForDate(date);
            const summary = getEventSummary(events);
            const hasEvents = events.length > 0;

            return (
              <div
                key={index}
                onClick={() => hasEvents && onDateClick(date, events)}
                className={`min-h-20 border-r border-b p-1.5 ${
                  !isCurrentMonth(date) ? 'bg-gray-50' : ''
                } ${hasEvents ? 'cursor-pointer hover:bg-blue-50' : ''} ${
                  isToday(date) ? 'bg-blue-50 ring-2 ring-inset ring-blue-300' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span
                    className={`text-sm ${
                      !isCurrentMonth(date)
                        ? 'text-gray-400'
                        : isToday(date)
                        ? 'font-bold text-blue-600'
                        : index % 7 === 0
                        ? 'text-red-600'
                        : index % 7 === 6
                        ? 'text-blue-600'
                        : 'text-gray-700'
                    }`}
                  >
                    {date.getDate()}
                  </span>
                </div>

                {/* イベントインジケーター（ドット表示） */}
                <div className="flex flex-wrap gap-0.5">
                  {/* 宿泊中 */}
                  {summary.reservations > 0 && (
                    <div className="w-2 h-2 rounded-full bg-rose-400" title={`宿泊中 ${summary.reservations}件`}></div>
                  )}
                  {/* 宿泊予定 */}
                  {summary.reservationsUpcoming > 0 && (
                    <div className="w-2 h-2 rounded-full bg-purple-400" title={`宿泊予定 ${summary.reservationsUpcoming}件`}></div>
                  )}
                  {/* チェックアウト */}
                  {summary.checkouts > 0 && (
                    <div className="w-2 h-2 rounded-full bg-amber-500" title={`C/O ${summary.checkouts}件`}></div>
                  )}
                  {/* 下書き */}
                  {summary.draft > 0 && (
                    <div className="w-2 h-2 rounded-full bg-gray-400" title={`下書き ${summary.draft}件`}></div>
                  )}
                  {/* 募集中 - ブランドグリーン */}
                  {summary.open > 0 && (
                    <div className="w-2 h-2 rounded-full bg-[#00BF00]" title={`募集中 ${summary.open}件`}></div>
                  )}
                  {/* マッチング済み（確定） - ティール/シアン */}
                  {summary.matched > 0 && (
                    <div className="w-2 h-2 rounded-full bg-teal-500" title={`確定 ${summary.matched}件`}></div>
                  )}
                  {/* 清掃中 - ブルー */}
                  {summary.inProgress > 0 && (
                    <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" title={`清掃中 ${summary.inProgress}件`}></div>
                  )}
                  {/* 完了 - オレンジ */}
                  {summary.completed > 0 && (
                    <div className="w-2 h-2 rounded-full bg-orange-500" title={`完了 ${summary.completed}件`}></div>
                  )}
                </div>

                {/* 詳細テキスト（十分なスペースがある場合） */}
                {hasEvents && (
                  <div className="mt-1 space-y-0.5 hidden sm:block">
                    {summary.checkouts > 0 && (
                      <div className="text-[10px] text-amber-600 truncate">
                        C/O {summary.checkouts}件
                      </div>
                    )}
                    {(summary.draft > 0 || summary.open > 0) && (
                      <div className="text-[10px] truncate">
                        {summary.draft > 0 && <span className="text-gray-500">下書{summary.draft}</span>}
                        {summary.draft > 0 && summary.open > 0 && ' / '}
                        {summary.open > 0 && <span className="text-[#00BF00]">募集{summary.open}</span>}
                      </div>
                    )}
                    {(summary.matched > 0 || summary.inProgress > 0) && (
                      <div className="text-[10px] truncate">
                        {summary.matched > 0 && <span className="text-teal-600">確定{summary.matched}</span>}
                        {summary.matched > 0 && summary.inProgress > 0 && ' / '}
                        {summary.inProgress > 0 && <span className="text-blue-600">清掃中{summary.inProgress}</span>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* 凡例 - カレンダーグリッドのすぐ下 */}
        <div className="px-4 py-3 bg-gray-50 border-t">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-rose-400"></div>
              <span className="text-gray-600">宿泊中</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-purple-400"></div>
              <span className="text-gray-600">宿泊予定</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-amber-500"></div>
              <span className="text-gray-600">C/O</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-gray-400"></div>
              <span className="text-gray-600">下書き</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-[#00BF00]"></div>
              <span className="text-gray-600">募集中</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-teal-500"></div>
              <span className="text-gray-600">確定</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-blue-500"></div>
              <span className="text-gray-600">清掃中</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-full bg-orange-500"></div>
              <span className="text-gray-600">完了</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
