import { useState, useRef } from 'react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '@/lib/firebase';
import { reportIssue, type IssueAnalysis } from '@/lib/functions';

interface IssueReporterProps {
  taskId: string;
  crewId: string;
  onClose: () => void;
  onReported: (issues: IssueAnalysis[]) => void;
  existingIssueCount?: number; // 既に報告済みの件数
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

// SVGアイコンコンポーネント
const IssueIcons = {
  water: (
    <svg className="w-6 h-6 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c-4.97 5.97-7 9.97-7 13a7 7 0 1014 0c0-3.03-2.03-7.03-7-13z" />
    </svg>
  ),
  equipment: (
    <svg className="w-6 h-6 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  ),
  furniture: (
    <svg className="w-6 h-6 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M4 12h16M6 12V8a2 2 0 012-2h8a2 2 0 012 2v4M8 20v-4M16 20v-4" />
    </svg>
  ),
  wall: (
    <svg className="w-6 h-6 text-orange-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 5h16M4 9h16M4 13h8m-8 4h16M4 21h16" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 5v4M12 9v4M8 17v4M16 5v4M16 13v8" />
    </svg>
  ),
  supplies: (
    <svg className="w-6 h-6 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
    </svg>
  ),
  other: (
    <svg className="w-6 h-6 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  ),
};

const ISSUE_HINTS = [
  { iconKey: 'water' as const, label: '水漏れ', hint: '蛇口、配管、トイレなど' },
  { iconKey: 'equipment' as const, label: '設備故障', hint: 'エアコン、照明、家電など' },
  { iconKey: 'furniture' as const, label: '家具破損', hint: 'テーブル、椅子、ベッドなど' },
  { iconKey: 'wall' as const, label: '壁・床', hint: '傷、穴、汚れなど' },
  { iconKey: 'supplies' as const, label: '備品不足', hint: 'タオル、消耗品など' },
  { iconKey: 'other' as const, label: 'その他', hint: 'その他の問題' },
];

export function IssueReporter({ taskId, crewId, onClose, onReported, existingIssueCount = 0 }: IssueReporterProps) {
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

        // Firebase Storageにアップロード
        const timestamp = Date.now();
        const storagePath = `tasks/${taskId}/issue_${crewId}_${timestamp}.jpg`;
        const storageRef = ref(storage, storagePath);

        // Fileを直接Blobとして扱える
        await uploadBytes(storageRef, resizedFile, {
          contentType: 'image/jpeg',
          customMetadata: {
            taskId,
            crewId,
            type: 'issue',
            uploadedAt: new Date().toISOString(),
          },
        });

        const downloadUrl = await getDownloadURL(storageRef);

        setPhotos((prev) =>
          prev.map((p) =>
            p.id === photoId
              ? { ...p, url: downloadUrl, uploading: false, uploaded: true }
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
    <div className="fixed inset-0 bg-gray-100 z-[9999] flex flex-col">
      {/* ヘッダー */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between shrink-0">
        <button
          onClick={onClose}
          className="text-gray-600 text-lg"
        >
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

      {/* 既に報告済みの件数 */}
      {existingIssueCount > 0 && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-3 flex items-center gap-2 shrink-0">
          <div className="w-6 h-6 bg-emerald-500 rounded-full flex items-center justify-center">
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <p className="text-sm text-emerald-700">
            <span className="font-bold">既に{existingIssueCount}件</span>報告済み
          </p>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4" style={{ WebkitOverflowScrolling: 'touch' }}>
        {/* 説明 */}
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-yellow-100 rounded-full flex items-center justify-center shrink-0">
              <svg className="w-5 h-5 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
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
              className="bg-white rounded-lg p-3 text-center border border-gray-100"
            >
              <div className="flex justify-center mb-1">{IssueIcons[hint.iconKey]}</div>
              <p className="text-xs font-medium text-gray-700">{hint.label}</p>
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
              <svg className="w-12 h-12 animate-spin" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              <span className="text-lg font-bold">アップロード中...</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <svg className="w-14 h-14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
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
                    <div className="absolute inset-0 flex items-center justify-center bg-black/30 rounded-lg">
                      <svg className="w-6 h-6 text-white animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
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

        {/* スクロール用余白 */}
        <div className="h-4" />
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
              <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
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
