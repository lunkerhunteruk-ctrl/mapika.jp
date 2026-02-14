import { AdvancedMarker } from '@vis.gl/react-google-maps';
import type { TaskForMap } from '@/types';

interface TaskMarkerProps {
  task: TaskForMap;
  onClick: (task: TaskForMap) => void;
}

/**
 * カラースキーム（Fortniteスタイル）
 * ⭐1-2: スレートグレー（相場以下）
 * ⭐3: グリーン（相場通り・ブランドカラー）
 * ⭐4: ブルー（好条件）
 * ⭐5: ゴールド（最高条件）
 */
const MARKER_COLORS = {
  gray: {
    bg: '#708090',      // Slate Gray
    glow: 'rgba(112, 128, 144, 0.6)',
  },
  green: {
    bg: '#00BF00',      // Brand Green
    glow: 'rgba(0, 191, 0, 0.6)',
  },
  blue: {
    bg: '#3B82F6',      // Blue
    glow: 'rgba(59, 130, 246, 0.6)',
  },
  gold: {
    bg: '#F59E0B',      // Gold
    glow: 'rgba(245, 158, 11, 0.6)',
  },
  emergency: {
    bg: '#EF4444',      // Red
    glow: 'rgba(239, 68, 68, 0.6)',
  },
};

/**
 * 報酬評価に応じたマーカースタイルを取得
 */
function getMarkerStyle(priceRating: number, isEmergency: boolean) {
  // 緊急案件は常に最優先（赤い高速点滅）
  if (isEmergency) {
    return {
      size: 'w-14 h-14',
      color: MARKER_COLORS.emergency,
      textSize: 'text-2xl',
      icon: '🚨',
      badgeBg: 'bg-red-700 text-white',
      isGold: false,
      isEmergency: true,
      zIndex: 60,
    };
  }

  switch (priceRating) {
    case 5: // ゴールド - 最高条件
      return {
        size: 'w-12 h-12',
        color: MARKER_COLORS.gold,
        textSize: 'text-xl',
        icon: '👑',
        badgeBg: 'bg-amber-600 text-white',
        isGold: true,
        isEmergency: false,
        zIndex: 40,
      };
    case 4: // ブルー - 好条件
      return {
        size: 'w-11 h-11',
        color: MARKER_COLORS.blue,
        textSize: 'text-lg',
        icon: '✨',
        badgeBg: 'bg-blue-600 text-white',
        isGold: false,
        isEmergency: false,
        zIndex: 30,
      };
    case 3: // グリーン - 相場通り（最も多い）
      return {
        size: 'w-10 h-10',
        color: MARKER_COLORS.green,
        textSize: 'text-lg',
        icon: '🧹',
        badgeBg: 'bg-white text-emerald-600',
        isGold: false,
        isEmergency: false,
        zIndex: 20,
      };
    case 2: // スレートグレー - 相場以下
    case 1:
    default:
      return {
        size: 'w-9 h-9',
        color: MARKER_COLORS.gray,
        textSize: 'text-base',
        icon: '🧹',
        badgeBg: 'bg-gray-200 text-gray-600',
        isGold: false,
        isEmergency: false,
        zIndex: 10,
      };
  }
}

/**
 * タスクを地図上に表示するマーカーコンポーネント
 * - 緊急案件: 赤く点滅（最優先）
 * - ★5案件: ゴールドでキラキラ（最高条件）
 * - ★4案件: ブルー（好条件）
 * - ★3案件: グリーン（相場通り・ブランドカラー）
 * - ★1-2案件: スレートグレー（相場以下）
 * 全マーカー: ポワンポワン点滅エフェクト
 */
export function TaskMarker({ task, onClick }: TaskMarkerProps) {
  const priceRating = task.priceRating || 3;
  const style = getMarkerStyle(priceRating, task.is_emergency);

  return (
    <AdvancedMarker
      position={{ lat: task.geo.lat, lng: task.geo.lng }}
      onClick={() => onClick(task)}
      zIndex={style.zIndex}
    >
      <div className="relative">
        {/* メインマーカー */}
        <div
          className={`
            relative flex items-center justify-center
            ${style.size} rounded-full shadow-lg cursor-pointer
            transition-transform hover:scale-110
            ${style.isEmergency ? 'animate-emergency-pulse' : style.isGold ? 'animate-gold-sparkle' : 'animate-marker-glow'}
          `}
          style={{
            backgroundColor: style.color.bg,
            color: style.color.glow,
          }}
        >
          {/* Inner icon */}
          <div className={`text-white ${style.textSize} drop-shadow-md`}>
            {style.icon}
          </div>

          {/* 緊急案件用の追加パルスリング（より目立つ） */}
          {style.isEmergency && (
            <>
              <div
                className="absolute inset-0 rounded-full animate-ping opacity-40"
                style={{ backgroundColor: style.color.bg }}
              />
              <div
                className="absolute -inset-2 rounded-full animate-pulse opacity-30"
                style={{ backgroundColor: style.color.bg }}
              />
            </>
          )}
        </div>

        {/* ゴールド専用キラキラエフェクト */}
        {style.isGold && (
          <>
            {/* 輝く星エフェクト */}
            <div
              className="absolute -top-2 -left-1 w-3 h-3 animate-sparkle-star"
              style={{ color: '#FCD34D' }}
            >
              ✦
            </div>
            <div
              className="absolute -top-1 -right-2 w-2 h-2 animate-sparkle-star-delayed"
              style={{ color: '#FBBF24' }}
            >
              ✦
            </div>
            <div
              className="absolute -bottom-1 -left-2 w-2 h-2 animate-sparkle-star-delayed-2"
              style={{ color: '#FDE68A' }}
            >
              ✦
            </div>
            <div
              className="absolute bottom-0 -right-1 w-3 h-3 animate-sparkle-star"
              style={{ color: '#F59E0B', animationDelay: '0.7s' }}
            >
              ✦
            </div>
          </>
        )}

        {/* Price badge */}
        <div
          className={`
            absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full text-xs font-bold
            ${style.badgeBg}
            shadow-md
          `}
        >
          ¥{(task.pricing.amount / 1000).toFixed(0)}k
        </div>

        {/* Rating indicator for ★4-5 */}
        {priceRating >= 4 && !task.is_emergency && (
          <div
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded text-xs shadow-md font-bold"
            style={{
              backgroundColor: style.isGold ? '#FEF3C7' : '#DBEAFE',
              color: style.isGold ? '#B45309' : '#1D4ED8',
            }}
          >
            {style.isGold ? '★5' : '★4'}
          </div>
        )}
      </div>
    </AdvancedMarker>
  );
}

/**
 * 現在地マーカー
 */
export function CurrentLocationMarker({ position }: { position: { lat: number; lng: number } }) {
  return (
    <AdvancedMarker position={position}>
      <div className="relative">
        {/* Outer pulse */}
        <div className="absolute inset-0 w-6 h-6 bg-emerald-400 rounded-full animate-ping opacity-50" />
        {/* Inner dot */}
        <div className="relative w-6 h-6 bg-emerald-500 border-3 border-white rounded-full shadow-lg" />
      </div>
    </AdvancedMarker>
  );
}
