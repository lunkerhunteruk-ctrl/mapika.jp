// 報酬の魅力度を5段階で評価
// 相場との比較に基づく

export type PriceRatingLevel = 1 | 2 | 3 | 4 | 5;

export interface PriceRatingInfo {
  level: PriceRatingLevel;
  stars: string;
  label: string;
  labelShort: string;
  description: string;
  color: string;
  bgColor: string;
  borderColor: string;
  emoji: string;
}

// 相場比率から評価レベルを計算
// ratio = 実際の報酬 / 相場
export function calculatePriceRating(ratio: number): PriceRatingLevel {
  if (ratio >= 1.3) return 5;      // 30%以上高い
  if (ratio >= 1.1) return 4;      // 10-30%高い
  if (ratio >= 0.9) return 3;      // ±10%（相場通り）
  if (ratio >= 0.7) return 2;      // 10-30%低い
  return 1;                         // 30%以上低い
}

// 報酬額と相場から評価を取得
export function getPriceRatingFromAmount(
  amount: number,
  marketAverage: number
): PriceRatingLevel {
  if (marketAverage <= 0) return 3; // 相場データなしは中間
  const ratio = amount / marketAverage;
  return calculatePriceRating(ratio);
}

// 評価レベルから詳細情報を取得
export function getPriceRatingInfo(level: PriceRatingLevel): PriceRatingInfo {
  const ratings: Record<PriceRatingLevel, PriceRatingInfo> = {
    5: {
      level: 5,
      stars: '★★★★★',
      label: '絶好の条件！',
      labelShort: '超高',
      description: '相場より大幅に高い報酬です。早い者勝ち！',
      color: 'text-amber-600',
      bgColor: 'bg-amber-50',
      borderColor: 'border-amber-400',
      emoji: '🔥',
    },
    4: {
      level: 4,
      stars: '★★★★☆',
      label: '好条件',
      labelShort: '高め',
      description: '相場より高めの報酬設定です',
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
      borderColor: 'border-emerald-300',
      emoji: '✨',
    },
    3: {
      level: 3,
      stars: '★★★☆☆',
      label: '適正価格',
      labelShort: '適正',
      description: '相場通りの標準的な報酬です',
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
      borderColor: 'border-blue-300',
      emoji: '👍',
    },
    2: {
      level: 2,
      stars: '★★☆☆☆',
      label: '経験重視',
      labelShort: 'やや低',
      description: '実績作りにおすすめの案件です',
      color: 'text-gray-600',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-300',
      emoji: '📚',
    },
    1: {
      level: 1,
      stars: '★☆☆☆☆',
      label: 'お手伝い案件',
      labelShort: '低め',
      description: '近場で時間がある時に',
      color: 'text-gray-500',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-200',
      emoji: '🤝',
    },
  };

  return ratings[level];
}

interface PriceRatingBadgeProps {
  level: PriceRatingLevel;
  size?: 'sm' | 'md' | 'lg';
  showStars?: boolean;
  showLabel?: boolean;
}

export function PriceRatingBadge({
  level,
  size = 'md',
  showStars = true,
  showLabel = true,
}: PriceRatingBadgeProps) {
  const info = getPriceRatingInfo(level);

  const sizeClasses = {
    sm: 'px-2 py-0.5 text-xs gap-1',
    md: 'px-3 py-1 text-sm gap-1.5',
    lg: 'px-4 py-1.5 text-base gap-2',
  };

  return (
    <span
      className={`
        inline-flex items-center rounded-full font-medium
        ${info.bgColor} ${info.color} border ${info.borderColor}
        ${sizeClasses[size]}
      `}
    >
      <span>{info.emoji}</span>
      {showStars && <span className="text-amber-500">{info.stars}</span>}
      {showLabel && <span>{size === 'sm' ? info.labelShort : info.label}</span>}
    </span>
  );
}

interface PriceRatingCardProps {
  level: PriceRatingLevel;
  amount: number;
  marketAverage?: number;
}

export function PriceRatingCard({ level, amount, marketAverage }: PriceRatingCardProps) {
  const info = getPriceRatingInfo(level);

  const percentDiff = marketAverage && marketAverage > 0
    ? Math.round(((amount - marketAverage) / marketAverage) * 100)
    : null;

  return (
    <div className={`rounded-xl p-4 ${info.bgColor} border-2 ${info.borderColor}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-2xl">{info.emoji}</span>
          <div>
            <p className={`font-bold ${info.color}`}>{info.label}</p>
            <p className="text-amber-500 text-sm">{info.stars}</p>
          </div>
        </div>
        {percentDiff !== null && (
          <div className="text-right">
            <p className={`text-lg font-bold ${percentDiff >= 0 ? 'text-emerald-600' : 'text-gray-500'}`}>
              {percentDiff >= 0 ? '+' : ''}{percentDiff}%
            </p>
            <p className="text-xs text-gray-500">相場比</p>
          </div>
        )}
      </div>
      <p className="text-sm text-gray-600">{info.description}</p>
      {marketAverage && marketAverage > 0 && (
        <div className="mt-3 pt-3 border-t border-gray-200 flex justify-between text-sm">
          <span className="text-gray-500">エリア相場</span>
          <span className="font-medium text-gray-700">¥{marketAverage.toLocaleString()}</span>
        </div>
      )}
    </div>
  );
}

// フィルター用の選択肢
export const PRICE_RATING_FILTER_OPTIONS = [
  { value: 0, label: 'すべて', emoji: '📋' },
  { value: 5, label: '★5 絶好', emoji: '🔥' },
  { value: 4, label: '★4 好条件', emoji: '✨' },
  { value: 3, label: '★3 適正', emoji: '👍' },
  { value: 2, label: '★2 経験', emoji: '📚' },
  { value: 1, label: '★1 お手伝い', emoji: '🤝' },
];
