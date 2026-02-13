import { useState } from 'react';
import { StarRating } from './StarRating';
import type { ReviewType, ReviewMetrics } from '@/types';

interface ReviewFormProps {
  taskId: string;
  toUserId: string;
  toUserName: string;
  toUserAvatar?: string;
  reviewType: ReviewType;
  onSubmit: (review: ReviewFormData) => void;
  onCancel: () => void;
}

export interface ReviewFormData {
  taskId: string;
  toUserId: string;
  type: ReviewType;
  metrics: ReviewMetrics;
  comment: string;
}

const METRIC_LABELS: Record<ReviewType, Record<keyof ReviewMetrics, { label: string; description: string }>> = {
  host_to_crew: {
    communication: {
      label: 'コミュニケーション',
      description: '連絡の取りやすさ、レスポンスの速さ',
    },
    quality: {
      label: '清掃の丁寧さ',
      description: '清掃のクオリティ、細部への配慮',
    },
    speed: {
      label: '作業スピード',
      description: '効率的な作業、時間通りの完了',
    },
  },
  crew_to_host: {
    communication: {
      label: 'コミュニケーション',
      description: '指示の明確さ、連絡の取りやすさ',
    },
    quality: {
      label: '仕事環境',
      description: '必要な備品・道具の準備',
    },
    speed: {
      label: '対応の速さ',
      description: '問い合わせへの返答スピード',
    },
  },
};

export function ReviewForm({
  taskId,
  toUserId,
  toUserName,
  toUserAvatar,
  reviewType,
  onSubmit,
  onCancel,
}: ReviewFormProps) {
  const [metrics, setMetrics] = useState<ReviewMetrics>({
    communication: 5,
    quality: 5,
    speed: 5,
  });
  const [comment, setComment] = useState('');

  const labels = METRIC_LABELS[reviewType];
  const averageRating =
    (metrics.communication + metrics.quality + metrics.speed) / 3;

  const handleMetricChange = (key: keyof ReviewMetrics, value: number) => {
    setMetrics((prev) => ({
      ...prev,
      [key]: value as 1 | 2 | 3 | 4 | 5,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      taskId,
      toUserId,
      type: reviewType,
      metrics,
      comment: comment.trim(),
    });
  };

  const quickComments =
    reviewType === 'host_to_crew'
      ? [
          '丁寧に清掃していただきました',
          '時間通りに対応いただけました',
          'また依頼したいです',
        ]
      : [
          '分かりやすい指示でした',
          'スムーズに作業できました',
          '親切に対応いただきました',
        ];

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* User Info */}
      <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-xl">
        {toUserAvatar ? (
          <img
            src={toUserAvatar}
            alt={toUserName}
            className="w-14 h-14 rounded-full"
          />
        ) : (
          <div className="w-14 h-14 rounded-full bg-gray-300 flex items-center justify-center text-2xl">
            👤
          </div>
        )}
        <div>
          <p className="font-bold text-gray-800">{toUserName}</p>
          <p className="text-sm text-gray-500">
            {reviewType === 'host_to_crew' ? 'Crew' : 'Host'}
          </p>
        </div>
      </div>

      {/* Overall Rating Display */}
      <div className="text-center py-4 bg-gradient-to-r from-yellow-50 to-orange-50 rounded-xl">
        <p className="text-sm text-gray-600 mb-2">総合評価</p>
        <div className="flex items-center justify-center gap-3">
          <StarRating rating={Math.round(averageRating)} readonly size="lg" />
          <span className="text-3xl font-bold text-gray-800">
            {averageRating.toFixed(1)}
          </span>
        </div>
      </div>

      {/* Individual Metrics */}
      <div className="space-y-4">
        {(Object.keys(labels) as Array<keyof ReviewMetrics>).map((key) => (
          <div key={key} className="bg-white rounded-xl p-4 border border-gray-100">
            <div className="flex justify-between items-start mb-2">
              <div>
                <p className="font-medium text-gray-800">{labels[key].label}</p>
                <p className="text-xs text-gray-500">{labels[key].description}</p>
              </div>
              <span className="text-lg font-bold text-yellow-500">
                {metrics[key]}
              </span>
            </div>
            <StarRating
              rating={metrics[key]}
              onChange={(value) => handleMetricChange(key, value)}
              size="md"
            />
          </div>
        ))}
      </div>

      {/* Quick Comments */}
      <div>
        <p className="text-sm font-medium text-gray-700 mb-2">
          よく使うコメント
        </p>
        <div className="flex flex-wrap gap-2">
          {quickComments.map((text) => (
            <button
              key={text}
              type="button"
              onClick={() =>
                setComment((prev) => (prev ? `${prev}\n${text}` : text))
              }
              className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-full text-sm hover:bg-gray-200"
            >
              {text}
            </button>
          ))}
        </div>
      </div>

      {/* Comment */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          コメント（任意）
        </label>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={4}
          placeholder="具体的なフィードバックを入力してください"
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 resize-none"
        />
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
        >
          スキップ
        </button>
        <button
          type="submit"
          className="flex-1 py-3 bg-blue-500 text-white font-bold rounded-lg hover:bg-blue-600"
        >
          レビューを送信
        </button>
      </div>
    </form>
  );
}
