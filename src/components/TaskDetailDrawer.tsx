import { useState } from 'react';
import { Drawer } from './ui/Drawer';
import { PRICING_MODEL_LABELS, TASK_STATUS_LABELS } from '@/lib/constants';
import { cancelTask, matchTask, createStripeAccount, createStripeAccountLink } from '@/lib/functions';
import {
  PriceRatingCard,
  type PriceRatingLevel,
} from './crew/PriceRating';
import type { TaskForMap, PropertyPhoto } from '@/types';
import { GRACE_PERIOD_MS, PLATFORM_FEE_RATE } from '@/types/schema';
import { createPaymentIntent } from '@/lib/stripe';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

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
  const [showStripeOnboarding, setShowStripeOnboarding] = useState(false);
  const [isStartingStripe, setIsStartingStripe] = useState(false);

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
      setShowStripeOnboarding(true);
      return;
    }

    setIsProcessing(true);
    try {
      // 1. Create Stripe Payment Intent (仮売上)
      const platformFee = Math.round(task.pricing.amount * PLATFORM_FEE_RATE);
      const crewPayout = task.pricing.amount - platformFee;

      const paymentResult = await createPaymentIntent(
        task.pricing.amount,
        task.id,
        `${task.propertyName || '物件'} 清掃代金`
      );

      if (!paymentResult.success || !paymentResult.paymentIntentId) {
        alert('決済処理に失敗しました。もう一度お試しください。');
        return;
      }

      // 2. Match task (Cloud Function)
      await matchTask(task.id, currentUserId);

      // 3. Update Firestore with payment information
      await updateDoc(doc(db, 'tasks', task.id), {
        'payment.stripePaymentIntentId': paymentResult.paymentIntentId,
        'payment.capturedAt': null,
        'payment.platformFee': platformFee,
        'payment.crewPayout': crewPayout,
      });

      alert('案件に応募しました！決済の仮売上を作成しました。');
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

        <div className="px-4 pb-32 space-y-4">
        {/* Emergency Badge */}
        {task.is_emergency && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2 animate-pulse">
            <svg className="w-6 h-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <div>
              <p className="font-bold text-red-700">緊急案件</p>
              <p className="text-sm text-red-600">早急な対応が必要です</p>
            </div>
          </div>
        )}

        {/* Reposted Badge */}
        {task.repostedCount > 0 && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 flex items-center gap-2">
            <svg className="w-5 h-5 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>
            <div>
              <p className="font-medium text-yellow-700">再募集案件</p>
              <p className="text-xs text-yellow-600">
                {task.repostedCount}回目の募集です
              </p>
            </div>
          </div>
        )}

        {/* Price Section */}
        <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-xl p-4 text-white">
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
            <p className="text-xs text-yellow-700 font-medium mb-1 flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              メモ
            </p>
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
                  : 'bg-[#00BF00] hover:bg-[#00A000]'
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
              className="w-full py-4 rounded-xl font-bold text-white text-lg bg-gradient-to-r from-[#00BF00] to-emerald-600 hover:from-[#00A000] hover:to-emerald-700 transition-all active:scale-98 shadow-lg"
            >
              <span className="flex items-center justify-center gap-2">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/><circle cx="12" cy="12" r="4"/></svg>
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
                <svg className="w-5 h-5 text-red-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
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
            <button className="w-full py-3 bg-emerald-50 text-emerald-600 rounded-xl font-medium flex items-center justify-center gap-2">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
              チャットを開く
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

      {/* Stripe Onboarding Modal */}
      {showStripeOnboarding && (
        <div className="fixed inset-0 bg-black/60 z-[10000] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-xl animate-slide-up">
            {/* Header */}
            <div className="bg-gradient-to-r from-[#00BF00] to-[#00A000] p-4 text-white relative">
              <button
                onClick={() => setShowStripeOnboarding(false)}
                className="absolute top-3 right-3 text-white/80 hover:text-white text-2xl"
              >
                ×
              </button>
              <h2 className="text-xl font-bold pr-8">💰 報酬受取設定</h2>
            </div>

            {/* Content */}
            <div className="p-4 space-y-3">
              {/* Quick Setup Badge */}
              <div className="bg-yellow-50 border-2 border-yellow-400 rounded-lg p-3 text-center">
                <p className="text-xl font-bold text-yellow-600">⚡️ たった3分で完了！</p>
                <p className="text-xs text-yellow-700">銀行口座情報だけ</p>
              </div>

              {/* Benefits */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                    <span className="text-green-600 text-sm">✓</span>
                  </div>
                  <p className="text-sm text-gray-700">即日入金・自動振込</p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                    <span className="text-green-600 text-sm">✓</span>
                  </div>
                  <p className="text-sm text-gray-700">安全なStripe決済</p>
                </div>
              </div>

              {/* Expected Earnings */}
              <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-lg p-3 border border-green-200">
                <p className="text-xs text-gray-600 mb-1">この案件の受取予定額</p>
                <p className="text-2xl font-bold text-[#00BF00]">
                  ¥{crewPayout.toLocaleString()}
                </p>
              </div>

              {/* CTA Buttons */}
              <div className="space-y-2">
                <button
                  onClick={async () => {
                    if (!currentUserId) {
                      alert('ユーザー情報が取得できません。ログインしてください。');
                      return;
                    }

                    setIsStartingStripe(true);
                    try {
                      // Firebase Auth の状態を確認
                      const { auth } = await import('@/lib/firebase');
                      const currentUser = auth.currentUser;

                      console.log('[Stripe] Firebase Auth currentUser:', currentUser?.uid);
                      console.log('[Stripe] LIFF currentUserId:', currentUserId);

                      if (!currentUser) {
                        throw new Error('Firebase認証が完了していません。ページを再読み込みしてもう一度お試しください。');
                      }

                      if (currentUser.uid !== currentUserId) {
                        console.warn('[Stripe] User ID mismatch! Firebase:', currentUser.uid, 'LIFF:', currentUserId);
                      }

                      console.log('[Stripe] Creating account for user:', currentUserId);

                      // Stripe Connectアカウント作成
                      const accountResult = await createStripeAccount(
                        currentUserId,
                        `user_${currentUserId}@mapika.jp`
                      );

                      console.log('[Stripe] Account created:', accountResult.accountId);

                      // オンボーディングリンク作成
                      const linkResult = await createStripeAccountLink(
                        accountResult.accountId,
                        `${window.location.origin}/?onboarding=complete`,
                        `${window.location.origin}/?onboarding=refresh`
                      );

                      console.log('[Stripe] Redirecting to:', linkResult.url);

                      // Stripeオンボーディングページにリダイレクト
                      window.location.href = linkResult.url;
                    } catch (error: any) {
                      console.error('[Stripe] Onboarding error:', error);
                      const errorMessage = error?.message || 'Unknown error';
                      alert(`Stripe設定の開始に失敗しました。\n\nエラー: ${errorMessage}\n\nもう一度お試しください。`);
                      setIsStartingStripe(false);
                    }
                  }}
                  disabled={isStartingStripe}
                  className="w-full py-3 bg-gradient-to-r from-[#00BF00] to-[#00A000] text-white rounded-xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isStartingStripe ? '準備中...' : '🚀 今すぐ3分で設定する'}
                </button>

                <button
                  onClick={() => setShowStripeOnboarding(false)}
                  className="w-full py-2 text-gray-500 text-sm"
                >
                  あとで設定する
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}
