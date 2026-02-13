import { useState } from 'react';
import { startCleaning, type IssueAnalysis } from '@/lib/functions';
import { IssueReporter } from './IssueReporter';
import { CleaningReportForm, type CleaningReport } from './CleaningReportForm';
import type { TaskForMap } from '@/types';

interface TaskWorkflowProps {
  task: TaskForMap;
  crewId: string;
  propertyName: string;
  onClose: () => void;
  onComplete: (report: CleaningReport) => void;
}

type WorkflowStep = 'not_started' | 'starting' | 'in_progress' | 'reporting_issue' | 'completing';

export function TaskWorkflow({
  task,
  crewId,
  propertyName,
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

  // 清掃開始
  const handleStartCleaning = async () => {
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

      const result = await startCleaning(task.id, crewId, location);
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
  const handleCleaningComplete = (report: CleaningReport) => {
    onComplete(report);
  };

  // 開始前画面
  if (step === 'not_started' || step === 'starting') {
    return (
      <div className="fixed inset-0 bg-black/90 z-50 flex flex-col">
        <header className="bg-white px-4 py-3 flex items-center justify-between">
          <button onClick={onClose} className="text-gray-500 text-lg">
            ← 戻る
          </button>
          <h1 className="font-bold text-gray-800">清掃を開始</h1>
          <div className="w-12" />
        </header>

        <div className="flex-1 flex flex-col items-center justify-center p-6">
          {/* 物件情報 */}
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm text-center mb-6">
            <span className="text-5xl mb-4 block">🏠</span>
            <h2 className="text-xl font-bold text-gray-800">{propertyName}</h2>
            <p className="text-gray-500 mt-2">
              チェックアウト: {task.checkoutTime}
            </p>
            <p className="text-2xl font-bold text-emerald-600 mt-4">
              ¥{task.pricing.amount.toLocaleString()}
            </p>
          </div>

          {/* 開始ボタン */}
          <button
            onClick={handleStartCleaning}
            disabled={isStarting}
            className={`
              w-full max-w-sm py-6 rounded-2xl font-bold text-xl text-white
              transition-all active:scale-95 shadow-xl
              ${isStarting
                ? 'bg-gray-400'
                : 'bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700'
              }
            `}
          >
            {isStarting ? (
              <span className="flex items-center justify-center gap-2">
                <span className="animate-spin">⏳</span>
                開始中...
              </span>
            ) : (
              <span className="flex items-center justify-center gap-2">
                <span className="text-2xl">🧹</span>
                清掃を開始する
              </span>
            )}
          </button>

          <p className="text-white/60 text-sm mt-4 text-center">
            開始するとホストに通知されます
          </p>

          {error && (
            <div className="mt-4 bg-red-500/20 border border-red-500/50 rounded-lg p-3 text-red-200 text-sm">
              {error}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 問題報告画面
  if (step === 'reporting_issue') {
    return (
      <IssueReporter
        taskId={task.id}
        crewId={crewId}
        onClose={() => setStep('in_progress')}
        onReported={handleIssueReported}
      />
    );
  }

  // 清掃完了レポート画面
  if (step === 'completing') {
    return (
      <CleaningReportForm
        task={task}
        userId={crewId}
        onSubmit={handleCleaningComplete}
        onCancel={() => setStep('in_progress')}
      />
    );
  }

  // 作業中画面
  return (
    <div className="fixed inset-0 bg-gray-50 z-50 flex flex-col">
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between">
        <button onClick={onClose} className="text-gray-500 text-lg">
          ← 一覧へ
        </button>
        <h1 className="font-bold text-gray-800">作業中</h1>
        <div className="w-12" />
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 物件情報 */}
        <div className="bg-white rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center text-2xl">
              🏠
            </div>
            <div className="flex-1">
              <h2 className="font-bold text-gray-800">{propertyName}</h2>
              <p className="text-sm text-emerald-600">
                🧹 清掃中...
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
            className="w-full py-4 bg-yellow-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 hover:bg-yellow-600 transition-colors"
          >
            <span className="text-xl">⚠️</span>
            問題箇所を報告する
          </button>

          {/* 清掃完了ボタン */}
          <button
            onClick={() => setStep('completing')}
            className="w-full py-4 bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 hover:bg-emerald-600 transition-colors"
          >
            <span className="text-xl">✅</span>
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
