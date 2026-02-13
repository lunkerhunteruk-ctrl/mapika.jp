/**
 * 画像ストレージ - Xserver API
 * Firebase Storageの代わりにXserverを使用（容量節約）
 */

export type ImageCategory = 'cleaning-before' | 'cleaning-after' | 'cleaning-issue' | 'profile' | 'property';

interface UploadResult {
  url: string;
  path: string;
}

// Xserver画像API設定
const IMAGE_API_URL = import.meta.env.VITE_IMAGE_API_URL || 'https://images.mapika.jp';
const IMAGE_API_KEY = import.meta.env.VITE_IMAGE_API_KEY || '';

/**
 * 画像をXserverにアップロード
 */
export async function uploadImage(
  file: File,
  category: ImageCategory,
  userId: string,
  taskId?: string
): Promise<UploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('category', category);
  formData.append('userId', userId);
  if (taskId) {
    formData.append('taskId', taskId);
  }

  const response = await fetch(`${IMAGE_API_URL}/upload.php`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${IMAGE_API_KEY}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(error.error || 'Failed to upload image');
  }

  const result = await response.json();
  return {
    url: result.url,
    path: result.path,
  };
}

/**
 * 複数画像をアップロード
 */
export async function uploadImages(
  files: File[],
  category: ImageCategory,
  userId: string,
  taskId?: string
): Promise<UploadResult[]> {
  const uploadPromises = files.map((file) =>
    uploadImage(file, category, userId, taskId)
  );
  return Promise.all(uploadPromises);
}

/**
 * 画像を削除
 */
export async function deleteImage(path: string): Promise<void> {
  const response = await fetch(`${IMAGE_API_URL}/delete.php`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${IMAGE_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ path }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Delete failed' }));
    throw new Error(error.error || 'Failed to delete image');
  }
}

/**
 * タスクの全画像URLを取得
 * ※Xserverにはリスト機能がないため、Firestoreから取得する想定
 */
export async function getTaskImages(
  _taskId: string,
  _category?: ImageCategory
): Promise<string[]> {
  // Firestoreのtaskドキュメントから画像URLを取得する
  // この関数は呼び出し元でFirestoreから直接取得することを推奨
  console.warn('[Storage] getTaskImages should fetch from Firestore directly');
  return [];
}

/**
 * ファイルをリサイズしてからアップロード（品質最適化）
 */
export async function uploadResizedImage(
  file: File,
  category: ImageCategory,
  userId: string,
  taskId?: string,
  maxWidth: number = 1920,
  quality: number = 0.8
): Promise<UploadResult> {
  const resizedFile = await resizeImage(file, maxWidth, quality);
  return uploadImage(resizedFile, category, userId, taskId);
}

/**
 * 複数画像をリサイズしてアップロード
 */
export async function uploadResizedImages(
  files: File[],
  category: ImageCategory,
  userId: string,
  taskId?: string,
  maxWidth: number = 1920,
  quality: number = 0.8
): Promise<UploadResult[]> {
  const uploadPromises = files.map((file) =>
    uploadResizedImage(file, category, userId, taskId, maxWidth, quality)
  );
  return Promise.all(uploadPromises);
}

/**
 * 画像をリサイズ
 */
async function resizeImage(
  file: File,
  maxWidth: number,
  quality: number
): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    img.onload = () => {
      let { width, height } = img;

      if (width > maxWidth) {
        height = (height * maxWidth) / width;
        width = maxWidth;
      }

      canvas.width = width;
      canvas.height = height;

      ctx?.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            const resizedFile = new File([blob], file.name, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            resolve(resizedFile);
          } else {
            reject(new Error('Failed to resize image'));
          }
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = URL.createObjectURL(file);
  });
}

/**
 * 画像URLがXserverかどうかを判定
 */
export function isXserverImage(url: string): boolean {
  return url.includes('images.mapika.jp');
}

/**
 * 画像のサムネイルURLを取得（将来の拡張用）
 */
export function getThumbnailUrl(url: string, _size: 'small' | 'medium' | 'large' = 'medium'): string {
  // 現在はオリジナルURLをそのまま返す
  // 将来的にはXserver側でサムネイル生成機能を追加可能
  return url;
}
