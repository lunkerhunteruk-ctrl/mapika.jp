import { useMemo } from 'react';

// 物件のステータス
export type PropertyStatus =
  | 'cleaning_waiting'    // 清掃待ち
  | 'cleaning_in_progress' // 清掃中
  | 'cleaning_done'       // 清掃完了・入居待ち
  | 'vacant'              // 空室
  | 'fully_booked'        // 予約埋まってる
  | 'partially_booked'    // 一部空室
  | 'guest_staying';      // 客宿泊中

// SVGアイコンコンポーネント
const StatusIcon = ({ type, className = "w-6 h-6" }: { type: string; className?: string }) => {
  const icons: Record<string, JSX.Element> = {
    clock: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>,
    sparkle: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/><circle cx="12" cy="12" r="4"/></svg>,
    check: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>,
    home: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>,
    calendar: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
    calendarCheck: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg>,
    bed: <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M3 7v11m0-4h18m0 4V8a1 1 0 00-1-1H8v5"/><circle cx="7" cy="11" r="2"/></svg>,
  };
  return icons[type] || null;
};

export type IconType = 'clock' | 'sparkle' | 'check' | 'home' | 'calendar' | 'calendarCheck' | 'bed';

export interface PropertyStatusConfig {
  label: string;
  labelShort: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  dotColor: string;
  iconType: IconType;
  pulse?: boolean;
}

export const PROPERTY_STATUS_CONFIG: Record<PropertyStatus, PropertyStatusConfig> = {
  cleaning_waiting: {
    label: '清掃待ち',
    labelShort: '清掃待ち',
    bgColor: 'bg-orange-50',
    textColor: 'text-orange-700',
    borderColor: 'border-orange-300',
    dotColor: 'bg-orange-500',
    iconType: 'clock',
  },
  cleaning_in_progress: {
    label: '清掃中',
    labelShort: '清掃中',
    bgColor: 'bg-yellow-50',
    textColor: 'text-yellow-700',
    borderColor: 'border-yellow-400',
    dotColor: 'bg-yellow-500',
    iconType: 'sparkle',
    pulse: true, // ゆったり点滅
  },
  cleaning_done: {
    label: '清掃完了・入居待ち',
    labelShort: '入居待ち',
    bgColor: 'bg-emerald-50',
    textColor: 'text-emerald-700',
    borderColor: 'border-emerald-300',
    dotColor: 'bg-emerald-500',
    iconType: 'check',
  },
  vacant: {
    label: '空室',
    labelShort: '空室',
    bgColor: 'bg-gray-50',
    textColor: 'text-gray-600',
    borderColor: 'border-gray-300',
    dotColor: 'bg-gray-400',
    iconType: 'home',
  },
  fully_booked: {
    label: '予約埋まり',
    labelShort: '満室',
    bgColor: 'bg-emerald-50',
    textColor: 'text-emerald-700',
    borderColor: 'border-emerald-300',
    dotColor: 'bg-emerald-500',
    iconType: 'calendar',
  },
  partially_booked: {
    label: '一部空室あり',
    labelShort: '一部空室',
    bgColor: 'bg-emerald-50',
    textColor: 'text-emerald-700',
    borderColor: 'border-emerald-300',
    dotColor: 'bg-emerald-400',
    iconType: 'calendarCheck',
  },
  guest_staying: {
    label: '宿泊中',
    labelShort: '宿泊中',
    bgColor: 'bg-pink-50',
    textColor: 'text-pink-700',
    borderColor: 'border-pink-300',
    dotColor: 'bg-pink-500',
    iconType: 'bed',
  },
};

interface PropertyStatusBadgeProps {
  status: PropertyStatus;
  size?: 'sm' | 'md' | 'lg';
  showIcon?: boolean;
}

export function PropertyStatusBadge({ status, size = 'md', showIcon = true }: PropertyStatusBadgeProps) {
  const config = PROPERTY_STATUS_CONFIG[status];

  const sizeClasses = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-3 py-1 text-sm',
    lg: 'px-4 py-1.5 text-base',
  };

  return (
    <span
      className={`
        inline-flex items-center gap-1.5 rounded-full font-medium
        ${config.bgColor} ${config.textColor} ${sizeClasses[size]}
      `}
    >
      {/* ステータスドット */}
      <span
        className={`
          w-2 h-2 rounded-full ${config.dotColor}
          ${config.pulse ? 'animate-pulse-slow' : ''}
        `}
      />
      {showIcon && <StatusIcon type={config.iconType} className="w-4 h-4" />}
      <span>{size === 'sm' ? config.labelShort : config.label}</span>
    </span>
  );
}

interface PropertyStatusCardProps {
  propertyName: string;
  propertyImage?: string;
  status: PropertyStatus;
  nextCheckIn?: string;
  nextCheckOut?: string;
  guestName?: string;
  crewName?: string;
  startedAt?: string;
  onClick?: () => void;
}

