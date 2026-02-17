import { useState, useMemo } from 'react';
import type { TaskForMap } from '@/types';
import type { CancellationReason } from '@/lib/functions';

interface CancelTaskModalProps {
  task: TaskForMap;
  userRole: 'host' | 'crew';
  onCancel: (
    reason: CancellationReason,
    reasonText?: string,
    evidencePhotos?: string[]
  ) => Promise<void>;
  onClose: () => void;
}

// 補償金額の計算（フロントエンド用）
const MIN_COMPENSATION = 2000;
const COMPENSATION_RATE_PROPERTY_ISSUE = 0.20;
const COMPENSATION_RATE_HOST_EARLY = 0.20;
const COMPENSATION_RATE_HOST_LATE = 0.50;

function calculateCompensation(
  taskAmount: number,
  cancelledBy: 'crew' | 'host',
  reason: CancellationReason,
  hoursUntilStart?: number
): number {
  if (reason === 'grace_period') return 0;
  if (cancelledBy === 'crew' && reason === 'personal_emergency') return 0;

  if (cancelledBy === 'crew' && (reason === 'guest_present' || reason === 'property_issue')) {
    return Math.max(Math.round(taskAmount * COMPENSATION_RATE_PROPERTY_ISSUE), MIN_COMPENSATION);
  }

  if (cancelledBy === 'host') {
    if (hoursUntilStart !== undefined && hoursUntilStart >= 24) {
      return Math.max(Math.round(taskAmount * COMPENSATION_RATE_HOST_EARLY), MIN_COMPENSATION);
    }
    return Math.round(taskAmount * COMPENSATION_RATE_HOST_LATE);
  }

  return 0;
}

const CREW_REASONS: { value: CancellationReason; label: string; description: string }[] = [
  {
    value: 'guest_present',
    label: 'ゲストがまだ滞在中',
    description: '到着したらゲストがまだ部屋にいた',
  },
  {
    value: 'property_issue',
    label: '物件の問題',
    description: '設備故障、危険物、清掃不能な状態など',
  },
  {
    value: 'personal_emergency',
    label: '個人的な緊急事態',
    description: '体調不良、急用など',
  },
  {
    value: 'other',
    label: 'その他',
    description: '上記以外の理由',
  },
];

const HOST_REASONS: { value: CancellationReason; label: string; description: string }[] = [
  {
    value: 'host_schedule_change',
    label: '予定変更',
    description: 'ゲストの延泊、予約変更など',
  },
  {
    value: 'other',
    label: 'その他',
    description: '上記以外の理由',
  },
];

