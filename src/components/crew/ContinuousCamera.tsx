import { useState, useRef, useCallback, useEffect } from 'react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { collection, addDoc, deleteDoc, doc, query, where, getDocs, Timestamp } from 'firebase/firestore';
import { storage, db } from '@/lib/firebase';
import type { PhotoSection, PhotoSectionConfig } from '@/lib/photoRequirements';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface CapturedPhoto {
  id: string;
  firestoreId?: string; // Firestore document ID for deletion
  url: string;
  section: PhotoSection;
  timestamp: number;
  slotIndex?: number; // 撮影対象のスロット番号（0, 1, 2...）
}

interface ContinuousCameraProps {
  taskId: string;
  crewId: string;
  section: PhotoSectionConfig;
  existingPhotos: CapturedPhoto[];
  onPhotosCaptured: (photos: CapturedPhoto[]) => void;
  onClose: () => void;
}

const TARGET_SIZE = 1000;

export function ContinuousCamera({
  taskId,
  crewId,
  section,
  existingPhotos,
  onPhotosCaptured,
  onClose,
}: ContinuousCameraProps) {
  const [capturedPhotos, setCapturedPhotos] = useState<CapturedPhoto[]>(existingPhotos);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingPhotos, setIsLoadingPhotos] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState<string | null>(null);
  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null); // 撮影中のスロット
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // スロットごとの写真を取得
  const getPhotoForSlot = (slotIndex: number): CapturedPhoto | undefined => {
    return capturedPhotos.find(p => p.slotIndex === slotIndex);
  };

  // 撮影済みスロット数をカウント
  const filledSlotCount = section.descriptions.filter((_, idx) => getPhotoForSlot(idx)).length;
  const remainingPhotos = section.requiredPhotos - filledSlotCount;
  const isComplete = remainingPhotos <= 0;

  // Load existing photos from Firestore on mount
  useEffect(() => {
    const loadPhotosFromFirestore = async () => {
      try {
        const photosQuery = query(
          collection(db, 'cleaningPhotos'),
          where('taskId', '==', taskId),
          where('area', '==', section.id),
          where('type', '==', 'cleaning') // 清掃写真のみ（到着写真を除外）
        );
        const snapshot = await getDocs(photosQuery);
        const firestorePhotos: CapturedPhoto[] = snapshot.docs.map(doc => ({
          id: doc.data().photoId || doc.id,
          firestoreId: doc.id,
          url: doc.data().url,
          section: doc.data().area,
          timestamp: doc.data().uploadedAt?.seconds * 1000 || Date.now(),
          slotIndex: doc.data().slotIndex ?? undefined, // スロット番号を読み込み
        }));

        // Merge with existingPhotos prop, avoid duplicates
        const existingIds = new Set(existingPhotos.map(p => p.id));
        const newPhotos = firestorePhotos.filter(p => !existingIds.has(p.id));
        if (newPhotos.length > 0 || firestorePhotos.length > existingPhotos.length) {
          setCapturedPhotos([...existingPhotos.filter(p => firestorePhotos.some(fp => fp.id === p.id)), ...firestorePhotos.filter(p => !existingIds.has(p.id))]);
        }
      } catch (err) {
        console.error('[ContinuousCamera] Failed to load photos from Firestore:', err);
      } finally {
        setIsLoadingPhotos(false);
      }
    };

    loadPhotosFromFirestore();
  }, [taskId, section.id, existingPhotos]);

  // 画像を1000x1000pxにリサイズ
  const resizeImage = useCallback((file: File): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(url);

        const canvas = canvasRef.current;
        if (!canvas) {
          reject(new Error('Canvas not found'));
          return;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context not available'));
          return;
        }

        canvas.width = TARGET_SIZE;
        canvas.height = TARGET_SIZE;

        // 中央クロップ
        const aspectRatio = img.width / img.height;
        let sourceX = 0;
        let sourceY = 0;
        let sourceWidth = img.width;
        let sourceHeight = img.height;

        if (aspectRatio > 1) {
          sourceWidth = img.height;
          sourceX = (img.width - sourceWidth) / 2;
        } else if (aspectRatio < 1) {
          sourceHeight = img.width;
          sourceY = (img.height - sourceHeight) / 2;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
        ctx.drawImage(img, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, TARGET_SIZE, TARGET_SIZE);

        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Failed to create blob'));
          },
          'image/jpeg',
          0.85
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to load image'));
      };

      img.src = url;
    });
  }, []);

  // 写真撮影/選択時
  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;

      const currentSlotIndex = activeSlotIndex;

      // 入力をクリア（連続撮影のため）
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      setError(null);
      setIsUploading(true);
      setActiveSlotIndex(null); // 撮影中スロットをリセット

      try {
        // 同じスロットに既存の写真があれば先にFirestoreから削除
        const existingPhoto = capturedPhotos.find(p => p.slotIndex === currentSlotIndex);
        if (existingPhoto?.firestoreId) {
          try {
            await deleteDoc(doc(db, 'cleaningPhotos', existingPhoto.firestoreId));
            console.log('[ContinuousCamera] Deleted old photo from slot:', currentSlotIndex);
          } catch (err) {
            console.error('[ContinuousCamera] Failed to delete old photo:', err);
          }
        }

        const resizedBlob = await resizeImage(file);
        const timestamp = Date.now();
        const photoId = `${section.id}_slot${currentSlotIndex}_${timestamp}`;
        // Storage rulesに合わせて tasks/ 配下に保存
        const storagePath = `tasks/${taskId}/${section.id}_slot${currentSlotIndex}_${crewId}_${timestamp}.jpg`;
        const storageRef = ref(storage, storagePath);

        await uploadBytes(storageRef, resizedBlob, {
          contentType: 'image/jpeg',
          customMetadata: {
            taskId,
            crewId,
            section: section.id,
            slotIndex: String(currentSlotIndex),
            uploadedAt: new Date().toISOString(),
          },
        });

        const downloadUrl = await getDownloadURL(storageRef);

        // Save to Firestore immediately for real-time sync
        const cleaningPhotoDoc = await addDoc(collection(db, 'cleaningPhotos'), {
          taskId,
          crewId,
          photoId,
          area: section.id,
          slotIndex: currentSlotIndex, // スロット番号を保存
          url: downloadUrl,
          thumbnailUrl: downloadUrl, // Same as url for now
          uploadedAt: Timestamp.now(),
          type: 'cleaning',
        });

        const newPhoto: CapturedPhoto = {
          id: photoId,
          firestoreId: cleaningPhotoDoc.id,
          url: downloadUrl,
          section: section.id,
          timestamp,
          slotIndex: currentSlotIndex ?? undefined,
        };

        // 同じスロットの古い写真をローカルからも削除してから追加
        setCapturedPhotos((prev) => {
          const filtered = prev.filter(p => p.slotIndex !== currentSlotIndex);
          return [...filtered, newPhoto];
        });
        console.log('[ContinuousCamera] Photo saved to Firestore:', cleaningPhotoDoc.id, 'slot:', currentSlotIndex);
      } catch (err) {
        console.error('Photo upload failed:', err);
        setError('アップロードに失敗しました');
      } finally {
        setIsUploading(false);
      }
    },
    [taskId, crewId, section.id, resizeImage, activeSlotIndex, capturedPhotos]
  );

  // 写真削除
  const handleDeletePhoto = useCallback(async (photoId: string) => {
    const photoToDelete = capturedPhotos.find(p => p.id === photoId);

    // Delete from Firestore if we have the document ID
    if (photoToDelete?.firestoreId) {
      try {
        await deleteDoc(doc(db, 'cleaningPhotos', photoToDelete.firestoreId));
        console.log('[ContinuousCamera] Photo deleted from Firestore:', photoToDelete.firestoreId);
      } catch (err) {
        console.error('[ContinuousCamera] Failed to delete from Firestore:', err);
      }
    }

    setCapturedPhotos((prev) => prev.filter((p) => p.id !== photoId));
  }, [capturedPhotos]);

  // 特定スロットのカメラを開く
  const openCameraForSlot = useCallback((slotIndex: number) => {
    setActiveSlotIndex(slotIndex);
    fileInputRef.current?.click();
  }, []);

  // 空きスロットの最初のカメラを開く
  const openNextEmptySlot = useCallback(() => {
    // capturedPhotosを直接参照して最新のステートを使用
    const emptySlotIndex = section.descriptions.findIndex((_, idx) =>
      !capturedPhotos.find(p => p.slotIndex === idx)
    );
    if (emptySlotIndex !== -1) {
      openCameraForSlot(emptySlotIndex);
    }
  }, [section.descriptions, openCameraForSlot, capturedPhotos]);

  // 完了して閉じる
  const handleComplete = useCallback(() => {
    onPhotosCaptured(capturedPhotos);
    onClose();
  }, [capturedPhotos, onPhotosCaptured, onClose]);

  // キーボードショートカット（ESCで閉じる）
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isUploading, onClose]);

  return (
    <div className="fixed inset-0 bg-gray-100 z-[10000] flex flex-col">
      {/* Hidden elements */}
      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between shrink-0">
        <button
          onClick={handleComplete}
          disabled={isUploading}
          className="text-gray-600 text-lg disabled:opacity-50"
        >
          ← 戻る
        </button>
        <div className="text-center">
          <h1 className="font-bold text-gray-800 flex items-center gap-2 justify-center">
            <div className="text-emerald-600">
              <SectionIcon section={section.id} className="w-5 h-5" />
            </div>
            {section.label}
          </h1>
          <p className="text-xs text-gray-500">
            {filledSlotCount} / {section.requiredPhotos} 枚
          </p>
        </div>
        <div className="w-12" />
      </header>

      {/* Progress Bar */}
      <div className="bg-gray-200 h-2 shrink-0">
        <div
          className="h-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${Math.min(100, (filledSlotCount / section.requiredPhotos) * 100)}%` }}
        />
      </div>

      {/* Main Content - Scrollable */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4" style={{ WebkitOverflowScrolling: 'touch' }}>
        {/* 撮影スロット一覧 - 各スロットが撮影対象と紐付け */}
        <div className="bg-white rounded-xl p-4 shadow-sm">
          <p className="text-sm text-gray-500 mb-3">撮影対象をタップして撮影:</p>
          <div className="space-y-3">
            {section.descriptions.map((desc, slotIdx) => {
              const photo = getPhotoForSlot(slotIdx);
              const isUploading_ = isUploading && activeSlotIndex === slotIdx;

              return (
                <div
                  key={slotIdx}
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 transition-all ${
                    photo
                      ? 'border-emerald-300 bg-emerald-50'
                      : 'border-gray-200 bg-gray-50 hover:border-blue-300 hover:bg-blue-50'
                  } ${isUploading_ ? 'opacity-60' : ''}`}
                >
                  {/* 写真表示 or 撮影ボタン */}
                  {photo ? (
                    <div className="relative w-16 h-16 shrink-0">
                      <img
                        src={photo.url}
                        alt={desc}
                        className="w-full h-full object-cover rounded-lg cursor-pointer"
                        onClick={() => setShowPreview(photo.url)}
                      />
                      <button
                        onClick={() => handleDeletePhoto(photo.id)}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center text-white text-xs shadow-lg"
                      >
                        ✕
                      </button>
                      <div className="absolute bottom-0.5 left-0.5 bg-emerald-500 text-white text-[10px] px-1 py-0.5 rounded">
                        {slotIdx + 1}
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => openCameraForSlot(slotIdx)}
                      disabled={isUploading}
                      className={`w-16 h-16 shrink-0 rounded-lg flex flex-col items-center justify-center transition-all ${
                        isUploading_
                          ? 'bg-gray-300'
                          : 'bg-blue-500 hover:bg-blue-600 active:scale-95'
                      }`}
                    >
                      {isUploading_ ? (
                        <svg className="w-6 h-6 text-white animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                      ) : (
                        <>
                          <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                            <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                          </svg>
                          <span className="text-white text-[10px] font-bold mt-0.5">{slotIdx + 1}</span>
                        </>
                      )}
                    </button>
                  )}

                  {/* 説明 */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-sm font-bold ${photo ? 'text-emerald-700' : 'text-gray-700'}`}>
                        {slotIdx + 1}. {desc}
                      </span>
                      {photo && (
                        <span className="text-emerald-500 text-sm">✓</span>
                      )}
                    </div>
                    {!photo && (
                      <p className="text-xs text-gray-400 mt-0.5">タップして撮影</p>
                    )}
                    {photo && (
                      <button
                        onClick={() => openCameraForSlot(slotIdx)}
                        disabled={isUploading}
                        className="text-xs text-blue-500 hover:text-blue-600 mt-0.5"
                      >
                        撮り直す
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* エラー表示 */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-600 text-sm">
            {error}
          </div>
        )}

        {/* スクロール用の余白 */}
        <div className="h-4" />
      </div>

      {/* 撮影ボタン - 固定フッター */}
      <div className="p-4 bg-white border-t border-gray-200 space-y-3 shrink-0">
        {!isComplete && (
          <button
            onClick={openNextEmptySlot}
            disabled={isUploading || isLoadingPhotos}
            className={`
              w-full py-5 rounded-2xl font-bold text-xl text-white
              transition-all active:scale-95
              ${isUploading
                ? 'bg-gray-400'
                : 'bg-gradient-to-r from-blue-500 to-blue-600'
              }
            `}
          >
            {isUploading ? (
              <span className="flex items-center justify-center gap-2">
                <svg className="animate-spin w-6 h-6" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                アップロード中...
              </span>
            ) : (
              <span className="flex items-center justify-center gap-2">
                <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                  <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                {filledSlotCount === 0 ? '撮影開始' : `次の未撮影を開く (残り${remainingPhotos}枚)`}
              </span>
            )}
          </button>
        )}

        {/* 完了/戻るボタン */}
        <button
          onClick={handleComplete}
          disabled={isUploading}
          className={`
            w-full py-4 rounded-xl font-bold text-lg transition-all
            ${isComplete
              ? 'bg-emerald-500 text-white'
              : filledSlotCount > 0
                ? 'bg-gray-200 text-gray-700'
                : 'bg-gray-100 text-gray-500 border border-gray-300'
            }
          `}
        >
          {isComplete ? (
            <span className="flex items-center justify-center gap-2">
              <span>✓</span>
              このセクション完了
            </span>
          ) : filledSlotCount > 0 ? (
            `一旦保存して戻る (${filledSlotCount}枚撮影済み)`
          ) : (
            '写真なしで戻る'
          )}
        </button>
      </div>

      {/* プレビューモーダル */}
      {showPreview && (
        <div
          className="fixed inset-0 bg-black/90 z-[10001] flex items-center justify-center p-4"
          onClick={() => setShowPreview(null)}
        >
          <img
            src={showPreview}
            alt="プレビュー"
            className="max-w-full max-h-full object-contain rounded-lg shadow-xl"
          />
          <button
            onClick={() => setShowPreview(null)}
            className="absolute top-4 right-4 w-10 h-10 bg-white rounded-full flex items-center justify-center text-gray-700 text-xl shadow-lg"
          >
            ✕
          </button>
          <p className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/70 text-sm">
            タップして閉じる
          </p>
        </div>
      )}
    </div>
  );
}
