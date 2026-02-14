import { useState } from 'react';
import { collection, addDoc, doc, updateDoc, getDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

interface ReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  taskId: string;
  revieweeId: string;
  revieweeName: string;
  revieweeAvatar?: string;
  reviewerId: string;
  reviewType: 'host_to_crew' | 'crew_to_host';
  onSubmitted?: () => void;
}

interface StarRatingProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}

function StarRating({ label, value, onChange }: StarRatingProps) {
  const [hoverValue, setHoverValue] = useState(0);

  return (
    <div className="mb-4">
      <p className="text-sm font-medium text-gray-700 mb-2">{label}</p>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            onMouseEnter={() => setHoverValue(star)}
            onMouseLeave={() => setHoverValue(0)}
            className="p-1 transition-transform hover:scale-110"
          >
            <svg
              className={`w-8 h-8 ${
                star <= (hoverValue || value)
                  ? 'text-yellow-400 fill-yellow-400'
                  : 'text-gray-300 fill-gray-300'
              }`}
              viewBox="0 0 24 24"
            >
              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ReviewModal({
  isOpen,
  onClose,
  taskId,
  revieweeId,
  revieweeName,
  revieweeAvatar,
  reviewerId,
  reviewType,
  onSubmitted,
}: ReviewModalProps) {
  // ホスト→クルー: 清掃品質、コミュニケーション、時間厳守
  // クルー→ホスト: 物件説明の正確さ、コミュニケーション
  const isHostToCrew = reviewType === 'host_to_crew';

  const [quality, setQuality] = useState(0);
  const [communication, setCommunication] = useState(0);
  const [punctuality, setPunctuality] = useState(0); // ホスト→クルーのみ
  const [accuracy, setAccuracy] = useState(0); // クルー→ホストのみ
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isValid = isHostToCrew
    ? quality > 0 && communication > 0 && punctuality > 0
    : accuracy > 0 && communication > 0;

  const handleSubmit = async () => {
    if (!isValid || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const now = Timestamp.now();

      // レビュー保存
      const metrics = isHostToCrew
        ? {
            quality,
            communication,
            speed: punctuality,
          }
        : {
            quality: accuracy, // 物件説明の正確さをqualityとして保存
            communication,
            speed: 5, // クルー→ホストでは使用しないが、スキーマ互換性のため
          };

      await addDoc(collection(db, 'reviews'), {
        taskId,
        fromUserId: reviewerId,
        toUserId: revieweeId,
        type: reviewType,
        metrics,
        comment: comment.trim(),
        createdAt: now,
      });

      // ユーザーの評価統計を更新
      const userRef = doc(db, 'users', revieweeId);
      const userDoc = await getDoc(userRef);

      if (userDoc.exists()) {
        const userData = userDoc.data();
        const currentStats = userData.stats || {
          rating_avg: 0,
          review_count: 0,
          jobs_completed: 0,
          cancel_count: 0,
        };

        // 新しい平均評価を計算
        const avgMetric = isHostToCrew
          ? (quality + communication + punctuality) / 3
          : (accuracy + communication) / 2;

        const newReviewCount = currentStats.review_count + 1;
        const newRatingAvg =
          (currentStats.rating_avg * currentStats.review_count + avgMetric) / newReviewCount;

        await updateDoc(userRef, {
          'stats.rating_avg': Math.round(newRatingAvg * 10) / 10,
          'stats.review_count': newReviewCount,
          updatedAt: now,
        });
      }

      // タスクに評価済みフラグを設定
      const taskRef = doc(db, 'tasks', taskId);
      const reviewedField = isHostToCrew ? 'hostReviewed' : 'crewReviewed';
      await updateDoc(taskRef, {
        [reviewedField]: true,
        updatedAt: now,
      });

      onSubmitted?.();
      onClose();
    } catch (err) {
      console.error('Failed to submit review:', err);
      setError('評価の送信に失敗しました。もう一度お試しください。');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      {/* Modal */}
      <div className="relative bg-white rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-xl">
        {/* Header */}
        <div className="sticky top-0 bg-white px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">評価を送信</h2>
          <button
            onClick={onClose}
            className="p-2 -mr-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {/* Reviewee Info */}
          <div className="flex items-center gap-3 mb-6 pb-4 border-b border-gray-100">
            {revieweeAvatar ? (
              <img
                src={revieweeAvatar}
                alt={revieweeName}
                className="w-14 h-14 rounded-full object-cover"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-emerald-100 flex items-center justify-center">
                <span className="text-emerald-600 font-bold text-xl">
                  {revieweeName.charAt(0)}
                </span>
              </div>
            )}
            <div>
              <p className="font-medium text-gray-900">{revieweeName}</p>
              <p className="text-sm text-gray-500">
                {isHostToCrew ? 'クルーを評価' : 'オーナーを評価'}
              </p>
            </div>
          </div>

          {/* Star Ratings */}
          {isHostToCrew ? (
            <>
              <StarRating
                label="清掃品質"
                value={quality}
                onChange={setQuality}
              />
              <StarRating
                label="コミュニケーション"
                value={communication}
                onChange={setCommunication}
              />
              <StarRating
                label="時間厳守"
                value={punctuality}
                onChange={setPunctuality}
              />
            </>
          ) : (
            <>
              <StarRating
                label="物件説明の正確さ"
                value={accuracy}
                onChange={setAccuracy}
              />
              <StarRating
                label="コミュニケーション"
                value={communication}
                onChange={setCommunication}
              />
            </>
          )}

          {/* Comment */}
          <div className="mt-4">
            <label className="text-sm font-medium text-gray-700 mb-2 block">
              コメント（任意）
            </label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                isHostToCrew
                  ? '清掃の感想やフィードバックを書いてください...'
                  : '物件やオーナーについての感想を書いてください...'
              }
              rows={3}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="mt-4 p-3 bg-red-50 text-red-600 text-sm rounded-lg">
              {error}
            </div>
          )}

          {/* Submit Button */}
          <button
            onClick={handleSubmit}
            disabled={!isValid || submitting}
            className={`w-full mt-6 py-3 rounded-xl font-medium transition-colors ${
              isValid && !submitting
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-gray-200 text-gray-400 cursor-not-allowed'
            }`}
          >
            {submitting ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                送信中...
              </span>
            ) : (
              '評価を送信'
            )}
          </button>

          {/* Skip Option */}
          <button
            onClick={onClose}
            className="w-full mt-3 py-2 text-gray-500 text-sm hover:text-gray-700"
          >
            あとで評価する
          </button>
        </div>
      </div>
    </div>
  );
}
