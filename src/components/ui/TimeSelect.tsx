import { useState, useRef, useEffect } from 'react';

interface TimeSelectProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  className?: string;
}

// 時刻の選択肢を生成 (00:00 - 23:00)
const TIME_OPTIONS = Array.from({ length: 24 }, (_, i) => {
  const hour = i.toString().padStart(2, '0');
  return `${hour}:00`;
});

export function TimeSelect({ value, onChange, label, className = '' }: TimeSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // クリック外でドロップダウンを閉じる
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // フィルタリングされた選択肢
  const filteredOptions = searchTerm
    ? TIME_OPTIONS.filter(time => time.includes(searchTerm))
    : TIME_OPTIONS;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value;
    setSearchTerm(input);

    // 時刻フォーマット検証（HH:MM）
    if (/^\d{1,2}:\d{2}$/.test(input)) {
      onChange(input);
    }
  };

  const handleOptionClick = (time: string) => {
    onChange(time);
    setSearchTerm('');
    setIsOpen(false);
  };

  return (
    <div className={`relative ${className}`}>
      {label && (
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}

      <div ref={dropdownRef} className="relative">
        <div className="relative">
          <input
            ref={inputRef}
            type="text"
            value={isOpen && searchTerm ? searchTerm : value}
            onChange={handleInputChange}
            onFocus={() => setIsOpen(true)}
            placeholder="10:00"
            className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#00BF00] focus:border-transparent"
          />

          {/* ドロップダウンアイコン */}
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>

        {/* ドロップダウンメニュー */}
        {isOpen && (
          <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((time) => (
                <button
                  key={time}
                  type="button"
                  onClick={() => handleOptionClick(time)}
                  className={`w-full px-3 py-2 text-left text-sm hover:bg-gray-50 transition-colors ${
                    time === value ? 'bg-emerald-50 text-emerald-700 font-medium' : 'text-gray-700'
                  }`}
                >
                  {time}
                </button>
              ))
            ) : (
              <div className="px-3 py-2 text-sm text-gray-400 text-center">
                該当する時刻がありません
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
