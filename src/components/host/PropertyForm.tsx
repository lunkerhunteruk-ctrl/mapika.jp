import { useState } from 'react';
import type { CreateInput, Property } from '@/types';
import { PropertyPhotoUploader, type PhotoItem } from './PropertyPhotoUploader';

interface PropertyFormProps {
  onSubmit: (property: CreateInput<Property>) => void;
  onCancel: () => void;
  initialData?: Partial<Property>;
  userId: string;
}

const DEFAULT_SUPPLIES = [
  'トイレットペーパー',
  'ティッシュ',
  'シャンプー',
  'ボディソープ',
  ' 洗剤',
  'ゴミ袋',
];

export function PropertyForm({ onSubmit, onCancel, initialData, userId }: PropertyFormProps) {
  const [name, setName] = useState(initialData?.name || '');
  const [address, setAddress] = useState('');
  const [icalUrl, setIcalUrl] = useState(initialData?.icalUrl || '');
  const [checkoutTime, setCheckoutTime] = useState(
    initialData?.settings?.defaultCheckoutTime || '10:00'
  );
  const [selectedSupplies, setSelectedSupplies] = useState<string[]>(
    initialData?.settings?.required_supplies || []
  );
  const [customSupply, setCustomSupply] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);

  const handleSupplyToggle = (supply: string) => {
    setSelectedSupplies((prev) =>
      prev.includes(supply)
        ? prev.filter((s) => s !== supply)
        : [...prev, supply]
    );
  };

  const handleAddCustomSupply = () => {
    if (customSupply.trim() && !selectedSupplies.includes(customSupply.trim())) {
      setSelectedSupplies((prev) => [...prev, customSupply.trim()]);
      setCustomSupply('');
    }
  };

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

    const propertyData: CreateInput<Property> = {
      hostId: '', // Will be set by the parent component
      name: name.trim(),
      location: { latitude: location.lat, longitude: location.lng } as any,
      icalUrl: icalUrl.trim(),
      settings: {
        defaultCheckoutTime: checkoutTime,
        required_supplies: selectedSupplies,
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

      {/* iCal URL */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Airbnb iCal URL
        </label>
        <input
          type="url"
          value={icalUrl}
          onChange={(e) => setIcalUrl(e.target.value)}
          placeholder="https://www.airbnb.com/calendar/ical/..."
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
        />
        <p className="text-xs text-gray-500 mt-1">
          Airbnbのカレンダー設定からiCal URLをコピーしてください
        </p>
      </div>

      {/* Checkout Time */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          デフォルトチェックアウト時間
        </label>
        <select
          value={checkoutTime}
          onChange={(e) => setCheckoutTime(e.target.value)}
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
        >
          {['09:00', '10:00', '11:00', '12:00', '13:00', '14:00'].map((time) => (
            <option key={time} value={time}>
              {time}
            </option>
          ))}
        </select>
      </div>

      {/* Required Supplies */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          必要な消耗品
        </label>
        <div className="flex flex-wrap gap-2 mb-3">
          {DEFAULT_SUPPLIES.map((supply) => (
            <button
              key={supply}
              type="button"
              onClick={() => handleSupplyToggle(supply)}
              className={`px-3 py-1.5 rounded-full text-sm transition-colors ${
                selectedSupplies.includes(supply)
                  ? 'bg-emerald-500 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {supply}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={customSupply}
            onChange={(e) => setCustomSupply(e.target.value)}
            placeholder="その他の消耗品を追加"
            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
          <button
            type="button"
            onClick={handleAddCustomSupply}
            className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm"
          >
            追加
          </button>
        </div>
        {selectedSupplies.filter((s) => !DEFAULT_SUPPLIES.includes(s)).length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {selectedSupplies
              .filter((s) => !DEFAULT_SUPPLIES.includes(s))
              .map((supply) => (
                <span
                  key={supply}
                  className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded-full text-sm flex items-center gap-1"
                >
                  {supply}
                  <button
                    type="button"
                    onClick={() => handleSupplyToggle(supply)}
                    className="hover:text-emerald-900"
                  >
                    ×
                  </button>
                </span>
              ))}
          </div>
        )}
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
