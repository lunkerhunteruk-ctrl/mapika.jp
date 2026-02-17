import { useState, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface ReferralQRSectionProps {
  crewId: string;
  displayName?: string;
}

export function ReferralQRSection({ crewId, displayName }: ReferralQRSectionProps) {
  const [showQR, setShowQR] = useState(false);
  const [copied, setCopied] = useState(false);

  // 紹介コードとURL生成
  const referralCode = crewId.slice(0, 8).toUpperCase();
  const referralUrl = `https://mapika.jp/join?ref=${referralCode}`;
  const referralMessage = `${displayName || 'マピカクルー'}からの招待\n\nマピカで清掃のお仕事始めてみない？\n登録するだけで2000円分のクレジットがもらえるよ！\n\n${referralUrl}`;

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

  // QRコードを画像として保存
  const downloadQR = useCallback(() => {
    const svg = document.getElementById('referral-qr-svg');
    if (!svg) return;

    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const img = new Image();

    img.onload = () => {
      canvas.width = 400;
      canvas.height = 400;
      if (ctx) {
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 400, 400);
        ctx.drawImage(img, 50, 50, 300, 300);

        // テキスト追加
        ctx.fillStyle = '#333';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('マピカに登録しよう！', 200, 380);

        const link = document.createElement('a');
        link.download = `mapika-referral-${referralCode}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
      }
    };

    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  }, [referralCode]);

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      {/* ヘッダー */}
      <button
        onClick={() => setShowQR(!showQR)}
        className="w-full px-4 py-4 flex items-center gap-3 hover:bg-gray-50 transition-colors"
      >
        <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center">
          <svg className="w-5 h-5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
          </svg>
        </div>
        <div className="flex-1 text-left">
          <p className="font-bold text-gray-800">友達紹介プログラム</p>
          <p className="text-sm text-gray-500">
            紹介で2,000円クレジットをゲット
          </p>
        </div>
        <svg
          className={`w-5 h-5 text-gray-400 transition-transform ${showQR ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* 展開コンテンツ */}
      {showQR && (
        <div className="px-4 pb-4 space-y-4 border-t border-gray-100">
          {/* 特典説明 */}
          <div className="bg-gradient-to-r from-emerald-50 to-emerald-100 rounded-lg p-4 mt-4">
            <div className="flex items-start gap-3">
              <svg className="w-6 h-6 text-emerald-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M5 3l14 9-14 9V3z" />
              </svg>
              <div>
                <p className="font-bold text-emerald-800">紹介特典</p>
                <p className="text-sm text-emerald-700 mt-1">
                  あなたのリンクから登録した友達が初仕事を完了すると、
                  <span className="font-bold">あなたと友達の両方</span>に
                  2,000円分のクレジットがもらえます！
                </p>
              </div>
            </div>
          </div>

          {/* 紹介コード */}
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <p className="text-xs text-gray-500 mb-1">あなたの紹介コード</p>
            <p className="text-2xl font-mono font-bold text-gray-800 tracking-widest">
              {referralCode}
            </p>
          </div>

          {/* QRコード */}
          <div className="flex justify-center">
            <div className="bg-white p-4 rounded-xl shadow-md inline-block">
              <QRCodeSVG
                id="referral-qr-svg"
                value={referralUrl}
                size={180}
                level="M"
                includeMargin={false}
              />
            </div>
          </div>

          {/* アクションボタン */}
          <div className="space-y-2">
            {/* LINEシェア */}
            <button
              onClick={shareToLine}
              className="w-full py-3 bg-[#06C755] text-white rounded-xl font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63h2.386c.349 0 .63.285.63.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63.349 0 .631.285.631.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.349 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.281.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
              </svg>
              LINEで友達に送る
            </button>

            {/* リンクコピー */}
            <button
              onClick={copyLink}
              className={`w-full py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-colors ${
                copied
                  ? 'bg-emerald-500 text-white'
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              {copied ? (
                <>
                  <span>✓</span>
                  コピーしました
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  リンクをコピー
                </>
              )}
            </button>

            {/* QRダウンロード */}
            <button
              onClick={downloadQR}
              className="w-full py-3 border-2 border-gray-200 text-gray-700 rounded-xl font-medium flex items-center justify-center gap-2 hover:bg-gray-50"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              QRコードを保存
            </button>
          </div>

          {/* 紹介URL表示 */}
          <div className="bg-gray-100 rounded-lg p-3">
            <p className="text-xs text-gray-500 mb-1">紹介URL</p>
            <p className="text-sm text-gray-700 break-all font-mono">
              {referralUrl}
            </p>
          </div>

          {/* 紹介実績（将来実装用のプレースホルダー） */}
          <div className="border-t border-gray-100 pt-4">
            <p className="text-sm text-gray-500 text-center">
              紹介実績: <span className="font-bold text-gray-800">0人</span>
              {' / '}
              獲得クレジット: <span className="font-bold text-emerald-600">¥0</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
