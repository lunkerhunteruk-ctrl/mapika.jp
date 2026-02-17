import { useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { manualSyncIcal, fetchAirbnbOgp, getMarketPrice } from '@/lib/functions';
import { initializeChecklist } from '@/components/host/CleaningChecklistEditor';

interface AirbnbPropertyData {
  name: string;
  address: string;
  rooms: number;
  bathrooms: number;
  maxGuests: number;
  sqm: number;
  photos: string[];
  photoUrl: string;
  amenities: string[];
  description: string;
}

interface PropertyOnboardingModalProps {
  userId: string;
  onComplete: () => void;
  onSkip: () => void;
}

// Airbnb URLから物件IDを抽出（UnifiedApp.tsxと同じロジック）
function extractAirbnbId(url: string): string | null {
  // rooms/数字 のパターンを探す
  const match = url.match(/rooms\/(\d+)/);
  return match ? match[1] : null;
}

// Airbnb物件情報をフェッチ（PHPプロキシ → Cloud Functionフォールバック）
async function fetchAirbnbProperty(url: string): Promise<AirbnbPropertyData | null> {
  const listingId = extractAirbnbId(url);
  if (!listingId) {
    console.error('[Airbnb] Could not extract listing ID from URL:', url);
    return null;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = null;

  // 1. まずPHPプロキシを試す
  try {
    const apiUrl = `https://mapika.jp/api/airbnb-proxy.php?url=${encodeURIComponent(url)}`;
    console.log('[Airbnb] Trying PHP proxy:', apiUrl);
    const response = await fetch(apiUrl);
    const proxyData = await response.json();
    console.log('[Airbnb] PHP proxy response:', proxyData);

    // 404チェック（Airbnbがブロックした場合）
    if (!proxyData.error && proxyData.name && !proxyData.name.includes('404')) {
      data = proxyData;
    } else {
      console.log('[Airbnb] PHP proxy blocked, trying Cloud Function...');
    }
  } catch (phpError) {
    console.log('[Airbnb] PHP proxy failed:', phpError);
  }

  // 2. PHPプロキシが失敗したらCloud Functionを試す
  if (!data) {
    try {
      console.log('[Airbnb] Trying Cloud Function...');
      const cfData = await fetchAirbnbOgp(url);
      console.log('[Airbnb] Cloud Function response:', cfData);

      if (cfData.name && !cfData.name.includes('404')) {
        data = cfData;
      }
    } catch (cfError) {
      console.error('[Airbnb] Cloud Function also failed:', cfError);
      return null;
    }
  }

  if (!data) {
    console.error('[Airbnb] Both methods failed');
    return null;
  }

  // OGP情報から物件データを構築
  const name = data.propertyName || data.description || data.name || '物件名を取得できませんでした';
  const rooms = data.rooms || 1;
  const bathrooms = data.bathrooms || 1;
  const beds = data.beds || rooms;
  const maxGuests = data.guests || beds * 2;
  const sqm = 30 + rooms * 20;

  // Airbnbの場所情報を使用
  const location = data.location || '';
  const address = location || '住所を入力してください';

  // 写真URL（HTMLエンティティをデコード）
  let photoUrl = data.image || `https://picsum.photos/seed/${listingId.slice(-8)}/800/600`;
  photoUrl = photoUrl.replace(/&amp;/g, '&');

  return {
    name,
    address,
    rooms,
    bathrooms,
    maxGuests,
    sqm,
    photos: [photoUrl],
    photoUrl,
    amenities: ['WiFi', 'エアコン', 'キッチン', '洗濯機'],
    description: data.description || '',
  };
}

// 清掃相場の仮計算（表示用 - 正確な価格は登録時に相場APIで取得）
function calculateCleaningEstimate(data: AirbnbPropertyData): { min: number; max: number; recommended: number } {
  // 部屋数ベースの概算（相場APIと同じロジック）
  // 1部屋: 4,500円、2部屋: 6,000円、3部屋: 8,000円、4部屋+: 11,000円
  const basePrices: Record<number, number> = {
    1: 4500,
    2: 6000,
    3: 8000,
  };
  const basePrice = basePrices[data.rooms] || (data.rooms >= 4 ? 11000 : 6000);

  // バスルーム追加（2つ目以降+3%）
  const bathroomBonus = data.bathrooms > 1 ? (data.bathrooms - 1) * 0.03 : 0;
  // ゲスト追加（5人目以降+1.5%）
  const guestBonus = data.maxGuests > 4 ? (data.maxGuests - 4) * 0.015 : 0;

  const recommended = Math.round(basePrice * (1 + bathroomBonus + guestBonus) / 50) * 50;
  const min = Math.round(recommended * 0.85 / 50) * 50;
  const max = Math.round(recommended * 1.15 / 50) * 50;

  return { min, max, recommended };
}

// 住所からジオコーディング（UnifiedApp.tsxと同じ - google-places-proxy.php使用）
async function geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    console.log('[Geocode] Geocoding address:', address);
    const placesUrl = `https://mapika.jp/api/google-places-proxy.php?query=${encodeURIComponent(address)}&region=jp`;
    const response = await fetch(placesUrl);
    const data = await response.json();

    console.log('[Geocode] Result:', data);

    if (!data.success || !data.lat || !data.lng) {
      console.error('[Geocode] Failed:', data.error || 'No coordinates');
      return null;
    }

    return { lat: data.lat, lng: data.lng };
  } catch (error) {
    console.error('[Geocode] Error:', error);
    return null;
  }
}

