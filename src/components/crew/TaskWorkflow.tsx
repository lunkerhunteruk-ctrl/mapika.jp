import { useState, useCallback } from 'react';
import { startCleaning, type IssueAnalysis } from '@/lib/functions';
import { IssueReporter } from './IssueReporter';
import { CleaningCompletionFlow } from './CleaningCompletionFlow';
import { EntrancePhotoCapture } from './EntrancePhotoCapture';
import type { TaskForMap, CleaningChecklist, ChecklistCategory } from '@/types';
import type { PropertySizeType } from '@/lib/photoRequirements';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface TaskWorkflowProps {
  task: TaskForMap;
  crewId: string;
  propertyName: string;
  propertyPhotoUrl?: string;
  propertySizeType?: PropertySizeType;
  existingIssueCount?: number; // 既に報告済みの件数
  onClose: () => void;
  onComplete: () => void;
}

type WorkflowStep = 'not_started' | 'photo_required' | 'starting' | 'in_progress' | 'reporting_issue' | 'completing';

export function TaskWorkflow({
  task,
  crewId,
  propertyName,
  propertyPhotoUrl,
  propertySizeType = '2LDK', // デフォルト
  existingIssueCount = 0,
  onClose,
  onComplete,
}: TaskWorkflowProps) {
  const [step, setStep] = useState<WorkflowStep>(
    task.status === 'in_progress' ? 'in_progress' : 'not_started'
  );
  const [isStarting, setIsStarting] = useState(false);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [reportedIssues, setReportedIssues] = useState<IssueAnalysis[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [entrancePhotoUrl, setEntrancePhotoUrl] = useState<string | null>(null);

  // チェックリスト関連
  const cleaningChecklist: CleaningChecklist | null = task.cleaningChecklist || null;
  const [completedChecklistItems, setCompletedChecklistItems] = useState<string[]>(
    task.completedChecklistItems || []
  );
  const [showChecklist, setShowChecklist] = useState(false);

  // チェックリスト項目のトグル
  const handleChecklistItemToggle = useCallback(async (itemId: string, completed: boolean) => {
    const newCompletedItems = completed
      ? [...completedChecklistItems, itemId]
      : completedChecklistItems.filter(id => id !== itemId);

    setCompletedChecklistItems(newCompletedItems);

    // Firestoreに保存
    try {
      await updateDoc(doc(db, 'tasks', task.id), {
        completedChecklistItems: newCompletedItems,
        updatedAt: new Date(),
      });
    } catch (error) {
      console.error('Failed to save checklist progress:', error);
    }
  }, [completedChecklistItems, task.id]);

  // チェックリスト進捗の計算
  const getChecklistProgress = useCallback(() => {
    if (!cleaningChecklist) return { completed: 0, total: 0, percentage: 0 };

    let total = 0;
    let completed = 0;

    (Object.keys(cleaningChecklist) as ChecklistCategory[]).forEach((category) => {
      const items = cleaningChecklist[category]?.filter((item) => item.enabled) || [];
      total += items.length;
      completed += items.filter((item) => completedChecklistItems.includes(item.id)).length;
    });

    return {
      completed,
      total,
      percentage: total > 0 ? Math.round((completed / total) * 100) : 0,
    };
  }, [cleaningChecklist, completedChecklistItems]);

  // 玄関写真アップロード画面へ遷移
  const handleProceedToPhoto = () => {
    setStep('photo_required');
  };

  // 玄関写真アップロード完了（自動で次に進まない）
  const handleEntrancePhotoUploaded = (photoUrl: string) => {
    setEntrancePhotoUrl(photoUrl);
    // 次に進まず、ユーザーが「清掃を開始する」ボタンをタップするまで待機
  };

  // 清掃を開始するボタンがタップされた時（クレジット選択をスキップして直接開始）
  const handleProceedToStart = async () => {
    if (!entrancePhotoUrl) {
      setError('玄関の写真を撮影してください');
      return;
    }
    // クレジット選択をスキップして直接清掃開始
    await handleStartCleaningInternal();
  };

  // 清掃開始（内部処理）
  const handleStartCleaningInternal = async () => {
    if (!entrancePhotoUrl) {
      setError('玄関の写真を撮影してください');
      return;
    }

    setIsStarting(true);
    setError(null);

    try {
      // 現在地を取得
      let location: { lat: number; lng: number } | undefined;
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 5000,
          });
        });
        location = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      } catch {
        // 位置情報取得失敗は無視
      }

      // 清掃開始APIを呼び出し
      const result = await startCleaning(task.id, crewId, location, entrancePhotoUrl);
      setStartedAt(result.startedAt);
      setStep('in_progress');
    } catch (err) {
      console.error('Failed to start cleaning:', err);
      setError('開始に失敗しました。もう一度お試しください。');
    } finally {
      setIsStarting(false);
    }
  };

  // 問題報告完了
  const handleIssueReported = (issues: IssueAnalysis[]) => {
    setReportedIssues((prev) => [...prev, ...issues]);
    setStep('in_progress');
  };

  // 清掃完了レポート送信
  const handleCleaningComplete = () => {
    onComplete();
  };

  // 開始前画面（写真撮影への誘導）
  if (step === 'not_started') {
    return (
      <div className="fixed inset-0 z-[9999] flex flex-col bg-gray-50">
        {/* ヘッダー */}
        <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between shrink-0">
          <button onClick={onClose} className="text-gray-600 text-lg font-medium">
            ← 戻る
          </button>
          <h1 className="font-bold text-gray-800">清掃開始</h1>
          <div className="w-16" />
        </header>

        {/* スクロール可能なコンテンツエリア */}
        <div
          className="flex-1 overflow-y-scroll p-6 pb-12"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="flex flex-col items-center max-w-sm mx-auto">
          {/* 物件情報カード */}
          <div className="bg-white rounded-2xl p-6 w-full text-center mb-6">
            {propertyPhotoUrl ? (
              <img
                src={propertyPhotoUrl}
                alt={propertyName}
                className="w-20 h-20 mx-auto mb-4 rounded-xl object-cover"
              />
            ) : (
              <div className="w-20 h-20 mx-auto mb-4 rounded-xl bg-gray-100 flex items-center justify-center">
                <svg className="w-10 h-10 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
                </svg>
              </div>
            )}
            <h2 className="text-xl font-bold text-gray-800">{propertyName}</h2>
            <p className="text-gray-500 mt-2">
              清掃開始: {task.cleaningStartTime || task.checkoutTime}
            </p>
            <p className="text-2xl font-bold text-emerald-600 mt-4">
              ¥{task.pricing.amount.toLocaleString()}
            </p>
          </div>

          {/* 写真撮影への誘導 */}
          <div className="w-full bg-blue-50 border-2 border-blue-200 rounded-2xl p-4 mb-6">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                  <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
                </svg>
              </div>
              <div>
                <p className="font-bold text-blue-800">到着したら写真を撮影</p>
                <p className="text-sm text-blue-600">清掃開始前に玄関の写真が必要です</p>
              </div>
            </div>
            <div className="text-sm text-blue-700 space-y-1">
              <p>・到着時刻の証明になります</p>
              <p>・トラブル防止に役立ちます</p>
              <p>・ホストに自動共有されます</p>
            </div>
          </div>

          {/* 写真撮影へ進むボタン */}
          <button
            onClick={handleProceedToPhoto}
            className="w-full py-6 rounded-2xl font-bold text-xl text-white transition-all active:scale-95 shadow-xl bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700"
          >
            <span className="flex items-center justify-center gap-2">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
              </svg>
              玄関の写真を撮影する
            </span>
          </button>

          <p className="text-gray-500 text-sm mt-4 text-center">
            写真撮影後に清掃を開始できます
          </p>
          </div>
        </div>
      </div>
    );
  }

  // 写真撮影画面
  if (step === 'photo_required' || step === 'starting') {
    return (
      <div className="fixed inset-0 bg-gray-50 z-[9999] flex flex-col">
        <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between shrink-0">
          <button onClick={() => setStep('not_started')} className="text-gray-600 text-lg font-medium">
            ← 戻る
          </button>
          <h1 className="font-bold text-gray-800">玄関写真の撮影</h1>
          <div className="w-16" />
        </header>

        <div
          className="flex-1 overflow-y-scroll p-6 pb-32"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="max-w-sm mx-auto">
            {/* 物件情報（コンパクト） */}
            <div className="bg-white rounded-xl p-3 mb-6 flex items-center gap-3">
              {propertyPhotoUrl ? (
                <img
                  src={propertyPhotoUrl}
                  alt={propertyName}
                  className="w-12 h-12 rounded-lg object-cover flex-shrink-0"
                />
              ) : (
                <div className="w-12 h-12 bg-emerald-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
                  </svg>
                </div>
              )}
              <div className="flex-1">
                <p className="font-bold text-gray-800">{propertyName}</p>
                <p className="text-sm text-gray-500">清掃開始 {task.cleaningStartTime || task.checkoutTime}</p>
              </div>
              <p className="font-bold text-emerald-600">¥{task.pricing.amount.toLocaleString()}</p>
            </div>

            {/* 写真撮影コンポーネント */}
            <EntrancePhotoCapture
              taskId={task.id}
              crewId={crewId}
              onPhotoUploaded={handleEntrancePhotoUploaded}
            />

            {/* 清掃開始ボタン（写真アップロード後に有効化） */}
            <div className="mt-6">
              <button
                onClick={handleProceedToStart}
                disabled={!entrancePhotoUrl || isStarting}
                className={`
                  w-full py-5 rounded-2xl font-bold text-xl text-white
                  transition-all active:scale-95 shadow-xl
                  ${!entrancePhotoUrl || isStarting
                    ? 'bg-gray-400'
                    : 'bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700'
                  }
                `}
              >
                {isStarting ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="animate-spin w-6 h-6" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    開始しています...
                  </span>
                ) : entrancePhotoUrl ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/>
                      <circle cx="12" cy="12" r="4"/>
                    </svg>
                    清掃を開始する
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                      <path d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
                    </svg>
                    先に玄関の写真を撮影してください
                  </span>
                )}
              </button>

              {!entrancePhotoUrl && (
                <p className="text-center text-gray-500 text-sm mt-3">
                  上のカメラボタンをタップして写真を撮影
                </p>
              )}
            </div>

            {error && (
              <div className="mt-4 bg-red-50 border border-red-200 rounded-lg p-3 text-red-700 text-sm">
                {error}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 問題報告画面
  if (step === 'reporting_issue') {
    // 既存の報告数 + このセッションで報告した数
    const totalReportedCount = existingIssueCount + reportedIssues.length;
    return (
      <IssueReporter
        taskId={task.id}
        crewId={crewId}
        onClose={() => setStep('in_progress')}
        onReported={handleIssueReported}
        existingIssueCount={totalReportedCount}
      />
    );
  }

  // 清掃完了レポート画面
  if (step === 'completing') {
    return (
      <CleaningCompletionFlow
        task={task}
        crewId={crewId}
        propertyName={propertyName}
        propertySizeType={propertySizeType}
        onComplete={handleCleaningComplete}
        onCancel={() => setStep('in_progress')}
      />
    );
  }

  // 作業中画面
  return (
    <div className="fixed inset-0 bg-gray-50 z-[9999] flex flex-col">
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between shrink-0">
        <button onClick={onClose} className="text-gray-600 text-lg font-medium">
          ← 戻る
        </button>
        <h1 className="font-bold text-gray-800">清掃作業</h1>
        <div className="w-16" />
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 物件情報 */}
        <div className="bg-white rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center">
              <svg className="w-6 h-6 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
              </svg>
            </div>
            <div className="flex-1">
              <h2 className="font-bold text-gray-800">{propertyName}</h2>
              <p className="text-sm text-emerald-600 flex items-center gap-1">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/>
                  <circle cx="12" cy="12" r="4"/>
                </svg>
                清掃中...
              </p>
            </div>
            <div className="text-right">
              <p className="font-bold text-emerald-600">
                ¥{task.pricing.amount.toLocaleString()}
              </p>
            </div>
          </div>
          {startedAt && (
            <p className="text-xs text-gray-400 mt-2">
              開始: {new Date(startedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </div>

        {/* チェックリスト */}
        {cleaningChecklist && (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden">
            <button
              onClick={() => setShowChecklist(!showChecklist)}
              className="w-full px-4 py-3 flex items-center justify-between bg-gray-50 hover:bg-gray-100 transition-colors"
            >
              <div className="flex items-center gap-2">
                <span className="text-lg">📋</span>
                <span className="font-medium text-gray-800">清掃チェックリスト</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-sm font-bold ${
                  getChecklistProgress().percentage === 100 ? 'text-emerald-600' : 'text-gray-600'
                }`}>
                  {getChecklistProgress().completed}/{getChecklistProgress().total}
                </span>
                <div className="w-16 bg-gray-200 rounded-full h-2">
                  <div
                    className={`h-2 rounded-full transition-all ${
                      getChecklistProgress().percentage === 100 ? 'bg-emerald-500' : 'bg-blue-500'
                    }`}
                    style={{ width: `${getChecklistProgress().percentage}%` }}
                  />
                </div>
                <svg
                  className={`w-5 h-5 text-gray-400 transition-transform ${showChecklist ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </button>

            {showChecklist && (
              <div className="p-4 space-y-3 max-h-96 overflow-y-auto">
                {(Object.keys(cleaningChecklist) as ChecklistCategory[]).map((category) => {
                  const items = cleaningChecklist[category]?.filter((item) => item.enabled) || [];
                  if (items.length === 0) return null;

                  const categoryLabels: Record<ChecklistCategory, { label: string; sectionId: 'garbage' | 'supplies' | 'appliances' | 'security' | 'linen' | 'other' }> = {
                    garbage: { label: 'ゴミ・廃棄物', sectionId: 'garbage' },
                    supplies: { label: '消耗品補充', sectionId: 'supplies' },
                    appliances: { label: '設備確認', sectionId: 'appliances' },
                    security: { label: '戸締り', sectionId: 'security' },
                    linen: { label: 'リネン', sectionId: 'linen' },
                    other: { label: 'その他', sectionId: 'other' },
                  };

                  const categoryCompleted = items.filter(item => completedChecklistItems.includes(item.id)).length;
                  const isAllComplete = categoryCompleted === items.length;

                  return (
                    <div key={category} className={`rounded-lg border ${isAllComplete ? 'border-emerald-200 bg-emerald-50' : 'border-gray-200'}`}>
                      <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                        <span className="font-medium text-sm text-gray-700 flex items-center gap-1.5">
                          <SectionIcon section={categoryLabels[category].sectionId} className="w-4 h-4" />
                          {categoryLabels[category].label}
                        </span>
                        <span className={`text-xs ${isAllComplete ? 'text-emerald-600' : 'text-gray-500'}`}>
                          {categoryCompleted}/{items.length}
                        </span>
                      </div>
                      <div className="divide-y divide-gray-100">
                        {items.map((item) => {
                          const isChecked = completedChecklistItems.includes(item.id);
                          return (
                            <label
                              key={item.id}
                              className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer active:bg-gray-50 ${
                                isChecked ? 'bg-emerald-50/50' : ''
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => handleChecklistItemToggle(item.id, e.target.checked)}
                                className="w-5 h-5 text-emerald-600 rounded border-2 border-gray-300 focus:ring-emerald-500"
                              />
                              <span className={`flex-1 text-sm ${isChecked ? 'text-gray-500 line-through' : 'text-gray-800'}`}>
                                {item.label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {getChecklistProgress().percentage === 100 && (
                  <div className="bg-emerald-100 rounded-lg p-3 text-center">
                    <p className="text-emerald-700 font-medium">✓ 全項目完了！</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 報告済み問題 */}
        {reportedIssues.length > 0 && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
            <p className="font-bold text-yellow-800 mb-2">
              📋 報告済みの問題 ({reportedIssues.length}件)
            </p>
            <div className="space-y-2">
              {reportedIssues.map((issue, index) => (
                <div key={index} className="bg-white rounded-lg p-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      issue.severity === 'critical' ? 'bg-red-100 text-red-700' :
                      issue.severity === 'high' ? 'bg-orange-100 text-orange-700' :
                      issue.severity === 'medium' ? 'bg-yellow-100 text-yellow-700' :
                      'bg-gray-100 text-gray-700'
                    }`}>
                      {issue.severity === 'critical' ? '緊急' :
                       issue.severity === 'high' ? '要対応' :
                       issue.severity === 'medium' ? '注意' : '軽微'}
                    </span>
                    <span className="font-medium text-gray-800">{issue.title}</span>
                  </div>
                  <p className="text-gray-600 mt-1">{issue.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* アクションボタン */}
        <div className="space-y-3">
          {/* 問題報告ボタン */}
          <button
            onClick={() => setStep('reporting_issue')}
            className="w-full py-4 bg-yellow-500 text-white font-bold rounded-xl flex items-center justify-center gap-3 hover:bg-yellow-600 transition-colors"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            問題箇所を報告する
          </button>

          {/* 清掃完了ボタン */}
          <button
            onClick={() => setStep('completing')}
            className="w-full py-4 bg-blue-500 text-white font-bold rounded-xl flex items-center justify-center gap-3 hover:bg-blue-600 transition-colors"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            清掃完了レポートを作成
          </button>
        </div>

        {/* ヒント */}
        <div className="bg-blue-50 rounded-xl p-4 text-sm text-blue-700">
          <p className="font-medium mb-2">💡 ヒント</p>
          <ul className="space-y-1 text-blue-600">
            <li>• 清掃前に問題を見つけたら必ず撮影・報告しましょう</li>
            <li>• 問題報告は後からのトラブル防止になります</li>
            <li>• 清掃完了時は必須写真を全て撮影してください</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
