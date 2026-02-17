import { useState } from 'react';
import type { CreateInput, Property, ICalSource, CleaningChecklist } from '@/types';
import { PropertyPhotoUploader, type PhotoItem } from './PropertyPhotoUploader';
import { CleaningChecklistEditor, initializeChecklist } from './CleaningChecklistEditor';

interface PropertyFormProps {
  onSubmit: (property: CreateInput<Property>) => void;
  onCancel: () => void;
  initialData?: Partial<Property>;
  userId: string;
}


// iCalソースの初期化ヘルパー
function initIcalSources(initialData?: Partial<Property>): Array<{ url: string; source: ICalSource['source']; label: string }> {
  if (initialData?.icalSources && initialData.icalSources.length > 0) {
    return initialData.icalSources.map(s => ({
      url: s.url,
      source: s.source,
      label: s.label || '',
    }));
  }
  // 後方互換性: icalUrlがある場合
  if (initialData?.icalUrl) {
    return [{ url: initialData.icalUrl, source: 'airbnb' as const, label: '' }];
  }
  return [];
}

export function PropertyForm({ onSubmit, onCancel, initialData, userId }: PropertyFormProps) {
  const [name, setName] = useState(initialData?.name || '');
  const [address, setAddress] = useState('');
  const [icalSources, setIcalSources] = useState(initIcalSources(initialData));
  const [checkoutTime, setCheckoutTime] = useState(
    initialData?.settings?.defaultCheckoutTime || '10:00'
  );
  const [cleaningStartTime, setCleaningStartTime] = useState(
    initialData?.settings?.cleaningStartTime || '11:00'
  );
  const [useOffsetForCleaningStart, setUseOffsetForCleaningStart] = useState(
    initialData?.settings?.useOffsetForCleaningStart ?? true
  );
  const [cleaningStartOffsetHours, setCleaningStartOffsetHours] = useState(
    initialData?.settings?.cleaningStartOffset?.hours ?? 0
  );
  const [cleaningStartOffsetMinutes, setCleaningStartOffsetMinutes] = useState(
    initialData?.settings?.cleaningStartOffset?.minutes ?? 10
  );
  const [autoCreateTasks, setAutoCreateTasks] = useState(
    initialData?.settings?.autoCreateTasks ?? true
  );
  const [autoPublishTasks, setAutoPublishTasks] = useState(
    initialData?.settings?.autoPublishTasks ?? false
  );
  const [defaultCleaningFee, setDefaultCleaningFee] = useState(
    initialData?.settings?.defaultCleaningFee || 5000
  );
  const [cleaningChecklist, setCleaningChecklist] = useState<CleaningChecklist>(
    initializeChecklist(initialData?.settings?.cleaningChecklist)
  );
  const [isLocating, setIsLocating] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);

  const handleGetLocation = () => {
    setIsLocating(true);
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
          setIsLocating(false);
        },
        (error) => {
          console.error('Geolocation error:', error);
          alert('位置情報の取得に失敗しました');
          setIsLocating(false);
        }
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      alert('物件名を入力してください');
      return;
    }

    if (!location) {
      alert('位置情報を設定してください');
      return;
    }

    if (photos.length === 0) {
      alert('物件写真を1枚以上登録してください');
      return;
    }

    // アップロード中の写真がないかチェック
    if (photos.some(p => p.uploading)) {
      alert('写真のアップロード完了をお待ちください');
      return;
    }

    // 有効なiCalソースのみをフィルタ
    const validIcalSources = icalSources
      .filter(s => s.url.trim())
      .map(s => ({
        url: s.url.trim(),
        source: s.source,
        label: s.label || undefined,
      }));

    const propertyData: CreateInput<Property> = {
      hostId: '', // Will be set by the parent component
      name: name.trim(),
      location: { latitude: location.lat, longitude: location.lng } as any,
      icalUrl: validIcalSources[0]?.url || '', // 後方互換性のため最初のURLを設定
      icalSources: validIcalSources.length > 0 ? validIcalSources : undefined,
      settings: {
        defaultCheckoutTime: checkoutTime,
        cleaningStartTime: cleaningStartTime,
        useOffsetForCleaningStart: useOffsetForCleaningStart,
        cleaningStartOffset: {
          hours: cleaningStartOffsetHours,
          minutes: cleaningStartOffsetMinutes,
        },
        required_supplies: [],  // チェックリストに移行
        requires_photo_report: false,
        autoCreateTasks: autoCreateTasks,
        autoPublishTasks: autoPublishTasks,
        defaultCleaningFee: defaultCleaningFee,
        cleaningChecklist: cleaningChecklist,
      },
      photos: photos
        .filter(p => p.uploaded && p.url)
        .map(p => ({
          url: p.url!,
          uploadedAt: new Date().toISOString(),
        })),
    };

    onSubmit(propertyData);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Property Name */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          物件名 <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例: 渋谷アパートメント101"
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
        />
      </div>

      {/* Property Photos */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          物件写真 <span className="text-red-500">*</span>
        </label>
        <PropertyPhotoUploader
          photos={photos}
          onPhotosChange={setPhotos}
          userId={userId}
          maxPhotos={6}
        />
      </div>

      {/* Location */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          位置情報 <span className="text-red-500">*</span>
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="住所を入力（参考用）"
            className="flex-1 px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
          />
          <button
            type="button"
            onClick={handleGetLocation}
            disabled={isLocating}
            className="px-4 py-3 bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 disabled:opacity-50"
          >
            {isLocating ? '取得中...' : '📍 現在地'}
          </button>
        </div>
        {location && (
          <p className="text-sm text-emerald-600 mt-1">
            ✓ 位置情報を取得しました ({location.lat.toFixed(4)}, {location.lng.toFixed(4)})
          </p>
        )}
      </div>

      {/* iCal URLs (複数対応) */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          カレンダー連携 (iCal URL)
        </label>
        <p className="text-xs text-gray-500 mb-3">
          Airbnb、Booking.com等の各プラットフォームからiCal URLをコピーして追加してください
        </p>

        {icalSources.map((icalSource, index) => (
          <div key={index} className="mb-3 p-3 bg-gray-50 rounded-lg">
            <div className="flex gap-2 mb-2">
              <select
                value={icalSource.source}
                onChange={(e) => {
                  const newSources = [...icalSources];
                  newSources[index].source = e.target.value as ICalSource['source'];
                  setIcalSources(newSources);
                }}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="airbnb">Airbnb</option>
                <option value="booking">Booking.com</option>
                <option value="vrbo">VRBO</option>
                <option value="other">その他</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setIcalSources(icalSources.filter((_, i) => i !== index));
                }}
                className="px-3 py-2 text-red-500 hover:bg-red-50 rounded-lg text-sm"
              >
                削除
              </button>
            </div>
            <input
              type="url"
              value={icalSource.url}
              onChange={(e) => {
                const newSources = [...icalSources];
                newSources[index].url = e.target.value;
                setIcalSources(newSources);
              }}
              placeholder={
                icalSource.source === 'airbnb'
                  ? 'https://www.airbnb.com/calendar/ical/...'
                  : icalSource.source === 'booking'
                  ? 'https://admin.booking.com/...'
                  : 'iCal URLを入力'
              }
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            />
          </div>
        ))}

        <button
          type="button"
          onClick={() => {
            setIcalSources([...icalSources, { url: '', source: 'airbnb', label: '' }]);
          }}
          className="w-full py-2 border-2 border-dashed border-gray-300 text-gray-500 rounded-lg hover:border-emerald-500 hover:text-emerald-500 transition-colors flex items-center justify-center gap-2"
        >
          <span>+</span> カレンダーを追加
        </button>

        {icalSources.length === 0 && (
          <p className="text-xs text-gray-400 mt-2 text-center">
            iCal URLを追加すると、予約が自動で同期されます
          </p>
        )}
      </div>

      {/* 自動化設定 */}
      {icalSources.length > 0 && (
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-700">
            自動化設定
          </label>

          {/* 自動タスク作成 */}
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoCreateTasks}
                onChange={(e) => {
                  setAutoCreateTasks(e.target.checked);
                  if (!e.target.checked) setAutoPublishTasks(false);
                }}
                className="w-5 h-5 text-emerald-600 rounded focus:ring-emerald-500"
              />
              <div>
                <span className="font-medium text-gray-800">予約同期時に清掃タスクを自動作成</span>
                <p className="text-xs text-gray-500 mt-0.5">
                  チェックアウト日に清掃タスクを作成します
                </p>
              </div>
            </label>
          </div>

          {/* 完全自動化（自動募集） */}
          {autoCreateTasks && (
            <div className={`border rounded-lg p-4 ${autoPublishTasks ? 'bg-emerald-50 border-emerald-300' : 'bg-gray-50 border-gray-200'}`}>
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPublishTasks}
                  onChange={(e) => setAutoPublishTasks(e.target.checked)}
                  className="w-5 h-5 text-emerald-600 rounded focus:ring-emerald-500"
                />
                <div>
                  <span className="font-medium text-gray-800">完全自動化モード</span>
                  <p className="text-xs text-gray-500 mt-0.5">
                    タスク作成後、自動でクルー募集を開始します
                  </p>
                </div>
              </label>
              {autoPublishTasks && (
                <div className="mt-3 p-2 bg-white rounded border border-emerald-200 text-xs text-emerald-700">
                  iCal同期 → 清掃タスク作成 → クルー募集　が全自動で行われます
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 時間設定 */}
      <div className="space-y-4">
        {/* Checkout Time */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            チェックアウト時間
          </label>
          <select
            value={checkoutTime}
            onChange={(e) => setCheckoutTime(e.target.value)}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
          >
            {['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'].map((time) => (
              <option key={time} value={time}>
                {time}
              </option>
            ))}
          </select>
        </div>

        {/* Cleaning Start Time Mode */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            清掃開始時間の設定方法
          </label>
          <div className="space-y-2">
            <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
              <input
                type="radio"
                checked={useOffsetForCleaningStart}
                onChange={() => setUseOffsetForCleaningStart(true)}
                className="text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-sm text-gray-700">チェックアウトからの経過時間で指定</span>
            </label>
            <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
              <input
                type="radio"
                checked={!useOffsetForCleaningStart}
                onChange={() => setUseOffsetForCleaningStart(false)}
                className="text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-sm text-gray-700">固定時刻で指定</span>
            </label>
          </div>
        </div>

        {/* Cleaning Start - Offset Mode */}
        {useOffsetForCleaningStart ? (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              清掃開始はチェックアウトの何時間何分後？
            </label>
            <div className="flex items-center gap-2">
              <select
                value={cleaningStartOffsetHours}
                onChange={(e) => setCleaningStartOffsetHours(Number(e.target.value))}
                className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              >
                {[0, 1, 2, 3, 4, 5, 6].map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
              <span className="text-gray-600">時間</span>
              <select
                value={cleaningStartOffsetMinutes}
                onChange={(e) => setCleaningStartOffsetMinutes(Number(e.target.value))}
                className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              >
                {[0, 10, 15, 20, 30, 45].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <span className="text-gray-600">分後</span>
            </div>
            <p className="text-xs text-blue-600 mt-2">
              例: チェックアウト {checkoutTime} → 清掃開始{' '}
              {(() => {
                const [h, m] = checkoutTime.split(':').map(Number);
                const totalMinutes = h * 60 + m + cleaningStartOffsetHours * 60 + cleaningStartOffsetMinutes;
                const newH = Math.floor(totalMinutes / 60);
                const newM = totalMinutes % 60;
                return `${newH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')}`;
              })()}
            </p>
          </div>
        ) : (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              清掃開始時間（固定）
            </label>
            <select
              value={cleaningStartTime}
              onChange={(e) => setCleaningStartTime(e.target.value)}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            >
              {['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'].map((time) => (
                <option key={time} value={time}>
                  {time}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Default Cleaning Fee */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          デフォルト清掃料金
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">¥</span>
          <input
            type="number"
            value={defaultCleaningFee}
            onChange={(e) => setDefaultCleaningFee(Number(e.target.value))}
            min={1000}
            step={500}
            className="w-full pl-8 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
          />
        </div>
        <p className="text-xs text-gray-500 mt-1">
          自動作成されるタスクのデフォルト料金です。後から変更できます。
        </p>
      </div>

      {/* Cleaning Checklist */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          清掃チェックリスト
        </label>
        <p className="text-xs text-gray-500 mb-3">
          クルーが清掃完了時に確認する項目です。不要な項目はチェックを外し、カスタム項目も追加できます。
        </p>
        <CleaningChecklistEditor
          checklist={cleaningChecklist}
          onChange={setCleaningChecklist}
        />
      </div>

      {/* Actions */}
      <div className="flex gap-3 pt-4">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
        >
          キャンセル
        </button>
        <button
          type="submit"
          className="flex-1 py-3 bg-emerald-500 text-white font-bold rounded-lg hover:bg-emerald-600"
        >
          登録する
        </button>
      </div>
    </form>
  );
}
