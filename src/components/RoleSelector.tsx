interface RoleSelectorProps {
  onSelect: (role: 'crew' | 'host') => void;
  onClose: () => void;
  currentRole: 'crew' | 'host' | null;
}

export function RoleSelector({ onSelect, onClose, currentRole }: RoleSelectorProps) {
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden">
        <div className="p-6 text-center">
          <h2 className="text-xl font-bold text-gray-800 mb-2">
            どちらで利用しますか？
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            後からいつでも変更できます
          </p>

          <div className="space-y-3">
            {/* クルー */}
            <button
              onClick={() => onSelect('crew')}
              className={`w-full p-4 rounded-xl border-2 text-left transition-all ${
                currentRole === 'crew'
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-gray-200 hover:border-blue-300 hover:bg-blue-50/50'
              }`}
            >
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-blue-100 rounded-full flex items-center justify-center text-3xl">
                  🧹
                </div>
                <div className="flex-1">
                  <p className="font-bold text-gray-800">清掃クルー</p>
                  <p className="text-sm text-gray-500">
                    清掃案件を探して応募する
                  </p>
                </div>
                {currentRole === 'crew' && (
                  <span className="text-blue-500 text-xl">✓</span>
                )}
              </div>
            </button>

            {/* ホスト */}
            <button
              onClick={() => onSelect('host')}
              className={`w-full p-4 rounded-xl border-2 text-left transition-all ${
                currentRole === 'host'
                  ? 'border-emerald-500 bg-emerald-50'
                  : 'border-gray-200 hover:border-emerald-300 hover:bg-emerald-50/50'
              }`}
            >
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-emerald-100 rounded-full flex items-center justify-center text-3xl">
                  🏠
                </div>
                <div className="flex-1">
                  <p className="font-bold text-gray-800">物件ホスト</p>
                  <p className="text-sm text-gray-500">
                    清掃を依頼して管理する
                  </p>
                </div>
                {currentRole === 'host' && (
                  <span className="text-emerald-500 text-xl">✓</span>
                )}
              </div>
            </button>
          </div>
        </div>

        {currentRole && (
          <div className="border-t border-gray-100 p-4">
            <button
              onClick={onClose}
              className="w-full py-2 text-gray-500 hover:text-gray-700"
            >
              キャンセル
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
