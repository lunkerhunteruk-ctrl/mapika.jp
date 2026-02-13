import { StarRating } from './StarRating';
import type { Review, ReviewMetrics } from '@/types';

interface ReviewCardProps {
  review: Review & {
    fromUserName?: string;
    fromUserAvatar?: string;
  };
}

const METRIC_LABELS: Record<keyof ReviewMetrics, string> = {
  communication: 'コミュニケーション',
  quality: '丁寧さ',
  speed: 'スピード',
};

export function ReviewCard({ review }: ReviewCardProps) {
  const averageRating =
    (review.metrics.communication + review.metrics.quality + review.metrics.speed) / 3;

  const formatDate = (timestamp: { seconds: number } | undefined) => {
    if (!timestamp) return '';
    const date = new Date(timestamp.seconds * 1000);
    return date.toLocaleDateString('ja-JP', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  return (
    <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
      {/* Header */}
      <div className="flex items-start gap-3 mb-3">
        {review.fromUserAvatar ? (
          <img
            src={review.fromUserAvatar}
            alt={review.fromUserName || ''}
            className="w-10 h-10 rounded-full"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center">
            👤
          </div>
        )}
        <div className="flex-1">
          <p className="font-medium text-gray-800">
            {review.fromUserName || '匿名'}
          </p>
          <div className="flex items-center gap-2">
            <StarRating rating={Math.round(averageRating)} readonly size="sm" />
            <span className="text-sm text-gray-500">
              {formatDate(review.createdAt)}
            </span>
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-xs ${
            review.type === 'host_to_crew'
              ? 'bg-emerald-100 text-emerald-700'
              : 'bg-blue-100 text-blue-700'
          }`}
        >
          {review.type === 'host_to_crew' ? 'Host→Crew' : 'Crew→Host'}
        </span>
      </div>

      {/* Metrics */}
      <div className="flex gap-4 mb-3 text-sm">
        {(Object.keys(review.metrics) as Array<keyof ReviewMetrics>).map((key) => (
          <div key={key} className="flex items-center gap-1">
            <span className="text-gray-500">{METRIC_LABELS[key]}</span>
            <span className="text-yellow-500">★</span>
            <span className="font-medium text-gray-700">{review.metrics[key]}</span>
          </div>
        ))}
      </div>

      {/* Comment */}
      {review.comment && (
        <p className="text-gray-600 text-sm leading-relaxed">{review.comment}</p>
      )}
    </div>
  );
}

export function ReviewList({
  reviews,
}: {
  reviews: Array<Review & { fromUserName?: string; fromUserAvatar?: string }>;
}) {
  if (reviews.length === 0) {
    return (
      <div className="text-center py-8 text-gray-400">
        <p className="text-3xl mb-2">📝</p>
        <p>まだレビューがありません</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {reviews.map((review) => (
        <ReviewCard key={review.id} review={review} />
      ))}
    </div>
  );
}
