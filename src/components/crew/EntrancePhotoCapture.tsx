import { useState, useRef, useCallback } from 'react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '@/lib/firebase';

interface EntrancePhotoCaptureProps {
  taskId: string;
  crewId: string;
  onPhotoUploaded: (photoUrl: string) => void;
  onSkip?: () => void;
}

const TARGET_SIZE = 1000; // 1000x1000px

export function EntrancePhotoCapture({
  taskId,
  crewId,
  onPhotoUploaded,
  onSkip,
}: EntrancePhotoCaptureProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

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

        // キャンバスを1000x1000に設定
        canvas.width = TARGET_SIZE;
        canvas.height = TARGET_SIZE;

        // 中央クロップの計算
        const aspectRatio = img.width / img.height;
        let sourceX = 0;
        let sourceY = 0;
        let sourceWidth = img.width;
        let sourceHeight = img.height;

        if (aspectRatio > 1) {
          // 横長の場合、左右をクロップ
          sourceWidth = img.height;
          sourceX = (img.width - sourceWidth) / 2;
        } else if (aspectRatio < 1) {
          // 縦長の場合、上下をクロップ
          sourceHeight = img.width;
          sourceY = (img.height - sourceHeight) / 2;
        }

        // 白い背景で塗りつぶし
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);

        // 画像を描画
        ctx.drawImage(
          img,
          sourceX,
          sourceY,
          sourceWidth,
          sourceHeight,
          0,
          0,
          TARGET_SIZE,
          TARGET_SIZE
        );

        // Blobに変換
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Failed to create blob'));
            }
          },
          'image/jpeg',
          0.85 // JPEG品質
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to load image'));
      };

      img.src = url;
    });
  }, []);

  // ファイル選択/撮影時の処理
  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;

      setError(null);
      setIsUploading(true);

      try {
        // 画像をリサイズ
        const resizedBlob = await resizeImage(file);

        // プレビュー用URL
        const previewBlobUrl = URL.createObjectURL(resizedBlob);
        setPreviewUrl(previewBlobUrl);

        // Firebase Storageにアップロード
        const timestamp = Date.now();
        const storagePath = `tasks/${taskId}/entrance_${crewId}_${timestamp}.jpg`;
        const storageRef = ref(storage, storagePath);

        await uploadBytes(storageRef, resizedBlob, {
          contentType: 'image/jpeg',
          customMetadata: {
            taskId,
            crewId,
            type: 'entrance',
            uploadedAt: new Date().toISOString(),
          },
        });

        // ダウンロードURL取得
        const downloadUrl = await getDownloadURL(storageRef);

        // 親コンポーネントに通知
        onPhotoUploaded(downloadUrl);
      } catch (err) {
        console.error('Photo upload failed:', err);
        setError('写真のアップロードに失敗しました。もう一度お試しください。');
        setPreviewUrl(null);
      } finally {
        setIsUploading(false);
      }
    },
    [taskId, crewId, resizeImage, onPhotoUploaded]
  );

  // カメラを開く
  const handleOpenCamera = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  // リトライ
  const handleRetry = useCallback(() => {
    setPreviewUrl(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  return (
    <div className="bg-white rounded-2xl p-4 shadow-lg">
      {/* Hidden canvas for image processing */}
      <canvas ref={canvasRef} className="hidden" />

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
          <svg
            className="w-5 h-5 text-blue-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </div>
        <div className="flex-1">
          <h3 className="font-bold text-gray-800">玄関の写真を撮影</h3>
          <p className="text-sm text-gray-500">
            清掃開始前に1枚撮影してください
          </p>
        </div>
      </div>

      {/* Preview or Upload Area */}
      {previewUrl ? (
        <div className="relative mb-4">
          <img
            src={previewUrl}
            alt="玄関写真プレビュー"
            className="w-full aspect-square object-cover rounded-xl"
          />
          {isUploading && (
            <div className="absolute inset-0 bg-black/50 rounded-xl flex items-center justify-center">
              <div className="text-center text-white">
                <svg
                  className="animate-spin w-10 h-10 mx-auto mb-2"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                <p className="font-medium">アップロード中...</p>
              </div>
            </div>
          )}
          {!isUploading && (
            <>
              {/* 撮り直しボタン（右上） */}
              <button
                onClick={handleRetry}
                className="absolute top-2 right-2 w-8 h-8 bg-black/60 hover:bg-black/80 rounded-full flex items-center justify-center"
              >
                <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
              {/* アップロード完了バッジ（左下） */}
              <div className="absolute bottom-2 left-2">
                <div className="bg-green-500 text-white px-3 py-1 rounded-full text-sm font-medium flex items-center gap-1">
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                  撮り直す場合は×をタップ
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <button
          onClick={handleOpenCamera}
          disabled={isUploading}
          className={`
            w-full aspect-square rounded-xl border-2 border-dashed
            flex flex-col items-center justify-center gap-3
            transition-colors mb-4
            ${
              isUploading
                ? 'border-gray-300 bg-gray-50'
                : 'border-blue-300 bg-blue-50 hover:bg-blue-100 active:bg-blue-200'
            }
          `}
        >
          {isUploading ? (
            <>
              <svg
                className="animate-spin w-12 h-12 text-gray-400"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                ></path>
              </svg>
              <p className="text-gray-500 font-medium">処理中...</p>
            </>
          ) : (
            <>
              <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center">
                <svg
                  className="w-8 h-8 text-blue-600"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                  <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div className="text-center">
                <p className="font-bold text-blue-700 text-lg">
                  タップして撮影
                </p>
                <p className="text-blue-600 text-sm">
                  玄関の写真を撮ってください
                </p>
              </div>
            </>
          )}
        </button>
      )}

      {/* Error Message */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
          <div className="flex items-start gap-2">
            <svg
              className="w-5 h-5 text-red-600 flex-shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div className="flex-1">
              <p className="text-red-700 text-sm">{error}</p>
              <button
                onClick={handleRetry}
                className="text-red-600 text-sm font-medium underline mt-1"
              >
                もう一度試す
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hint */}
      <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
        <div className="flex items-start gap-2">
          <span className="text-lg">💡</span>
          <div className="text-sm text-yellow-800">
            <p className="font-medium mb-1">撮影のポイント</p>
            <ul className="space-y-0.5 text-yellow-700">
              <li>・玄関全体が写るように撮影</li>
              <li>・靴箱や傘立ての状態も入れる</li>
              <li>・到着時刻の証明にもなります</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Skip button (optional) */}
      {onSkip && (
        <button
          onClick={onSkip}
          className="w-full mt-3 py-2 text-gray-500 text-sm"
        >
          スキップする（非推奨）
        </button>
      )}
    </div>
  );
}
