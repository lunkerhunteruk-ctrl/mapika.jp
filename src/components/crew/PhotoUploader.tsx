import { useState, useRef, useCallback } from 'react';
import { uploadResizedImage } from '@/lib/storage';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface PhotoUploaderProps {
  onPhotosChange: (photos: PhotoItem[]) => void;
  onRequirementsMet: (met: boolean) => void;
  userId: string;
  taskId: string;
  maxPhotos?: number;
}

export interface PhotoItem {
  id: string;
  file?: File;
  preview: string;
  url?: string; // アップロード後のURL
  category: PhotoCategory;
  uploading?: boolean;
  uploaded?: boolean;
}

export type PhotoCategory = 'bathroom' | 'bed' | 'kitchen_living' | 'amenity' | 'issue';

// 撮影カテゴリと必須枚数
const PHOTO_CATEGORIES = [
  {
    id: 'bathroom' as const,
    label: 'トイレ・水回り',
    sectionId: 'bathroom' as const,
    color: 'blue',
    required: 3,
    description: 'トイレ、洗面台、浴室',
  },
  {
    id: 'bed' as const,
    label: 'ベッドメイキング',
    sectionId: 'bedroom' as const,
    color: 'purple',
    required: 3,
    description: 'シーツ、枕、布団の仕上がり',
  },
  {
    id: 'kitchen_living' as const,
    label: 'キッチン・リビング',
    sectionId: 'kitchen' as const,
    color: 'emerald',
    required: 5,
    description: 'キッチン、ダイニング、リビング',
  },
  {
    id: 'amenity' as const,
    label: 'アメニティ',
    sectionId: 'amenity' as const,
    color: 'cyan',
    required: 3,
    description: 'タオル、シャンプー、消耗品の補充',
  },
  {
    id: 'issue' as const,
    label: '問題・特記事項',
    sectionId: 'issue' as const,
    color: 'yellow',
    required: 0,
    description: '破損・汚れなど（任意）',
  },
];

// 画像を1000x1000正方形にリサイズ（JPEG品質0.7）
async function resizeToSquare(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    img.onload = () => {
      const size = 1000;
      canvas.width = size;
      canvas.height = size;

      // 中央から正方形にクロップ
      const minDim = Math.min(img.width, img.height);
      const sx = (img.width - minDim) / 2;
      const sy = (img.height - minDim) / 2;

      // 白背景で塗りつぶし
      ctx!.fillStyle = '#FFFFFF';
      ctx!.fillRect(0, 0, size, size);

      // 正方形にクロップして描画
      ctx!.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            const resizedFile = new File([blob], `photo_${Date.now()}.jpg`, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            resolve(resizedFile);
          } else {
            reject(new Error('Failed to resize image'));
          }
        },
        'image/jpeg',
        0.7 // 品質70%
      );
    };

    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}

