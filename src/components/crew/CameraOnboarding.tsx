import { useState } from 'react';

interface CameraOnboardingProps {
  onComplete: (hasCamera: boolean) => void;
}

export function CameraOnboarding({ onComplete }: CameraOnboardingProps) {
  const [showBenefits, setShowBenefits] = useState(false);

  return (
    <div className="fixed inset-0 bg-black/90 z-[10000] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 max-w-md w-full">
        {!showBenefits ? (
          <>
            <div className="text-center mb-6">
              <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-10 h-10 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                  <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
                </svg>
              </div>
              <h2 className="text-xl font-bold text-gray-800 mb-2">
                スマホのカメラは使えますか？
              </h2>
              <p className="text-sm text-gray-600">
                清掃完了時の写真レポートに使用します
              </p>
            </div>

            <div className="space-y-3 mb-6">
              <button
                onClick={() => setShowBenefits(true)}
                className="w-full py-4 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-colors shadow-lg"
              >
                はい、使えます
              </button>
              <button
                onClick={() => onComplete(false)}
                className="w-full py-3 px-4 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-medium transition-colors"
              >
                いいえ、使えません
              </button>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <p className="text-xs text-blue-800 leading-relaxed">
                <span className="font-bold">💡 ヒント：</span>
                カメラ対応で案件獲得のチャンスが大幅に増えます！
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-8 h-8 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
                </svg>
              </div>
              <h2 className="text-xl font-bold text-gray-800 mb-2">
                カメラ対応のメリット
              </h2>
            </div>

            <div className="space-y-4 mb-6">
              <div className="flex gap-3">
                <div className="flex-shrink-0 w-8 h-8 bg-emerald-100 rounded-full flex items-center justify-center">
                  <span className="text-emerald-600 font-bold">1</span>
                </div>
                <div>
                  <h3 className="font-bold text-gray-800 mb-1">応募できる案件が増える</h3>
                  <p className="text-sm text-gray-600">
                    写真必須の案件にも応募可能になり、仕事のチャンスが大幅に広がります
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex-shrink-0 w-8 h-8 bg-emerald-100 rounded-full flex items-center justify-center">
                  <span className="text-emerald-600 font-bold">2</span>
                </div>
                <div>
                  <h3 className="font-bold text-gray-800 mb-1">トラブル時の証明に</h3>
                  <p className="text-sm text-gray-600">
                    清掃前の破損などを写真で報告でき、誤解を防げます
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex-shrink-0 w-8 h-8 bg-emerald-100 rounded-full flex items-center justify-center">
                  <span className="text-emerald-600 font-bold">3</span>
                </div>
                <div>
                  <h3 className="font-bold text-gray-800 mb-1">品質の可視化</h3>
                  <p className="text-sm text-gray-600">
                    清掃の品質がAIで自動判定され、高評価につながります
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex-shrink-0 w-8 h-8 bg-emerald-100 rounded-full flex items-center justify-center">
                  <span className="text-emerald-600 font-bold">4</span>
                </div>
                <div>
                  <h3 className="font-bold text-gray-800 mb-1">報酬の即時確定</h3>
                  <p className="text-sm text-gray-600">
                    AIが品質を確認後、すぐに報酬が確定します
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 mb-6">
              <div className="flex items-start gap-2">
                <svg className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M13 10V3L4 14h7v7l9-11h-7z"/>
                </svg>
                <p className="text-sm text-emerald-800">
                  <span className="font-bold">カメラ対応のクルーは、平均で2倍以上の案件にアクセスできます！</span>
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <button
                onClick={() => onComplete(true)}
                className="w-full py-4 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg transition-colors shadow-lg"
              >
                カメラ対応で登録する
              </button>
              <button
                onClick={() => setShowBenefits(false)}
                className="w-full py-2 px-4 text-gray-600 text-sm"
              >
                ← 戻る
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
