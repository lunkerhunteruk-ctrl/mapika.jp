import { useState } from 'react';
import { Drawer } from './ui/Drawer';
import { PRICING_MODEL_LABELS, TASK_STATUS_LABELS } from '@/lib/constants';
import { cancelTask, matchTask } from '@/lib/functions';
import {
  PriceRatingCard,
  type PriceRatingLevel,
} from './crew/PriceRating';
import type { TaskForMap, PropertyPhoto } from '@/types';
import { GRACE_PERIOD_MS, PLATFORM_FEE_RATE } from '@/types/schema';

interface PropertyInfo {
  name: string;
  photos?: PropertyPhoto[];
  rooms?: number;
}

interface TaskDetailDrawerProps {
  task: TaskForMap | null;
  property?: PropertyInfo | null;
  isOpen: boolean;
  onClose: () => void;
  currentUserId?: string;
  userRole?: 'crew' | 'host';
  stripeAccountId?: string | null;
  onApply?: (taskId: string) => void;
  onRefresh?: () => void;
  onStartWork?: (task: TaskForMap) => void;
}

export function TaskDetailDrawer({
  task,
  property,
  isOpen,
  onClose,
  currentUserId,
  userRole = 'crew',
  stripeAccountId,
  onApply,
  onRefresh,
  onStartWork,
}: TaskDetailDrawerProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  if (!task) return null;

  const formatDate = (timestamp: { seconds: number } | null) => {
    if (!timestamp) return '未定';
    const date = new Date(timestamp.seconds * 1000);
    return date.toLocaleDateString('ja-JP', {
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    });
  };

  // Grace Period内かどうかを計算
  const isWithinGracePeriod = () => {
    if (!task.matchedAt) return true;
    const matchedTime = task.matchedAt.seconds * 1000;
    const now = Date.now();
    return now - matchedTime < GRACE_PERIOD_MS;
  };

  // Crewの受取額を計算
  const crewPayout = Math.round(task.pricing.amount * (1 - PLATFORM_FEE_RATE));

  const handleApply = async () => {
    if (!currentUserId || !onApply) return;

    // Stripeアカウントチェック
    if (!stripeAccountId) {
      alert('報酬受取の設定が完了していません。マイページから設定してください。');
      return;
    }

    setIsProcessing(true);
    try {
      await matchTask(task.id, currentUserId);
      alert('案件に応募しました！');
      onClose();
      onRefresh?.();
    } catch (error) {
      console.error('Match failed:', error);
      alert('応募に失敗しました。もう一度お試しください。');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancel = async () => {
    if (!currentUserId) return;

    setIsProcessing(true);
    try {
      const result = await cancelTask(
        task.id,
        cancelReason || 'キャンセル',
        userRole === 'crew' ? 'crew' : 'host'
      );

      if (result.penaltyApplied) {
        alert('キャンセルしました。ペナルティが適用されました。');
      } else {
        alert('キャンセルしました。');
      }

      setShowCancelConfirm(false);
      onClose();
      onRefresh?.();
    } catch (error) {
      console.error('Cancel failed:', error);
      alert('キャンセルに失敗しました。もう一度お試しください。');
    } finally {
      setIsProcessing(false);
    }
  };

  const isAssignedCrew = task.assignedCrewId === currentUserId;
  const isHost = task.hostId === currentUserId;
  const canCancel = (isAssignedCrew || isHost) && ['matched', 'in_progress'].includes(task.status);

  return (
    <Drawer isOpen={isOpen} onClose={onClose}>
      <div className="space-y-4">
        {/* Property Photos Gallery */}
        {property?.photos && property.photos.length > 0 && (
          <div className="relative">
            {/* Main Photo */}
            <div className="aspect-square bg-gray-100 overflow-hidden">
              <img
                src={property.photos[activePhotoIndex]?.url}
                alt={property.name}
                className="w-full h-full object-cover"
              />
            </div>

            {/* Photo Counter */}
            <div className="absolute bottom-3 right-3 bg-black/60 text-white px-3 py-1 rounded-full text-sm">
              {activePhotoIndex + 1} / {property.photos.length}
            </div>

            {/* Navigation Arrows */}
            {property.photos.length > 1 && (
              <>
                <button
                  onClick={() => setActivePhotoIndex((prev) => (prev === 0 ? property.photos!.length - 1 : prev - 1))}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/80 rounded-full flex items-center justify-center shadow-lg"
                >
                  ←
                </button>
                <button
                  onClick={() => setActivePhotoIndex((prev) => (prev === property.photos!.length - 1 ? 0 : prev + 1))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/80 rounded-full flex items-center justify-center shadow-lg"
                >
                  →
                </button>
              </>
            )}

            {/* Thumbnail Strip */}
            {property.photos.length > 1 && (
              <div className="absolute bottom-12 left-1/2 -translate-x-1/2 flex gap-1">
                {property.photos.map((_, index) => (
                  <button
                    key={index}
                    onClick={() => setActivePhotoIndex(index)}
                    className={`w-2 h-2 rounded-full transition-all ${
                      index === activePhotoIndex ? 'bg-white w-4' : 'bg-white/50'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Property Name */}
        {property && (
          <div className="px-4 pt-2">
            <h2 className="text-xl font-bold text-gray-800">{property.name}</h2>
            {property.rooms && (
              <p className="text-sm text-gray-500">{property.rooms}部屋</p>
            )}
          </div>
        )}

        <div className="px-4 pb-4 space-y-4">
        {/* Emergency Badge */}
        {task.is_emergency && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2 animate-pulse">
            <span className="text-2xl">🚨</span>
            <div>
              <p className="font-bold text-red-700">緊急案件</p>
              <p className="text-sm text-red-600">早急な対応が必要です</p>
            </div>
          </div>
        )}

        {/* Reposted Badge */}
        {task.repostedCount > 0 && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 flex items-center gap-2">
            <span className="text-xl">🔄</span>
            <div>
              <p className="font-medium text-yellow-700">再募集案件</p>
              <p className="text-xs text-yellow-600">
                {task.repostedCount}回目の募集です
              </p>
            </div>
          </div>
        )}

        {/* Price Section */}
        <div className="bg-gradient-to-r from-blue-500 to-blue-600 rounded-xl p-4 text-white">
          <p className="text-sm opacity-80">報酬</p>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-bold">
              ¥{task.pricing.amount.toLocaleString()}
            </span>
            <span className="text-sm opacity-80">
              ({PRICING_MODEL_LABELS[task.pricing.model] || task.pricing.model})
            </span>
          </div>
          {userRole === 'crew' && (
            <div className="mt-2 pt-2 border-t border-white/20">
              <p className="text-sm opacity-80">
                あなたの受取額: <span className="font-bold">¥{crewPayout.toLocaleString()}</span>
                <span className="text-xs ml-1">(手数料20%)</span>
              </p>
            </div>
          )}
          {task.pricing.estimated_hours && task.pricing.estimated_hours > 0 && (
            <p className="text-sm opacity-80 mt-1">
              想定作業時間: 約{task.pricing.estimated_hours}時間
            </p>
          )}
        </div>

        {/* Price Rating Card (Crew向け) */}
        {userRole === 'crew' && task.priceRating && (
          <PriceRatingCard
            level={task.priceRating as PriceRatingLevel}
            amount={task.pricing.amount}
            marketAverage={task.marketAverage}
          />
        )}

        {/* Details Grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">ステータス</p>
            <p className="font-medium text-gray-800">
              {TASK_STATUS_LABELS[task.status] || task.status}
            </p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">予定日</p>
            <p className="font-medium text-gray-800">
              {formatDate(task.scheduledDate)}
            </p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">チェックアウト</p>
            <p className="font-medium text-gray-800">
              {task.checkoutTime || '10:00'}
            </p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">場所</p>
            <p className="font-medium text-gray-800 text-sm">
              {task.geo.lat.toFixed(4)}, {task.geo.lng.toFixed(4)}
            </p>
          </div>
        </div>

        {/* Notes */}
        {task.notes && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
            <p className="text-xs text-yellow-700 font-medium mb-1">📝 メモ</p>
            <p className="text-sm text-yellow-800">{task.notes}</p>
          </div>
        )}

        {/* Cancel Info */}
        {task.cancelInfo && (
          <div className="bg-gray-100 rounded-lg p-3">
            <p className="text-xs text-gray-500 mb-1">前回のキャンセル理由</p>
            <p className="text-sm text-gray-700">{task.cancelInfo.reason}</p>
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-3 pt-2">
          {/* Apply Button (Crew, Open tasks) */}
          {task.status === 'open' && userRole === 'crew' && onApply && (
            <button
              onClick={handleApply}
              disabled={isProcessing}
              className={`
                w-full py-4 rounded-xl font-bold text-white text-lg
                transition-all active:scale-98 disabled:opacity-50
                ${task.is_emergency
                  ? 'bg-red-500 hover:bg-red-600'
                  : 'bg-blue-500 hover:bg-blue-600'
                }
              `}
            >
              {isProcessing ? '処理中...' : 'この案件に応募する'}
            </button>
          )}

          {/* Start Work Button (Crew, Matched tasks) */}
          {task.status === 'matched' && isAssignedCrew && userRole === 'crew' && onStartWork && (
            <button
              onClick={() => onStartWork(task)}
              className="w-full py-4 rounded-xl font-bold text-white text-lg bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 transition-all active:scale-98 shadow-lg"
            >
              <span className="flex items-center justify-center gap-2">
                <span className="text-xl">🧹</span>
                清掃を開始する
              </span>
            </button>
          )}

          {/* Cancel Button */}
          {canCancel && !showCancelConfirm && (
            <button
              onClick={() => setShowCancelConfirm(true)}
              className="w-full py-3 border-2 border-red-300 text-red-600 rounded-xl font-medium hover:bg-red-50"
            >
              キャンセルする
            </button>
          )}

          {/* Cancel Confirmation */}
          {showCancelConfirm && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-2">
                <span className="text-xl">⚠️</span>
                <div>
                  <p className="font-bold text-red-700">キャンセルしますか？</p>
                  {!isWithinGracePeriod() && userRole === 'crew' && (
                    <p className="text-sm text-red-600">
                      マッチングから10分以上経過しているため、ペナルティが適用されます。
                    </p>
                  )}
                  {isWithinGracePeriod() && (
                    <p className="text-sm text-gray-600">
                      マッチングから10分以内のため、ペナルティは適用されません。
                    </p>
                  )}
                </div>
              </div>

              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="キャンセル理由（任意）"
                rows={2}
                className="w-full px-3 py-2 border border-red-200 rounded-lg text-sm resize-none"
              />

              <div className="flex gap-2">
                <button
                  onClick={() => setShowCancelConfirm(false)}
                  className="flex-1 py-2 bg-gray-100 text-gray-700 rounded-lg"
                >
                  戻る
                </button>
                <button
                  onClick={handleCancel}
                  disabled={isProcessing}
                  className="flex-1 py-2 bg-red-500 text-white rounded-lg font-medium disabled:opacity-50"
                >
                  {isProcessing ? '処理中...' : 'キャンセル確定'}
                </button>
              </div>
            </div>
          )}

          {/* Chat Button (Matched/In Progress) */}
          {['matched', 'in_progress'].includes(task.status) && (isAssignedCrew || isHost) && (
            <button className="w-full py-3 bg-blue-50 text-blue-600 rounded-xl font-medium">
              💬 チャットを開く
            </button>
          )}

          {/* Already Assigned Info */}
          {task.status !== 'open' && !isAssignedCrew && !isHost && (
            <div className="bg-gray-100 rounded-xl p-4 text-center">
              <p className="text-gray-500">
                {task.status === 'matched' && 'この案件は既にマッチングしています'}
                {task.status === 'in_progress' && '作業中の案件です'}
                {task.status === 'reviewing' && 'レビュー待ちです'}
                {task.status === 'completed' && '完了した案件です'}
                {task.status === 'cancelled' && 'キャンセル済みの案件です'}
              </p>
            </div>
          )}
        </div>
        </div>
      </div>
    </Drawer>
  );
}
