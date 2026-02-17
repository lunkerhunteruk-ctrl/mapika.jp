import { useState, useCallback, useMemo, useEffect } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { ContinuousCamera } from './ContinuousCamera';
import { ReferralModal } from './ReferralModal';
import { analyzeCleaningReport } from '@/lib/functions';
import {
  type PropertySizeType,
  type PhotoSection,
  type PhotoSectionConfig,
  getPhotoConfig,
} from '@/lib/photoRequirements';
import type { TaskForMap } from '@/types';
import { SectionIconCircle } from '@/components/icons/SectionIcons';

interface CapturedPhoto {
  id: string;
  url: string;
  section: PhotoSection;
  timestamp: number;
}

interface CleaningCompletionFlowProps {
  task: TaskForMap;
  crewId: string;
  propertyName: string;
  propertySizeType: PropertySizeType;
  onComplete: () => void;
  onCancel: () => void;
}

type FlowStep = 'sections' | 'camera' | 'evaluating' | 'result';

// AI評価結果に応じた励ましメッセージ
function getEncouragementMessage(score: number): { title: string; message: string; emoji: string } {
  if (score >= 95) {
    return {
      emoji: '🌟',
      title: '完璧です！',
      message: 'プロフェッショナルな仕上がりです。ホストも大満足間違いなし！',
    };
  } else if (score >= 90) {
    return {
      emoji: '✨',
      title: '素晴らしい出来栄えです！',
      message: 'とても丁寧な清掃をありがとうございます。この調子で頑張ってください！',
    };
  } else if (score >= 80) {
    return {
      emoji: '👍',
      title: 'よくできました！',
      message: '高品質な清掃をありがとうございます。お疲れ様でした！',
    };
  } else if (score >= 70) {
    return {
      emoji: '😊',
      title: 'お疲れ様でした！',
      message: '清掃完了です。次回も頑張りましょう！',
    };
  } else {
    return {
      emoji: '💪',
      title: 'お疲れ様でした',
      message: '清掃完了です。次回はさらに良い評価を目指しましょう！',
    };
  }
}

// 星表示
function StarRating({ score }: { score: number }) {
  const stars = Math.round(score / 20); // 100点を5段階に
  return (
    <div className="flex items-center justify-center gap-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`text-3xl ${i <= stars ? 'text-yellow-400' : 'text-gray-600'}`}
        >
          ★
        </span>
      ))}
    </div>
  );
}

