import { useState } from 'react';
import { Drawer } from './ui/Drawer';
import { PRICING_MODEL_LABELS, TASK_STATUS_LABELS } from '@/lib/constants';
import { cancelTask, matchTask, createStripeAccount, createStripeAccountLink, manualCompleteTask, type CancellationReason } from '@/lib/functions';
import {
  PriceRatingCard,
  type PriceRatingLevel,
  getPriceRatingFromAmount,
} from './crew/PriceRating';
import { ReviewModal } from './review/ReviewModal';
import { CancelTaskModal } from './CancelTaskModal';
import type { TaskForMap, PropertyPhoto, CleaningPhoto, AIAnalysisResult, IssueReport } from '@/types';
import { PLATFORM_FEE_RATE } from '@/types/schema';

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
  onLocationClick?: () => void;
  onDelete?: (taskId: string) => void;
  onOpenChat?: (taskId: string) => void;
  // Phase 5: Photo report and AI evaluation
  cleaningPhotos?: CleaningPhoto[];
  aiAnalysis?: AIAnalysisResult | null;
  issueReports?: IssueReport[];
  // Report only mode - hide property details
  reportOnly?: boolean;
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
  onLocationClick,
  onDelete,
  onOpenChat,
  cleaningPhotos = [],
  aiAnalysis,
  issueReports = [],
  reportOnly = false,
}: TaskDetailDrawerProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [showStripeOnboarding, setShowStripeOnboarding] = useState(false);
  const [isStartingStripe, setIsStartingStripe] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showCrewReviewModal, setShowCrewReviewModal] = useState(false); // クルー→ホスト評価用
  const [previewImage, setPreviewImage] = useState<string | null>(null);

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
      // Match task (Cloud Function)
      // Payment Intent は matchTask Cloud Function 内で自動作成されます
      const result = await matchTask(task.id, currentUserId);

      console.log('[Match] Success:', result);

      alert('✅ 案件に応募しました！清掃日時になったら作業を開始してください。');
      onClose();
      // Note: onApply is NOT called here to avoid double matchTask call
      // UnifiedApp's handleApplyToTask also calls matchTask, causing duplicate requests
      // The task list will be refreshed via onSnapshot listener
      onRefresh?.();
    } catch (error: any) {
      console.error('[Match] Failed:', error);
      const errorMessage = error?.message || '不明なエラー';
      alert(`応募に失敗しました。\n\nエラー: ${errorMessage}\n\nもう一度お試しください。`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancel = async (
    reason: CancellationReason,
    reasonText?: string,
    evidencePhotos?: string[]
  ) => {
    if (!currentUserId) return;

    const result = await cancelTask(
      task.id,
      reason,
      userRole === 'crew' ? 'crew' : 'host',
      reasonText,
      evidencePhotos
    );

    // 結果に応じたメッセージ表示
    let message = 'キャンセルしました。';

    if (result.compensationAmount > 0) {
      if (userRole === 'crew') {
        message += `\n\n💰 出動手当 ¥${result.compensationAmount.toLocaleString()} が支給されます。`;
      } else {
        message += `\n\n💰 クルーへの補償金 ¥${result.compensationAmount.toLocaleString()} が支払われます。`;
      }
    }

    if (result.penaltyApplied) {
      message += '\n\n⚠️ ペナルティが適用されました\n・評価が0.5下がりました\n・キャンセル回数が1増えました';
    }

    alert(message);
    onClose();
    onRefresh?.();
  };

  const isAssignedCrew = task.assignedCrewId === currentUserId;
  const isHost = task.hostId === currentUserId;
  const canCancel = (isAssignedCrew || isHost) && ['matched', 'in_progress'].includes(task.status);

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={reportOnly ? '清掃レポート' : undefined}
    >
      <div className="space-y-4">
        {/* Property Photos Gallery - Hide in report only mode */}
        {!reportOnly && property?.photos && property.photos.length > 0 && (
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

        {/* Property Name - Hide in report only mode */}
        {!reportOnly && property && (
          <div className="px-4 pt-2">
            <h2 className="text-xl font-bold text-gray-800">{property.name}</h2>
            {property.rooms && (
              <p className="text-sm text-gray-500">{property.rooms}部屋</p>
            )}
          </div>
        )}

        <div className="px-4 pb-32 space-y-4">
        {/* Emergency Badge - Hide in report only mode */}
        {!reportOnly && task.is_emergency && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2 animate-pulse">
            <svg className="w-6 h-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <div>
              <p className="font-bold text-red-700">緊急案件</p>
              <p className="text-sm text-red-600">早急な対応が必要です</p>
            </div>
          </div>
        )}

        {/* Reposted Badge - Host only, hide in report only mode */}
        {!reportOnly && userRole === 'host' && task.repostedCount > 0 && (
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

        {/* Camera Required Badge - Hide in report only mode */}
        {!reportOnly && task.requires_photo_report && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex items-center gap-2">
            <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
              <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
            </svg>
            <div>
              <p className="font-medium text-blue-700">写真レポート必須</p>
              <p className="text-xs text-blue-600">
                スマホカメラでの撮影が必要です
              </p>
            </div>
          </div>
        )}

        {/* Price Section - Hide in report only mode */}
        {!reportOnly && (() => {
          // 相場情報の取得と色決定
          const marketRef = task.marketAverage || (task as any).aiSuggestedPrice;
          const priceRating = task.priceRating || (marketRef && marketRef > 0
            ? getPriceRatingFromAmount(task.pricing.amount, marketRef)
            : 3);

          // 背景グラデーション（グレー/グリーン/ブルー/ゴールド）- インラインスタイルで確実に適用
          const getBgStyle = (rating: number): React.CSSProperties => {
            switch (rating) {
              case 5: return { background: 'linear-gradient(to right, #f59e0b, #d97706)' }; // ゴールド
              case 4: return { background: 'linear-gradient(to right, #6366f1, #4f46e5)' }; // ディープブルー
              case 3: return { background: 'linear-gradient(to right, #00BF00, #00A000)' }; // グリーン（アプリ標準色）
              case 2:
              case 1:
              default: return { background: 'linear-gradient(to right, #64748b, #475569)' }; // グレー
            }
          };

          return (
            <div className="rounded-xl p-4 text-white" style={getBgStyle(priceRating)}>
              <p className="text-sm opacity-80">報酬</p>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold">
                  ¥{task.pricing.amount.toLocaleString()}
                </span>
                <span className="text-sm opacity-80">
                  ({PRICING_MODEL_LABELS[task.pricing.model] || task.pricing.model})
                </span>
              </div>
              {/* 相場表示 */}
              {marketRef && marketRef > 0 && (
                <p className="text-sm mt-1 opacity-80">
                  相場 ¥{marketRef.toLocaleString()}
                </p>
              )}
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
          );
        })()}

        {/* Price Rating Card (Crew向け) - Hide in report only mode */}
        {!reportOnly && userRole === 'crew' && task.priceRating && (
          <PriceRatingCard
            level={task.priceRating as PriceRatingLevel}
            amount={task.pricing.amount}
            marketAverage={task.marketAverage}
          />
        )}

        {/* Details Grid - Hide in report only mode */}
        {!reportOnly && <div className="grid grid-cols-2 gap-3 mb-3">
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
        </div>}

        {/* Time and Location Grid (3 columns) - Hide in report only mode */}
        {!reportOnly && <div className="grid grid-cols-3 gap-3">
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">チェックアウト</p>
            <p className="font-medium text-gray-800">
              {task.checkoutTime || '10:00'}
            </p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <p className="text-xs text-gray-500">清掃開始時刻</p>
            <p className="font-medium text-gray-800">
              {task.cleaningStartTime || task.checkoutTime || '10:00'}
            </p>
          </div>
          <div className="bg-gray-50 rounded-lg p-3 flex items-center justify-between">
            <p className="text-xs text-gray-500">場所</p>
            {onLocationClick && (
              <button
                onClick={onLocationClick}
                className="w-10 h-10 flex items-center justify-center bg-[#00BF00] hover:bg-[#00A000] rounded-full transition-colors flex-shrink-0 shadow-md active:scale-95"
                aria-label="地図で見る"
              >
                <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                  <path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
                </svg>
              </button>
            )}
          </div>
        </div>}

        {/* Notes - Hide for crew users and in report only mode */}
        {!reportOnly && task.notes && userRole !== 'crew' && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
            <p className="text-xs text-yellow-700 font-medium mb-1 flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              メモ
            </p>
            <p className="text-sm text-yellow-800">{task.notes}</p>
          </div>
        )}

        {/* Cancel Info - Hide in report only mode */}
        {!reportOnly && task.cancelInfo && (
          <div className="bg-gray-100 rounded-lg p-3">
            <p className="text-xs text-gray-500 mb-1">前回のキャンセル理由</p>
            <p className="text-sm text-gray-700">{task.cancelInfo.reason}</p>
          </div>
        )}

        {/* Photo Report Section */}
        {cleaningPhotos.length > 0 && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="bg-gradient-to-r from-blue-500 to-blue-600 px-4 py-3 flex items-center gap-2">
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
              </svg>
              <h3 className="font-bold text-white">写真レポート ({cleaningPhotos.length}枚)</h3>
            </div>
            <div className="p-3 space-y-3">
              {/* Group photos by area */}
              {(['bathroom', 'kitchen', 'living', 'bedroom', 'entrance', 'balcony', 'other'] as const).map(area => {
                const areaPhotos = cleaningPhotos.filter(p => p.area === area);
                if (areaPhotos.length === 0) return null;

                const areaLabels: Record<string, string> = {
                  bathroom: '浴室・トイレ',
                  kitchen: 'キッチン',
                  living: 'リビング',
                  bedroom: '寝室',
                  entrance: '玄関',
                  balcony: 'バルコニー',
                  other: 'その他',
                };

                return (
                  <div key={area}>
                    <p className="text-sm font-medium text-gray-700 mb-2 flex items-center gap-2">
                      {areaLabels[area]}
                      <span className="text-xs bg-gray-100 px-2 py-0.5 rounded-full text-gray-500">
                        {areaPhotos.length}枚
                      </span>
                    </p>
                    <div className="flex gap-1.5 flex-wrap">
                      {areaPhotos.map((photo, idx) => (
                        <button
                          key={photo.id || idx}
                          onClick={() => setPreviewImage(photo.url)}
                          className="relative w-12 h-12 rounded-lg overflow-hidden bg-gray-100 flex-shrink-0"
                        >
                          <img
                            src={photo.thumbnailUrl || photo.url}
                            alt={`${areaLabels[area]} ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          {/* AI Score Badge - smaller */}
                          {photo.aiAnalysis && (
                            <div className={`absolute top-0.5 right-0.5 px-1 py-0.5 rounded text-[8px] font-bold ${
                              photo.aiAnalysis.cleanliness >= 80 ? 'bg-green-500 text-white' :
                              photo.aiAnalysis.cleanliness >= 60 ? 'bg-yellow-500 text-white' :
                              'bg-red-500 text-white'
                            }`}>
                              {photo.aiAnalysis.cleanliness}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* AI Analysis Result Section */}
        {aiAnalysis && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className={`px-4 py-3 flex items-center justify-between ${
              aiAnalysis.approved
                ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                : 'bg-gradient-to-r from-yellow-500 to-orange-500'
            }`}>
              <div className="flex items-center gap-2">
                <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>
                </svg>
                <h3 className="font-bold text-white">AI評価結果</h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-white text-2xl font-bold">{aiAnalysis.overallScore}</span>
                <span className="text-white/80 text-sm">/100</span>
              </div>
            </div>
            <div className="p-4 space-y-4">
              {/* Approval Status */}
              <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${
                aiAnalysis.approved ? 'bg-green-50 border border-green-200' : 'bg-yellow-50 border border-yellow-200'
              }`}>
                {aiAnalysis.approved ? (
                  <>
                    <svg className="w-5 h-5 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
                    </svg>
                    <span className="font-medium text-green-700">清掃品質確認完了</span>
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
                    </svg>
                    <span className="font-medium text-yellow-700">要確認項目あり</span>
                  </>
                )}
              </div>

              {/* Area Scores */}
              {aiAnalysis.areaScores && Object.keys(aiAnalysis.areaScores).length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-gray-700">エリア別スコア</p>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(aiAnalysis.areaScores).map(([area, data]) => {
                      if (!data) return null;
                      const areaLabels: Record<string, string> = {
                        bathroom: '浴室',
                        kitchen: 'キッチン',
                        living: 'リビング',
                        bedroom: '寝室',
                      };
                      return (
                        <div key={area} className="bg-gray-50 rounded-lg p-2">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs text-gray-600">{areaLabels[area] || area}</span>
                            <span className={`font-bold text-sm ${
                              data.score >= 80 ? 'text-green-600' :
                              data.score >= 60 ? 'text-yellow-600' :
                              'text-red-600'
                            }`}>{data.score}</span>
                          </div>
                          {/* Progress bar */}
                          <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                data.score >= 80 ? 'bg-green-500' :
                                data.score >= 60 ? 'bg-yellow-500' :
                                'bg-red-500'
                              }`}
                              style={{ width: `${data.score}%` }}
                            />
                          </div>
                          {/* Issues */}
                          {data.issues && data.issues.length > 0 && (
                            <div className="mt-1">
                              {data.issues.map((issue, idx) => (
                                <p key={idx} className="text-[10px] text-orange-600">• {issue}</p>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Feedback */}
              {aiAnalysis.feedback && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <p className="text-xs text-blue-700 font-medium mb-1">AIフィードバック</p>
                  <p className="text-sm text-blue-800">{aiAnalysis.feedback}</p>
                </div>
              )}

              {/* Suggested Improvements */}
              {aiAnalysis.suggestedImprovements && aiAnalysis.suggestedImprovements.length > 0 && (
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-600 font-medium mb-2">改善提案</p>
                  <ul className="space-y-1">
                    {aiAnalysis.suggestedImprovements.map((improvement, idx) => (
                      <li key={idx} className="text-sm text-gray-700 flex items-start gap-1">
                        <span className="text-blue-500">→</span>
                        {improvement}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Issue Reports Section */}
        {issueReports.length > 0 && (
          <div className="border border-red-200 rounded-xl overflow-hidden">
            <div className="bg-gradient-to-r from-red-500 to-orange-500 px-4 py-3 flex items-center gap-2">
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
              </svg>
              <h3 className="font-bold text-white">問題報告 ({issueReports.length}件)</h3>
            </div>
            <div className="p-3 space-y-3">
              {issueReports.map((report: any) => {
                // Debug log to check data structure
                console.log('[IssueReport] Report data:', JSON.stringify(report, null, 2));

                const categoryLabels: Record<string, string> = {
                  damage: '破損',
                  malfunction: '故障',
                  missing_item: '備品不足',
                  cleanliness: '清掃問題',
                  safety: '安全上の問題',
                  water_leak: '水漏れ',
                  wall_damage: '壁の損傷',
                  furniture_damage: '家具の破損',
                  appliance_issue: '家電の不具合',
                  pest: '害虫・害獣',
                  odor: '異臭',
                  stain: 'シミ・汚れ',
                  missing_amenity: 'アメニティ不足',
                  broken_fixture: '設備の破損',
                  other: 'その他',
                };
                const severityConfig: Record<string, { label: string; color: string; bgColor: string }> = {
                  low: { label: '軽度', color: 'text-green-700', bgColor: 'bg-green-100' },
                  medium: { label: '中度', color: 'text-yellow-700', bgColor: 'bg-yellow-100' },
                  high: { label: '重度', color: 'text-orange-700', bgColor: 'bg-orange-100' },
                  critical: { label: '緊急', color: 'text-red-700', bgColor: 'bg-red-100' },
                };
                const statusConfig: Record<string, { label: string; color: string }> = {
                  pending: { label: '未対応', color: 'text-gray-500' },
                  acknowledged: { label: '確認済', color: 'text-blue-600' },
                  in_progress: { label: '対応中', color: 'text-yellow-600' },
                  resolved: { label: '解決済', color: 'text-green-600' },
                };

                // Get photos from report (Cloud Function stores as array with url and AI analysis in each)
                const photos = report.photos || [];

                // Determine overall severity from hasCritical/hasHigh flags or first photo
                let overallSeverity = 'medium';
                if (report.hasCritical) overallSeverity = 'critical';
                else if (report.hasHigh) overallSeverity = 'high';
                else if (photos[0]?.severity) overallSeverity = photos[0].severity;
                else if (report.severity) overallSeverity = report.severity;

                const severity = severityConfig[overallSeverity] || severityConfig.medium;
                const status = statusConfig[report.status] || statusConfig.pending;

                // Get category from first photo or report level
                const firstPhotoCategory = photos[0]?.category;
                const category = categoryLabels[firstPhotoCategory] || categoryLabels[report.category] || 'その他';

                return (
                  <div key={report.id} className="bg-gray-50 rounded-lg p-3">
                    {/* Header */}
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${severity.bgColor} ${severity.color}`}>
                            {severity.label}
                          </span>
                          <span className="text-xs text-gray-500">
                            {category}
                          </span>
                          {report.crewName && (
                            <span className="text-xs text-gray-400">
                              by {report.crewName}
                            </span>
                          )}
                        </div>
                        {/* Title from report or first photo description */}
                        <p className="font-medium text-gray-800">
                          {report.title || photos[0]?.description || '問題箇所'}
                        </p>
                      </div>
                      <span className={`text-xs font-medium ${status.color}`}>
                        {status.label}
                      </span>
                    </div>

                    {/* Description / Manual Note */}
                    {(report.description || report.manualNote) && (
                      <p className="text-sm text-gray-600 mb-2">
                        {report.description || report.manualNote}
                      </p>
                    )}

                    {/* Photos - horizontal layout with smaller thumbnails */}
                    {photos.length > 0 && (
                      <div className="flex gap-1.5 flex-wrap mt-2">
                        {photos.map((photo: any, idx: number) => (
                          <button
                            key={photo.id || idx}
                            onClick={() => setPreviewImage(photo.url)}
                            className="w-12 h-12 rounded-lg overflow-hidden bg-gray-200 flex-shrink-0 relative"
                          >
                            <img
                              src={photo.thumbnailUrl || photo.url}
                              alt={`問題写真 ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            {/* Severity indicator on photo */}
                            {photo.severity && (
                              <div className={`absolute bottom-0 left-0 right-0 h-1 ${
                                photo.severity === 'critical' ? 'bg-red-500' :
                                photo.severity === 'high' ? 'bg-orange-500' :
                                photo.severity === 'medium' ? 'bg-yellow-500' :
                                'bg-green-500'
                              }`} />
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* AI Analysis from each photo */}
                    {photos.some((p: any) => p.description || p.suggestedAction) && (
                      <div className="mt-2 space-y-1">
                        {photos.map((photo: any, idx: number) => (
                          photo.description && (
                            <div key={idx} className="bg-blue-50 border border-blue-200 rounded p-2 text-xs">
                              <p className="text-blue-800">{photo.description}</p>
                              {photo.suggestedAction && (
                                <p className="text-blue-600 mt-1">→ {photo.suggestedAction}</p>
                              )}
                              {photo.estimatedCost && (
                                <p className="text-blue-700 font-medium mt-1">
                                  修理費用目安: ¥{photo.estimatedCost.toLocaleString()}
                                </p>
                              )}
                            </div>
                          )
                        ))}
                      </div>
                    )}

                    {/* Legacy AI Analysis (if exists at report level) */}
                    {report.aiAnalysis && (
                      <div className="bg-blue-50 border border-blue-200 rounded p-2 text-xs mt-2">
                        <p className="font-medium text-blue-700 mb-1">AI分析:</p>
                        <p className="text-blue-800">{report.aiAnalysis.detectedIssue}</p>
                        {report.aiAnalysis.suggestedAction && (
                          <p className="text-blue-600 mt-1">→ {report.aiAnalysis.suggestedAction}</p>
                        )}
                        {report.aiAnalysis.estimatedCost && (
                          <p className="text-blue-700 font-medium mt-1">
                            修理費用目安: ¥{report.aiAnalysis.estimatedCost.toLocaleString()}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Owner Comment */}
                    {(report.ownerComment || report.hostComment) && (
                      <div className="mt-2 bg-white border border-gray-200 rounded p-2">
                        <p className="text-xs text-gray-500 mb-1">オーナーコメント</p>
                        <p className="text-sm text-gray-700">{report.ownerComment || report.hostComment}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Action Buttons - Hide in report only mode */}
        {!reportOnly && <div className="space-y-3 pt-2">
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

          {/* Resume Work Button (Crew, In Progress tasks) */}
          {task.status === 'in_progress' && isAssignedCrew && userRole === 'crew' && onStartWork && (
            <button
              onClick={() => onStartWork(task)}
              className="w-full py-4 rounded-xl font-bold text-white text-lg bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 transition-all active:scale-98 shadow-lg"
            >
              <span className="flex items-center justify-center gap-2">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                清掃作業に戻る
              </span>
            </button>
          )}

          {/* Cancel Button */}
          {canCancel && (
            <button
              onClick={() => setShowCancelModal(true)}
              className="w-full py-3 border-2 border-red-300 text-red-600 rounded-xl font-medium hover:bg-red-50"
            >
              キャンセルする
            </button>
          )}

          {/* Delete Button (Host - Draft/Open tasks) */}
          {['draft', 'open'].includes(task.status) && isHost && onDelete && !showDeleteConfirm && (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="w-full py-3 border-2 border-gray-300 text-gray-600 rounded-xl font-medium hover:bg-gray-50 flex items-center justify-center gap-2"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              この募集を削除
            </button>
          )}

          {/* Delete Confirmation */}
          {showDeleteConfirm && (
            <div className="bg-gray-50 border border-gray-300 rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-2">
                <svg className="w-5 h-5 text-gray-600 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                <div>
                  <p className="font-bold text-gray-700">この募集を削除しますか？</p>
                  <p className="text-sm text-gray-500 mt-1">
                    削除すると元に戻せません
                  </p>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg"
                >
                  キャンセル
                </button>
                <button
                  onClick={async () => {
                    if (!onDelete) return;
                    setIsProcessing(true);
                    try {
                      await onDelete(task.id);
                      setShowDeleteConfirm(false);
                      onClose();
                      onRefresh?.();
                    } catch (error) {
                      console.error('Delete failed:', error);
                      alert('削除に失敗しました。もう一度お試しください。');
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                  disabled={isProcessing}
                  className="flex-1 py-2 bg-red-500 text-white rounded-lg font-medium disabled:opacity-50"
                >
                  {isProcessing ? '削除中...' : '削除する'}
                </button>
              </div>
            </div>
          )}

          {/* Chat Button (Matched/In Progress) */}
          {['matched', 'in_progress'].includes(task.status) && (isAssignedCrew || isHost) && onOpenChat && (
            <button
              onClick={() => onOpenChat(task.id)}
              className="w-full py-3 bg-emerald-50 text-emerald-600 rounded-xl font-medium flex items-center justify-center gap-2 hover:bg-emerald-100 transition-colors"
            >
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

          {/* Manual Complete Button (Host - Reviewing Tasks) */}
          {task.status === 'reviewing' && isHost && (
            <button
              onClick={async () => {
                if (isProcessing) return;
                setIsProcessing(true);
                try {
                  await manualCompleteTask(task.id);
                  onRefresh?.();
                } catch (err) {
                  console.error('Failed to complete task:', err);
                } finally {
                  setIsProcessing(false);
                }
              }}
              disabled={isProcessing}
              className="w-full py-3 bg-emerald-500 text-white rounded-xl font-medium flex items-center justify-center gap-2 hover:bg-emerald-600 transition-colors disabled:opacity-50"
            >
              {isProcessing ? (
                <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              )}
              清掃を承認して完了
            </button>
          )}

          {/* Review Crew Button (Host - Completed Tasks) */}
          {task.status === 'completed' && userRole === 'host' && isHost && task.assignedCrewId && !(task as TaskForMap & { hostReviewed?: boolean }).hostReviewed && (
            <button
              onClick={() => setShowReviewModal(true)}
              className="w-full py-3 bg-yellow-50 text-yellow-700 border-2 border-yellow-300 rounded-xl font-medium flex items-center justify-center gap-2 hover:bg-yellow-100 transition-colors"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              </svg>
              クルーを評価する
            </button>
          )}

          {/* Already Reviewed Badge (Host) */}
          {task.status === 'completed' && userRole === 'host' && isHost && (task as TaskForMap & { hostReviewed?: boolean }).hostReviewed && (
            <div className="bg-gray-100 rounded-xl p-3 text-center">
              <p className="text-gray-500 flex items-center justify-center gap-2">
                <svg className="w-5 h-5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                評価済み
              </p>
            </div>
          )}

          {/* Review Host Button (Crew - Completed Tasks) */}
          {task.status === 'completed' && userRole === 'crew' && isAssignedCrew && !(task as TaskForMap & { crewReviewed?: boolean }).crewReviewed && (
            <button
              onClick={() => setShowCrewReviewModal(true)}
              className="w-full py-3 bg-blue-50 text-blue-700 border-2 border-blue-300 rounded-xl font-medium flex items-center justify-center gap-2 hover:bg-blue-100 transition-colors"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              </svg>
              オーナーを評価する
            </button>
          )}

          {/* Already Reviewed Badge (Crew) */}
          {task.status === 'completed' && userRole === 'crew' && isAssignedCrew && (task as TaskForMap & { crewReviewed?: boolean }).crewReviewed && (
            <div className="bg-gray-100 rounded-xl p-3 text-center">
              <p className="text-gray-500 flex items-center justify-center gap-2">
                <svg className="w-5 h-5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                評価済み
              </p>
            </div>
          )}
        </div>}
        </div>
      </div>

      {/* Review Modal (Host → Crew) */}
      {showReviewModal && task.assignedCrewId && currentUserId && (
        <ReviewModal
          isOpen={showReviewModal}
          onClose={() => setShowReviewModal(false)}
          taskId={task.id}
          revieweeId={task.assignedCrewId}
          revieweeName="クルー"
          reviewerId={currentUserId}
          reviewType="host_to_crew"
          onSubmitted={() => {
            setShowReviewModal(false);
            onRefresh?.();
          }}
        />
      )}

      {/* Review Modal (Crew → Host) */}
      {showCrewReviewModal && task.hostId && currentUserId && (
        <ReviewModal
          isOpen={showCrewReviewModal}
          onClose={() => setShowCrewReviewModal(false)}
          taskId={task.id}
          revieweeId={task.hostId}
          revieweeName="オーナー"
          reviewerId={currentUserId}
          reviewType="crew_to_host"
          onSubmitted={() => {
            setShowCrewReviewModal(false);
            onRefresh?.();
          }}
        />
      )}

      {/* Cancel Task Modal */}
      {showCancelModal && (
        <CancelTaskModal
          task={task}
          userRole={userRole}
          onCancel={handleCancel}
          onClose={() => setShowCancelModal(false)}
        />
      )}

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
              <h2 className="text-xl font-bold pr-8 flex items-center gap-2">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                報酬受取設定
              </h2>
            </div>

            {/* Content */}
            <div className="p-4 space-y-3">
              {/* Quick Setup Badge */}
              <div className="bg-yellow-50 border-2 border-yellow-400 rounded-lg p-3 text-center">
                <p className="text-xl font-bold text-yellow-600 flex items-center justify-center gap-1">
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  たった3分で完了！
                </p>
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
                    setShowStripeOnboarding(false); // モーダルを閉じてローディングオーバーレイを表示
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
                      setShowStripeOnboarding(true); // エラー時はモーダルを再表示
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

      {/* Stripe Loading Overlay */}
      {isStartingStripe && (
        <div className="fixed inset-0 bg-black/80 z-[10001] flex items-center justify-center">
          <div className="bg-white rounded-2xl p-8 max-w-sm w-full mx-4 text-center">
            {/* Spinner */}
            <div className="relative w-20 h-20 mx-auto mb-6">
              <div className="absolute inset-0 border-4 border-gray-200 rounded-full"></div>
              <div className="absolute inset-0 border-4 border-[#00BF00] rounded-full border-t-transparent animate-spin"></div>
              <div className="absolute inset-0 flex items-center justify-center">
                <svg className="w-10 h-10 text-[#00BF00]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 2v6m0 4v10M2 12h6m4 0h10"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
              </div>
            </div>

            {/* Message */}
            <h3 className="text-xl font-bold text-gray-800 mb-2">
              Stripe登録の準備をしています...
            </h3>
            <p className="text-sm text-gray-600 mb-4">
              このまましばらくお待ちください
            </p>

            {/* Progress Dots */}
            <div className="flex items-center justify-center gap-2">
              <div className="w-2 h-2 bg-[#00BF00] rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
              <div className="w-2 h-2 bg-[#00BF00] rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
              <div className="w-2 h-2 bg-[#00BF00] rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
            </div>
          </div>
        </div>
      )}

      {/* Photo Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 bg-black/90 z-[10001] flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <img
            src={previewImage}
            alt="プレビュー"
            className="max-w-full max-h-full object-contain rounded-lg shadow-xl"
          />
          <button
            onClick={() => setPreviewImage(null)}
            className="absolute top-4 right-4 w-10 h-10 bg-white rounded-full flex items-center justify-center text-gray-700 text-xl shadow-lg"
          >
            ✕
          </button>
          <p className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/70 text-sm">
            タップして閉じる
          </p>
        </div>
      )}
    </Drawer>
  );
}
