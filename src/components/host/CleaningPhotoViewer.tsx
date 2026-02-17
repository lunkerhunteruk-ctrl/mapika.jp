import { useState } from 'react';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface CleaningPhoto {
  url: string;
  category: 'bathroom' | 'bed' | 'kitchen_living' | 'amenity' | 'issue';
  uploadedAt?: string;
}

interface CleaningPhotoViewerProps {
  photos: CleaningPhoto[];
  taskId: string;
  propertyName: string;
  crewName: string;
  completedAt: string;
  aiScore?: number;
  aiComment?: string;
  onClose: () => void;
  onApprove?: () => void;
  onReject?: (reason: string) => void;
}

const CATEGORY_INFO = {
  bathroom: { label: 'トイレ・水回り', sectionId: 'bathroom' as const, color: 'blue' },
  bed: { label: 'ベッドメイキング', sectionId: 'bedroom' as const, color: 'purple' },
  kitchen_living: { label: 'キッチン・リビング', sectionId: 'kitchen' as const, color: 'emerald' },
  amenity: { label: 'アメニティ', sectionId: 'amenity' as const, color: 'cyan' },
  issue: { label: '問題・特記事項', sectionId: 'issue' as const, color: 'yellow' },
};

export function CleaningPhotoViewer({
  photos,
  propertyName,
  crewName,
  completedAt,
  aiScore,
  aiComment,
  onClose,
  onApprove,
  onReject,
}: CleaningPhotoViewerProps) {
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const getPhotosByCategory = (category: string) =>
    photos.filter((p) => p.category === category);

  const categories = Object.keys(CATEGORY_INFO).filter(
    (cat) => getPhotosByCategory(cat).length > 0
  );

  const displayPhotos = activeCategory
    ? getPhotosByCategory(activeCategory)
    : photos;

  return (
    <div className="fixed inset-0 bg-black/90 z-50 flex flex-col">
      {/* Header */}
      <header className="bg-white px-4 py-3 flex items-center justify-between">
        <button onClick={onClose} className="text-gray-500 text-lg">
          ← 戻る
        </button>
        <div className="text-center">
          <h1 className="font-bold text-gray-800">{propertyName}</h1>
          <p className="text-xs text-gray-500">{completedAt} 完了</p>
        </div>
        <div className="w-12" />
      </header>

      {/* AI Score Badge */}
      {aiScore !== undefined && (
        <div className={`mx-4 mt-3 p-3 rounded-xl ${
          aiScore >= 80 ? 'bg-emerald-100' : aiScore >= 60 ? 'bg-yellow-100' : 'bg-red-100'
        }`}>
          <div className="flex items-center gap-3">
            <div className={`text-3xl font-bold ${
              aiScore >= 80 ? 'text-emerald-600' : aiScore >= 60 ? 'text-yellow-600' : 'text-red-600'
            }`}>
              🤖 {aiScore}点
            </div>
            <div className="flex-1">
              <p className={`text-sm font-medium ${
                aiScore >= 80 ? 'text-emerald-700' : aiScore >= 60 ? 'text-yellow-700' : 'text-red-700'
              }`}>
                {aiScore >= 80 ? 'AI品質チェック: 合格' : aiScore >= 60 ? 'AI品質チェック: 要確認' : 'AI品質チェック: 問題あり'}
              </p>
              {aiComment && (
                <p className="text-xs text-gray-600 mt-1">{aiComment}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Crew Info */}
      <div className="mx-4 mt-3 bg-white rounded-xl p-3 flex items-center gap-3">
        <div className="w-12 h-12 bg-gray-200 rounded-full flex items-center justify-center text-xl">
          👤
        </div>
        <div>
          <p className="font-bold text-gray-800">{crewName}</p>
          <p className="text-xs text-gray-500">清掃担当</p>
        </div>
      </div>

      {/* Category Filter */}
      <div className="px-4 mt-3 flex gap-2 overflow-x-auto pb-2">
        <button
          onClick={() => setActiveCategory(null)}
          className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap ${
            activeCategory === null
              ? 'bg-gray-800 text-white'
              : 'bg-gray-200 text-gray-600'
          }`}
        >
          全て ({photos.length})
        </button>
        {categories.map((cat) => {
          const info = CATEGORY_INFO[cat as keyof typeof CATEGORY_INFO];
          const count = getPhotosByCategory(cat).length;
          return (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap flex items-center gap-1 ${
                activeCategory === cat
                  ? `bg-${info.color}-500 text-white`
                  : 'bg-gray-200 text-gray-600'
              }`}
            >
              <SectionIcon section={info.sectionId} className="w-4 h-4" />
              {info.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Photo Grid */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="grid grid-cols-3 gap-2">
          {displayPhotos.map((photo, index) => {
            const info = CATEGORY_INFO[photo.category];
            return (
              <div
                key={index}
                onClick={() => setSelectedPhoto(photo.url)}
                className="relative aspect-square cursor-pointer"
              >
                <img
                  src={photo.url}
                  alt=""
                  className="w-full h-full object-cover rounded-lg"
                  loading="lazy"
                />
                <div className={`absolute bottom-1 left-1 px-1.5 py-1 rounded text-white bg-${info.color}-500`}>
                  <SectionIcon section={info.sectionId} className="w-3 h-3" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Action Buttons */}
      {(onApprove || onReject) && (
        <div className="bg-white px-4 py-4 flex gap-3">
          {onReject && (
            <button
              onClick={() => {
                const reason = prompt('却下理由を入力してください:');
                if (reason) onReject(reason);
              }}
              className="flex-1 py-3 border-2 border-red-500 text-red-500 font-bold rounded-xl"
            >
              却下
            </button>
          )}
          {onApprove && (
            <button
              onClick={onApprove}
              className="flex-1 py-3 bg-emerald-500 text-white font-bold rounded-xl"
            >
              承認する
            </button>
          )}
        </div>
      )}

      {/* Full Screen Photo Modal */}
      {selectedPhoto && (
        <div
          className="fixed inset-0 bg-black z-60 flex items-center justify-center"
          onClick={() => setSelectedPhoto(null)}
        >
          <button
            className="absolute top-4 right-4 text-white text-3xl z-10"
            onClick={() => setSelectedPhoto(null)}
          >
            ×
          </button>
          <img
            src={selectedPhoto}
            alt=""
            className="max-w-full max-h-full object-contain"
          />
          {/* Swipe hint */}
          <p className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/70 text-sm">
            タップして閉じる
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * コンパクトな写真プレビュー（タスクカード内で使用）
 */
export function CleaningPhotoPreview({
  photos,
  onViewAll,
}: {
  photos: CleaningPhoto[];
  onViewAll: () => void;
}) {
  const previewPhotos = photos.slice(0, 4);
  const remainingCount = photos.length - 4;

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-medium text-gray-700">清掃写真</p>
        <button
          onClick={onViewAll}
          className="text-sm text-blue-500 font-medium"
        >
          すべて見る ({photos.length}枚)
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {previewPhotos.map((photo, index) => (
          <div
            key={index}
            onClick={onViewAll}
            className="relative aspect-square cursor-pointer"
          >
            <img
              src={photo.url}
              alt=""
              className="w-full h-full object-cover rounded-lg"
            />
          </div>
        ))}
        {remainingCount > 0 && (
          <div
            onClick={onViewAll}
            className="aspect-square bg-gray-800/70 rounded-lg flex items-center justify-center cursor-pointer"
          >
            <span className="text-white font-bold">+{remainingCount}</span>
          </div>
        )}
      </div>
    </div>
  );
}