export function PropertyStatusCard({
  propertyName,
  propertyImage,
  status,
  nextCheckIn,
  nextCheckOut,
  guestName,
  crewName,
  startedAt,
  onClick,
}: PropertyStatusCardProps) {
  const config = PROPERTY_STATUS_CONFIG[status];

  const subInfo = useMemo(() => {
    switch (status) {
      case 'cleaning_waiting':
        return nextCheckIn ? `次の入居: ${nextCheckIn}` : '清掃をお待ちください';
      case 'cleaning_in_progress':
        return crewName
          ? `${crewName}さんが作業中${startedAt ? ` (${startedAt}〜)` : ''}`
          : '清掃作業中です';
      case 'cleaning_done':
        return nextCheckIn ? `チェックイン: ${nextCheckIn}` : '入居準備完了';
      case 'vacant':
        return '予約待ち';
      case 'fully_booked':
        return '今月の予約は埋まっています';
      case 'partially_booked':
        return '空きあり・予約受付中';
      case 'guest_staying':
        return guestName
          ? `${guestName}様 ${nextCheckOut ? `(〜${nextCheckOut})` : ''}`
          : `チェックアウト: ${nextCheckOut || '未定'}`;
      default:
        return '';
    }
  }, [status, nextCheckIn, nextCheckOut, guestName, crewName, startedAt]);

  return (
    <button
      onClick={onClick}
      className={`
        w-full rounded-xl overflow-hidden border-2 text-left transition-all
        ${config.borderColor} ${config.bgColor}
        hover:shadow-md active:scale-[0.98]
        ${config.pulse ? 'ring-2 ring-yellow-300 ring-opacity-50' : ''}
      `}
    >
      <div className="flex items-stretch">
        {/* 物件写真 */}
        {propertyImage && (
          <div className="w-24 h-24 flex-shrink-0">
            <img
              src={propertyImage}
              alt={propertyName}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* 情報 */}
        <div className="flex-1 p-3">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-bold text-gray-800 text-sm line-clamp-1">
              {propertyName}
            </h3>
            <PropertyStatusBadge status={status} size="sm" showIcon={false} />
          </div>

          <div className="flex items-center gap-2 mt-2">
            <StatusIcon type={config.iconType} className="w-6 h-6" />
            <div>
              <p className={`font-bold ${config.textColor}`}>
                {config.label}
              </p>
              <p className="text-xs text-gray-500">{subInfo}</p>
            </div>
          </div>

          {/* 清掃中の進行インジケーター */}
          {status === 'cleaning_in_progress' && (
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1 h-1.5 bg-yellow-200 rounded-full overflow-hidden">
                <div className="h-full bg-yellow-500 rounded-full animate-cleaning-progress" />
              </div>
              <span className="text-xs text-yellow-600 font-medium">作業中...</span>
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

// ステータス一覧デモ表示
export function PropertyStatusDemo() {
  const demoProperties: Array<{
    name: string;
    status: PropertyStatus;
    image?: string;
    extra: Record<string, string>;
  }> = [
    {
      name: 'オーシャンビュー恩納村',
      status: 'cleaning_waiting',
      image: 'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=200',
      extra: { nextCheckIn: '15:00' },
    },
    {
      name: 'サンセットテラス北谷',
      status: 'cleaning_in_progress',
      image: 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=200',
      extra: { crewName: '田中', startedAt: '10:30' },
    },
    {
      name: 'リゾートヴィラ読谷',
      status: 'cleaning_done',
      image: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?w=200',
      extra: { nextCheckIn: '14:00' },
    },
    {
      name: 'シーサイドコンド那覇',
      status: 'vacant',
      image: 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=200',
      extra: {},
    },
    {
      name: 'プレミアムスイート宜野湾',
      status: 'fully_booked',
      image: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?w=200',
      extra: {},
    },
    {
      name: 'ガーデンテラス糸満',
      status: 'partially_booked',
      image: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=200',
      extra: {},
    },
    {
      name: 'ビーチフロント瀬底',
      status: 'guest_staying',
      image: 'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?w=200',
      extra: { guestName: '山田様', nextCheckOut: '11:00' },
    },
  ];

  return (
    <div className="p-4 bg-gray-100 min-h-screen">
      <h1 className="text-xl font-bold text-gray-800 mb-4">
        物件ステータス一覧 (デモ)
      </h1>

      {/* バッジサンプル */}
      <div className="bg-white rounded-xl p-4 mb-6">
        <h2 className="font-bold text-gray-700 mb-3">ステータスバッジ</h2>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(PROPERTY_STATUS_CONFIG) as PropertyStatus[]).map((status) => (
            <PropertyStatusBadge key={status} status={status} />
          ))}
        </div>
      </div>

      {/* カードサンプル */}
      <div className="space-y-3">
        <h2 className="font-bold text-gray-700">物件カード</h2>
        {demoProperties.map((prop, index) => (
          <PropertyStatusCard
            key={index}
            propertyName={prop.name}
            propertyImage={prop.image}
            status={prop.status}
            nextCheckIn={prop.extra.nextCheckIn}
            nextCheckOut={prop.extra.nextCheckOut}
            guestName={prop.extra.guestName}
            crewName={prop.extra.crewName}
            startedAt={prop.extra.startedAt}
            onClick={() => alert(`${prop.name} clicked`)}
          />
        ))}
      </div>

      {/* 色凡例 */}
      <div className="bg-white rounded-xl p-4 mt-6">
        <h2 className="font-bold text-gray-700 mb-3">色凡例</h2>
        <div className="grid grid-cols-2 gap-2 text-sm">
          {(Object.entries(PROPERTY_STATUS_CONFIG) as [PropertyStatus, PropertyStatusConfig][]).map(
            ([status, config]) => (
              <div key={status} className="flex items-center gap-2">
                <span className={`w-4 h-4 rounded-full ${config.dotColor}`} />
                <span className={config.textColor}>{config.label}</span>
                {config.pulse && (
                  <span className="text-xs text-gray-400">(点滅)</span>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
