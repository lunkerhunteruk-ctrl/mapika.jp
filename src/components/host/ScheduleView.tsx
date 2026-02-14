import { useState, useMemo, useCallback } from 'react';
import type { TaskForMap, Reservation, TaskStatus } from '@/types';
import { Timestamp } from 'firebase/firestore';
import { applyLatestPriceToTask } from '@/lib/functions';

interface ScheduleViewProps {
  tasks: TaskForMap[];
  reservations: Reservation[];
  properties: Array<{ id: string; name: string }>;
  onTaskClick: (task: TaskForMap) => void;
  onAddCleaning: (propertyId: string, date: Timestamp) => void;
  onPropertyClick: (propertyId: string) => void;
}

type FilterType = 'all' | 'draft' | 'open' | 'in_progress' | 'completed';

// 下書き編集モーダル
interface DraftEditModalProps {
  task: TaskForMap;
  onClose: () => void;
  onSave: (task: TaskForMap, updates: { cleaningStartTime: string; amount: number }) => Promise<void>;
  onPublish: (task: TaskForMap) => Promise<void>;
}

function DraftEditModal({ task, onClose, onSave, onPublish }: DraftEditModalProps) {
  const [cleaningStartTime, setCleaningStartTime] = useState(task.cleaningStartTime || '11:00');
  const [amount, setAmount] = useState(task.pricing?.amount || 5000);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // 緊急モード判定
  const marketAvg = task.marketAverage || Math.round((task.pricing?.amount || 5000) * 0.85);
  const emergencyThreshold = Math.ceil(marketAvg * 1.5);
  const isEmergencyPrice = amount >= emergencyThreshold;

  // チェックアウト時刻までの時間を計算
  const getHoursUntilCheckout = () => {
    if (!task.scheduledDate?.seconds || !task.checkoutTime) return null;
    const taskDate = new Date(task.scheduledDate.seconds * 1000);
    const [hours, minutes] = task.checkoutTime.split(':').map(Number);
    if (isNaN(hours) || isNaN(minutes)) return null;
    taskDate.setHours(hours, minutes, 0, 0);
    const now = new Date();
    return Math.max(0, (taskDate.getTime() - now.getTime()) / (1000 * 60 * 60));
  };
  const hoursUntilCheckout = getHoursUntilCheckout();
  const isUrgentTiming = hoursUntilCheckout !== null && hoursUntilCheckout <= 3 && hoursUntilCheckout > 0;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(task, { cleaningStartTime, amount });
      onClose();
    } catch (error) {
      alert('保存に失敗しました');
    }
    setSaving(false);
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      await onSave(task, { cleaningStartTime, amount });
      await onPublish(task);
      onClose();
    } catch (error) {
      alert('公開に失敗しました');
    }
    setPublishing(false);
  };

  const scheduledDate = task.scheduledDate?.seconds
    ? new Date(task.scheduledDate.seconds * 1000).toLocaleDateString('ja-JP', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'short',
      })
    : '';

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="p-4 border-b flex items-center justify-between">
          <h3 className="font-bold text-lg">清掃タスクを編集</h3>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* 日付表示 */}
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-sm text-gray-500">清掃日</p>
            <p className="font-bold text-gray-800">{scheduledDate}</p>
            <p className="text-sm text-gray-600 mt-1">C/O {task.checkoutTime}</p>
          </div>

          {/* 清掃開始時間 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              清掃開始時間
            </label>
            <select
              value={cleaningStartTime}
              onChange={(e) => setCleaningStartTime(e.target.value)}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            >
              {['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'].map((time) => (
                <option key={time} value={time}>
                  {time}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-500 mt-1">
              クルーはこの時間以降に到着します
            </p>
          </div>

          {/* 報酬金額 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              清掃報酬
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">¥</span>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                min={1000}
                step={500}
                className={`w-full pl-8 pr-4 py-3 border rounded-lg focus:ring-2 focus:border-transparent ${
                  isUrgentTiming && isEmergencyPrice
                    ? 'border-red-400 focus:ring-red-400'
                    : 'border-gray-300 focus:ring-emerald-500'
                }`}
              />
            </div>
            <p className="text-xs text-gray-500 mt-1">
              地域相場: ¥{marketAvg.toLocaleString()}
            </p>
          </div>

          {/* 緊急モード案内 - チェックアウト3時間以内 */}
          {isUrgentTiming && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
              <div className="flex items-start gap-2">
                <span className="text-lg">🚨</span>
                <div className="flex-1">
                  <p className="text-sm font-bold text-red-700">緊急モードが利用可能</p>
                  <p className="text-xs text-red-600 mt-1">
                    チェックアウトまであと<span className="font-bold">{Math.floor(hoursUntilCheckout!)}時間{Math.round((hoursUntilCheckout! % 1) * 60)}分</span>
                  </p>
                  <p className="text-xs text-gray-600 mt-1">
                    <span className="font-bold text-red-600">¥{emergencyThreshold.toLocaleString()}以上</span>で募集すると、
                    マップ上で目立つ赤い点滅表示になり、クルーに見つかりやすくなります。
                  </p>
                </div>
              </div>
              <div className="flex gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => setAmount(task.pricing?.amount || 5000)}
                  className={`flex-1 py-1.5 text-xs rounded-lg border transition-colors ${
                    !isEmergencyPrice
                      ? 'bg-gray-200 border-gray-300 text-gray-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  通常料金
                </button>
                <button
                  type="button"
                  onClick={() => setAmount(emergencyThreshold)}
                  className={`flex-1 py-1.5 text-xs rounded-lg border transition-colors ${
                    isEmergencyPrice
                      ? 'bg-red-500 border-red-500 text-white'
                      : 'bg-white border-red-300 text-red-600 hover:bg-red-50'
                  }`}
                >
                  🚨 緊急 ¥{emergencyThreshold.toLocaleString()}
                </button>
              </div>
              {isEmergencyPrice && (
                <p className="text-xs text-red-600 mt-2 font-medium text-center">
                  ✓ 緊急モードで募集されます
                </p>
              )}
            </div>
          )}
        </div>

        <div className="p-4 border-t flex gap-3">
          <button
            onClick={handleSave}
            disabled={saving || publishing}
            className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存のみ'}
          </button>
          <button
            onClick={handlePublish}
            disabled={saving || publishing}
            className={`flex-1 py-3 text-white font-bold rounded-lg disabled:opacity-50 ${
              isUrgentTiming && isEmergencyPrice
                ? 'bg-red-500 hover:bg-red-600'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {publishing ? '公開中...' : isUrgentTiming && isEmergencyPrice ? '🚨 緊急募集開始' : '保存して募集開始'}
          </button>
        </div>
      </div>
    </div>
  );
}

// タスクステータスの設定
const STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; bgColor: string; dotColor: string }> = {
  draft: { label: '下書き', color: 'text-gray-700', bgColor: 'bg-gray-100', dotColor: 'bg-gray-400' },
  open: { label: '募集中', color: 'text-blue-700', bgColor: 'bg-blue-100', dotColor: 'bg-blue-500' },
  matched: { label: 'マッチ', color: 'text-green-700', bgColor: 'bg-green-100', dotColor: 'bg-green-500' },
  in_progress: { label: '清掃中', color: 'text-yellow-700', bgColor: 'bg-yellow-100', dotColor: 'bg-yellow-500' },
  reviewing: { label: 'レビュー', color: 'text-purple-700', bgColor: 'bg-purple-100', dotColor: 'bg-purple-500' },
  completed: { label: '完了', color: 'text-emerald-700', bgColor: 'bg-emerald-100', dotColor: 'bg-emerald-500' },
  cancelled: { label: 'キャンセル', color: 'text-red-700', bgColor: 'bg-red-100', dotColor: 'bg-red-500' },
};

