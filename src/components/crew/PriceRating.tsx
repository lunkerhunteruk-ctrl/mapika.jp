// 報酬の魅力度を5段階で評価
// 相場との比較に基づく

export type PriceRatingLevel = 1 | 2 | 3 | 4 | 5;

export interface PriceRatingInfo {
  level: PriceRatingLevel;
  stars: number;
  label: string;
  labelShort: string;
  description: string;
  color: string;
  bgColor: string;
  borderColor: string;
  iconType: 'fire' | 'sparkle' | 'thumbsup' | 'book' | 'handshake' | 'clipboard';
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

/**
 * カラースキーム（Fortniteスタイル - マップマーカーと統一）
 * ⭐1-2: スレートグレー（相場以下）
 * ⭐3: グリーン（相場通り・ブランドカラー）
 * ⭐4: ブルー（好条件）
 * ⭐5: ゴールド（最高条件）
 */

// 評価レベルから詳細情報を取得
export function getPriceRatingInfo(level: PriceRatingLevel): PriceRatingInfo {
  const ratings: Record<PriceRatingLevel, PriceRatingInfo> = {
    5: {
      level: 5,
      stars: 5,
      label: 'お宝案件',
      labelShort: 'お宝',
      description: '激レア高報酬！相場より大幅に高い。早い者勝ち！',
      color: 'text-amber-600',       // ゴールド
      bgColor: 'bg-amber-50',
      borderColor: 'border-amber-400',
      iconType: 'fire',
    },
    4: {
      level: 4,
      stars: 4,
      label: '好条件',
      labelShort: '好条件',
      description: '相場より高め。狙い目の案件です',
      color: 'text-blue-600',        // ブルー
      bgColor: 'bg-blue-50',
      borderColor: 'border-blue-400',
      iconType: 'sparkle',
    },
    3: {
      level: 3,
      stars: 3,
      label: '標準',
      labelShort: '標準',
      description: '相場通りの報酬。安定した案件です',
      color: 'text-emerald-600',     // グリーン（ブランドカラー）
      bgColor: 'bg-emerald-50',
      borderColor: 'border-emerald-400',
      iconType: 'thumbsup',
    },
    2: {
      level: 2,
      stars: 2,
      label: 'お手軽',
      labelShort: 'お手軽',
      description: '近場でサクッと。経験を積みたい方に',
      color: 'text-slate-600',       // スレートグレー
      bgColor: 'bg-slate-50',
      borderColor: 'border-slate-300',
      iconType: 'book',
    },
    1: {
      level: 1,
      stars: 1,
      label: 'お手軽',
      labelShort: 'お手軽',
      description: '近場でサクッと。スキマ時間に',
      color: 'text-slate-500',       // スレートグレー
      bgColor: 'bg-slate-50',
      borderColor: 'border-slate-300',
      iconType: 'handshake',
    },
  };

  return ratings[level];
}

// レベルに応じたドットカラー
const DOT_COLORS: Record<PriceRatingLevel, string> = {
  5: '#F59E0B', // ゴールド
  4: '#3B82F6', // ブルー
  3: '#00BF00', // グリーン
  2: '#9CA3AF', // グレー
  1: '#9CA3AF', // グレー
};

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

  const dotSizeClasses = {
    sm: 'w-2 h-2',
    md: 'w-2.5 h-2.5',
    lg: 'w-3 h-3',
  };

  return (
    <span
      className={`
        inline-flex items-center rounded-full font-medium
        ${info.bgColor} ${info.color} border ${info.borderColor}
        ${sizeClasses[size]}
      `}
    >
      {showStars && (
        <span
          className={`${dotSizeClasses[size]} rounded-full inline-block`}
          style={{ backgroundColor: DOT_COLORS[level] }}
        />
      )}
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
          <div>
            <p className={`font-bold ${info.color}`}>{info.label}</p>
            <div className="flex items-center gap-0.5 text-amber-500">
              {Array.from({ length: info.stars }).map((_, i) => (
                <svg key={i} className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                </svg>
              ))}
            </div>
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

// フィルター用の選択肢（カラースキーム対応）
// value: -1 は ★1-2（お手軽）を表す特別な値
export const PRICE_RATING_FILTER_OPTIONS = [
  { value: 0, label: 'すべて', labelLong: 'すべての案件', iconType: 'clipboard' as const, color: null, dotColor: null },
  { value: 5, label: 'お宝', labelLong: 'お宝案件（激レア高報酬）', iconType: 'fire' as const, color: '#F59E0B', dotColor: '#F59E0B' },
  { value: 4, label: '好条件', labelLong: '好条件（相場より高め）', iconType: 'sparkle' as const, color: '#3B82F6', dotColor: '#3B82F6' },
  { value: 3, label: '標準', labelLong: '標準（相場通り）', iconType: 'thumbsup' as const, color: '#00BF00', dotColor: '#00BF00' },
  { value: -1, label: 'お手軽', labelLong: 'お手軽（近場でサクッと）', iconType: 'book' as const, color: '#708090', dotColor: '#9CA3AF' },
];

// フィルタリング関数
export function filterByPriceRating(taskRating: number, filterValue: number): boolean {
  if (filterValue === 0) return true; // すべて
  if (filterValue === -1) return taskRating <= 2; // ★1-2（お手軽）
  return taskRating === filterValue; // 完全一致
}