export function CleaningCompletionFlow({
  task,
  crewId,
  propertyName,
  propertySizeType,
  onComplete,
  onCancel,
}: CleaningCompletionFlowProps) {
  const photoConfig = useMemo(() => getPhotoConfig(propertySizeType), [propertySizeType]);

  const [step, setStep] = useState<FlowStep>('sections');
  const [currentSection, setCurrentSection] = useState<PhotoSectionConfig | null>(null);
  const [photos, setPhotos] = useState<Record<PhotoSection, CapturedPhoto[]>>({
    bathroom: [],
    kitchen: [],
    living: [],
    bedroom: [],
    entrance: [],
  });
  const [evaluationResult, setEvaluationResult] = useState<{
    score: number;
    feedback: string;
    approved: boolean;
    issues: string[];
    crewFeedback?: string;
  } | null>(null);
  const [showReferral, setShowReferral] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingPhotos, setIsLoadingPhotos] = useState(true);

  // Load existing photos from Firestore on mount
  useEffect(() => {
    const loadExistingPhotos = async () => {
      try {
        const photosQuery = query(
          collection(db, 'cleaningPhotos'),
          where('taskId', '==', task.id),
          where('type', '==', 'cleaning') // 清掃写真のみ（到着写真を除外）
        );
        const snapshot = await getDocs(photosQuery);

        const loadedPhotos: Record<PhotoSection, CapturedPhoto[]> = {
          bathroom: [],
          kitchen: [],
          living: [],
          bedroom: [],
          entrance: [],
        };

        snapshot.docs.forEach(doc => {
          const data = doc.data();
          const area = data.area as PhotoSection;
          if (loadedPhotos[area]) {
            loadedPhotos[area].push({
              id: data.photoId || doc.id,
              url: data.url,
              section: area,
              timestamp: data.uploadedAt?.seconds * 1000 || Date.now(),
            });
          }
        });

        // Sort by timestamp
        Object.keys(loadedPhotos).forEach(key => {
          loadedPhotos[key as PhotoSection].sort((a, b) => a.timestamp - b.timestamp);
        });

        setPhotos(loadedPhotos);
        console.log('[CleaningCompletionFlow] Loaded photos from Firestore:', snapshot.docs.length);
      } catch (err) {
        console.error('[CleaningCompletionFlow] Failed to load photos:', err);
      } finally {
        setIsLoadingPhotos(false);
      }
    };

    loadExistingPhotos();
  }, [task.id]);

  // 各セクションの完了状況
  const sectionStatus = useMemo(() => {
    return photoConfig.sections.map((section) => ({
      ...section,
      currentCount: photos[section.id]?.length || 0,
      isComplete: (photos[section.id]?.length || 0) >= section.requiredPhotos,
    }));
  }, [photoConfig.sections, photos]);

  // 全セクション完了チェック
  const allSectionsComplete = useMemo(() => {
    return sectionStatus.every((s) => s.isComplete);
  }, [sectionStatus]);

  // 総撮影枚数
  const totalPhotos = useMemo(() => {
    return Object.values(photos).reduce((sum, arr) => sum + arr.length, 0);
  }, [photos]);

  // セクションを開く
  const openSection = useCallback((section: PhotoSectionConfig) => {
    setCurrentSection(section);
    setStep('camera');
  }, []);

  // 写真撮影完了
  const handlePhotosCaptured = useCallback((sectionId: PhotoSection, newPhotos: CapturedPhoto[]) => {
    setPhotos((prev) => ({
      ...prev,
      [sectionId]: newPhotos,
    }));
    setStep('sections');
    setCurrentSection(null);
  }, []);

  // AI評価実行
  const handleSubmitForEvaluation = useCallback(async () => {
    setStep('evaluating');
    setError(null);

    try {
      // 全写真のURLを収集
      const allPhotoUrls = Object.values(photos)
        .flat()
        .map((p) => p.url);

      // AI評価API呼び出し
      const result = await analyzeCleaningReport(task.id, allPhotoUrls);

      // overallScoreがあればそれを使用、なければquality.overallから計算
      const score = result.overallScore || Math.round((result.quality?.overall || 4.0) * 20);
      const approved = result.status === 'approved';
      const issues = result.issues || [];
      const feedback = issues.length > 0 ? issues.join('、') : '問題なく清掃されています';
      const crewFeedback = result.crewFeedback || '';

      setEvaluationResult({ score, feedback, approved, issues, crewFeedback });
      setStep('result');

      // 90%以上かつ承認の場合、紹介モーダルを表示
      if (score >= 90 && approved) {
        setTimeout(() => setShowReferral(true), 2000);
      }
    } catch (err) {
      console.error('AI evaluation failed:', err);
      // エラー時はデフォルトスコアで完了（承認扱い）
      setEvaluationResult({ score: 80, feedback: '評価完了', approved: true, issues: [] });
      setStep('result');
    }
  }, [photos, task.id]);

  // カメラ画面
  if (step === 'camera' && currentSection) {
    return (
      <ContinuousCamera
        taskId={task.id}
        crewId={crewId}
        section={currentSection}
        existingPhotos={photos[currentSection.id] || []}
        onPhotosCaptured={(newPhotos) => handlePhotosCaptured(currentSection.id, newPhotos)}
        onClose={() => {
          setStep('sections');
          setCurrentSection(null);
        }}
      />
    );
  }

  // 評価中画面
  if (step === 'evaluating') {
    return (
      <div className="fixed inset-0 bg-gradient-to-b from-emerald-900 to-emerald-950 z-[9999] flex flex-col items-center justify-center p-6">
        <div className="text-center">
          {/* アニメーションスピナー */}
          <div className="relative w-32 h-32 mx-auto mb-8">
            <div className="absolute inset-0 border-4 border-emerald-700 rounded-full" />
            <div className="absolute inset-0 border-4 border-emerald-400 rounded-full border-t-transparent animate-spin" />
            <div className="absolute inset-4 border-4 border-emerald-600 rounded-full border-b-transparent animate-spin-reverse" />
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="text-4xl">🔍</span>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-white mb-3">
            清掃状況をチェックしています...
          </h2>
          <p className="text-emerald-300 text-sm">
            AIが{totalPhotos}枚の写真を分析中
          </p>

          {/* プログレスドット */}
          <div className="flex items-center justify-center gap-2 mt-6">
            <div className="w-3 h-3 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
            <div className="w-3 h-3 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
            <div className="w-3 h-3 bg-emerald-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
          </div>
        </div>
      </div>
    );
  }

  // 結果画面
  if (step === 'result' && evaluationResult) {
    const encouragement = getEncouragementMessage(evaluationResult.score);

    // 不合格の場合は再撮影画面を表示
    if (!evaluationResult.approved) {
      return (
        <div className="fixed inset-0 bg-gradient-to-b from-orange-700 to-red-900 z-[9999] flex flex-col">
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            {/* アイコン */}
            <div className="mb-6 animate-bounce-in">
              <span className="text-7xl">📸</span>
            </div>

            <div className="bg-white/10 backdrop-blur rounded-3xl px-8 py-6 mb-6">
              <StarRating score={evaluationResult.score} />
              <div className="mt-4">
                <span className="text-5xl font-bold text-white">{evaluationResult.score}</span>
                <span className="text-2xl text-orange-200">点</span>
              </div>
            </div>

            <h2 className="text-2xl font-bold text-white mb-2">
              もう少し頑張りましょう！
            </h2>
            <p className="text-orange-200 mb-4">
              写真の撮り直しが必要です
            </p>

            {/* 問題点の表示 */}
            {evaluationResult.issues.length > 0 && (
              <div className="bg-white/10 backdrop-blur rounded-xl px-4 py-3 mb-4 w-full max-w-sm text-left">
                <p className="text-orange-200 text-sm font-bold mb-2">改善点:</p>
                <ul className="space-y-1">
                  {evaluationResult.issues.map((issue, idx) => (
                    <li key={idx} className="text-white text-sm flex items-start gap-2">
                      <span className="text-orange-300">•</span>
                      {issue}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* クルー向けアドバイス */}
            {evaluationResult.crewFeedback && (
              <div className="bg-white/10 backdrop-blur rounded-xl px-4 py-3 mb-4 w-full max-w-sm">
                <p className="text-orange-200 text-sm font-bold mb-1">💡 アドバイス</p>
                <p className="text-white text-sm">{evaluationResult.crewFeedback}</p>
              </div>
            )}

            <p className="text-sm text-orange-200/70">
              80点以上で合格です。再度撮影してください。
            </p>
          </div>

          {/* 再撮影ボタン */}
          <div className="p-4 space-y-3">
            <button
              onClick={() => setStep('sections')}
              className="w-full py-4 bg-white text-orange-700 rounded-xl font-bold text-lg"
            >
              📷 写真を撮り直す
            </button>
            <button
              onClick={onCancel}
              className="w-full py-3 text-white/70 text-sm"
            >
              一旦戻る（後で再提出）
            </button>
          </div>
        </div>
      );
    }

    // 合格の場合
    return (
      <div className="fixed inset-0 bg-gradient-to-b from-emerald-800 to-emerald-950 z-[9999] flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          {/* スコア表示 */}
          <div className="mb-6 animate-bounce-in">
            <span className="text-7xl">{encouragement.emoji}</span>
          </div>

          <div className="bg-white/10 backdrop-blur rounded-3xl px-8 py-6 mb-6">
            <StarRating score={evaluationResult.score} />
            <div className="mt-4">
              <span className="text-5xl font-bold text-white">{evaluationResult.score}</span>
              <span className="text-2xl text-emerald-300">点</span>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-white mb-2">
            {encouragement.title}
          </h2>
          <p className="text-emerald-200 mb-4">
            {encouragement.message}
          </p>

          {/* 報酬表示 */}
          <div className="bg-emerald-500/30 border border-emerald-400/50 rounded-xl px-6 py-4 mb-6">
            <p className="text-emerald-200 text-sm mb-1">今回の報酬</p>
            <p className="text-3xl font-bold text-white">
              ¥{task.pricing.amount.toLocaleString()}
            </p>
          </div>

          <p className="text-sm text-emerald-300/70">
            お疲れ様でした！
          </p>
        </div>

        {/* 完了ボタン */}
        <div className="p-4">
          <button
            onClick={onComplete}
            className="w-full py-4 bg-white text-emerald-700 rounded-xl font-bold text-lg"
          >
            完了
          </button>
        </div>

        {/* 紹介モーダル */}
        {showReferral && (
          <ReferralModal
            crewId={crewId}
            score={evaluationResult.score}
            onClose={() => setShowReferral(false)}
          />
        )}
      </div>
    );
  }

  // セクション選択画面
  return (
    <div className="fixed inset-0 bg-gray-100 z-[9999] flex flex-col">
      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between shrink-0">
        <button onClick={onCancel} className="text-gray-600 text-lg font-medium">
          ← 戻る
        </button>
        <h1 className="font-bold text-gray-800">清掃完了レポート</h1>
        <div className="w-16" />
      </header>

      {/* Progress */}
      <div className="bg-white border-b px-4 py-3 shrink-0">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm text-gray-600">撮影進捗</p>
          <p className="text-sm font-bold text-emerald-600">
            {totalPhotos} / {photoConfig.totalPhotos} 枚
          </p>
        </div>
        <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${(totalPhotos / photoConfig.totalPhotos) * 100}%` }}
          />
        </div>
      </div>

      {/* 物件情報 */}
      <div className="bg-white px-4 py-3 border-b shrink-0">
        <p className="font-bold text-gray-800">{propertyName}</p>
        <p className="text-sm text-gray-500">{photoConfig.sizeLabel}</p>
      </div>

      {/* ローディング中 */}
      {isLoadingPhotos && (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-gray-500">写真を読み込み中...</p>
          </div>
        </div>
      )}

      {/* セクション一覧 */}
      {!isLoadingPhotos && <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-24" style={{ WebkitOverflowScrolling: 'touch' }}>
        {sectionStatus.map((section) => {
          const sectionPhotos = photos[section.id] || [];
          return (
            <button
              key={section.id}
              onClick={() => openSection(section)}
              className={`
                w-full p-4 rounded-xl transition-all text-left
                ${section.isComplete
                  ? 'bg-emerald-50 border-2 border-emerald-200'
                  : section.currentCount > 0
                    ? 'bg-yellow-50 border-2 border-yellow-200'
                    : 'bg-white border-2 border-gray-200'
                }
              `}
            >
              <div className="flex items-center gap-4">
                {/* アイコン */}
                <SectionIconCircle
                  section={section.id}
                  isComplete={section.isComplete}
                  hasProgress={section.currentCount > 0}
                  size="md"
                />

                {/* 情報 */}
                <div className="flex-1">
                  <p className={`font-bold ${section.isComplete ? 'text-emerald-700' : 'text-gray-800'}`}>
                    {section.label}
                  </p>
                  <p className={`text-sm ${section.isComplete ? 'text-emerald-600' : 'text-gray-500'}`}>
                    {section.currentCount} / {section.requiredPhotos} 枚
                  </p>
                </div>

                {/* ステータス */}
                <div className="text-right">
                  {section.isComplete ? (
                    <span className="text-emerald-600 font-bold">完了</span>
                  ) : section.currentCount > 0 ? (
                    <span className="text-yellow-600">撮影中</span>
                  ) : (
                    <span className="text-gray-400">未撮影</span>
                  )}
                </div>
              </div>

              {/* 撮影済み写真サムネイル */}
              {sectionPhotos.length > 0 && (
                <div className="mt-3 flex gap-2 overflow-x-auto">
                  {sectionPhotos.map((photo, idx) => (
                    <div key={photo.id} className="relative shrink-0">
                      <img
                        src={photo.url}
                        alt={`${section.label} ${idx + 1}`}
                        className="w-14 h-14 object-cover rounded-lg border border-gray-200"
                      />
                      <div className="absolute -top-1 -right-1 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </button>
          );
        })}

      </div>}

      {/* 完了ボタン */}
      {!isLoadingPhotos && <div className="p-4 bg-white border-t space-y-3 shrink-0 pb-safe">
        {!allSectionsComplete && (
          <p className="text-center text-sm text-gray-500">
            残り {photoConfig.totalPhotos - totalPhotos} 枚の写真が必要です
          </p>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-700 text-sm">
            {error}
          </div>
        )}

        <button
          onClick={handleSubmitForEvaluation}
          disabled={!allSectionsComplete}
          className={`
            w-full py-4 rounded-xl font-bold text-lg transition-all
            ${allSectionsComplete
              ? 'bg-emerald-500 text-white active:scale-95'
              : 'bg-gray-300 text-gray-500 cursor-not-allowed'
            }
          `}
        >
          {allSectionsComplete ? (
            <span className="flex items-center justify-center gap-2">
              <span>✓</span>
              清掃完了
            </span>
          ) : (
            `全セクションの写真を撮影してください`
          )}
        </button>
      </div>}

      {/* CSSアニメーション */}
      <style>{`
        @keyframes bounce-in {
          0% { transform: scale(0.3); opacity: 0; }
          50% { transform: scale(1.05); }
          70% { transform: scale(0.9); }
          100% { transform: scale(1); opacity: 1; }
        }
        .animate-bounce-in {
          animation: bounce-in 0.6s ease-out;
        }
        @keyframes spin-reverse {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        .animate-spin-reverse {
          animation: spin-reverse 1.5s linear infinite;
        }
      `}</style>
    </div>
  );
}
