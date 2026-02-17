import { AdvancedMarker } from '@vis.gl/react-google-maps';
import type { TaskForMap } from '@/types';
import { getPriceRatingFromAmount } from '@/components/crew/PriceRating';

interface TaskMarkerProps {
  task: TaskForMap;
  onClick: (task: TaskForMap) => void;
}

/**
 * カラースキーム（マピカスタイル - ピカッと光る）
 * ★1-2: スレートグレー（相場以下）- 控えめに光る
 * ★3: グリーン（相場通り・ブランドカラー）- しっかり光る
 * ★4: ブルー（好条件）- 明るく光る
 * ★5: ゴールド（最高条件）- キラキラ輝く
 * 緊急: レッド - 強く点滅
 */
const MARKER_STYLES = {
  gray: {
    bg: 'linear-gradient(135deg, #94A3B8 0%, #64748B 100%)',
    glow: 'rgba(100, 116, 139, 0.5)',
    shadow: '0 4px 14px -2px rgba(100, 116, 139, 0.4)',
    ring: 'rgba(100, 116, 139, 0.3)',
  },
  green: {
    bg: 'linear-gradient(135deg, #22C55E 0%, #00BF00 50%, #16A34A 100%)',
    glow: 'rgba(0, 191, 0, 0.6)',
    shadow: '0 4px 20px -2px rgba(0, 191, 0, 0.5)',
    ring: 'rgba(0, 191, 0, 0.4)',
  },
  blue: {
    bg: 'linear-gradient(135deg, #60A5FA 0%, #3B82F6 50%, #2563EB 100%)',
    glow: 'rgba(59, 130, 246, 0.6)',
    shadow: '0 4px 20px -2px rgba(59, 130, 246, 0.5)',
    ring: 'rgba(59, 130, 246, 0.4)',
  },
  gold: {
    bg: 'linear-gradient(135deg, #FCD34D 0%, #F59E0B 50%, #D97706 100%)',
    glow: 'rgba(245, 158, 11, 0.7)',
    shadow: '0 4px 24px -2px rgba(245, 158, 11, 0.6)',
    ring: 'rgba(245, 158, 11, 0.5)',
  },
  emergency: {
    bg: 'linear-gradient(135deg, #F87171 0%, #EF4444 50%, #DC2626 100%)',
    glow: 'rgba(239, 68, 68, 0.7)',
    shadow: '0 4px 24px -2px rgba(239, 68, 68, 0.6)',
    ring: 'rgba(239, 68, 68, 0.5)',
  },
};

/**
 * 報酬評価に応じたマーカースタイルを取得
 */
function getMarkerStyle(priceRating: number, isEmergency: boolean) {
  if (isEmergency) {
    return {
      size: 44,
      colors: MARKER_STYLES.emergency,
      isGold: false,
      isEmergency: true,
      zIndex: 60,
    };
  }

  switch (priceRating) {
    case 5:
      return {
        size: 40,
        colors: MARKER_STYLES.gold,
        isGold: true,
        isEmergency: false,
        zIndex: 40,
      };
    case 4:
      return {
        size: 36,
        colors: MARKER_STYLES.blue,
        isGold: false,
        isEmergency: false,
        zIndex: 30,
      };
    case 3:
      return {
        size: 32,
        colors: MARKER_STYLES.green,
        isGold: false,
        isEmergency: false,
        zIndex: 20,
      };
    case 2:
    case 1:
    default:
      return {
        size: 28,
        colors: MARKER_STYLES.gray,
        isGold: false,
        isEmergency: false,
        zIndex: 10,
      };
  }
}

/**
 * タスクを地図上に表示するマーカーコンポーネント
 * 「マップがピカッと光る」コンセプト
 * - 柔らかいグロー効果で光って見える
 * - グラデーションで立体感
 * - リップルアニメーションで注目を集める
 */
