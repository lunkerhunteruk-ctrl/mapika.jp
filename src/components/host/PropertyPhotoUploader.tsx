import { useState, useRef } from 'react';
import { uploadResizedImage } from '@/lib/storage';

interface PropertyPhotoUploaderProps {
  photos: PhotoItem[];
  onPhotosChange: (photos: PhotoItem[]) => void;
  userId: string;
  propertyId?: string;
  maxPhotos?: number;
}

export interface PhotoItem {
  id: string;
  file?: File;
  preview: string;
  url?: string;
  uploading?: boolean;
  uploaded?: boolean;
}

const MAX_PHOTOS = 6;
const TARGET_SIZE = 1000;
const JPEG_QUALITY = 0.7;

/**
 * 画像を1000x1000正方形にリサイズ（中央クロップ）
 */
async function resizeToSquare(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    img.onload = () => {
      canvas.width = TARGET_SIZE;
      canvas.height = TARGET_SIZE;

      // 中央から正方形にクロップ
      const minDim = Math.min(img.width, img.height);
      const sx = (img.width - minDim) / 2;
      const sy = (img.height - minDim) / 2;

      // 白背景で塗りつぶし
      ctx!.fillStyle = '#FFFFFF';
      ctx!.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);

      // 正方形にクロップして描画
      ctx!.drawImage(img, sx, sy, minDim, minDim, 0, 0, TARGET_SIZE, TARGET_SIZE);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            const resizedFile = new File([blob], `property_${Date.now()}.jpg`, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            resolve(resizedFile);
          } else {
            reject(new Error('Failed to resize image'));
          }
        },
        'image/jpeg',
        JPEG_QUALITY
      );
    };

    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}

export function PropertyPhotoUploader({
  photos,
  onPhotosChange,
  userId,
  propertyId,
  maxPhotos = MAX_PHOTOS,
}: PropertyPhotoUploaderProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openFilePicker = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const remainingSlots = maxPhotos - photos.length;
    if (remainingSlots <= 0) {
      alert(`最大${maxPhotos}枚まで登録できます`);
      return;
    }

    setIsProcessing(true);
    const filesToProcess = Array.from(files).slice(0, remainingSlots);

    for (const file of filesToProcess) {
      const photoId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const preview = URL.createObjectURL(file);

      // プレビュー追加（アップロード中表示）
      const newPhoto: PhotoItem = {
        id: photoId,
        file,
        preview,
        uploading: true,
        uploaded: false,
      };

      onPhotosChange([...photos, newPhoto]);

      try {
        // 1000x1000正方形にリサイズ
        const resizedFile = await resizeToSquare(file);

        // アップロード
        const result = await uploadResizedImage(
          resizedFile,
          'property',
          userId,
          propertyId || 'new',
          TARGET_SIZE,
          JPEG_QUALITY
        );

        // アップロード完了を反映
        onPhotosChange(
          photos.map((p) =>
            p.id === photoId
              ? { ...p, url: result.url, uploading: false, uploaded: true }
              : p
          ).concat(
            photos.find(p => p.id === photoId)
              ? []
              : [{ ...newPhoto, url: result.url, uploading: false, uploaded: true }]
          )
        );
      } catch (error) {
        console.error('Upload failed:', error);
        // エラー時は写真を削除
        onPhotosChange(photos.filter((p) => p.id !== photoId));
        alert('写真のアップロードに失敗しました');
      }
    }

    setIsProcessing(false);

    // inputをリセット
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = (photoId: string) => {
    const photo = photos.find((p) => p.id === photoId);
    if (photo?.preview) {
      URL.revokeObjectURL(photo.preview);
    }
    onPhotosChange(photos.filter((p) => p.id !== photoId));
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    const newPhotos = [...photos];
    const [removed] = newPhotos.splice(fromIndex, 1);
    newPhotos.splice(toIndex, 0, removed);
    onPhotosChange(newPhotos);
  };

  return (
    <div className="space-y-4">
      {/* ファイル入力（非表示） */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* 説明 */}
      <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-700">
        <p className="font-medium">📷 物件写真（最大{maxPhotos}枚）</p>
        <p className="text-xs mt-1">
          正方形（1:1）にクロップされます。1枚目がメイン画像になります。
        </p>
      </div>

      {/* 写真グリッド */}
      <div className="grid grid-cols-3 gap-2">
        {photos.map((photo, index) => (
          <div
            key={photo.id}
            className="relative aspect-square bg-gray-100 rounded-lg overflow-hidden"
          >
            <img
              src={photo.preview}
              alt=""
              className={`w-full h-full object-cover ${photo.uploading ? 'opacity-50' : ''}`}
            />

            {/* メイン画像バッジ */}
            {index === 0 && (
              <div className="absolute top-1 left-1 px-2 py-0.5 bg-emerald-500 text-white text-xs rounded-full">
                メイン
              </div>
            )}

            {/* アップロード中インジケーター */}
            {photo.uploading && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                <span className="text-2xl animate-spin">⏳</span>
              </div>
            )}

            {/* アップロード完了チェック */}
            {photo.uploaded && !photo.uploading && (
              <div className="absolute top-1 right-1 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                <span className="text-white text-xs">✓</span>
              </div>
            )}

            {/* 削除ボタン */}
            {!photo.uploading && (
              <button
                onClick={() => handleRemovePhoto(photo.id)}
                className="absolute bottom-1 right-1 w-7 h-7 bg-red-500 text-white rounded-full text-sm shadow-lg hover:bg-red-600"
              >
                ×
              </button>
            )}

            {/* 並び替えボタン（左に移動） */}
            {index > 0 && !photo.uploading && (
              <button
                onClick={() => handleReorder(index, index - 1)}
                className="absolute bottom-1 left-1 w-7 h-7 bg-white/80 text-gray-700 rounded-full text-sm shadow hover:bg-white"
              >
                ←
              </button>
            )}
          </div>
        ))}

        {/* 追加ボタン */}
        {photos.length < maxPhotos && (
          <button
            onClick={openFilePicker}
            disabled={isProcessing}
            className={`aspect-square border-2 border-dashed border-gray-300 rounded-lg flex flex-col items-center justify-center gap-1 hover:border-emerald-500 hover:bg-emerald-50 transition-colors ${
              isProcessing ? 'opacity-50 cursor-not-allowed' : ''
            }`}
          >
            {isProcessing ? (
              <span className="text-2xl animate-pulse">📤</span>
            ) : (
              <>
                <span className="text-2xl">➕</span>
                <span className="text-xs text-gray-500">追加</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* 枚数カウンター */}
      <div className="text-center text-sm text-gray-500">
        {photos.length} / {maxPhotos} 枚
        {photos.length === 0 && (
          <span className="text-red-500 ml-2">※ 1枚以上登録してください</span>
        )}
      </div>
    </div>
  );
}