export function ScheduleView({
  tasks,
  reservations: _reservations,
  properties,
  onTaskClick,
  onAddCleaning: _onAddCleaning,
  onPropertyClick: _onPropertyClick,
}: ScheduleViewProps) {
  const [filter, setFilter] = useState<FilterType>('all');
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<TaskForMap | null>(null);
  const [updatingPriceTaskId, setUpdatingPriceTaskId] = useState<string | null>(null);
  const [priceUpdateResult, setPriceUpdateResult] = useState<{ taskId: string; prev: number; next: number } | null>(null);

  const getPropertyName = (propertyId: string) => {
    return properties.find(p => p.id === propertyId)?.name || '物件';
  };

  // 最新相場を適用
  const handleApplyLatestPrice = useCallback(async (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setUpdatingPriceTaskId(taskId);
    setPriceUpdateResult(null);

    try {
      const result = await applyLatestPriceToTask(taskId);
      setPriceUpdateResult({
        taskId,
        prev: result.previousPrice,
        next: result.newPrice,
      });
      // 3秒後に結果表示をクリア
      setTimeout(() => setPriceUpdateResult(null), 3000);
    } catch (error) {
      console.error('Failed to apply latest price:', error);
      alert('価格の更新に失敗しました');
    } finally {
      setUpdatingPriceTaskId(null);
    }
  }, []);

  // タスクをフィルタリング
  const filteredTasks = useMemo(() => {
    let result = [...tasks];

    // ステータスフィルター
    if (filter === 'draft') {
      result = result.filter(t => t.status === 'draft');
    } else if (filter === 'open') {
      result = result.filter(t => t.status === 'open' || t.status === 'matched');
    } else if (filter === 'in_progress') {
      result = result.filter(t => t.status === 'in_progress' || t.status === 'reviewing');
    } else if (filter === 'completed') {
      result = result.filter(t => t.status === 'completed');
    }

    // 物件フィルター
    if (selectedPropertyFilter) {
      result = result.filter(t => t.propertyId === selectedPropertyFilter);
    }

    // 日付でソート（新しい順）
    result.sort((a, b) => {
      const dateA = a.scheduledDate?.seconds || 0;
      const dateB = b.scheduledDate?.seconds || 0;
      return dateA - dateB;
    });

    return result;
  }, [tasks, filter, selectedPropertyFilter]);

  // 日付でグループ化
  const groupedTasks = useMemo(() => {
    const groups: { date: string; label: string; tasks: TaskForMap[] }[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    filteredTasks.forEach(task => {
      if (!task.scheduledDate?.seconds) return;
      const taskDate = new Date(task.scheduledDate.seconds * 1000);
      taskDate.setHours(0, 0, 0, 0);

      const dateKey = taskDate.toISOString().split('T')[0];

      // 日付ラベルを生成
      const diffDays = Math.floor((taskDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      let label: string;
      if (diffDays === 0) {
        label = '今日';
      } else if (diffDays === 1) {
        label = '明日';
      } else if (diffDays === -1) {
        label = '昨日';
      } else if (diffDays > 1 && diffDays <= 7) {
        label = `${diffDays}日後`;
      } else if (diffDays < -1 && diffDays >= -7) {
        label = `${Math.abs(diffDays)}日前`;
      } else {
        label = taskDate.toLocaleDateString('ja-JP', {
          month: 'numeric',
          day: 'numeric',
          weekday: 'short',
        });
      }

      const existingGroup = groups.find(g => g.date === dateKey);
      if (existingGroup) {
        existingGroup.tasks.push(task);
      } else {
        groups.push({ date: dateKey, label, tasks: [task] });
      }
    });

    return groups;
  }, [filteredTasks]);

  // 統計
  const stats = useMemo(() => ({
    draft: tasks.filter(t => t.status === 'draft').length,
    open: tasks.filter(t => t.status === 'open' || t.status === 'matched').length,
    inProgress: tasks.filter(t => t.status === 'in_progress' || t.status === 'reviewing').length,
    completed: tasks.filter(t => t.status === 'completed').length,
    total: tasks.length,
  }), [tasks]);

  // 一括公開
  const handleBulkPublish = async () => {
    const draftTasks = tasks.filter(t => t.status === 'draft');
    if (draftTasks.length === 0) return;

    if (!confirm(`${draftTasks.length}件の下書きを一括で募集開始しますか？`)) return;

    try {
      const { updateDoc, doc } = await import('firebase/firestore');
      const { db } = await import('@/lib/firebase');

      await Promise.all(
        draftTasks.map(task =>
          updateDoc(doc(db, 'tasks', task.id), {
            status: 'open',
            updatedAt: new Date(),
          })
        )
      );

      alert(`${draftTasks.length}件の募集を開始しました`);
    } catch (error) {
      console.error('Failed to bulk publish:', error);
      alert('一括公開に失敗しました');
    }
  };

  // 個別公開
  const handlePublishTask = async (task: TaskForMap) => {
    try {
      const { updateDoc, doc } = await import('firebase/firestore');
      const { db } = await import('@/lib/firebase');
      await updateDoc(doc(db, 'tasks', task.id), {
        status: 'open',
        updatedAt: new Date(),
      });
    } catch (error) {
      console.error('Failed to publish task:', error);
      throw error;
    }
  };

  // 下書きタスクの保存
  const handleSaveDraft = async (task: TaskForMap, updates: { cleaningStartTime: string; amount: number }) => {
    try {
      const { updateDoc, doc } = await import('firebase/firestore');
      const { db } = await import('@/lib/firebase');
      await updateDoc(doc(db, 'tasks', task.id), {
        cleaningStartTime: updates.cleaningStartTime,
        'pricing.amount': updates.amount,
        updatedAt: new Date(),
      });
    } catch (error) {
      console.error('Failed to save draft:', error);
      throw error;
    }
  };

  const formatTime = (time: string | undefined) => time || '';

  return (
    <div className="h-full w-full flex flex-col bg-gray-50">
      {/* フィルターバー */}
      <div className="shrink-0 bg-white border-b px-4 py-3 space-y-3 z-10">
        {/* ステータスフィルター */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              filter === 'all'
                ? 'bg-emerald-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            全て ({stats.total})
          </button>
          <button
            onClick={() => setFilter('draft')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              filter === 'draft'
                ? 'bg-emerald-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${filter === 'draft' ? 'bg-white' : 'bg-gray-400'}`}></div>
            下書き ({stats.draft})
          </button>
          <button
            onClick={() => setFilter('open')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              filter === 'open'
                ? 'bg-emerald-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${filter === 'open' ? 'bg-white' : 'bg-blue-500'}`}></div>
            募集中 ({stats.open})
          </button>
          <button
            onClick={() => setFilter('in_progress')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              filter === 'in_progress'
                ? 'bg-emerald-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${filter === 'in_progress' ? 'bg-white' : 'bg-yellow-500'}`}></div>
            進行中 ({stats.inProgress})
          </button>
          <button
            onClick={() => setFilter('completed')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
              filter === 'completed'
                ? 'bg-emerald-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${filter === 'completed' ? 'bg-white' : 'bg-emerald-500'}`}></div>
            完了 ({stats.completed})
          </button>
        </div>

        {/* 物件フィルター + 一括公開ボタン */}
        <div className="flex items-center gap-2">
          <select
            value={selectedPropertyFilter || ''}
            onChange={(e) => setSelectedPropertyFilter(e.target.value || null)}
            className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">全ての物件</option>
            {properties.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          {stats.draft > 0 && (
            <button
              onClick={handleBulkPublish}
              className="shrink-0 px-4 py-1.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors"
            >
              一括公開 ({stats.draft})
            </button>
          )}
        </div>
      </div>

      {/* タイムラインコンテンツ */}
      <div className="flex-1 overflow-y-auto p-4 pb-24">
        {groupedTasks.length === 0 ? (
          <div className="text-center py-12">
            <svg className="w-16 h-16 mx-auto text-gray-300 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
            </svg>
            <p className="text-gray-500">
              {filter === 'all' && 'タスクがありません'}
              {filter === 'draft' && '下書きタスクはありません'}
              {filter === 'open' && '募集中のタスクはありません'}
              {filter === 'in_progress' && '進行中のタスクはありません'}
              {filter === 'completed' && '完了したタスクはありません'}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {groupedTasks.map(group => (
              <div key={group.date}>
                {/* 日付ヘッダー */}
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
                  <h3 className="text-sm font-bold text-gray-700">{group.label}</h3>
                  <span className="text-xs text-gray-400">
                    ({group.tasks.length}件)
                  </span>
                </div>

                {/* タスクリスト */}
                <div className="space-y-2 ml-1 pl-3 border-l-2 border-gray-200">
                  {group.tasks.map(task => {
                    const statusConfig = STATUS_CONFIG[task.status];

                    return (
                      <div
                        key={task.id}
                        className={`rounded-xl p-4 shadow-sm hover:shadow-md transition-shadow cursor-pointer relative ${
                          task.is_emergency
                            ? 'bg-red-50 border-2 border-red-400 animate-emergency-border-pulse'
                            : 'bg-white'
                        }`}
                        onClick={() => onTaskClick(task)}
                      >
                        {/* ステータスドット */}
                        <div className={`absolute -left-[11px] top-5 w-3 h-3 rounded-full ${
                          task.is_emergency ? 'bg-red-500 animate-pulse' : statusConfig.dotColor
                        } border-2 border-white`}></div>

                        <div className="flex items-start justify-between">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <h4 className="font-bold text-gray-800 truncate">
                                {getPropertyName(task.propertyId)}
                              </h4>
                              {task.is_emergency ? (
                                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-red-600 text-white flex items-center gap-1">
                                  🚨 緊急募集
                                </span>
                              ) : (
                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusConfig.bgColor} ${statusConfig.color}`}>
                                  {statusConfig.label}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3 text-sm text-gray-600 mt-1">
                              {task.checkoutTime && (
                                <span className="flex items-center gap-1">
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
                                  </svg>
                                  C/O {formatTime(task.checkoutTime)}
                                </span>
                              )}
                              {task.cleaningStartTime && (
                                <span className="flex items-center gap-1 text-emerald-600">
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/>
                                    <circle cx="12" cy="12" r="4"/>
                                  </svg>
                                  清掃 {formatTime(task.cleaningStartTime)}
                                </span>
                              )}
                            </div>

                            {task.assignedCrewId && (
                              <div className="flex items-center gap-1 mt-2 text-sm text-green-600">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
                                </svg>
                                クルー担当中
                              </div>
                            )}
                          </div>

                          <div className="text-right ml-3 shrink-0">
                            <p className={`text-lg font-bold ${task.is_emergency ? 'text-red-600' : 'text-emerald-600'}`}>
                              ¥{task.pricing.amount.toLocaleString()}
                              {task.is_emergency && task.marketAverage && (
                                <span className="block text-xs text-red-500 font-normal">
                                  +{Math.round((task.pricing.amount / task.marketAverage - 1) * 100)}% 相場
                                </span>
                              )}
                            </p>

                            {/* 価格更新結果の表示 */}
                            {priceUpdateResult?.taskId === task.id && (
                              <p className="text-xs text-blue-600 mt-1">
                                ¥{priceUpdateResult.prev.toLocaleString()} → ¥{priceUpdateResult.next.toLocaleString()}
                              </p>
                            )}

                            {/* 最新相場に更新ボタン (draft/open のみ) */}
                            {(task.status === 'draft' || task.status === 'open') && (
                              <button
                                onClick={(e) => handleApplyLatestPrice(task.id, e)}
                                disabled={updatingPriceTaskId === task.id}
                                className="mt-1 px-2 py-1 text-xs text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded transition-colors disabled:opacity-50"
                              >
                                {updatingPriceTaskId === task.id ? '更新中...' : '最新相場に更新'}
                              </button>
                            )}

                            {task.status === 'draft' && (
                              <div className="mt-2 flex gap-2">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingTask(task);
                                  }}
                                  className="px-3 py-1.5 border border-gray-300 text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-50 transition-colors"
                                >
                                  編集
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingTask(task);
                                  }}
                                  className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg hover:bg-emerald-700 transition-colors"
                                >
                                  募集開始
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 下書き編集モーダル */}
      {editingTask && (
        <DraftEditModal
          task={editingTask}
          onClose={() => setEditingTask(null)}
          onSave={handleSaveDraft}
          onPublish={handlePublishTask}
        />
      )}
    </div>
  );
}
