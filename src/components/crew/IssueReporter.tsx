import { useState, useRef } from 'react';
import { uploadResizedImage } from '@/lib/storage';
import { reportIssue, type IssueAnalysis } from '@/lib/functions';

interface IssueReporterProps {
  taskId: string;
  crewId: string;
  onClose: () => void;
  onReported: (issues: IssueAnalysis[]) => void;
}

interface PhotoItem {
  id: string;
  file?: File;
  preview: string;
  url?: string;
  uploading?: boolean;
  uploaded?: boolean;
}

// 画像を1000x1000正方形にリサイズ
async function resizeToSquare(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    img.onload = () => {
      const size = 1000;
      canvas.width = size;
      canvas.height = size;

      const minDim = Math.min(img.width, img.height);
      const sx = (img.width - minDim) / 2;
      const sy = (img.height - minDim) / 2;

      ctx!.fillStyle = '#FFFFFF';
      ctx!.fillRect(0, 0, size, size);
      ctx!.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            const resizedFile = new File([blob], `issue_${Date.now()}.jpg`, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            resolve(resizedFile);
          } else {
            reject(new Error('Failed to resize image'));
          }
        },
        'image/jpeg',
        0.8
      );
    };

    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}

const ISSUE_HINTS = [
  { icon: '💧', label: '水漏れ', hint: '蛇口、配管、トイレなど' },
  { icon: '🔧', label: '設備故障', hint: 'エアコン、照明、家電など' },
  { icon: '🪑', label: '家具破損', hint: 'テーブル、椅子、ベッドなど' },
  { icon: '🧱', label: '壁・床', hint: '傷、穴、汚れなど' },
  { icon: '📦', label: '備品不足', hint: 'タオル、消耗品など' },
  { icon: '⚠️', label: 'その他', hint: 'その他の問題' },
];

