import { useState, useMemo, useCallback } from 'react';
import type { TaskForMap, Reservation, TaskStatus } from '@/types';
import { Timestamp } from 'firebase/firestore';
import { applyLatestPriceToTask } from '@/lib/functions';
import { getPriceRatingFromAmount } from '@/components/crew/PriceRating';
import { ManualTaskCreateModal } from './ManualTaskCreateModal';

// 報酬ランクに応じた金額の色
// グレー（★1-2）、グリーン（★3）、ディープブルー（★4）、ゴールド（★5）
function getPriceColorClass(rating: number): string {
  switch (rating) {
    case 5: return 'text-amber-500'; // ゴールド
    case 4: return 'text-indigo-600'; // ディープブルー（ハイグレード感）
    case 3: return 'text-emerald-600'; // グリーン（ブランドカラー）
    case 2:
    case 1:
    default: return 'text-slate-500'; // グレー
  }
}

// 手動タスク作成用の物件データ（位置情報含む）
interface PropertyForTaskCreate {
  id: string;
  name: string;
  location: { latitude: number; longitude: number } | { _lat: number; _long: number };
  photos?: Array<{ url: string }>;
  settings?: {
    defaultCheckoutTime?: string;
    cleaningStartTime?: string;
    defaultCleaningFee?: number;
    requires_photo_report?: boolean;
  };
}

