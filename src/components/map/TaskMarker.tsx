import { AdvancedMarker } from '@vis.gl/react-google-maps';
import type { TaskForMap } from '@/types';

interface TaskMarkerProps {
  task: TaskForMap;
  onClick: (task: TaskForMap) => void;
}

/**
 * 報酬評価に応じたマーカースタイルを取得
 */
function getMarkerStyle(priceRating: number, isEmergency: boolean) {
  // 緊急案件は常に最優先
  if (isEmergency) {
    return {
      size: 'w-12 h-12',
      bgColor: 'bg-red-500',
      textSize: 'text-xl',
      icon: '🚨',
      badgeBg: 'bg-red-700 text-white',
      pulse: true,
      pulseColor: 'bg-red-500',
      ring: true,
      ringColor: 'ring-red-300',
      opacity: '',
      zIndex: 50,
    };
  }

  switch (priceRating) {
    case 5: // 絶好の条件！
      return {
        size: 'w-12 h-12',
        bgColor: 'bg-gradient-to-br from-amber-400 to-orange-500',
        textSize: 'text-xl',
        icon: '🔥',
        badgeBg: 'bg-amber-600 text-white',
        pulse: false, // glow-goldアニメーションを使用
        pulseColor: 'bg-amber-400',
        ring: true,
        ringColor: 'ring-amber-300',
        opacity: '',
        zIndex: 40,
      };
    case 4: // 好条件
      return {
        size: 'w-11 h-11',
        bgColor: 'bg-gradient-to-br from-emerald-400 to-emerald-600',
        textSize: 'text-lg',
        icon: '✨',
        badgeBg: 'bg-emerald-600 text-white',
        pulse: false,
        pulseColor: '',
        ring: true,
        ringColor: 'ring-emerald-300',
        opacity: '',
        zIndex: 30,
      };
    case 3: // 適正価格
      return {
        size: 'w-10 h-10',
        bgColor: 'bg-emerald-500',
        textSize: 'text-lg',
        icon: '🧹',
        badgeBg: 'bg-white text-emerald-600',
        pulse: false,
        pulseColor: '',
        ring: false,
        ringColor: '',
        opacity: '',
        zIndex: 20,
      };
    case 2: // 経験重視
      return {
        size: 'w-9 h-9',
        bgColor: 'bg-gray-400',
        textSize: 'text-base',
        icon: '🧹',
        badgeBg: 'bg-gray-200 text-gray-600',
        pulse: false,
        pulseColor: '',
        ring: false,
        ringColor: '',
        opacity: 'opacity-80',
        zIndex: 10,
      };
    case 1: // お手伝い案件
    default:
      return {
        size: 'w-8 h-8',
        bgColor: 'bg-gray-300',
        textSize: 'text-sm',
        icon: '🧹',
        badgeBg: 'bg-gray-100 text-gray-500',
        pulse: false,
        pulseColor: '',
        ring: false,
        ringColor: '',
        opacity: 'opacity-60',
        zIndex: 5,
      };
  }
}

/**
 * タスクを地図上に表示するマーカーコンポーネント
 * - 緊急案件: 赤く点滅（最優先）
 * - ★5案件: 金色で点滅（絶好の条件）
 * - ★4案件: 緑で目立つ（好条件）
 * - ★3案件: 青（適正価格）
 * - ★2以下: 小さく控えめ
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
      <div
        className={`
          relative flex items-center justify-center
          ${style.size} rounded-full shadow-lg cursor-pointer
          transition-transform hover:scale-110
          ${style.bgColor}
          ${style.opacity}
          ${style.ring ? `ring-4 ${style.ringColor} ring-opacity-50` : ''}
          ${priceRating === 5 && !task.is_emergency ? 'animate-glow-gold animate-bounce-subtle' : ''}
        `}
      >
        {/* Inner icon */}
        <div className={`text-white ${style.textSize}`}>
          {style.icon}
        </div>

        {/* Pulse ring for emergency */}
        {task.is_emergency && (
          <div className="absolute inset-0 rounded-full bg-red-500 animate-ping opacity-50" />
        )}

        {/* Outer glow pulse for ★5 */}
        {priceRating === 5 && !task.is_emergency && (
          <>
            <div className="absolute inset-0 rounded-full bg-amber-400 animate-ping opacity-30" />
            <div className="absolute -inset-1 rounded-full bg-gradient-to-r from-amber-300 to-orange-400 animate-pulse-slow opacity-40 blur-sm" />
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

        {/* Rating stars for ★4-5 */}
        {priceRating >= 4 && !task.is_emergency && (
          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-white px-1 rounded text-xs shadow">
            {priceRating === 5 ? '★★★★★' : '★★★★'}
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