export function IssueReporter({ taskId, crewId, onClose, onReported }: IssueReporterProps) {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [manualNote, setManualNote] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // カメラを起動
  const openCamera = () => {
    if (cameraInputRef.current) {
      cameraInputRef.current.click();
    }
  };

  // 写真撮影後の処理
  const handleCapture = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setIsProcessing(true);
    setError(null);

    for (const file of Array.from(files)) {
      if (photos.length >= 5) break; // 最大5枚

      const photoId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const preview = URL.createObjectURL(file);

      const newPhoto: PhotoItem = {
        id: photoId,
        file,
        preview,
        uploading: true,
        uploaded: false,
      };

      setPhotos((prev) => [...prev, newPhoto]);

      try {
        const resizedFile = await resizeToSquare(file);

        const result = await uploadResizedImage(
          resizedFile,
          'cleaning-issue',
          crewId,
          taskId,
          1000,
          0.8
        );

        setPhotos((prev) =>
          prev.map((p) =>
            p.id === photoId
              ? { ...p, url: result.url, uploading: false, uploaded: true }
              : p
          )
        );
      } catch (err) {
        console.error('Upload failed:', err);
        setPhotos((prev) => prev.filter((p) => p.id !== photoId));
        setError('写真のアップロードに失敗しました');
      }
    }

    setIsProcessing(false);

    if (cameraInputRef.current) {
      cameraInputRef.current.value = '';
    }
  };

  // 写真を削除
  const handleRemovePhoto = (photoId: string) => {
    const photo = photos.find((p) => p.id === photoId);
    if (photo?.preview) {
      URL.revokeObjectURL(photo.preview);
    }
    setPhotos(photos.filter((p) => p.id !== photoId));
  };

  // レポート送信
  const handleSubmit = async () => {
    const uploadedPhotos = photos.filter((p) => p.uploaded && p.url);
    if (uploadedPhotos.length === 0) {
      setError('問題箇所の写真を1枚以上撮影してください');
      return;
    }

    setIsAnalyzing(true);
    setError(null);

    try {
      const result = await reportIssue(
        taskId,
        crewId,
        uploadedPhotos.map((p) => ({ url: p.url! })),
        manualNote
      );

      onReported(result.issues);
    } catch (err) {
      console.error('Report failed:', err);
      setError('レポートの送信に失敗しました。もう一度お試しください。');
      setIsAnalyzing(false);
    }
  };

  const uploadedCount = photos.filter((p) => p.uploaded).length;

  return (
    <div className="fixed inset-0 bg-black/90 z-50 flex flex-col">
      {/* Header */}
      <header className="bg-white px-4 py-3 flex items-center justify-between">
        <button onClick={onClose} className="text-gray-500 text-lg">
          ← 戻る
        </button>
        <h1 className="font-bold text-gray-800">問題箇所の報告</h1>
        <div className="w-12" />
      </header>

      {/* Camera Input (hidden) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleCapture}
        className="hidden"
      />

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 説明 */}
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
          <div className="flex items-start gap-3">
            <span className="text-2xl">📸</span>
            <div>
              <p className="font-bold text-yellow-800">清掃前の問題を記録</p>
              <p className="text-sm text-yellow-700 mt-1">
                見つけた問題を撮影してください。
                AIが自動で分類し、ホストに報告します。
                <span className="font-medium">これは清掃前からあった問題の証拠になります。</span>
              </p>
            </div>
          </div>
        </div>

        {/* ヒント */}
        <div className="grid grid-cols-3 gap-2">
          {ISSUE_HINTS.map((hint) => (
            <div
              key={hint.label}
              className="bg-white rounded-lg p-2 text-center"
            >
              <span className="text-xl">{hint.icon}</span>
              <p className="text-xs font-medium text-gray-700 mt-1">{hint.label}</p>
              <p className="text-xs text-gray-400">{hint.hint}</p>
            </div>
          ))}
        </div>

        {/* 撮影ボタン */}
        <button
          onClick={openCamera}
          disabled={isProcessing || photos.length >= 5}
          className={`
            w-full py-8 rounded-2xl text-center transition-all active:scale-95
            bg-red-500 hover:bg-red-600 text-white shadow-lg
            ${isProcessing ? 'opacity-50' : ''}
          `}
        >
          {isProcessing ? (
            <div className="flex flex-col items-center gap-2">
              <span className="text-4xl animate-pulse">📤</span>
              <span className="text-lg font-bold">アップロード中...</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <span className="text-5xl">📷</span>
              <span className="text-xl font-bold">問題箇所を撮影</span>
              <span className="text-sm opacity-80">
                {photos.length}/5枚 撮影済み
              </span>
            </div>
          )}
        </button>

        {/* 撮影した写真 */}
        {photos.length > 0 && (
          <div className="bg-white rounded-xl p-4">
            <p className="text-sm font-bold text-gray-700 mb-3">
              撮影した問題箇所 ({uploadedCount}枚)
            </p>
            <div className="grid grid-cols-4 gap-2">
              {photos.map((photo) => (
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
        )}

        {/* 手動メモ */}
        <div className="bg-white rounded-xl p-4">
          <label className="block text-sm font-bold text-gray-700 mb-2">
            追加コメント（任意）
          </label>
          <textarea
            value={manualNote}
            onChange={(e) => setManualNote(e.target.value)}
            placeholder="写真では伝わりにくい詳細があれば入力してください..."
            rows={3}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm resize-none"
          />
        </div>

        {/* エラー表示 */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-700 text-sm">
            {error}
          </div>
        )}
      </div>

      {/* 送信ボタン */}
      <div className="bg-white px-4 py-4 border-t">
        <button
          onClick={handleSubmit}
          disabled={isAnalyzing || uploadedCount === 0}
          className={`
            w-full py-4 rounded-xl font-bold text-lg transition-all
            ${uploadedCount > 0 && !isAnalyzing
              ? 'bg-red-500 text-white active:bg-red-600'
              : 'bg-gray-200 text-gray-400 cursor-not-allowed'
            }
          `}
        >
          {isAnalyzing ? (
            <span className="flex items-center justify-center gap-2">
              <span className="animate-spin">🤖</span>
              AI分析中...
            </span>
          ) : (
            `問題を報告する (${uploadedCount}件)`
          )}
        </button>
        <p className="text-center text-xs text-gray-400 mt-2">
          AIが自動で問題を分類し、ホストに通知されます
        </p>
      </div>
    </div>
  );
}
