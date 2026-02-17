import type { PhotoSection } from '@/lib/photoRequirements';

interface SectionIconProps {
  section: PhotoSection | 'other' | 'amenity' | 'issue' | 'garbage' | 'supplies' | 'appliances' | 'security' | 'linen';
  className?: string;
}

// シャワー/浴室アイコン
function ShowerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4v5a9 9 0 0 0 9 9h0a9 9 0 0 0 9-9V4" />
      <path d="M8 18v4" />
      <path d="M16 18v4" />
      <path d="M12 4v5" />
      <circle cx="12" cy="11" r="1" fill="currentColor" />
      <path d="M10 15l-1 3" />
      <path d="M14 15l1 3" />
      <path d="M12 15v3" />
    </svg>
  );
}

// キッチン/フライパンアイコン
function KitchenIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" />
      <path d="M20 12h3" />
    </svg>
  );
}

// リビング/ソファアイコン
function LivingIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3" />
      <path d="M2 11v4a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z" />
      <path d="M4 17v2" />
      <path d="M20 17v2" />
    </svg>
  );
}

// ベッドルームアイコン
function BedroomIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 20v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8" />
      <path d="M5 10V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4" />
      <path d="M3 16h18" />
      <path d="M3 20h2" />
      <path d="M19 20h2" />
      <path d="M7 10v-2a2 2 0 0 1 2-2h2" />
      <path d="M17 10v-2a2 2 0 0 0-2-2h-2" />
    </svg>
  );
}

// 玄関/ドアアイコン
function EntranceIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v16" />
      <path d="M9 21V10h6v11" />
      <circle cx="14" cy="14" r="1" fill="currentColor" />
    </svg>
  );
}

// アメニティ/ボトルアイコン
function AmenityIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2v4" />
      <path d="M14 2v4" />
      <path d="M8 6h8v2a4 4 0 0 1-8 0V6z" />
      <path d="M8 10c0 6 1 12 4 12s4-6 4-12" />
    </svg>
  );
}

// 問題/警告アイコン
function IssueIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    </svg>
  );
}

// ゴミ箱アイコン
function GarbageIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

// 設備/電源アイコン
function AppliancesIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

// セキュリティ/鍵アイコン
function SecurityIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      <circle cx="12" cy="16" r="1" fill="currentColor" />
    </svg>
  );
}

// その他/チェックリストアイコン
function OtherIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
      <rect x="9" y="3" width="6" height="4" rx="1" />
      <path d="M9 12h6" />
      <path d="M9 16h6" />
    </svg>
  );
}

// セクションIDからアイコンを取得
export function SectionIcon({ section, className = 'w-6 h-6' }: SectionIconProps) {
  switch (section) {
    case 'bathroom':
      return <ShowerIcon className={className} />;
    case 'kitchen':
      return <KitchenIcon className={className} />;
    case 'living':
      return <LivingIcon className={className} />;
    case 'bedroom':
    case 'linen':
      return <BedroomIcon className={className} />;
    case 'entrance':
      return <EntranceIcon className={className} />;
    case 'amenity':
    case 'supplies':
      return <AmenityIcon className={className} />;
    case 'issue':
      return <IssueIcon className={className} />;
    case 'garbage':
      return <GarbageIcon className={className} />;
    case 'appliances':
      return <AppliancesIcon className={className} />;
    case 'security':
      return <SecurityIcon className={className} />;
    case 'other':
    default:
      return <OtherIcon className={className} />;
  }
}

// 色付きの丸アイコン
export function SectionIconCircle({
  section,
  isComplete = false,
  hasProgress = false,
  size = 'md'
}: {
  section: PhotoSection | 'other' | 'amenity' | 'issue' | 'garbage' | 'supplies' | 'appliances' | 'security' | 'linen';
  isComplete?: boolean;
  hasProgress?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeClasses = {
    sm: 'w-10 h-10',
    md: 'w-14 h-14',
    lg: 'w-16 h-16',
  };

  const iconSizes = {
    sm: 'w-5 h-5',
    md: 'w-7 h-7',
    lg: 'w-8 h-8',
  };

  const bgColor = isComplete
    ? 'bg-emerald-100'
    : hasProgress
      ? 'bg-yellow-100'
      : 'bg-gray-100';

  const iconColor = isComplete
    ? 'text-emerald-600'
    : hasProgress
      ? 'text-yellow-600'
      : 'text-gray-500';

  return (
    <div className={`${sizeClasses[size]} rounded-full flex items-center justify-center ${bgColor}`}>
      {isComplete ? (
        <svg className={`${iconSizes[size]} text-emerald-600`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6L9 17l-5-5" />
        </svg>
      ) : (
        <div className={iconColor}>
          <SectionIcon section={section} className={iconSizes[size]} />
        </div>
      )}
    </div>
  );
}

export default SectionIcon;
