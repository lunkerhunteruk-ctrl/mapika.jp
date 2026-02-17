import { useState } from 'react';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface ChecklistItem {
  id: string;
  label: string;
  category: 'living' | 'bathroom' | 'kitchen' | 'bedroom' | 'other';
}

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  // リビング
  { id: 'living-1', label: '床の掃除機・モップがけ', category: 'living' },
  { id: 'living-2', label: 'テーブル・棚の拭き掃除', category: 'living' },
  { id: 'living-3', label: 'ゴミ箱を空にする', category: 'living' },
  { id: 'living-4', label: 'エアコンフィルター確認', category: 'living' },
  // バスルーム
  { id: 'bath-1', label: 'トイレ清掃', category: 'bathroom' },
  { id: 'bath-2', label: 'シャワー・浴槽清掃', category: 'bathroom' },
  { id: 'bath-3', label: '洗面台清掃', category: 'bathroom' },
  { id: 'bath-4', label: '鏡の拭き上げ', category: 'bathroom' },
  { id: 'bath-5', label: 'タオル交換', category: 'bathroom' },
  { id: 'bath-6', label: 'アメニティ補充', category: 'bathroom' },
  // キッチン
  { id: 'kitchen-1', label: 'シンク清掃', category: 'kitchen' },
  { id: 'kitchen-2', label: 'コンロ清掃', category: 'kitchen' },
  { id: 'kitchen-3', label: '冷蔵庫内確認・清掃', category: 'kitchen' },
  { id: 'kitchen-4', label: '食器洗い・収納', category: 'kitchen' },
  // ベッドルーム
  { id: 'bed-1', label: 'シーツ・枕カバー交換', category: 'bedroom' },
  { id: 'bed-2', label: 'ベッドメイキング', category: 'bedroom' },
  { id: 'bed-3', label: 'クローゼット内確認', category: 'bedroom' },
];

const CATEGORY_LABELS: Record<string, { label: string; sectionId: 'living' | 'bathroom' | 'kitchen' | 'bedroom' | 'other' }> = {
  living: { label: 'リビング', sectionId: 'living' },
  bathroom: { label: 'バスルーム', sectionId: 'bathroom' },
  kitchen: { label: 'キッチン', sectionId: 'kitchen' },
  bedroom: { label: 'ベッドルーム', sectionId: 'bedroom' },
  other: { label: 'その他', sectionId: 'other' },
};

interface CleaningChecklistProps {
  onComplete: (checkedItems: string[], notes: string) => void;
  requiredSupplies?: string[];
}

export function CleaningChecklist({ onComplete, requiredSupplies = [] }: CleaningChecklistProps) {
  const [checkedItems, setCheckedItems] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(['living', 'bathroom', 'kitchen', 'bedroom'])
  );

  const toggleItem = (itemId: string) => {
    setCheckedItems((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(itemId)) {
        newSet.delete(itemId);
      } else {
        newSet.add(itemId);
      }
      return newSet;
    });
  };

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(category)) {
        newSet.delete(category);
      } else {
        newSet.add(category);
      }
      return newSet;
    });
  };

  const checkAllInCategory = (category: string) => {
    const categoryItems = DEFAULT_CHECKLIST.filter((item) => item.category === category);
    setCheckedItems((prev) => {
      const newSet = new Set(prev);
      categoryItems.forEach((item) => newSet.add(item.id));
      return newSet;
    });
  };

  const progress = Math.round((checkedItems.size / DEFAULT_CHECKLIST.length) * 100);

  const groupedItems = DEFAULT_CHECKLIST.reduce((acc, item) => {
    if (!acc[item.category]) {
      acc[item.category] = [];
    }
    acc[item.category].push(item);
    return acc;
  }, {} as Record<string, ChecklistItem[]>);

  const handleSubmit = () => {
    if (checkedItems.size < DEFAULT_CHECKLIST.length * 0.8) {
      if (!confirm('チェックリストの80%未満しか完了していませんが、報告しますか?')) {
        return;
      }
    }
    onComplete(Array.from(checkedItems), notes);
  };

  return (
    <div className="space-y-4">
      {/* Progress Bar */}
      <div className="bg-white rounded-xl p-4 shadow-sm">
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm font-medium text-gray-700">進捗</span>
          <span className="text-sm text-gray-500">
            {checkedItems.size} / {DEFAULT_CHECKLIST.length} 完了
          </span>
        </div>
        <div className="h-3 bg-gray-200 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 bg-emerald-500`}
            style={{ width: `${progress}%` }}
          />
        </div>
        {progress === 100 && (
          <p className="text-emerald-600 text-sm mt-2 text-center font-medium">
            ✓ すべての項目が完了しました！
          </p>
        )}
      </div>

      {/* Required Supplies Alert */}
      {requiredSupplies.length > 0 && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
          <p className="text-sm font-medium text-yellow-800 mb-2">📦 補充が必要な消耗品</p>
          <div className="flex flex-wrap gap-2">
            {requiredSupplies.map((supply) => (
              <span
                key={supply}
                className="px-2 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs"
              >
                {supply}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Checklist by Category */}
      <div className="space-y-3">
        {Object.entries(groupedItems).map(([category, items]) => {
          const categoryInfo = CATEGORY_LABELS[category];
          const checkedCount = items.filter((item) => checkedItems.has(item.id)).length;
          const isExpanded = expandedCategories.has(category);
          const isComplete = checkedCount === items.length;

          return (
            <div key={category} className="bg-white rounded-xl shadow-sm overflow-hidden">
              {/* Category Header */}
              <button
                onClick={() => toggleCategory(category)}
                className={`w-full px-4 py-3 flex items-center justify-between ${
                  isComplete ? 'bg-emerald-50' : 'bg-gray-50'
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className={isComplete ? 'text-emerald-600' : 'text-gray-600'}>
                    <SectionIcon section={categoryInfo.sectionId} className="w-5 h-5" />
                  </div>
                  <span className={`font-medium ${isComplete ? 'text-emerald-700' : 'text-gray-700'}`}>
                    {categoryInfo.label}
                  </span>
                  <span className={`text-sm ${isComplete ? 'text-emerald-600' : 'text-gray-400'}`}>
                    ({checkedCount}/{items.length})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!isComplete && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        checkAllInCategory(category);
                      }}
                      className="text-xs text-emerald-500 hover:text-emerald-700"
                    >
                      すべてチェック
                    </button>
                  )}
                  <span className={`transform transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
                    ▼
                  </span>
                </div>
              </button>

              {/* Category Items */}
              {isExpanded && (
                <div className="divide-y divide-gray-100">
                  {items.map((item) => (
                    <label
                      key={item.id}
                      className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50"
                    >
                      <input
                        type="checkbox"
                        checked={checkedItems.has(item.id)}
                        onChange={() => toggleItem(item.id)}
                        className="w-5 h-5 rounded text-emerald-500 focus:ring-emerald-500"
                      />
                      <span
                        className={`flex-1 ${
                          checkedItems.has(item.id) ? 'text-gray-400 line-through' : 'text-gray-700'
                        }`}
                      >
                        {item.label}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Notes */}
      <div className="bg-white rounded-xl p-4 shadow-sm">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          備考・報告事項
        </label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="破損・汚損の報告、次回への申し送りなど"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg resize-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      {/* Submit Button */}
      <button
        onClick={handleSubmit}
        disabled={checkedItems.size === 0}
        className="w-full py-4 bg-emerald-500 text-white font-bold rounded-xl hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        チェックリストを完了
      </button>
    </div>
  );
}