export function CancelTaskModal({ task, userRole, onCancel, onClose }: CancelTaskModalProps) {
  const [selectedReason, setSelectedReason] = useState<CancellationReason | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const reasons = userRole === 'crew' ? CREW_REASONS : HOST_REASONS;

  // Grace Period判定（マッチングから10分以内）
  const isGracePeriod = useMemo(() => {
    if (!task.matchedAt) return false;
    const matchedTime = task.matchedAt.seconds * 1000;
    const now = Date.now();
    return (now - matchedTime) < 10 * 60 * 1000;
  }, [task.matchedAt]);

  // 作業開始までの時間
  const hoursUntilStart = useMemo(() => {
    if (!task.scheduledDate || !task.cleaningStartTime) return undefined;
    const scheduledDate = new Date(task.scheduledDate.seconds * 1000);
    const [hours, minutes] = (task.cleaningStartTime || '11:00').split(':').map(Number);
    scheduledDate.setHours(hours || 11, minutes || 0, 0, 0);
    return (scheduledDate.getTime() - Date.now()) / (1000 * 60 * 60);
  }, [task.scheduledDate, task.cleaningStartTime]);

  // 補償金額の計算
  const compensationAmount = useMemo(() => {
    if (!selectedReason) return 0;
    if (isGracePeriod && userRole === 'crew') return 0;

    const effectiveReason = isGracePeriod ? 'grace_period' : selectedReason;
    return calculateCompensation(
      task.pricing.amount,
      userRole,
      effectiveReason,
      hoursUntilStart
    );
  }, [selectedReason, task.pricing.amount, userRole, isGracePeriod, hoursUntilStart]);

  const handleSubmit = async () => {
    if (!selectedReason) return;

    setIsProcessing(true);
    try {
      await onCancel(selectedReason, reasonText || undefined, undefined);
      onClose();
    } catch (error) {
      console.error('Failed to cancel task:', error);
      alert('キャンセルに失敗しました');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        {/* ヘッダー */}
        <div className="p-4 border-b flex items-center justify-between sticky top-0 bg-white">
          <h3 className="font-bold text-lg text-red-600">キャンセル</h3>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Grace Period通知 */}
          {isGracePeriod && userRole === 'crew' && (
            <div className="bg-green-50 border border-green-200 rounded-lg p-3">
              <p className="text-sm text-green-800 font-medium">
                マッチングから10分以内のキャンセルはペナルティなしです
              </p>
            </div>
          )}

          {/* 理由選択 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              キャンセル理由を選択してください
            </label>
            <div className="space-y-2">
              {reasons.map(reason => (
                <button
                  key={reason.value}
                  onClick={() => setSelectedReason(reason.value)}
                  className={`w-full p-3 rounded-lg border text-left transition-colors ${
                    selectedReason === reason.value
                      ? 'border-red-500 bg-red-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <p className={`font-medium ${selectedReason === reason.value ? 'text-red-700' : 'text-gray-800'}`}>
                    {reason.label}
                  </p>
                  <p className="text-sm text-gray-500 mt-0.5">{reason.description}</p>
                </button>
              ))}
            </div>
          </div>

          {/* 詳細説明 */}
          {selectedReason && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                詳細（任意）
              </label>
              <textarea
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
                placeholder="キャンセルの詳細を入力..."
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
              />
            </div>
          )}

          {/* 補償金額の表示 */}
          {selectedReason && (
            <div className={`p-4 rounded-lg ${
              compensationAmount > 0 ? 'bg-yellow-50 border border-yellow-200' : 'bg-gray-50'
            }`}>
              {userRole === 'crew' ? (
                // クルー側の表示
                <>
                  {isGracePeriod ? (
                    <p className="text-sm text-green-700">
                      10分以内のキャンセルのため、ペナルティはありません。
                    </p>
                  ) : selectedReason === 'personal_emergency' ? (
                    <div>
                      <p className="text-sm text-red-700 font-medium">
                        ⚠️ 個人都合のキャンセルです
                      </p>
                      <p className="text-xs text-gray-600 mt-1">
                        評価が0.5ポイント下がり、キャンセル回数がカウントされます。
                      </p>
                    </div>
                  ) : compensationAmount > 0 ? (
                    <div>
                      <p className="text-sm text-yellow-800 font-medium">
                        💰 出動手当が支給されます
                      </p>
                      <p className="text-lg font-bold text-yellow-700 mt-1">
                        ¥{compensationAmount.toLocaleString()}
                      </p>
                      <p className="text-xs text-gray-600 mt-1">
                        物件側の問題によるキャンセルのため、出動手当が支給されます。
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-600">
                      補償金はありません。
                    </p>
                  )}
                </>
              ) : (
                // ホスト側の表示
                <>
                  {compensationAmount > 0 ? (
                    <div>
                      <p className="text-sm text-red-700 font-medium">
                        ⚠️ クルーへの補償金が発生します
                      </p>
                      <p className="text-lg font-bold text-red-600 mt-1">
                        ¥{compensationAmount.toLocaleString()}
                      </p>
                      <p className="text-xs text-gray-600 mt-1">
                        {hoursUntilStart !== undefined && hoursUntilStart >= 24
                          ? '作業開始24時間以上前のキャンセル（報酬の20%または¥2,000の高い方）'
                          : '作業開始24時間以内のキャンセル（報酬の50%）'}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-600">
                      補償金はありません。
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {/* 再募集について */}
          {selectedReason && userRole === 'crew' && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <p className="text-sm text-blue-800">
                キャンセル後、この案件は自動的に再募集されます。
                {!isGracePeriod && '緊急案件として扱われます。'}
              </p>
            </div>
          )}
        </div>

        {/* フッター */}
        <div className="p-4 border-t flex gap-3 sticky bottom-0 bg-white">
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 font-medium disabled:opacity-50"
          >
            戻る
          </button>
          <button
            onClick={handleSubmit}
            disabled={!selectedReason || isProcessing}
            className="flex-1 py-3 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-2"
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
              'キャンセルを確定'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