export function TaskMarker({ task, onClick }: TaskMarkerProps) {
  const priceRating = task.priceRating || (task.marketAverage && task.marketAverage > 0
    ? getPriceRatingFromAmount(task.pricing.amount, task.marketAverage)
    : 3);
  const style = getMarkerStyle(priceRating, task.is_emergency);

  const animationClass = style.isEmergency
    ? 'animate-emergency-glow'
    : style.isGold
    ? 'animate-gold-glow'
    : 'animate-soft-glow';

  return (
    <AdvancedMarker
      position={{ lat: task.geo.lat, lng: task.geo.lng }}
      onClick={() => onClick(task)}
      zIndex={style.zIndex}
    >
      <div className="relative" style={{ width: style.size + 20, height: style.size + 20 }}>
        {/* リップルエフェクト（外側に広がる波紋） */}
        <div
          className={`absolute rounded-full ${style.isEmergency ? 'animate-ripple-fast' : 'animate-ripple'}`}
          style={{
            width: style.size,
            height: style.size,
            top: 10,
            left: 10,
            backgroundColor: style.colors.ring,
          }}
        />

        {/* ゴールド用の追加リップル */}
        {style.isGold && (
          <div
            className="absolute rounded-full animate-ripple-delayed"
            style={{
              width: style.size,
              height: style.size,
              top: 10,
              left: 10,
              backgroundColor: style.colors.ring,
            }}
          />
        )}

        {/* メインマーカー */}
        <div
          className={`
            absolute rounded-full cursor-pointer
            transition-transform duration-200 hover:scale-110
            flex items-center justify-center
            ${animationClass}
          `}
          style={{
            width: style.size,
            height: style.size,
            top: 10,
            left: 10,
            background: style.colors.bg,
            boxShadow: style.colors.shadow,
          }}
        >
          {/* アイコン（SVG） */}
          <div className="text-white drop-shadow-sm">
            {style.isEmergency ? (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            ) : style.isGold ? (
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
            )}
          </div>
        </div>

        {/* 価格バッジ */}
        <div
          className="absolute px-1.5 py-0.5 rounded-full text-xs font-bold shadow-md"
          style={{
            top: 2,
            right: 0,
            backgroundColor: style.isGold ? '#FEF3C7' : style.isEmergency ? '#FEE2E2' : '#fff',
            color: style.isGold ? '#B45309' : style.isEmergency ? '#DC2626' : '#374151',
          }}
        >
          ¥{(task.pricing.amount / 1000).toFixed(0)}k
        </div>

        {/* ゴールド用キラキラ */}
        {style.isGold && (
          <>
            <div className="absolute top-1 left-2 text-amber-300 animate-sparkle-star text-sm">✦</div>
            <div className="absolute top-3 right-1 text-amber-400 animate-sparkle-star-delayed text-xs">✦</div>
            <div className="absolute bottom-3 left-1 text-yellow-300 animate-sparkle-star-delayed-2 text-xs">✦</div>
          </>
        )}
      </div>
    </AdvancedMarker>
  );
}

/**
 * 現在地マーカー - ブランドカラーで統一
 */
export function CurrentLocationMarker({ position }: { position: { lat: number; lng: number } }) {
  return (
    <AdvancedMarker position={position} zIndex={100}>
      <div className="relative w-8 h-8">
        {/* 外側のリップル */}
        <div
          className="absolute inset-0 rounded-full animate-ripple"
          style={{ backgroundColor: 'rgba(0, 191, 0, 0.3)' }}
        />
        {/* 中間のグロー */}
        <div
          className="absolute inset-1 rounded-full animate-soft-glow"
          style={{
            background: 'linear-gradient(135deg, #22C55E 0%, #00BF00 100%)',
            boxShadow: '0 0 12px 4px rgba(0, 191, 0, 0.4)'
          }}
        />
        {/* 中心の白い点 */}
        <div className="absolute inset-2.5 rounded-full bg-white shadow-inner" />
      </div>
    </AdvancedMarker>
  );
}
