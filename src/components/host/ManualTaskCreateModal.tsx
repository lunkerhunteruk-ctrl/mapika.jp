import { useState, useEffect } from 'react';
import type { Property } from '@/types/schema';
import { getMarketPrice, publishTask } from '@/lib/functions';

interface ManualTaskCreateModalProps {
  properties: Property[];
  onClose: () => void;
  onSuccess: () => void;
}

export function ManualTaskCreateModal({
  properties,
  onClose,
  onSuccess,
}: ManualTaskCreateModalProps) {
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [cleaningDate, setCleaningDate] = useState<string>('');
  const [checkoutTime, setCheckoutTime] = useState<string>('10:00');
  const [cleaningStartTime, setCleaningStartTime] = useState<string>('11:00');
  const [amount, setAmount] = useState<number>(0);
  const [marketAverage, setMarketAverage] = useState<number>(0);
  const [notes, setNotes] = useState<string>('');
  const [isEmergency, setIsEmergency] = useState<boolean>(false);
  const [isLoadingPrice, setIsLoadingPrice] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  // 今日以降の日付を設定（デフォルトは明日）
  useEffect(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    setCleaningDate(tomorrow.toISOString().split('T')[0]);
  }, []);

  // 選択した物件の設定を反映
  const selectedProperty = properties.find((p) => p.id === selectedPropertyId);

  // チェックアウト時刻からオフセット分を加算して清掃開始時刻を計算
  const calculateCleaningStartTime = (checkout: string, offsetMinutes: number): string => {
    const [h, m] = checkout.split(':').map(Number);
    const totalMinutes = h * 60 + m + offsetMinutes;
    const newH = Math.floor(totalMinutes / 60);
    const newM = totalMinutes % 60;
    return `${newH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    if (selectedProperty) {
      // デフォルトチェックアウト時刻を設定
      const defaultCheckout = selectedProperty.settings?.defaultCheckoutTime || '10:00';
      setCheckoutTime(defaultCheckout);

      // 清掃開始時刻を計算
      const offsetMinutes = selectedProperty.settings?.cleaningStartOffsetMinutes;
      if (typeof offsetMinutes === 'number') {
        // オフセット方式: チェックアウトからN分後
        setCleaningStartTime(calculateCleaningStartTime(defaultCheckout, offsetMinutes));
      } else if (selectedProperty.settings?.cleaningStartTime) {
        // 固定時刻方式
        setCleaningStartTime(selectedProperty.settings.cleaningStartTime);
      } else {
        // デフォルト: チェックアウトと同時
        setCleaningStartTime(defaultCheckout);
      }

      // デフォルト価格を設定
      if (selectedProperty.settings?.defaultCleaningFee) {
        setAmount(selectedProperty.settings.defaultCleaningFee);
      }

      // 市場価格を取得
      fetchMarketPrice(selectedProperty);
    }
  }, [selectedPropertyId]);

  // チェックアウト時刻が変更されたら清掃開始時刻も再計算
  useEffect(() => {
    if (selectedProperty) {
      const offsetMinutes = selectedProperty.settings?.cleaningStartOffsetMinutes;
      if (typeof offsetMinutes === 'number') {
        setCleaningStartTime(calculateCleaningStartTime(checkoutTime, offsetMinutes));
      }
    }
  }, [checkoutTime, selectedProperty]);

  // 市場価格を取得
  const fetchMarketPrice = async (property: Property) => {
    if (!property.location) return;

    setIsLoadingPrice(true);
    try {
      const lat =
        typeof property.location.latitude === 'number'
          ? property.location.latitude
          : (property.location as any)._lat;
      const lng =
        typeof property.location.longitude === 'number'
          ? property.location.longitude
          : (property.location as any)._long;

      if (!lat || !lng) return;

      const result = await getMarketPrice({
        lat,
        lng,
        bedrooms: 2, // TODO: 物件から取得
        targetDate: cleaningDate,
      });

      if (result.success) {
        setMarketAverage(result.adjustedPrice);
        // 価格が未設定の場合、市場価格を設定
        if (amount === 0) {
          setAmount(result.adjustedPrice);
        }
      }
    } catch (e) {
      console.error('Failed to fetch market price:', e);
    } finally {
      setIsLoadingPrice(false);
    }
  };

  // タスクを作成して公開
  const handleSubmit = async () => {
    if (!selectedProperty) {
      setError('物件を選択してください');
      return;
    }
    if (!cleaningDate) {
      setError('清掃日を選択してください');
      return;
    }
    if (amount <= 0) {
      setError('報酬額を入力してください');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      // GeoPointから緯度経度を取得
      const lat =
        typeof selectedProperty.location.latitude === 'number'
          ? selectedProperty.location.latitude
          : (selectedProperty.location as any)._lat;
      const lng =
        typeof selectedProperty.location.longitude === 'number'
          ? selectedProperty.location.longitude
          : (selectedProperty.location as any)._long;

      await publishTask({
        propertyId: selectedProperty.id,
        propertyName: selectedProperty.name,
        address: '', // 住所は物件から取得できない場合は空
        geo: { lat, lng },
        scheduledDate: cleaningDate,
        checkoutTime,
        cleaningStartTime,
        pricing: {
          model: 'fixed',
          amount,
          currency: 'jpy',
        },
        marketAverage,
        isEmergency,
        requiresPhotoReport: selectedProperty.settings?.requires_photo_report ?? true,
        notes: notes || undefined,
      });

      onSuccess();
      onClose();
    } catch (e) {
      console.error('Failed to create task:', e);
      setError('タスクの作成に失敗しました');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 緊急モード閾値
  const emergencyThreshold = marketAverage > 0 ? Math.ceil(marketAverage * 1.5) : 0;

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl max-h-[90vh] overflow-hidden flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="p-4 border-b flex items-center justify-between shrink-0">
          <h3 className="font-bold text-lg">清掃依頼を作成</h3>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* コンテンツ */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 物件選択 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">物件</label>
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            >
              <option value="">物件を選択...</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* 選択した物件のサムネイル */}
          {selectedProperty?.photos?.[0] && (
            <div className="rounded-lg overflow-hidden h-32 bg-gray-100">
              <img
                src={selectedProperty.photos[0].url}
                alt={selectedProperty.name}
                className="w-full h-full object-cover"
              />
            </div>
          )}

          {/* 清掃日 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">清掃日</label>
            <input
              type="date"
              value={cleaningDate}
              onChange={(e) => setCleaningDate(e.target.value)}
              min={new Date().toISOString().split('T')[0]}
              className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
            />
          </div>

          {/* 時間設定 */}
          <div className="grid grid-cols-2 gap-3">
            {/* チェックアウト時刻 */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">C/O 時刻</label>
              <select
                value={checkoutTime}
                onChange={(e) => setCheckoutTime(e.target.value)}
                className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              >
                {['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'].map(
                  (time) => (
                    <option key={time} value={time}>
                      {time}
                    </option>
                  )
                )}
              </select>
            </div>

            {/* 清掃開始時刻 */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">清掃開始</label>
              <select
                value={cleaningStartTime}
                onChange={(e) => setCleaningStartTime(e.target.value)}
                className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              >
                {[
                  '09:00',
                  '10:00',
                  '11:00',
                  '12:00',
                  '13:00',
                  '14:00',
                  '15:00',
                  '16:00',
                  '17:00',
                  '18:00',
                ].map((time) => (
                  <option key={time} value={time}>
                    {time}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 報酬金額 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">清掃報酬</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">¥</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={amount === 0 ? '' : amount.toString()}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9]/g, '');
                  setAmount(val ? parseInt(val, 10) : 0);
                }}
                placeholder="0"
                className="w-full pl-8 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
              />
            </div>
            {isLoadingPrice ? (
              <p className="text-xs text-gray-400 mt-1">相場を取得中...</p>
            ) : marketAverage > 0 ? (
              <p className="text-xs text-gray-500 mt-1">
                地域相場: ¥{marketAverage.toLocaleString()}
              </p>
            ) : null}
          </div>

          {/* 緊急モード */}
          {marketAverage > 0 && (
            <div
              className={`p-3 rounded-lg border ${
                isEmergency
                  ? 'bg-red-50 border-red-300'
                  : 'bg-gray-50 border-gray-200'
              }`}
            >
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isEmergency}
                  onChange={(e) => {
                    setIsEmergency(e.target.checked);
                    if (e.target.checked && amount < emergencyThreshold) {
                      setAmount(emergencyThreshold);
                    }
                  }}
                  className="w-5 h-5 text-red-600 rounded focus:ring-red-500"
                />
                <div className="flex-1">
                  <span className="font-medium text-gray-800 flex items-center gap-1">
                    <svg
                      className="w-4 h-4 text-red-500"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    緊急モード
                  </span>
                  <p className="text-xs text-gray-500 mt-0.5">
                    マップ上で目立つ赤い点滅表示になります（¥{emergencyThreshold.toLocaleString()}以上）
                  </p>
                </div>
              </label>
            </div>
          )}

          {/* メモ */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              メモ（任意）
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="クルーへの特記事項があれば入力..."
              rows={3}
              className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent resize-none"
            />
          </div>

          {/* エラー表示 */}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-sm text-red-600">{error}</p>
            </div>
          )}
        </div>

        {/* フッター */}
        <div className="p-4 border-t bg-gray-50 shrink-0">
          <button
            onClick={handleSubmit}
            disabled={isSubmitting || !selectedPropertyId || !cleaningDate || amount <= 0}
            className={`w-full py-3.5 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 ${
              isEmergency
                ? 'bg-red-500 hover:bg-red-600 disabled:bg-red-300'
                : 'bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300'
            } disabled:cursor-not-allowed`}
          >
            {isSubmitting ? (
              <>
                <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                  />
                </svg>
                作成中...
              </>
            ) : isEmergency ? (
              <>
                <svg
                  className="w-5 h-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                緊急募集を開始
              </>
            ) : (
              <>
                <svg
                  className="w-5 h-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
                </svg>
                募集を開始
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
