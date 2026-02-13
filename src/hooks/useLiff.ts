import { useState, useEffect, useCallback } from 'react';
import {
  initializeLiff,
  isLoggedIn,
  login,
  logout,
  getProfile,
  isInClient,
  type LiffAppType,
} from '@/lib/liff';

interface LiffProfile {
  userId: string;
  displayName: string;
  pictureUrl?: string;
  statusMessage?: string;
}

interface UseLiffReturn {
  isReady: boolean;
  isLoggedIn: boolean;
  isInClient: boolean;
  profile: LiffProfile | null;
  error: Error | null;
  login: () => void;
  logout: () => void;
}

/**
 * LIFF 初期化とユーザー状態を管理するカスタムフック
 */
export function useLiff(appType: LiffAppType): UseLiffReturn {
  const [isReady, setIsReady] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [inClient, setInClient] = useState(false);
  const [profile, setProfile] = useState<LiffProfile | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const init = async () => {
      try {
        const success = await initializeLiff(appType);
        if (!success) {
          throw new Error('LIFF initialization failed');
        }

        setIsReady(true);
        setLoggedIn(isLoggedIn());
        setInClient(isInClient());

        // ログイン済みならプロフィール取得
        if (isLoggedIn()) {
          const userProfile = await getProfile();
          if (userProfile) {
            setProfile(userProfile as LiffProfile);
          }
        }
      } catch (err) {
        console.error('[useLiff] Error:', err);
        setError(err instanceof Error ? err : new Error('Unknown error'));
      }
    };

    init();
  }, [appType]);

  const handleLogin = useCallback(() => {
    login();
  }, []);

  const handleLogout = useCallback(() => {
    logout();
    setProfile(null);
    setLoggedIn(false);
  }, []);

  return {
    isReady,
    isLoggedIn: loggedIn,
    isInClient: inClient,
    profile,
    error,
    login: handleLogin,
    logout: handleLogout,
  };
}
