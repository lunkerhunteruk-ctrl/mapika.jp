import { useState } from 'react';
import { DEFAULT_CLEANING_CHECKLIST, type CleaningChecklist, type ChecklistCategory } from '@/types/schema';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface CleaningChecklistEditorProps {
  checklist: CleaningChecklist;
  onChange: (checklist: CleaningChecklist) => void;
}

const CATEGORY_LABELS: Record<ChecklistCategory, { label: string; sectionId: ChecklistCategory }> = {
  garbage: { label: 'ゴミ・廃棄物', sectionId: 'garbage' },
  supplies: { label: '消耗品補充', sectionId: 'supplies' },
  appliances: { label: '設備確認', sectionId: 'appliances' },
  security: { label: '戸締り・セキュリティ', sectionId: 'security' },
  linen: { label: 'リネン', sectionId: 'linen' },
  other: { label: 'その他', sectionId: 'other' },
};

// デフォルトチェックリストを初期化
export function initializeChecklist(existing?: CleaningChecklist): CleaningChecklist {
  const result: CleaningChecklist = {
    garbage: [],
    supplies: [],
    appliances: [],
    security: [],
    linen: [],
    other: [],
  };

  (Object.keys(DEFAULT_CLEANING_CHECKLIST) as ChecklistCategory[]).forEach((category) => {
    const defaults = DEFAULT_CLEANING_CHECKLIST[category];
    const existingItems = existing?.[category] || [];

    // デフォルト項目を追加
    result[category] = defaults.map((item) => {
      const existingItem = existingItems.find((e) => e.id === item.id);
      return {
        id: item.id,
        label: item.label,
        enabled: existingItem?.enabled ?? item.default,
        isCustom: false,
      };
    });

    // カスタム項目を追加
    existingItems
      .filter((item) => item.isCustom)
      .forEach((item) => {
        result[category].push(item);
      });
  });

  return result;
}

export function CleaningChecklistEditor({ checklist, onChange }: CleaningChecklistEditorProps) {
  const [expandedCategory, setExpandedCategory] = useState<ChecklistCategory | null>(null);
  const [newItemText, setNewItemText] = useState('');
  const [addingToCategory, setAddingToCategory] = useState<ChecklistCategory | null>(null);

  const toggleItem = (category: ChecklistCategory, itemId: string) => {
    const newChecklist = { ...checklist };
    newChecklist[category] = checklist[category].map((item) =>
      item.id === itemId ? { ...item, enabled: !item.enabled } : item
    );
    onChange(newChecklist);
  };

  const addCustomItem = (category: ChecklistCategory) => {
    if (!newItemText.trim()) return;

    const newChecklist = { ...checklist };
    const customId = `custom_${Date.now()}`;
    newChecklist[category] = [
      ...checklist[category],
      {
        id: customId,
        label: newItemText.trim(),
        enabled: true,
        isCustom: true,
      },
    ];
    onChange(newChecklist);
    setNewItemText('');
    setAddingToCategory(null);
  };

  const removeCustomItem = (category: ChecklistCategory, itemId: string) => {
    const newChecklist = { ...checklist };
    newChecklist[category] = checklist[category].filter((item) => item.id !== itemId);
    onChange(newChecklist);
  };

  const getEnabledCount = (category: ChecklistCategory) => {
    return checklist[category].filter((item) => item.enabled).length;
  };

  const getTotalCount = (category: ChecklistCategory) => {
    return checklist[category].length;
  };

  return (
    <div className="space-y-2">
      {(Object.keys(CATEGORY_LABELS) as ChecklistCategory[]).map((category) => {
        const { label, sectionId } = CATEGORY_LABELS[category];
        const isExpanded = expandedCategory === category;
        const enabledCount = getEnabledCount(category);
        const totalCount = getTotalCount(category);

        return (
          <div key={category} className="border border-gray-200 rounded-lg overflow-hidden">
            {/* カテゴリーヘッダー */}
            <button
              type="button"
              onClick={() => setExpandedCategory(isExpanded ? null : category)}
              className="w-full px-4 py-3 flex items-center justify-between bg-gray-50 hover:bg-gray-100 transition-colors"
            >
              <div className="flex items-center gap-2">
                <SectionIcon section={sectionId} className="w-5 h-5 text-gray-600" />
                <span className="font-medium text-gray-800">{label}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-sm ${enabledCount > 0 ? 'text-emerald-600' : 'text-gray-400'}`}>
                  {enabledCount}/{totalCount}
                </span>
                <svg
                  className={`w-4 h-4 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </button>

            {/* 項目リスト */}
            {isExpanded && (
              <div className="p-3 space-y-2 bg-white">
                {checklist[category].map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between py-1"
                  >
                    <label className="flex items-center gap-3 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={() => toggleItem(category, item.id)}
                        className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                      />
                      <span className={`text-sm ${item.enabled ? 'text-gray-800' : 'text-gray-400'}`}>
                        {item.label}
                      </span>
                      {item.isCustom && (
                        <span className="text-xs px-1.5 py-0.5 bg-blue-100 text-blue-600 rounded">
                          カスタム
                        </span>
                      )}
                    </label>
                    {item.isCustom && (
                      <button
                        type="button"
                        onClick={() => removeCustomItem(category, item.id)}
                        className="p-1 text-gray-400 hover:text-red-500"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                ))}

                {/* カスタム項目追加 */}
                {addingToCategory === category ? (
                  <div className="flex gap-2 pt-2 border-t">
                    <input
                      type="text"
                      value={newItemText}
                      onChange={(e) => setNewItemText(e.target.value)}
                      placeholder="項目名を入力..."
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomItem(category);
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => addCustomItem(category)}
                      className="px-3 py-2 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700"
                    >
                      追加
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingToCategory(null);
                        setNewItemText('');
                      }}
                      className="px-3 py-2 text-gray-500 hover:bg-gray-100 rounded-lg text-sm"
                    >
                      キャンセル
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingToCategory(category)}
                    className="w-full py-2 text-sm text-emerald-600 hover:bg-emerald-50 rounded-lg flex items-center justify-center gap-1 border border-dashed border-emerald-300"
                  >
                    <span>+</span> カスタム項目を追加
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
