import { useState } from 'react';
import { CleaningChecklist } from './CleaningChecklist';
import { PhotoUploader, type PhotoItem } from './PhotoUploader';
import type { TaskForMap } from '@/types';
import { SectionIcon } from '@/components/icons/SectionIcons';

interface CleaningReportFormProps {
  task: TaskForMap;
  userId: string;
  onSubmit: (report: CleaningReport) => void;
  onCancel: () => void;
  isSubmitting?: boolean;
}

export interface CleaningReport {
  taskId: string;
  checkedItems: string[];
  photos: PhotoItem[];
  notes: string;
  startTime: Date;
  endTime: Date;
}

type Step = 'checklist' | 'photos' | 'confirm';

export function CleaningReportForm({ task, userId, onSubmit, onCancel, isSubmitting = false }: CleaningReportFormProps) {
  const [step, setStep] = useState<Step>('checklist');
  const [checkedItems, setCheckedItems] = useState<string[]>([]);
  const [checklistNotes, setChecklistNotes] = useState('');
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [photoRequirementsMet, setPhotoRequirementsMet] = useState(false);
  const [startTime] = useState(new Date(Date.now() - 2 * 60 * 60 * 1000));
  const [endTime] = useState(new Date());

  const handleChecklistComplete = (items: string[], notes: string) => {
    setCheckedItems(items);
    setChecklistNotes(notes);
    setStep('photos');
  };

  const handlePhotosChange = (newPhotos: PhotoItem[]) => {
    setPhotos(newPhotos);
  };

  const handleRequirementsMet = (met: boolean) => {
    setPhotoRequirementsMet(met);
  };

  const handleSubmit = () => {
    if (!photoRequirementsMet) {
      alert('全ての必須写真を撮影してください');
      return;
    }

    onSubmit({
      taskId: task.id,
      checkedItems,
      photos,
      notes: checklistNotes,
      startTime,
      endTime,
    });
  };

  const formatTime = (date: Date) =>
    date.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });

  const formatDuration = (start: Date, end: Date) => {
    const diff = end.getTime() - start.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return hours > 0 ? `${hours}時間${minutes}分` : `${minutes}分`;
  };

  // カテゴリ別写真数を計算
  const getPhotoCounts = () => {
    const bathroom = photos.filter((p) => p.category === 'bathroom').length;
    const bed = photos.filter((p) => p.category === 'bed').length;
    const kitchen = photos.filter((p) => p.category === 'kitchen_living').length;
    const amenity = photos.filter((p) => p.category === 'amenity').length;
    const issue = photos.filter((p) => p.category === 'issue').length;
    return { bathroom, bed, kitchen, amenity, issue, total: photos.length };
  };

  const photoCounts = getPhotoCounts();

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 sticky top-0 z-10">
        <div className="flex items-center justify-between">
          <button onClick={onCancel} className="text-gray-500">
            ← 戻る
          </button>
          <h1 className="font-bold text-gray-800">清掃完了報告</h1>
          <div className="w-12" />
        </div>
        {/* Progress Indicator */}
        <div className="flex gap-2 mt-3">
          {(['checklist', 'photos', 'confirm'] as Step[]).map((s, i) => (
            <div
              key={s}
              className={`flex-1 h-1.5 rounded-full transition-colors ${
                (['checklist', 'photos', 'confirm'] as Step[]).indexOf(step) >= i
                  ? 'bg-emerald-500'
                  : 'bg-gray-200'
              }`}
            />
          ))}
        </div>
        <div className="flex justify-between mt-2 text-xs text-gray-500">
          <span className={step === 'checklist' ? 'text-emerald-600 font-bold' : ''}>チェックリスト</span>
          <span className={step === 'photos' ? 'text-emerald-600 font-bold' : ''}>写真撮影</span>
          <span className={step === 'confirm' ? 'text-emerald-600 font-bold' : ''}>確認・送信</span>
        </div>
      </header>

      {/* Task Info */}
      <div className="bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex justify-between items-center">
          <div>
            <p className="text-sm text-gray-500">作業時間</p>
            <p className="font-medium text-gray-800">
              {formatTime(startTime)} - {formatTime(endTime)}
              <span className="text-emerald-500 ml-2">
                ({formatDuration(startTime, endTime)})
              </span>
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm text-gray-500">報酬</p>
            <p className="font-bold text-emerald-600">
              ¥{task.pricing.amount.toLocaleString()}
            </p>
          </div>
        </div>
      </div>

      {/* Step Content */}
      <main className="p-4">
        {step === 'checklist' && (
          <div>
            <h2 className="text-lg font-bold text-gray-800 mb-4">
              1. チェックリスト
            </h2>
            <CleaningChecklist
              onComplete={handleChecklistComplete}
              requiredSupplies={[]}
            />
          </div>
        )}

        {step === 'photos' && (
          <div>
            <h2 className="text-lg font-bold text-gray-800 mb-2">
              2. 写真撮影
            </h2>
            <p className="text-sm text-gray-500 mb-4">
              各エリアの清掃完了写真を撮影してください
            </p>

            <PhotoUploader
              onPhotosChange={handlePhotosChange}
              onRequirementsMet={handleRequirementsMet}
              userId={userId}
              taskId={task.id}
            />

            <div className="mt-6 flex gap-3">
              <button
                onClick={() => setStep('checklist')}
                className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-xl font-medium"
              >
                ← 戻る
              </button>
              <button
                onClick={() => setStep('confirm')}
                disabled={!photoRequirementsMet}
                className={`flex-1 py-3 font-bold rounded-xl transition-all ${
                  photoRequirementsMet
                    ? 'bg-emerald-500 text-white'
                    : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                }`}
              >
                確認へ進む →
              </button>
            </div>
          </div>
        )}

        {step === 'confirm' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-gray-800 mb-4">
              3. 内容確認
            </h2>

            {/* AI判定の説明 */}
            <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-200">
              <div className="flex items-start gap-3">
                <span className="text-2xl">🤖</span>
                <div>
                  <p className="font-bold text-emerald-800">AI品質チェック</p>
                  <p className="text-sm text-emerald-600 mt-1">
                    送信後、AIが清掃品質を自動判定します。
                    問題がなければ自動承認され、報酬が確定します。
                  </p>
                </div>
              </div>
            </div>

            {/* Summary Card */}
            <div className="bg-white rounded-xl p-4 shadow-sm space-y-4">
              <div>
                <p className="text-sm text-gray-500">チェックリスト</p>
                <p className="font-medium text-gray-800">
                  {checkedItems.length}項目完了 ✓
                </p>
              </div>

              <div>
                <p className="text-sm text-gray-500 mb-2">撮影写真</p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-emerald-50 rounded-lg p-2 flex flex-col items-center">
                    <div className="text-emerald-600">
                      <SectionIcon section="bathroom" className="w-5 h-5" />
                    </div>
                    <p className="text-xs text-gray-600 mt-1">トイレ・水回り</p>
                    <p className="font-bold text-emerald-600">{photoCounts.bathroom}枚</p>
                  </div>
                  <div className="bg-emerald-50 rounded-lg p-2 flex flex-col items-center">
                    <div className="text-emerald-600">
                      <SectionIcon section="bedroom" className="w-5 h-5" />
                    </div>
                    <p className="text-xs text-gray-600 mt-1">ベッドメイキング</p>
                    <p className="font-bold text-emerald-600">{photoCounts.bed}枚</p>
                  </div>
                  <div className="bg-emerald-50 rounded-lg p-2 flex flex-col items-center">
                    <div className="text-emerald-600">
                      <SectionIcon section="kitchen" className="w-5 h-5" />
                    </div>
                    <p className="text-xs text-gray-600 mt-1">キッチン・リビング</p>
                    <p className="font-bold text-emerald-600">{photoCounts.kitchen}枚</p>
                  </div>
                  <div className="bg-emerald-50 rounded-lg p-2 flex flex-col items-center">
                    <div className="text-emerald-600">
                      <SectionIcon section="amenity" className="w-5 h-5" />
                    </div>
                    <p className="text-xs text-gray-600 mt-1">アメニティ</p>
                    <p className="font-bold text-emerald-600">{photoCounts.amenity}枚</p>
                  </div>
                  {photoCounts.issue > 0 && (
                    <div className="bg-yellow-50 rounded-lg p-2 flex flex-col items-center">
                      <div className="text-yellow-600">
                        <SectionIcon section="issue" className="w-5 h-5" />
                      </div>
                      <p className="text-xs text-gray-600 mt-1">問題・特記事項</p>
                      <p className="font-bold text-yellow-600">{photoCounts.issue}枚</p>
                    </div>
                  )}
                </div>
                <p className="text-center text-sm text-gray-500 mt-2">
                  合計 {photoCounts.total}枚
                </p>
              </div>

              <div>
                <p className="text-sm text-gray-500">作業時間</p>
                <p className="font-medium text-gray-800">
                  {formatDuration(startTime, endTime)}
                </p>
              </div>

              {checklistNotes && (
                <div>
                  <p className="text-sm text-gray-500">備考</p>
                  <p className="text-gray-700 text-sm">{checklistNotes}</p>
                </div>
              )}
            </div>

            {/* Photo Preview */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <p className="text-sm font-medium text-gray-700 mb-2">添付写真プレビュー</p>
              <div className="grid grid-cols-5 gap-1">
                {photos.slice(0, 10).map((photo) => (
                  <img
                    key={photo.id}
                    src={photo.preview}
                    alt=""
                    className="w-full h-14 object-cover rounded-lg"
                  />
                ))}
                {photos.length > 10 && (
                  <div className="w-full h-14 bg-gray-200 rounded-lg flex items-center justify-center text-sm text-gray-500">
                    +{photos.length - 10}
                  </div>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3 pt-4">
              <button
                onClick={() => setStep('photos')}
                disabled={isSubmitting}
                className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-xl font-medium disabled:opacity-50"
              >
                ← 戻る
              </button>
              <button
                onClick={handleSubmit}
                disabled={isSubmitting || !photoRequirementsMet}
                className={`flex-1 py-4 font-bold rounded-xl transition-all ${
                  isSubmitting
                    ? 'bg-gray-400 text-white'
                    : 'bg-emerald-500 text-white active:bg-emerald-600'
                }`}
              >
                {isSubmitting ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="animate-spin">⏳</span>
                    送信中...
                  </span>
                ) : (
                  '報告を送信 →'
                )}
              </button>
            </div>

            <p className="text-center text-xs text-gray-400">
              送信後、AIによる品質チェックが行われます
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
