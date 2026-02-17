import { useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface ReferralModalProps {
  crewId: string;
  score: number;
  onClose: () => void;
}

export function ReferralModal({ crewId, score, onClose }: ReferralModalProps) {
  const [copied, setCopied] = useState(false);

  // 紹介リンク生成
  const referralCode = crewId.slice(0, 8).toUpperCase();
  const referralUrl = `https://mapika.jp/join?ref=${referralCode}`;
  const referralMessage = `マピカで清掃のお仕事始めてみない？\n登録するだけで2000円分のクレジットがもらえるよ！\n\n${referralUrl}`;

  // LINEでシェア
  const shareToLine = useCallback(() => {
    const lineUrl = `https://line.me/R/msg/text/?${encodeURIComponent(referralMessage)}`;
    window.open(lineUrl, '_blank');
  }, [referralMessage]);

  // リンクをコピー
  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // フォールバック
      const textarea = document.createElement('textarea');
      textarea.value = referralUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [referralUrl]);

  return (
    <div className="fixed inset-0 bg-black/80 z-[10000] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-sm overflow-hidden animate-slide-up">
        {/* ヘッダー */}
        <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 px-6 py-4 text-white relative">
          <button
            onClick={onClose}
            className="absolute top-3 right-3 text-white/80 hover:text-white text-2xl"
          >
            ✕
          </button>
          <div className="text-center">
            <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M5 3l14 9-14 9V3z" />
            </svg>
            <h2 className="text-xl font-bold mt-2">{score}%達成おめでとう！</h2>
          </div>
        </div>

        {/* コンテンツ */}
        <div className="p-6 space-y-4">
          {/* 紹介特典 */}
          <div className="bg-gradient-to-r from-yellow-50 to-orange-50 border-2 border-yellow-300 rounded-xl p-4 text-center">
            <p className="text-sm text-yellow-700 mb-1">友達紹介キャンペーン</p>
            <p className="text-2xl font-bold text-yellow-600">
              <span className="text-3xl">¥2,000</span>
              <span className="text-base ml-1">クレジット</span>
            </p>
            <p className="text-xs text-yellow-700 mt-1">
              紹介した友達が初仕事を完了したらもらえる！
            </p>
          </div>

          {/* 説明 */}
          <p className="text-center text-gray-600 text-sm">
            この素晴らしい体験を友達にもシェアしよう！
          </p>

          {/* LINEシェアボタン */}
          <button
            onClick={shareToLine}
            className="w-full py-4 bg-[#06C755] text-white rounded-xl font-bold text-lg flex items-center justify-center gap-2 active:scale-95 transition-transform"
          >
            <svg className="w-6 h-6" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63h2.386c.349 0 .63.285.63.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63.349 0 .631.285.631.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.349 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.281.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
            </svg>
            LINEで友達に紹介する
          </button>

          {/* リンクコピー */}
          <div className="flex gap-2">
            <div className="flex-1 bg-gray-100 rounded-lg px-3 py-2 text-sm text-gray-600 truncate">
              {referralUrl}
            </div>
            <button
              onClick={copyLink}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                copied
                  ? 'bg-emerald-500 text-white'
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              {copied ? '✓' : 'コピー'}
            </button>
          </div>

          {/* QRコード */}
          <div className="text-center">
            <p className="text-xs text-gray-500 mb-2">または QRコードを見せる</p>
            <div className="inline-block bg-white p-3 rounded-xl shadow-md">
              <QRCodeSVG
                value={referralUrl}
                size={120}
                level="M"
                includeMargin={false}
              />
            </div>
          </div>

          {/* あとで見る */}
          <button
            onClick={onClose}
            className="w-full py-2 text-gray-500 text-sm"
          >
            あとで紹介する
          </button>
        </div>
      </div>

      <style>{`
        @keyframes slide-up {
          from {
            transform: translateY(100%);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }
        .animate-slide-up {
          animation: slide-up 0.3s ease-out;
        }
      `}</style>
    </div>
  );
}