interface ScheduleViewProps {
  tasks: TaskForMap[];
  reservations: Reservation[];
  properties: Array<{ id: string; name: string; photos?: string[] }>;
  fullProperties?: PropertyForTaskCreate[]; // 手動タスク作成用
  onTaskClick: (task: TaskForMap, reportOnly?: boolean) => void;
  onAddCleaning: (propertyId: string, date: Timestamp) => void;
  onPropertyClick: (propertyId: string) => void;
  onTaskCreated?: () => void; // タスク作成成功時のコールバック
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
            <div className="flex gap-2">
              {/* 時 */}
              <select
                value={cleaningStartTime.split(':')[0]}
                onChange={(e) => {
                  const minute = cleaningStartTime.split(':')[1] || '00';
                  setCleaningStartTime(`${e.target.value}:${minute}`);
                }}
                className="flex-1 px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-center"
              >
                {['09', '10', '11', '12', '13', '14', '15', '16', '17', '18'].map((hour) => (
                  <option key={hour} value={hour}>
                    {hour}時
                  </option>
                ))}
              </select>
              <span className="flex items-center text-gray-500 font-medium">:</span>
              {/* 分 */}
              <select
                value={cleaningStartTime.split(':')[1] || '00'}
                onChange={(e) => {
                  const hour = cleaningStartTime.split(':')[0] || '11';
                  setCleaningStartTime(`${hour}:${e.target.value}`);
                }}
                className="flex-1 px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent text-center"
              >
                {['00', '10', '20', '30', '40', '50'].map((minute) => (
                  <option key={minute} value={minute}>
                    {minute}分
                  </option>
                ))}
              </select>
            </div>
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
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={amount === 0 ? '' : amount.toString()}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9]/g, '');
                  setAmount(val ? parseInt(val, 10) : 0);
                }}
                placeholder="0"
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
                <svg className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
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
                  <span className="flex items-center gap-0.5"><svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg> 緊急 ¥{emergencyThreshold.toLocaleString()}</span>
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
          {task.status === 'open' ? (
            /* 募集中タスクの場合: 保存ボタンのみ */
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 py-3 bg-emerald-600 text-white font-bold rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? '保存中...' : '変更を保存'}
            </button>
          ) : (
            /* 下書きタスクの場合: 保存のみ + 募集開始 */
            <>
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
                {publishing ? '公開中...' : isUrgentTiming && isEmergencyPrice ? (<span className="flex items-center gap-1"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>緊急募集開始</span>) : '保存して募集開始'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// タスクステータスの設定
const STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; bgColor: string; dotColor: string }> = {
  draft: { label: '下書き', color: 'text-gray-700', bgColor: 'bg-gray-100', dotColor: 'bg-gray-400' },
  open: { label: '募集中', color: 'text-[#00BF00]', bgColor: 'bg-[#00BF00]/10', dotColor: 'bg-[#00BF00]' },
  matched: { label: '確定', color: 'text-teal-700', bgColor: 'bg-teal-100', dotColor: 'bg-teal-500' },
  in_progress: { label: '清掃中', color: 'text-blue-700', bgColor: 'bg-blue-100', dotColor: 'bg-blue-500' },
  reviewing: { label: 'レビュー', color: 'text-purple-700', bgColor: 'bg-purple-100', dotColor: 'bg-purple-500' },
  completed: { label: '完了', color: 'text-orange-700', bgColor: 'bg-orange-100', dotColor: 'bg-orange-500' },
  cancelled: { label: 'キャンセル', color: 'text-red-700', bgColor: 'bg-red-100', dotColor: 'bg-red-500' },
};

export function ScheduleView({
  tasks,
  reservations: _reservations,
  properties,
  fullProperties,
  onTaskClick,
  onAddCleaning: _onAddCleaning,
  onPropertyClick: _onPropertyClick,
  onTaskCreated,
}: ScheduleViewProps) {
  const [filter, setFilter] = useState<FilterType>('all');
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<TaskForMap | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // 一括操作用の状態
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUpdatingMarketPrices, setIsUpdatingMarketPrices] = useState(false);
  const [bulkActionModal, setBulkActionModal] = useState<{
    type: 'delete' | 'publish' | 'unpublish';
    count: number;
    warningCount?: number; // 削除できないタスクの数
  } | null>(null);

  const getProperty = (propertyId: string) => {
    const prop = properties.find(p => p.id === propertyId);
    return {
      name: prop?.name || '物件',
      photo: prop?.photos?.[0] || null,
    };
  };

  // タスクをフィルタリング
  const filteredTasks = useMemo(() => {
    let result = [...tasks];

    // ステータスフィルター
    if (filter === 'draft') {
      result = result.filter(t => t.status === 'draft');
    } else if (filter === 'open') {
      result = result.filter(t => t.status === 'open');
    } else if (filter === 'in_progress') {
      // マッチ済み、清掃中、レビュー中は全て「進行中」タブに表示
      result = result.filter(t => t.status === 'matched' || t.status === 'in_progress' || t.status === 'reviewing');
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

  // 一括相場更新
  const handleBulkUpdateMarketPrices = useCallback(async () => {
    // draft/open のタスクのみ対象
    const targetTasks = filteredTasks.filter(t => t.status === 'draft' || t.status === 'open');
    if (targetTasks.length === 0) {
      alert('相場更新対象のタスク（下書き・募集中）がありません');
      return;
    }

    setIsUpdatingMarketPrices(true);
    let successCount = 0;
    let failCount = 0;

    try {
      // 並列で更新（5件ずつバッチ処理）
      const batchSize = 5;
      for (let i = 0; i < targetTasks.length; i += batchSize) {
        const batch = targetTasks.slice(i, i + batchSize);
        const results = await Promise.allSettled(
          batch.map(task => applyLatestPriceToTask(task.id))
        );
        results.forEach(result => {
          if (result.status === 'fulfilled') {
            successCount++;
          } else {
            failCount++;
          }
        });
      }

      if (failCount === 0) {
        alert(`✅ ${successCount}件の相場を更新しました`);
      } else {
        alert(`${successCount}件成功、${failCount}件失敗`);
      }
    } catch (error) {
      console.error('Failed to bulk update market prices:', error);
      alert('相場更新に失敗しました');
    } finally {
      setIsUpdatingMarketPrices(false);
    }
  }, [filteredTasks]);

  // 日付でグループ化
  const groupedTasks = useMemo(() => {
    const groups: { date: string; label: string; tasks: TaskForMap[] }[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    filteredTasks.forEach(task => {
      let taskDate: Date;
      let dateKey: string;
      let label: string;

      if (task.scheduledDate?.seconds) {
        taskDate = new Date(task.scheduledDate.seconds * 1000);
        taskDate.setHours(0, 0, 0, 0);
        dateKey = taskDate.toISOString().split('T')[0];

        // 日付ラベルを生成
        const diffDays = Math.floor((taskDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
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
      } else {
        // scheduledDateがないタスクは「日付未設定」グループに
        dateKey = 'no-date';
        label = '日付未設定';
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
    open: tasks.filter(t => t.status === 'open').length,
    inProgress: tasks.filter(t => t.status === 'matched' || t.status === 'in_progress' || t.status === 'reviewing').length,
    completed: tasks.filter(t => t.status === 'completed').length,
    total: tasks.length,
  }), [tasks]);

  // タスク選択のトグル
  const toggleTaskSelection = useCallback((taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedTaskIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(taskId)) {
        newSet.delete(taskId);
      } else {
        newSet.add(taskId);
      }
      return newSet;
    });
  }, []);

  // 全選択/全解除
  const toggleSelectAll = useCallback(() => {
    if (selectedTaskIds.size === filteredTasks.length && filteredTasks.length > 0) {
      // 全解除
      setSelectedTaskIds(new Set());
    } else {
      // 全選択
      setSelectedTaskIds(new Set(filteredTasks.map(t => t.id)));
    }
  }, [filteredTasks, selectedTaskIds.size]);

  // 選択中のタスクの統計
  const selectedStats = useMemo(() => {
    const selectedTasks = tasks.filter(t => selectedTaskIds.has(t.id));
    // 削除可能: draft, open, または completed（支払い完了後）
    const deletable = selectedTasks.filter(t =>
      t.status === 'draft' ||
      t.status === 'open' ||
      (t.status === 'completed' && t.payment?.capturedAt)
    );
    // 削除不可: matched, in_progress, reviewing, または completed（支払い前）
    const nonDeletable = selectedTasks.filter(t =>
      t.status === 'matched' ||
      t.status === 'in_progress' ||
      t.status === 'reviewing' ||
      (t.status === 'completed' && !t.payment?.capturedAt)
    );
    return {
      total: selectedTasks.length,
      draft: selectedTasks.filter(t => t.status === 'draft').length,
      open: selectedTasks.filter(t => t.status === 'open').length,
      deletable: deletable.length,
      nonDeletable: nonDeletable.length,
    };
  }, [tasks, selectedTaskIds]);

  // モーダルを開く
  const openBulkActionModal = useCallback((type: 'delete' | 'publish' | 'unpublish') => {
    if (selectedTaskIds.size === 0) return;

    let count = selectedTaskIds.size;
    let warningCount: number | undefined;

    if (type === 'publish') {
      count = selectedStats.draft;
      if (count === 0) {
        alert('選択中に下書きタスクがありません');
        return;
      }
    } else if (type === 'unpublish') {
      count = selectedStats.open;
      if (count === 0) {
        alert('選択中に募集中タスクがありません');
        return;
      }
    } else if (type === 'delete') {
      // 削除可能なタスクのみカウント
      count = selectedStats.deletable;
      warningCount = selectedStats.nonDeletable;

      if (count === 0) {
        alert('選択中のタスクは削除できません。\n進行中（確定・清掃中・レビュー中）のタスクや、支払い処理中の完了タスクは削除できません。');
        return;
      }
    }

    setBulkActionModal({ type, count, warningCount });
  }, [selectedTaskIds.size, selectedStats]);

  // 一括削除を実行（削除可能なタスクのみ）
  const executeBulkDelete = async () => {
    setIsProcessing(true);
    try {
      const { deleteDoc, doc } = await import('firebase/firestore');
      const { db } = await import('@/lib/firebase');

      // 削除可能なタスクのみ抽出
      const deletableTaskIds = tasks
        .filter(t => selectedTaskIds.has(t.id))
        .filter(t =>
          t.status === 'draft' ||
          t.status === 'open' ||
          (t.status === 'completed' && t.payment?.capturedAt)
        )
        .map(t => t.id);

      await Promise.all(
        deletableTaskIds.map(taskId =>
          deleteDoc(doc(db, 'tasks', taskId))
        )
      );

      setSelectedTaskIds(new Set());
      setBulkActionModal(null);
    } catch (error) {
      console.error('Failed to bulk delete:', error);
      alert('一括削除に失敗しました');
    } finally {
      setIsProcessing(false);
    }
  };

  // 一括募集を実行（選択中の下書きのみ）
  const executeBulkPublish = async () => {
    setIsProcessing(true);
    try {
      const { updateDoc, doc } = await import('firebase/firestore');
      const { db } = await import('@/lib/firebase');

      const draftTaskIds = tasks
        .filter(t => selectedTaskIds.has(t.id) && t.status === 'draft')
        .map(t => t.id);

      await Promise.all(
        draftTaskIds.map(taskId =>
          updateDoc(doc(db, 'tasks', taskId), {
            status: 'open',
            updatedAt: new Date(),
          })
        )
      );

      setSelectedTaskIds(new Set());
      setBulkActionModal(null);
    } catch (error) {
      console.error('Failed to bulk publish:', error);
      alert('一括募集に失敗しました');
    } finally {
      setIsProcessing(false);
    }
  };

  // 一括募集停止を実行（選択中の募集中のみ）
  const executeBulkUnpublish = async () => {
    setIsProcessing(true);
    try {
      const { updateDoc, doc } = await import('firebase/firestore');
      const { db } = await import('@/lib/firebase');

      const openTaskIds = tasks
        .filter(t => selectedTaskIds.has(t.id) && t.status === 'open')
        .map(t => t.id);

      await Promise.all(
        openTaskIds.map(taskId =>
          updateDoc(doc(db, 'tasks', taskId), {
            status: 'draft',
            updatedAt: new Date(),
          })
        )
      );

      setSelectedTaskIds(new Set());
      setBulkActionModal(null);
    } catch (error) {
      console.error('Failed to bulk unpublish:', error);
      alert('一括募集停止に失敗しました');
    } finally {
      setIsProcessing(false);
    }
  };

  // 確認モーダルのOKボタン処理
  const handleBulkActionConfirm = useCallback(async () => {
    if (!bulkActionModal) return;

    switch (bulkActionModal.type) {
      case 'delete':
        await executeBulkDelete();
        break;
      case 'publish':
        await executeBulkPublish();
        break;
      case 'unpublish':
        await executeBulkUnpublish();
        break;
    }
  }, [bulkActionModal]);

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

      // marketAverageがあればpriceRatingを再計算
      const marketRef = (task as any).marketAverage || (task as any).aiSuggestedPrice;
      const priceRating = marketRef && marketRef > 0
        ? getPriceRatingFromAmount(updates.amount, marketRef)
        : undefined;

      // priceRatingが計算できた場合のみ含める
      if (priceRating !== undefined) {
        await updateDoc(doc(db, 'tasks', task.id), {
          cleaningStartTime: updates.cleaningStartTime,
          'pricing.amount': updates.amount,
          priceRating,
          updatedAt: new Date(),
        });
      } else {
        await updateDoc(doc(db, 'tasks', task.id), {
          cleaningStartTime: updates.cleaningStartTime,
          'pricing.amount': updates.amount,
          updatedAt: new Date(),
        });
      }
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
            <div className={`w-2 h-2 rounded-full ${filter === 'open' ? 'bg-white' : 'bg-[#00BF00]'}`}></div>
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
            <div className={`w-2 h-2 rounded-full ${filter === 'in_progress' ? 'bg-white' : 'bg-blue-500'}`}></div>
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
            <div className={`w-2 h-2 rounded-full ${filter === 'completed' ? 'bg-white' : 'bg-orange-500'}`}></div>
            完了 ({stats.completed})
          </button>
        </div>

        {/* 一括操作ボタン */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* 全選択ボタン */}
          <button
            onClick={toggleSelectAll}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedTaskIds.size > 0 && selectedTaskIds.size === filteredTasks.length
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              {selectedTaskIds.size > 0 && selectedTaskIds.size === filteredTasks.length ? (
                <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              ) : (
                <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              )}
            </svg>
            全選択
          </button>

          {/* 募集ボタン */}
          <button
            onClick={() => openBulkActionModal('publish')}
            disabled={selectedTaskIds.size === 0 || selectedStats.draft === 0}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedTaskIds.size > 0 && selectedStats.draft > 0
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
            }`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/>
            </svg>
            募集
            {selectedStats.draft > 0 && <span className="text-xs opacity-80">({selectedStats.draft})</span>}
          </button>

          {/* 募集停止ボタン */}
          <button
            onClick={() => openBulkActionModal('unpublish')}
            disabled={selectedTaskIds.size === 0 || selectedStats.open === 0}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedTaskIds.size > 0 && selectedStats.open > 0
                ? 'bg-orange-500 text-white hover:bg-orange-600'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
            }`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"/>
            </svg>
            募集停止
            {selectedStats.open > 0 && <span className="text-xs opacity-80">({selectedStats.open})</span>}
          </button>

          {/* ゴミ箱ボタン */}
          <button
            onClick={() => openBulkActionModal('delete')}
            disabled={selectedTaskIds.size === 0 || selectedStats.deletable === 0}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              selectedTaskIds.size > 0 && selectedStats.deletable > 0
                ? 'bg-red-100 text-red-600 hover:bg-red-200'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
            }`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            削除
            {selectedTaskIds.size > 0 && (
              <span className="text-xs">
                ({selectedStats.deletable}{selectedStats.nonDeletable > 0 && `/${selectedTaskIds.size}`})
              </span>
            )}
          </button>

          {/* 相場更新ボタン */}
          <button
            onClick={handleBulkUpdateMarketPrices}
            disabled={isUpdatingMarketPrices}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 ${
              isUpdatingMarketPrices
                ? 'bg-blue-100 text-blue-400 cursor-wait'
                : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
            }`}
          >
            <svg className={`w-4 h-4 ${isUpdatingMarketPrices ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            {isUpdatingMarketPrices ? '更新中...' : '相場更新'}
          </button>

          {/* 選択解除ボタン */}
          {selectedTaskIds.size > 0 && (
            <button
              onClick={() => setSelectedTaskIds(new Set())}
              className="shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 bg-gray-200 text-gray-700 hover:bg-gray-300"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M6 18L18 6M6 6l12 12" />
              </svg>
              選択解除
              <span className="text-xs">({selectedTaskIds.size})</span>
            </button>
          )}
        </div>

        {/* 物件フィルター */}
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
                    const property = getProperty(task.propertyId);
                    const isSelected = selectedTaskIds.has(task.id);

                    return (
                      <div
                        key={task.id}
                        className={`rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-all cursor-pointer relative ${
                          task.is_emergency
                            ? 'bg-red-50 ring-2 ring-red-400 animate-emergency-border-pulse'
                            : task.status === 'in_progress'
                            ? 'bg-blue-50 ring-2 ring-blue-400 animate-cleaning-pulse'
                            : isSelected
                            ? 'bg-emerald-50 ring-2 ring-emerald-500'
                            : 'bg-white ring-1 ring-gray-200 hover:ring-gray-300'
                        }`}
                        onClick={(e) => {
                          // カードタップで選択をトグル
                          toggleTaskSelection(task.id, e);
                        }}
                      >
                        {/* ステータスドット */}
                        <div className={`absolute -left-[11px] top-6 w-3 h-3 rounded-full ${
                          task.is_emergency ? 'bg-red-500 animate-pulse' : statusConfig.dotColor
                        } border-2 border-white z-10`}></div>

                        {/* 選択インジケーター */}
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center z-10">
                            <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path d="M5 13l4 4L19 7" />
                            </svg>
                          </div>
                        )}

                        <div className="flex">
                          {/* サムネイル */}
                          <div className="w-20 h-20 shrink-0 bg-gray-100">
                            {property.photo ? (
                              <img
                                src={property.photo}
                                alt={property.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-400">
                                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                                  <path d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25"/>
                                </svg>
                              </div>
                            )}
                          </div>

                          {/* コンテンツ */}
                          <div className="flex-1 p-3 min-w-0">
                            {/* 上段: 物件名 + ステータス + 価格 */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <h4 className="font-bold text-gray-800 text-sm truncate leading-tight">
                                  {property.name}
                                </h4>
                                <div className="flex items-center gap-1.5 mt-1">
                                  {task.is_emergency ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white flex items-center gap-0.5">
                                      <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                                      緊急
                                    </span>
                                  ) : (
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${statusConfig.bgColor} ${statusConfig.color}`}>
                                      {statusConfig.label}
                                    </span>
                                  )}
                                  {task.assignedCrewId && (
                                    <span className="text-[10px] text-green-600 font-medium">担当中</span>
                                  )}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                {(() => {
                                  // marketAverage, aiSuggestedPrice, または priceRating から色を決定
                                  const marketRef = (task as any).marketAverage || (task as any).aiSuggestedPrice;
                                  const priceRating = task.priceRating || (marketRef && marketRef > 0
                                    ? getPriceRatingFromAmount(task.pricing.amount, marketRef)
                                    : 3);
                                  const priceColor = task.is_emergency ? 'text-red-600' : getPriceColorClass(priceRating);
                                  return (
                                    <p className={`text-base font-bold ${priceColor}`}>
                                      ¥{task.pricing.amount.toLocaleString()}
                                    </p>
                                  );
                                })()}
                              </div>
                            </div>

                            {/* 下段: 時間 + ボタン */}
                            <div className="flex items-center justify-between mt-2">
                              <div className="flex items-center gap-2 text-xs text-gray-500">
                                {task.checkoutTime && (
                                  <span>C/O {formatTime(task.checkoutTime)}</span>
                                )}
                                {task.cleaningStartTime && (
                                  <span className="text-emerald-600">清掃 {formatTime(task.cleaningStartTime)}</span>
                                )}
                              </div>
                              <div className="flex gap-2">
                                {/* 詳細/清掃レポートボタン */}
                                {task.status === 'in_progress' || task.status === 'reviewing' || task.status === 'completed' ? (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onTaskClick(task, true); // reportOnly mode
                                    }}
                                    className="px-3 py-1.5 bg-blue-500 text-white text-xs font-bold rounded-lg hover:bg-blue-600 transition-colors flex items-center gap-1"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                    </svg>
                                    清掃レポート
                                  </button>
                                ) : (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onTaskClick(task, false);
                                    }}
                                    className="px-2.5 py-1 text-gray-500 text-xs font-medium rounded hover:bg-gray-100 transition-colors"
                                  >
                                    詳細
                                  </button>
                                )}
                                {(task.status === 'draft' || task.status === 'open') && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingTask(task);
                                    }}
                                    className="px-2.5 py-1 border border-gray-300 text-gray-600 text-xs font-medium rounded hover:bg-gray-50 transition-colors"
                                  >
                                    編集
                                  </button>
                                )}
                                {task.status === 'draft' && (
                                  <button
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      try {
                                        await handlePublishTask(task);
                                      } catch {
                                        alert('募集開始に失敗しました');
                                      }
                                    }}
                                    className="px-2.5 py-1 bg-emerald-600 text-white text-xs font-medium rounded hover:bg-emerald-700 transition-colors"
                                  >
                                    募集開始
                                  </button>
                                )}
                              </div>
                            </div>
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

      {/* 一括操作確認モーダル */}
      {bulkActionModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setBulkActionModal(null)}>
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="p-6 text-center">
              {/* アイコン */}
              <div className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center mb-4 ${
                bulkActionModal.type === 'delete' ? 'bg-red-100' :
                bulkActionModal.type === 'publish' ? 'bg-emerald-100' :
                'bg-orange-100'
              }`}>
                {bulkActionModal.type === 'delete' && (
                  <svg className="w-8 h-8 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                )}
                {bulkActionModal.type === 'publish' && (
                  <svg className="w-8 h-8 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/>
                  </svg>
                )}
                {bulkActionModal.type === 'unpublish' && (
                  <svg className="w-8 h-8 text-orange-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"/>
                  </svg>
                )}
              </div>

              {/* 件数表示 */}
              <p className="text-2xl font-bold text-gray-800 mb-2">
                {bulkActionModal.count}件を選択
              </p>

              {/* 確認メッセージ */}
              <p className="text-gray-600 mb-4">
                {bulkActionModal.type === 'delete' && 'この操作は取り消せません。選択したタスクを削除してもよろしいですか？'}
                {bulkActionModal.type === 'publish' && '選択した下書きタスクを一括で募集開始してもよろしいですか？'}
                {bulkActionModal.type === 'unpublish' && '選択した募集中タスクを一括で募集停止（下書きに戻す）してもよろしいですか？'}
              </p>

              {/* 削除不可タスクの警告 */}
              {bulkActionModal.type === 'delete' && bulkActionModal.warningCount && bulkActionModal.warningCount > 0 && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 mb-4 text-left">
                  <p className="text-sm text-yellow-800">
                    <span className="font-bold">{bulkActionModal.warningCount}件</span>のタスクは削除できません
                  </p>
                  <p className="text-xs text-yellow-600 mt-1">
                    進行中（確定・清掃中・レビュー中）のタスクや、支払い処理中の完了タスクは削除できません。クルーへの支払い完了後に削除できます。
                  </p>
                </div>
              )}

              {/* ボタン */}
              <div className="flex gap-3">
                <button
                  onClick={() => setBulkActionModal(null)}
                  disabled={isProcessing}
                  className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 font-medium disabled:opacity-50"
                >
                  キャンセル
                </button>
                <button
                  onClick={handleBulkActionConfirm}
                  disabled={isProcessing}
                  className={`flex-1 py-3 text-white rounded-lg font-bold disabled:opacity-50 flex items-center justify-center gap-2 ${
                    bulkActionModal.type === 'delete' ? 'bg-red-600 hover:bg-red-700' :
                    bulkActionModal.type === 'publish' ? 'bg-emerald-600 hover:bg-emerald-700' :
                    'bg-orange-500 hover:bg-orange-600'
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      処理中...
                    </>
                  ) : (
                    <>
                      {bulkActionModal.type === 'delete' && '削除する'}
                      {bulkActionModal.type === 'publish' && '募集開始'}
                      {bulkActionModal.type === 'unpublish' && '募集停止'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FAB - 清掃依頼を作成 */}
      {fullProperties && fullProperties.length > 0 && (
        <button
          onClick={() => setShowCreateModal(true)}
          className="fixed right-4 w-14 h-14 bg-emerald-600 text-white rounded-full shadow-lg hover:bg-emerald-700 active:scale-95 transition-all flex items-center justify-center z-40"
          style={{ bottom: 'calc(6rem + env(safe-area-inset-bottom, 24px))' }}
          aria-label="清掃依頼を作成"
        >
          <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path d="M12 4v16m8-8H4" />
          </svg>
        </button>
      )}

      {/* 手動タスク作成モーダル */}
      {showCreateModal && fullProperties && (
        <ManualTaskCreateModal
          properties={fullProperties as any}
          onClose={() => setShowCreateModal(false)}
          onSuccess={() => {
            setShowCreateModal(false);
            onTaskCreated?.();
          }}
        />
      )}
    </div>
  );
}
