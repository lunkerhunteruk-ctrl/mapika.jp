import liff from '@line/liff';

// LIFF IDs
export const LIFF_IDS = {
  CREW: import.meta.env.VITE_LIFF_ID_CREW || '2009119170-QRoM98xM',
  HOST: import.meta.env.VITE_LIFF_ID_HOST || '2009119170-Zn9SINOi',
} as const;

export type LiffAppType = 'crew' | 'host';

/**
 * LIFF を初期化する
 * @param appType アプリタイプ ('crew' | 'host')
 * @returns 初期化成功時は true
 */
export async function initializeLiff(appType: LiffAppType): Promise<boolean> {
  const liffId = appType === 'crew' ? LIFF_IDS.CREW : LIFF_IDS.HOST;

  try {
    await liff.init({ liffId });
    console.log(`[LIFF] Initialized for ${appType} app`);
    return true;
  } catch (error) {
    console.error('[LIFF] Initialization failed:', error);
    return false;
  }
}

/**
 * LIFF ログイン状態を確認
 */
export function isLoggedIn(): boolean {
  return liff.isLoggedIn();
}

/**
 * LINE ログインを実行
 */
export function login(): void {
  if (!liff.isLoggedIn()) {
    liff.login();
  }
}

/**
 * ログアウト
 */
export function logout(): void {
  if (liff.isLoggedIn()) {
    liff.logout();
    // リロードの代わりにトップページへリダイレクト
    window.location.href = window.location.origin + window.location.pathname;
  }
}

/**
 * ユーザープロフィールを取得
 */
export async function getProfile() {
  if (!liff.isLoggedIn()) {
    return null;
  }
  try {
    return await liff.getProfile();
  } catch (error) {
    console.error('[LIFF] Failed to get profile:', error);
    return null;
  }
}

/**
 * アクセストークンを取得
 */
export function getAccessToken(): string | null {
  return liff.getAccessToken();
}

/**
 * LIFFブラウザ内かどうか
 */
export function isInClient(): boolean {
  return liff.isInClient();
}

/**
 * LIFFウィンドウを閉じる
 */
export function closeWindow(): void {
  if (liff.isInClient()) {
    liff.closeWindow();
  }
}

export { liff };
