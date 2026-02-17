import { useState } from 'react';
import { createStripeAccount, createStripeAccountLink } from '@/lib/functions';

interface StripeOnboardingProps {
  userId: string;
  email: string;
  existingAccountId?: string | null;
}

export function StripeOnboarding({
  userId,
  email,
  existingAccountId,
}: StripeOnboardingProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartOnboarding = async () => {
    setIsLoading(true);
    setError(null);

    try {
      let accountId = existingAccountId;

      // アカウントがなければ作成
      if (!accountId) {
        const result = await createStripeAccount(userId, email);
        accountId = result.accountId;
      }

      // オンボーディングリンクを取得
      const linkResult = await createStripeAccountLink(
        accountId,
        `${window.location.origin}/crew/onboarding/complete`,
        `${window.location.origin}/crew/onboarding/refresh`
      );

      // Stripeオンボーディングページにリダイレクト
      window.location.href = linkResult.url;
    } catch (err) {
      console.error('[StripeOnboarding] Error:', err);
      setError('オンボーディングの開始に失敗しました。もう一度お試しください。');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-xl p-6 shadow-sm">
      <div className="text-center mb-6">
        <div className="w-16 h-16 bg-purple-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg className="w-8 h-8 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-gray-800 mb-2">
          報酬受取の設定
        </h2>
        <p className="text-gray-600 text-sm">
          清掃報酬を受け取るために、本人確認と銀行口座の登録が必要です。
          Stripeの安全なプラットフォームで手続きを行います。
        </p>
      </div>

      {/* Features */}
      <div className="space-y-3 mb-6">
        <div className="flex items-start gap-3">
          <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <span className="text-green-600 text-sm">✓</span>
          </div>
          <div>
            <p className="font-medium text-gray-800 text-sm">即日振込対応</p>
            <p className="text-xs text-gray-500">清掃完了後、すぐに報酬が振り込まれます</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <span className="text-green-600 text-sm">✓</span>
          </div>
          <div>
            <p className="font-medium text-gray-800 text-sm">安全な決済</p>
            <p className="text-xs text-gray-500">Stripeによる世界基準のセキュリティ</p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
            <span className="text-green-600 text-sm">✓</span>
          </div>
          <div>
            <p className="font-medium text-gray-800 text-sm">手数料明確</p>
            <p className="text-xs text-gray-500">報酬の80%があなたの取り分です</p>
          </div>
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
          <p className="text-red-700 text-sm">{error}</p>
        </div>
      )}

      {/* CTA Button */}
      <button
        onClick={handleStartOnboarding}
        disabled={isLoading}
        className="w-full py-4 bg-purple-600 text-white font-bold rounded-xl hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        {isLoading ? (
          <span className="flex items-center justify-center gap-2">
            <span className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" />
            処理中...
          </span>
        ) : existingAccountId ? (
          '本人確認を再開する'
        ) : (
          '報酬受取の設定を始める'
        )}
      </button>

      <p className="text-xs text-gray-400 text-center mt-4">
        本人確認には運転免許証またはマイナンバーカードが必要です
      </p>
    </div>
  );
}

/**
 * Stripeオンボーディング完了画面
 */
export function StripeOnboardingComplete() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="bg-white rounded-xl p-8 shadow-sm text-center max-w-md">
        <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
          <span className="text-4xl">✅</span>
        </div>
        <h1 className="text-2xl font-bold text-gray-800 mb-4">
          設定完了！
        </h1>
        <p className="text-gray-600 mb-6">
          報酬受取の設定が完了しました。
          これで清掃案件に応募できるようになりました。
        </p>
        <a
          href="/crew"
          className="block w-full py-3 bg-blue-500 text-white font-bold rounded-xl hover:bg-blue-600 transition-colors"
        >
          案件を探す
        </a>
      </div>
    </div>
  );
}

/**
 * Stripeオンボーディング中断/リフレッシュ画面
 */
export function StripeOnboardingRefresh() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="bg-white rounded-xl p-8 shadow-sm text-center max-w-md">
        <div className="w-20 h-20 bg-yellow-100 rounded-full flex items-center justify-center mx-auto mb-6">
          <span className="text-4xl">⏳</span>
        </div>
        <h1 className="text-2xl font-bold text-gray-800 mb-4">
          セッションが期限切れです
        </h1>
        <p className="text-gray-600 mb-6">
          本人確認の手続きを続けるには、もう一度始めてください。
        </p>
        <a
          href="/crew"
          className="block w-full py-3 bg-blue-500 text-white font-bold rounded-xl hover:bg-blue-600 transition-colors"
        >
          マイページに戻る
        </a>
      </div>
    </div>
  );
}