export function PhotoUploader({
  onPhotosChange,
  onRequirementsMet,
  userId,
  taskId,
  maxPhotos = 20,
}: PhotoUploaderProps) {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [activeCategory, setActiveCategory] = useState<PhotoCategory>('bathroom');
  const [isProcessing, setIsProcessing] = useState(false);
  const [continuousMode, setContinuousMode] = useState(false);
  const [remainingShots, setRemainingShots] = useState(0);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const shouldReopenCamera = useRef(false);

  const checkRequirements = useCallback((photoList: PhotoItem[]) => {
    const uploaded = photoList.filter((p) => p.uploaded);
    const bathroomCount = uploaded.filter((p) => p.category === 'bathroom').length;
    const bedCount = uploaded.filter((p) => p.category === 'bed').length;
    const kitchenCount = uploaded.filter((p) => p.category === 'kitchen_living').length;
    const amenityCount = uploaded.filter((p) => p.category === 'amenity').length;

    const allMet = bathroomCount >= 3 && bedCount >= 3 && kitchenCount >= 5 && amenityCount >= 3;
    onRequirementsMet(allMet);
    return allMet;
  }, [onRequirementsMet]);

  // 残り必要枚数を計算
  const getRemainingForCategory = useCallback((category: PhotoCategory, photoList: PhotoItem[]) => {
    const categoryInfo = PHOTO_CATEGORIES.find((c) => c.id === category);
    if (!categoryInfo || categoryInfo.required === 0) return 0;
    const uploadedCount = photoList.filter((p) => p.category === category && p.uploaded).length;
    return Math.max(0, categoryInfo.required - uploadedCount);
  }, []);

  // カメラを起動（連続撮影モード対応）
  const openCamera = useCallback(() => {
    const remaining = getRemainingForCategory(activeCategory, photos);
    if (remaining > 0) {
      setContinuousMode(true);
      setRemainingShots(remaining);
    } else {
      setContinuousMode(false);
      setRemainingShots(0);
    }
    if (cameraInputRef.current) {
      cameraInputRef.current.click();
    }
  }, [activeCategory, photos, getRemainingForCategory]);

  // 連続撮影: カメラを再度開く
  const reopenCameraForContinuous = useCallback(() => {
    if (shouldReopenCamera.current && cameraInputRef.current) {
      shouldReopenCamera.current = false;
      // 少し遅延させてからカメラを再起動
      setTimeout(() => {
        if (cameraInputRef.current) {
          cameraInputRef.current.click();
        }
      }, 300);
    }
  }, []);

  // 撮影後の処理（リサイズ→即アップロード→連続撮影）
  const handleCapture = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      // ユーザーがキャンセルした場合、連続撮影モードを終了
      setContinuousMode(false);
      setRemainingShots(0);
      return;
    }

    setIsProcessing(true);

    for (const file of Array.from(files)) {
      if (photos.length >= maxPhotos) break;

      const photoId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const preview = URL.createObjectURL(file);

      // プレビュー追加（アップロード中表示）
      const newPhoto: PhotoItem = {
        id: photoId,
        file,
        preview,
        category: activeCategory,
        uploading: true,
        uploaded: false,
      };

      let updatedPhotos: PhotoItem[] = [];
      setPhotos((prev) => {
        updatedPhotos = [...prev, newPhoto];
        onPhotosChange(updatedPhotos);
        return updatedPhotos;
      });

      try {
        // 1000x1000正方形にリサイズ
        const resizedFile = await resizeToSquare(file);

        // 即アップロード
        const result = await uploadResizedImage(
          resizedFile,
          activeCategory === 'issue' ? 'cleaning-issue' : 'cleaning-after',
          userId,
          taskId,
          1000,
          0.7
        );

        // アップロード完了を反映
        setPhotos((prev) => {
          const updated = prev.map((p) =>
            p.id === photoId
              ? { ...p, url: result.url, uploading: false, uploaded: true }
              : p
          );
          onPhotosChange(updated);
          checkRequirements(updated);

          // 連続撮影モード: 残り枚数を更新
          if (continuousMode) {
            const newRemaining = getRemainingForCategory(activeCategory, updated);
            setRemainingShots(newRemaining);
            if (newRemaining > 0) {
              shouldReopenCamera.current = true;
            } else {
              setContinuousMode(false);
            }
          }

          return updated;
        });
      } catch (error) {
        console.error('Upload failed:', error);
        // エラー時は写真を削除
        setPhotos((prev) => {
          const updated = prev.filter((p) => p.id !== photoId);
          onPhotosChange(updated);
          return updated;
        });
        alert('写真のアップロードに失敗しました');
      }
    }

    setIsProcessing(false);

    // inputをリセット
    if (cameraInputRef.current) {
      cameraInputRef.current.value = '';
    }

    // 連続撮影モードの場合、カメラを再起動
    reopenCameraForContinuous();
  };

  const handleRemovePhoto = (photoId: string) => {
    const photo = photos.find((p) => p.id === photoId);
    if (photo?.preview) {
      URL.revokeObjectURL(photo.preview);
    }
    const updatedPhotos = photos.filter((p) => p.id !== photoId);
    setPhotos(updatedPhotos);
    onPhotosChange(updatedPhotos);
    checkRequirements(updatedPhotos);
  };

  const getCategoryPhotos = (category: PhotoCategory) =>
    photos.filter((p) => p.category === category);

  const getUploadedCount = (category: PhotoCategory) =>
    photos.filter((p) => p.category === category && p.uploaded).length;

  const getCategoryStatus = (category: typeof PHOTO_CATEGORIES[number]) => {
    const count = getUploadedCount(category.id);
    if (category.required === 0) return 'optional';
    if (count >= category.required) return 'complete';
    if (count > 0) return 'partial';
    return 'empty';
  };

  const getColorClasses = (category: typeof PHOTO_CATEGORIES[number], isActive: boolean) => {
    const status = getCategoryStatus(category);
    const baseColors: Record<string, { active: string; inactive: string; complete: string }> = {
      blue: {
        active: 'bg-emerald-100 text-emerald-700 border-emerald-400',
        inactive: 'bg-gray-50 text-gray-500 border-transparent',
        complete: 'bg-emerald-500 text-white border-emerald-500',
      },
      purple: {
        active: 'bg-purple-100 text-purple-700 border-purple-400',
        inactive: 'bg-gray-50 text-gray-500 border-transparent',
        complete: 'bg-purple-500 text-white border-purple-500',
      },
      emerald: {
        active: 'bg-emerald-100 text-emerald-700 border-emerald-400',
        inactive: 'bg-gray-50 text-gray-500 border-transparent',
        complete: 'bg-emerald-500 text-white border-emerald-500',
      },
      cyan: {
        active: 'bg-emerald-100 text-emerald-700 border-emerald-400',
        inactive: 'bg-gray-50 text-gray-500 border-transparent',
        complete: 'bg-emerald-600 text-white border-emerald-600',
      },
      yellow: {
        active: 'bg-yellow-100 text-yellow-700 border-yellow-400',
        inactive: 'bg-gray-50 text-gray-500 border-transparent',
        complete: 'bg-yellow-100 text-yellow-700 border-yellow-400',
      },
    };

    const colors = baseColors[category.color];
    if (status === 'complete' && category.required > 0) return colors.complete;
    if (isActive) return colors.active;
    return colors.inactive;
  };

  return (
    <div className="space-y-4">
      {/* カメラ入力（非表示） */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleCapture}
        className="hidden"
      />

      {/* 必須要件の表示 */}
      <div className="bg-gray-100 rounded-xl p-4">
        <h3 className="font-bold text-gray-800 mb-3">📸 必須撮影枚数</h3>
        <div className="space-y-2">
          {PHOTO_CATEGORIES.filter((c) => c.required > 0).map((cat) => {
            const count = getUploadedCount(cat.id);
            const isComplete = count >= cat.required;
            return (
              <div key={cat.id} className="flex items-center justify-between">
                <span className="text-sm text-gray-600 flex items-center gap-1">
                  <SectionIcon section={cat.sectionId} className="w-4 h-4" />
                  {cat.label}
                </span>
                <span className={`text-sm font-bold ${isComplete ? 'text-emerald-600' : 'text-red-500'}`}>
                  {isComplete ? '✓' : ''} {count} / {cat.required}枚
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Category Tabs */}
      <div className="grid grid-cols-2 gap-2">
        {PHOTO_CATEGORIES.map((cat) => {
          const count = getUploadedCount(cat.id);
          const isActive = activeCategory === cat.id;
          const status = getCategoryStatus(cat);

          return (
            <button
              key={cat.id}
              onClick={() => setActiveCategory(cat.id)}
              className={`py-3 px-3 rounded-xl text-sm font-medium transition-all border-2 ${getColorClasses(cat, isActive)}`}
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <SectionIcon section={cat.sectionId} className="w-4 h-4" />
                  {cat.label}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-xs ${status === 'complete' ? 'bg-white/30' : 'bg-white'}`}>
                  {count}{cat.required > 0 ? `/${cat.required}` : ''}
                </span>
              </div>
              <p className="text-xs opacity-70 mt-1 text-left">{cat.description}</p>
            </button>
          );
        })}
      </div>

      {/* 撮影ボタン（大きく押しやすく） */}
      <button
        onClick={openCamera}
        disabled={isProcessing || photos.length >= maxPhotos}
        className={`
          w-full py-8 rounded-2xl text-center transition-all active:scale-95
          ${activeCategory === 'bathroom' ? 'bg-emerald-500 hover:bg-emerald-600' : ''}
          ${activeCategory === 'bed' ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
          ${activeCategory === 'kitchen_living' ? 'bg-emerald-500 hover:bg-emerald-600' : ''}
          ${activeCategory === 'amenity' ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
          ${activeCategory === 'issue' ? 'bg-yellow-500 hover:bg-yellow-600' : ''}
          ${isProcessing ? 'opacity-50' : ''}
          text-white shadow-lg
        `}
      >
        {isProcessing ? (
          <div className="flex flex-col items-center gap-2">
            <span className="text-4xl animate-pulse">📤</span>
            <span className="text-lg font-bold">アップロード中...</span>
            {continuousMode && remainingShots > 0 && (
              <span className="text-sm">残り {remainingShots} 枚</span>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <span className="text-5xl">📷</span>
            {(() => {
              const remaining = getRemainingForCategory(activeCategory, photos);
              if (remaining > 0) {
                return (
                  <>
                    <span className="text-xl font-bold">
                      タップして連続撮影
                    </span>
                    <span className="text-lg bg-white/20 px-4 py-1 rounded-full">
                      あと {remaining} 枚必要
                    </span>
                  </>
                );
              }
              return (
                <>
                  <span className="text-xl font-bold">タップして撮影</span>
                  <span className="text-sm opacity-80">追加撮影（任意）</span>
                </>
              );
            })()}
            <span className="text-sm opacity-80">
              {PHOTO_CATEGORIES.find((c) => c.id === activeCategory)?.description}
            </span>
          </div>
        )}
      </button>

      {/* Photo Grid by Category */}
      {PHOTO_CATEGORIES.map((cat) => {
        const categoryPhotos = getCategoryPhotos(cat.id);
        if (categoryPhotos.length === 0) return null;

        const uploadedCount = categoryPhotos.filter((p) => p.uploaded).length;
        const isComplete = cat.required > 0 && uploadedCount >= cat.required;

        return (
          <div key={cat.id} className="bg-white rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-gray-700 flex items-center gap-1">
                <SectionIcon section={cat.sectionId} className="w-4 h-4" />
                {cat.label}
              </h3>
              <span
                className={`text-xs font-bold px-2 py-1 rounded-full ${
                  isComplete
                    ? 'bg-emerald-100 text-emerald-600'
                    : cat.required > 0
                      ? 'bg-red-100 text-red-600'
                      : 'bg-gray-100 text-gray-600'
                }`}
              >
                {uploadedCount}{cat.required > 0 ? `/${cat.required}枚` : '枚'}
                {isComplete && ' ✓'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {categoryPhotos.map((photo) => (
                <div key={photo.id} className="relative">
                  <img
                    src={photo.preview}
                    alt=""
                    className={`w-full h-20 object-cover rounded-lg ${photo.uploading ? 'opacity-50' : ''}`}
                  />
                  {photo.uploading && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="text-2xl animate-spin">⏳</span>
                    </div>
                  )}
                  {photo.uploaded && (
                    <div className="absolute top-1 left-1 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                      <span className="text-white text-xs">✓</span>
                    </div>
                  )}
                  {!photo.uploading && (
                    <button
                      onClick={() => handleRemovePhoto(photo.id)}
                      className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full text-xs shadow-lg"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* 完了状況サマリー */}
      {photos.length > 0 && (
        <div
          className={`rounded-xl p-4 ${
            checkRequirements(photos)
              ? 'bg-emerald-100 border-2 border-emerald-300'
              : 'bg-yellow-100 border-2 border-yellow-300'
          }`}
        >
          {checkRequirements(photos) ? (
            <p className="text-emerald-700 font-bold text-center">
              ✅ 全ての必須写真が揃いました！
            </p>
          ) : (
            <div className="text-yellow-700">
              <p className="font-bold text-center mb-2">⚠️ 必須写真が不足しています</p>
              <div className="text-sm space-y-1">
                {PHOTO_CATEGORIES.filter((c) => c.required > 0).map((cat) => {
                  const count = getUploadedCount(cat.id);
                  const remaining = cat.required - count;
                  if (remaining <= 0) return null;
                  return (
                    <p key={cat.id} className="flex items-center gap-1">
                      <SectionIcon section={cat.sectionId} className="w-4 h-4" />
                      {cat.label}: あと{remaining}枚必要
                    </p>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
