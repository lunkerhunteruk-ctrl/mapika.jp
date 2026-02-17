import { useEffect, useRef, type ReactNode } from 'react';

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: string;
  headerAction?: ReactNode;
}

/**
 * 下から出てくるDrawerコンポーネント
 */
export function Drawer({ isOpen, onClose, children, title, headerAction }: DrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);

  // ESCキーで閉じる
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // 開いている時はbodyのスクロールを無効化
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999]">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Content */}
      <div
        ref={drawerRef}
        className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl max-h-[85vh] overflow-hidden drawer-enter"
      >
        {/* Close Button Header */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <span className="text-sm text-gray-400">{title || '案件詳細'}</span>
          <div className="flex items-center gap-2">
            {headerAction}
            <button
              onClick={onClose}
              className="w-10 h-10 flex items-center justify-center bg-gray-100 hover:bg-gray-200 rounded-full text-gray-600 text-xl font-bold transition-colors"
              aria-label="閉じる"
            >
              ×
            </button>
          </div>
        </div>

        {/* Header - only show large title if different from small header */}
        {/* Removed duplicate title since it now shows in the header */}

        {/* Content */}
        <div className="overflow-y-auto max-h-[calc(85vh-60px)] pb-safe">
          {children}
        </div>
      </div>
    </div>
  );
}