type Step = 'welcome' | 'airbnb' | 'ical' | 'registering' | 'success';

export function PropertyOnboardingModal({ userId, onComplete, onSkip }: PropertyOnboardingModalProps) {
  const [step, setStep] = useState<Step>('welcome');
  const [airbnbUrl, setAirbnbUrl] = useState('');
  const [icalUrl, setIcalUrl] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [propertyData, setPropertyData] = useState<AirbnbPropertyData | null>(null);
  const [cleaningEstimate, setCleaningEstimate] = useState<{ min: number; max: number; recommended: number } | null>(null);
  const [detailedAddress, setDetailedAddress] = useState('');

  // 登録結果
  const [syncResult, setSyncResult] = useState<{ reservations: number; tasks: number } | null>(null);

  // 手動入力モード
  const [manualMode, setManualMode] = useState(false);
  const [manualPropertyName, setManualPropertyName] = useState('');
  const [manualRooms, setManualRooms] = useState(1);
  const [manualBathrooms, setManualBathrooms] = useState(1);
  const [manualMaxGuests, setManualMaxGuests] = useState(2);

  // Airbnb URLから物件情報取得（UnifiedApp.tsxのhandleFetchAirbnbと同じロジック）
  const handleFetchAirbnb = async () => {
    if (!airbnbUrl.trim()) return;

    setIsFetching(true);
    setFetchError(null);
    setPropertyData(null);
    setCleaningEstimate(null);

    try {
      console.log('[Onboarding] Fetching Airbnb property:', airbnbUrl);
      const data = await fetchAirbnbProperty(airbnbUrl);
      if (data && data.name && !data.name.includes('404')) {
        console.log('[Onboarding] Property data received:', data);
        setPropertyData(data);
        const estimate = calculateCleaningEstimate(data);
        setCleaningEstimate(estimate);
        // Google Placesから取得した住所を自動入力
        if (data.address) {
          setDetailedAddress(data.address);
        }
        setStep('ical');
      } else {
        // 404エラーまたはデータなしの場合は手動入力を促す
        setFetchError('自動取得に失敗しました。下のボタンから手動で入力してください。');
      }
    } catch (error) {
      console.error('[Onboarding] Fetch error:', error);
      setFetchError('自動取得に失敗しました。下のボタンから手動で入力してください。');
    } finally {
      setIsFetching(false);
    }
  };

  // 手動入力から物件データを作成
  const handleManualSubmit = () => {
    if (!manualPropertyName.trim()) {
      setFetchError('物件名を入力してください');
      return;
    }

    const sqm = 30 + manualRooms * 20;
    const listingId = extractAirbnbId(airbnbUrl) || Date.now().toString();

    const data: AirbnbPropertyData = {
      name: manualPropertyName,
      address: '',
      rooms: manualRooms,
      bathrooms: manualBathrooms,
      maxGuests: manualMaxGuests,
      sqm,
      photos: [`https://picsum.photos/seed/${listingId.slice(-8)}/800/600`],
      photoUrl: `https://picsum.photos/seed/${listingId.slice(-8)}/800/600`,
      amenities: ['WiFi', 'エアコン', 'キッチン', '洗濯機'],
      description: '',
    };

    setPropertyData(data);
    const estimate = calculateCleaningEstimate(data);
    setCleaningEstimate(estimate);
    setManualMode(false);
    setStep('ical');
  };

  // 物件登録 + iCal同期
  const handleRegister = async () => {
    if (!propertyData || !cleaningEstimate) return;

    if (!detailedAddress.trim()) {
      setFetchError('詳細住所を入力してください');
      return;
    }

    setStep('registering');
    setFetchError(null);

    try {
      // Google Places プロキシで住所から座標を取得（UnifiedApp.tsxと同じ）
      console.log('[Register] Geocoding address:', detailedAddress);
      const geo = await geocodeAddress(detailedAddress);

      if (!geo) {
        setFetchError(
          `住所から位置情報を取得できませんでした。\n` +
          `より詳しい住所（都道府県、市区町村、番地など）を入力してください。`
        );
        setStep('ical');
        return;
      }

      console.log('[Register] Coordinates obtained:', geo);

      // 相場APIで正確な清掃料金を取得
      let marketCleaningFee = cleaningEstimate?.recommended || 6000;
      try {
        console.log('[Register] Fetching market price...');
        const marketPrice = await getMarketPrice({
          lat: geo.lat,
          lng: geo.lng,
          bedrooms: propertyData.rooms,
        });
        if (marketPrice.success && marketPrice.adjustedPrice) {
          marketCleaningFee = marketPrice.adjustedPrice;
          console.log('[Register] Market price obtained:', marketCleaningFee);
        }
      } catch (priceError) {
        console.warn('[Register] Failed to get market price, using estimate:', priceError);
      }

      // 物件IDを生成（UnifiedApp.tsxと同じフォーマット）
      const propertyId = `prop-${Date.now()}`;

      // 物件データを作成（UnifiedApp.tsxのMockProperty + iCal設定）
      const propertyDoc = {
        id: propertyId,
        hostId: userId,
        name: propertyData.name,
        status: 'vacant',
        address: detailedAddress,
        geo,
        rooms: propertyData.rooms,
        bathrooms: propertyData.bathrooms,
        maxGuests: propertyData.maxGuests,
        sqm: propertyData.sqm,
        airbnbUrl: airbnbUrl,
        cleaningFee: marketCleaningFee,
        description: propertyData.description,
        photoUrl: propertyData.photoUrl,
        photos: propertyData.photos,
        // iCal設定
        icalUrl: icalUrl || null,
        icalSources: icalUrl ? [{ url: icalUrl, source: 'airbnb' as const, label: 'Airbnb' }] : [],
        // 自動化設定（完全自動化ON）
        settings: {
          defaultCheckoutTime: '10:00',
          cleaningStartTime: '11:00',
          useOffsetForCleaningStart: true,
          cleaningStartOffset: { hours: 0, minutes: 30 },
          autoCreateTasks: true,
          autoPublishTasks: true, // 完全自動化をデフォルトON
          defaultCleaningFee: marketCleaningFee,
          cleaningChecklist: initializeChecklist(), // デフォルトチェックリストを設定
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      // Firestoreに保存
      await setDoc(doc(db, 'registeredProperties', propertyId), propertyDoc);
      console.log('[Onboarding] Property registered:', propertyId);

      // iCal URLがあれば同期実行
      let syncedCount = 0;
      if (icalUrl) {
        try {
          console.log('[Onboarding] Syncing iCal for property:', propertyId);
          const result = await manualSyncIcal(propertyId);
          syncedCount = result.syncedCount;
          console.log('[Onboarding] iCal synced:', result);
        } catch (syncError) {
          console.error('[Onboarding] iCal sync error:', syncError);
          // 同期エラーでも登録は成功扱い
        }
      }

      setSyncResult({
        reservations: syncedCount,
        tasks: syncedCount, // 予約数 = 自動生成タスク数
      });
      setStep('success');
    } catch (error) {
      console.error('[Onboarding] Registration error:', error);
      setFetchError('登録に失敗しました。もう一度お試しください。');
      setStep('ical');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-[9999] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl max-h-[90vh] flex flex-col">
        {/* Welcome Step */}
        {step === 'welcome' && (
          <div className="p-6 text-center">
            {/* ロゴ/アイコン */}
            <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow-lg">
              <svg className="w-12 h-12 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
            </div>

            <h2 className="text-2xl font-bold text-gray-800 mb-3">
              マピカへようこそ！
            </h2>

            <p className="text-gray-600 mb-6 leading-relaxed">
              まずは物件を登録して、<br />
              <span className="font-medium text-emerald-600">完全自動化</span>の清掃管理を<br />
              体験してみましょう！
            </p>

            {/* メリット */}
            <div className="bg-emerald-50 rounded-2xl p-4 mb-6 text-left">
              <div className="flex items-center gap-3 mb-2">
                <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                  <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className="text-sm text-gray-700">Airbnbカレンダーと自動同期</p>
              </div>
              <div className="flex items-center gap-3 mb-2">
                <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                  <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className="text-sm text-gray-700">清掃タスクを自動作成</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                  <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className="text-sm text-gray-700">クルー募集まで全自動！</p>
              </div>
            </div>

            <button
              onClick={() => setStep('airbnb')}
              className="w-full py-4 bg-emerald-500 text-white rounded-2xl font-bold text-lg shadow-lg hover:bg-emerald-600 transition-colors mb-3"
            >
              物件を登録する
            </button>

            <button
              onClick={onSkip}
              className="text-gray-400 text-sm hover:text-gray-600"
            >
              あとで設定する
            </button>
          </div>
        )}

        {/* Airbnb URL Step */}
        {step === 'airbnb' && (
          <div className="flex flex-col h-full">
            {/* Header */}
            <div className="px-4 py-3 border-b flex items-center gap-3">
              <button onClick={() => setStep('welcome')} className="text-gray-400">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h2 className="font-bold text-gray-800">STEP 1: 物件URLを入力</h2>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4">
              <div className="bg-gradient-to-r from-rose-50 to-rose-100 rounded-2xl p-4 mb-4">
                <div className="flex items-center gap-2 mb-2">
                  <svg className="w-6 h-6 text-rose-500" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12.001 18.5c-1.17 0-2.29-.46-3.12-1.29-.83-.83-1.29-1.95-1.29-3.12 0-2.34 1.95-5.29 4.41-8.18 2.46 2.89 4.41 5.84 4.41 8.18 0 2.43-1.98 4.41-4.41 4.41zm0-11.04c-1.95 2.27-3.41 4.58-3.41 6.63 0 1.89 1.52 3.41 3.41 3.41 1.89 0 3.41-1.52 3.41-3.41 0-2.05-1.46-4.36-3.41-6.63z"/>
                  </svg>
                  <span className="font-bold text-gray-800">Airbnb物件ページのURLを貼り付け</span>
                </div>
                <p className="text-xs text-gray-500 mb-3">
                  物件情報が自動で取得されます
                </p>
                <input
                  type="text"
                  value={airbnbUrl}
                  onChange={(e) => setAirbnbUrl(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleFetchAirbnb()}
                  placeholder="https://www.airbnb.com/rooms/12345678"
                  className="w-full px-4 py-3 border border-rose-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-400 bg-white"
                />
                {fetchError && (
                  <p className="text-red-500 text-sm mt-2">{fetchError}</p>
                )}
              </div>

              {/* 手動入力モード */}
              {manualMode ? (
                <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-gray-800">手動で物件情報を入力</span>
                    <button
                      onClick={() => setManualMode(false)}
                      className="text-gray-400 text-sm"
                    >
                      キャンセル
                    </button>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">物件名</label>
                    <input
                      type="text"
                      value={manualPropertyName}
                      onChange={(e) => setManualPropertyName(e.target.value)}
                      placeholder="例: 那覇市のおしゃれマンション"
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-xs text-gray-500 mb-1 block">部屋数</label>
                      <select
                        value={manualRooms}
                        onChange={(e) => setManualRooms(Number(e.target.value))}
                        className="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm"
                      >
                        {[1,2,3,4,5,6].map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 mb-1 block">バス数</label>
                      <select
                        value={manualBathrooms}
                        onChange={(e) => setManualBathrooms(Number(e.target.value))}
                        className="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm"
                      >
                        {[1,2,3,4].map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 mb-1 block">最大人数</label>
                      <select
                        value={manualMaxGuests}
                        onChange={(e) => setManualMaxGuests(Number(e.target.value))}
                        className="w-full px-2 py-2 border border-gray-200 rounded-lg text-sm"
                      >
                        {[1,2,3,4,5,6,7,8,10,12,15,20].map(n => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </div>
                  </div>
                  <button
                    onClick={handleManualSubmit}
                    className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold"
                  >
                    次へ
                  </button>
                </div>
              ) : (
                <>
                  {/* ヒント */}
                  <div className="bg-gray-50 rounded-xl p-3">
                    <p className="text-xs text-gray-500 flex items-start gap-2">
                      <svg className="w-4 h-4 text-gray-400 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <span>
                        AirbnbアプリやWebサイトで物件ページを開き、「共有」→「リンクをコピー」で取得できます
                      </span>
                    </p>
                  </div>

                  {/* 手動入力ボタン */}
                  {fetchError && (
                    <button
                      onClick={() => {
                        setManualMode(true);
                        setFetchError(null);
                      }}
                      className="w-full py-3 bg-gray-100 text-gray-700 rounded-xl font-medium flex items-center justify-center gap-2"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                      </svg>
                      手動で入力する
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t bg-white">
              <button
                onClick={handleFetchAirbnb}
                disabled={isFetching || !airbnbUrl.trim()}
                className="w-full py-4 bg-emerald-500 text-white rounded-2xl font-bold text-lg shadow-lg hover:bg-emerald-600 transition-colors disabled:bg-gray-300 disabled:shadow-none flex items-center justify-center gap-2"
              >
                {isFetching ? (
                  <>
                    <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    取得中...
                  </>
                ) : (
                  '物件情報を取得'
                )}
              </button>
            </div>
          </div>
        )}

        {/* iCal URL Step */}
        {step === 'ical' && propertyData && (
          <div className="flex flex-col h-full max-h-[90vh]">
            {/* Header */}
            <div className="px-4 py-3 border-b flex items-center gap-3 shrink-0">
              <button onClick={() => setStep('airbnb')} className="text-gray-400">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h2 className="font-bold text-gray-800">STEP 2: カレンダー連携</h2>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* 取得した物件情報 */}
              <div className="bg-white rounded-2xl border-2 border-emerald-300 overflow-hidden">
                {propertyData.photoUrl && (
                  <div className="h-32 bg-gray-200">
                    <img
                      src={propertyData.photoUrl}
                      alt={propertyData.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">取得完了</span>
                  </div>
                  <p className="font-bold text-gray-800 text-sm">{propertyData.name}</p>
                  <p className="text-xs text-gray-500">{propertyData.rooms}部屋 / {propertyData.bathrooms}バスルーム / 最大{propertyData.maxGuests}名</p>
                  {cleaningEstimate && (
                    <p className="text-xs text-emerald-600 mt-1">清掃相場（目安）: ¥{cleaningEstimate.recommended.toLocaleString()}</p>
                  )}
                </div>
              </div>

              {/* 住所入力 */}
              <div className="bg-amber-50 rounded-xl p-3 border border-amber-200">
                <label className="text-sm font-medium text-amber-700 mb-2 flex items-center gap-1">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  詳細住所（必須）
                </label>
                <input
                  type="text"
                  value={detailedAddress}
                  onChange={(e) => setDetailedAddress(e.target.value)}
                  placeholder="例: 沖縄県国頭郡恩納村名嘉真1234-5"
                  className="w-full px-3 py-2 border border-amber-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                />
                <p className="text-xs text-amber-600 mt-1">
                  この住所がマップ上の位置として登録されます
                </p>
              </div>

              {/* iCal URL入力 */}
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl p-4 border border-blue-200">
                <div className="flex items-center gap-2 mb-2">
                  <svg className="w-5 h-5 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                  <span className="font-bold text-gray-800">iCalカレンダーURL（推奨）</span>
                </div>
                <p className="text-xs text-gray-500 mb-3">
                  Airbnbの予約カレンダーを自動同期します
                </p>
                <input
                  type="text"
                  value={icalUrl}
                  onChange={(e) => setIcalUrl(e.target.value)}
                  placeholder="https://www.airbnb.com/calendar/ical/..."
                  className="w-full px-4 py-3 border border-blue-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white"
                />
              </div>

              {/* iCal取得方法のヒント */}
              <details className="bg-gray-50 rounded-xl p-3">
                <summary className="text-xs text-gray-600 cursor-pointer font-medium">
                  iCal URLの取得方法を見る
                </summary>
                <div className="mt-2 text-xs text-gray-500 space-y-1">
                  <p>1. Airbnbホスト画面 → カレンダー</p>
                  <p>2. 「カレンダーを同期」をタップ</p>
                  <p>3. 「カレンダーをエクスポート」のURLをコピー</p>
                </div>
              </details>

              {/* 自動化説明 */}
              <div className="bg-gradient-to-r from-emerald-50 to-teal-50 rounded-xl p-4 border border-emerald-200">
                <p className="text-sm font-bold text-emerald-700 mb-2 flex items-center gap-2">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  完全自動化モードがONになります
                </p>
                <p className="text-xs text-gray-600">
                  予約検出 → 清掃タスク作成 → クルー募集<br />
                  すべて自動で行われます！
                </p>
              </div>

              {fetchError && (
                <p className="text-red-500 text-sm text-center whitespace-pre-line">{fetchError}</p>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t bg-white shrink-0">
              <button
                onClick={handleRegister}
                disabled={!detailedAddress.trim()}
                className="w-full py-4 bg-emerald-500 text-white rounded-2xl font-bold text-lg shadow-lg hover:bg-emerald-600 transition-colors disabled:bg-gray-300 disabled:shadow-none"
              >
                {icalUrl ? '登録してカレンダー同期' : '登録する'}
              </button>
              {!icalUrl && (
                <p className="text-xs text-gray-400 text-center mt-2">
                  iCal URLは後からでも設定できます
                </p>
              )}
            </div>
          </div>
        )}

        {/* Registering Step */}
        {step === 'registering' && (
          <div className="p-8 text-center">
            <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-emerald-100 flex items-center justify-center">
              <svg className="w-10 h-10 text-emerald-500 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            </div>
            <h3 className="text-xl font-bold text-gray-800 mb-2">登録中...</h3>
            <p className="text-sm text-gray-500">
              {icalUrl ? 'カレンダーを同期しています' : '物件を登録しています'}
            </p>
          </div>
        )}

        {/* Success Step */}
        {step === 'success' && (
          <div className="p-6 text-center">
            {/* 成功アイコン */}
            <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow-lg">
              <svg className="w-12 h-12 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M5 13l4 4L19 7" />
              </svg>
            </div>

            <h2 className="text-2xl font-bold text-gray-800 mb-2">
              登録完了！
            </h2>

            <p className="text-gray-600 mb-6">
              {propertyData?.name}を登録しました
            </p>

            {/* 同期結果 */}
            {syncResult && syncResult.reservations > 0 && (
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl p-4 mb-6 text-left">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center">
                    <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <line x1="16" y1="2" x2="16" y2="6" />
                      <line x1="8" y1="2" x2="8" y2="6" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-bold text-gray-800">予約 {syncResult.reservations}件 を検出</p>
                    <p className="text-xs text-gray-500">カレンダー同期完了</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center">
                    <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                      <path d="M9 14l2 2 4-4" />
                    </svg>
                  </div>
                  <div>
                    <p className="font-bold text-gray-800">清掃タスク {syncResult.tasks}件 を自動作成</p>
                    <p className="text-xs text-gray-500">クルー募集中！</p>
                  </div>
                </div>
              </div>
            )}

            {/* 同期なしの場合 */}
            {(!syncResult || syncResult.reservations === 0) && icalUrl && (
              <div className="bg-gray-50 rounded-xl p-4 mb-6 text-sm text-gray-600">
                カレンダーに予約がないか、同期に少し時間がかかる場合があります。
                後ほど自動で同期されます。
              </div>
            )}

            <button
              onClick={onComplete}
              className="w-full py-4 bg-emerald-500 text-white rounded-2xl font-bold text-lg shadow-lg hover:bg-emerald-600 transition-colors"
            >
              はじめる
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
