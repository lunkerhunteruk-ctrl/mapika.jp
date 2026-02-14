import { useState, useEffect, useCallback } from 'react';
import { collection, query, where, getDocs, limit } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  analyzeAirbnbProperty,
  refreshPropertyPricing,
  getAnalyzedProperties,
  getMarketPrice,
  type AnalyzedProperty,
  type MarketPriceResult,
} from '@/lib/functions';

interface PriceAnalyzerProps {
  hostId: string;
  onClose: () => void;
}

// 拡張された物件情報（リアルタイム市場価格を含む）
interface PropertyWithMarketPrice extends AnalyzedProperty {
  liveMarketPrice?: MarketPriceResult;
  lastFetchedAt?: Date;
}

// ホストの登録済み物件の位置情報
interface HostPropertyLocation {
  lat: number;
  lng: number;
}

export function PriceAnalyzer({ hostId, onClose }: PriceAnalyzerProps) {
  const [airbnbUrl, setAirbnbUrl] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [savedProperties, setSavedProperties] = useState<PropertyWithMarketPrice[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<PropertyWithMarketPrice | null>(null);
  const [isLoadingProperties, setIsLoadingProperties] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFetchingLivePrice, setIsFetchingLivePrice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hostLocation, setHostLocation] = useState<HostPropertyLocation | null>(null);

  // ホストの登録済み物件から位置情報を取得
  useEffect(() => {
    async function loadHostLocation() {
      try {
        const q = query(
          collection(db, 'properties'),
          where('hostId', '==', hostId),
          limit(1)
        );
        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
          const propertyData = snapshot.docs[0].data();
          const location = propertyData.location;
          if (location) {
            setHostLocation({
              lat: location._latitude || location.latitude || 26.5,
              lng: location._longitude || location.longitude || 127.9,
            });
          }
        }
      } catch (err) {
        console.error('Failed to load host location:', err);
      }
    }
    loadHostLocation();
  }, [hostId]);

  // 保存済み物件を読み込み
  useEffect(() => {
    async function loadProperties() {
      try {
        const result = await getAnalyzedProperties(hostId);
        setSavedProperties(result.properties);
      } catch (err) {
        console.error('Failed to load properties:', err);
      } finally {
        setIsLoadingProperties(false);
      }
    }
    loadProperties();
  }, [hostId]);

  // 物件選択時にリアルタイム市場価格をフェッチ
  const fetchLiveMarketPrice = useCallback(async (property: PropertyWithMarketPrice) => {
    // 5分以内にフェッチ済みならキャッシュを使用
    if (property.lastFetchedAt && (Date.now() - property.lastFetchedAt.getTime()) < 5 * 60 * 1000) {
      return property;
    }

    // 位置情報: ホストの物件 > デフォルト（沖縄）
    const lat = hostLocation?.lat || 26.5;
    const lng = hostLocation?.lng || 127.9;

    setIsFetchingLivePrice(true);
    try {
      const marketResult = await getMarketPrice({
        lat,
        lng,
        bedrooms: property.bedrooms || 2,
      });

      const updated: PropertyWithMarketPrice = {
        ...property,
        liveMarketPrice: marketResult,
        lastFetchedAt: new Date(),
        // areaStatsも更新
        areaStats: {
          avg: marketResult.adjustedPrice,
          min: marketResult.priceRange.min,
          max: marketResult.priceRange.max,
          count: marketResult.sampleCount,
        },
      };

      // savedPropertiesも更新
      setSavedProperties(prev =>
        prev.map(p => p.id === property.id ? updated : p)
      );

      return updated;
    } catch (err) {
      console.error('Failed to fetch live market price:', err);
      return property;
    } finally {
      setIsFetchingLivePrice(false);
    }
  }, [hostLocation]);

  // 物件選択ハンドラー
  const handleSelectProperty = useCallback(async (property: PropertyWithMarketPrice) => {
    setSelectedProperty(property);
    // 最新の市場価格を自動フェッチ
    const updated = await fetchLiveMarketPrice(property);
    setSelectedProperty(updated);
  }, [fetchLiveMarketPrice]);

  // 新しいURLを分析
  const handleAnalyze = async () => {
    if (!airbnbUrl.trim()) {
      setError('AirbnbのURLを入力してください');
      return;
    }

    if (!airbnbUrl.includes('airbnb.com') && !airbnbUrl.includes('airbnb.jp')) {
      setError('有効なAirbnbのURLを入力してください');
      return;
    }

    setError(null);
    setIsAnalyzing(true);

    try {
      const result = await analyzeAirbnbProperty(airbnbUrl, hostId);
      setSavedProperties((prev) => [result.property, ...prev]);
      setSelectedProperty(result.property);
      setAirbnbUrl('');
    } catch (err) {
      console.error('Analysis failed:', err);
      setError('分析に失敗しました。もう一度お試しください。');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // 相場を再取得
  const handleRefresh = async (property: AnalyzedProperty) => {
    setIsRefreshing(true);
    try {
      const result = await refreshPropertyPricing(property.id);
      const updated = {
        ...property,
        areaStats: result.areaStats,
        isPeakSeason: result.isPeakSeason,
      };
      setSavedProperties((prev) =>
        prev.map((p) => (p.id === property.id ? updated : p))
      );
      setSelectedProperty(updated);
    } catch (err) {
      console.error('Refresh failed:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  // 繁忙期判定
  const isPeakSeason = () => {
    const now = new Date();
    const month = now.getMonth() + 1;
    return [7, 8, 9, 12, 1].includes(month) ||
      (month === 4 && now.getDate() >= 25) ||
      (month === 5 && now.getDate() <= 10);
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center">
      <div className="bg-white w-full sm:max-w-lg sm:rounded-xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b flex items-center justify-between bg-gradient-to-r from-emerald-500 to-emerald-600 text-white">
          <h2 className="font-bold text-lg">📊 清掃相場診断</h2>
          <button onClick={onClose} className="text-white/80 hover:text-white text-2xl">
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* URL入力 */}
          <div className="bg-gray-50 rounded-xl p-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              AirbnbのURLを貼り付け
            </label>
            <div className="flex gap-2">
              <div className="flex-1 flex items-center bg-white border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-transparent">
                <span className="px-3 py-2 bg-gray-100 text-gray-400 text-sm border-r border-gray-300 whitespace-nowrap select-none">
                  airbnb.com/rooms/
                </span>
                <input
                  type="text"
                  value={airbnbUrl}
                  onChange={(e) => {
                    // URLそのまま貼り付けても、ID部分だけでもOK
                    const value = e.target.value;
                    if (value.includes('airbnb.com') || value.includes('airbnb.jp')) {
                      setAirbnbUrl(value);
                    } else {
                      setAirbnbUrl(value ? `https://www.airbnb.com/rooms/${value}` : '');
                    }
                  }}
                  placeholder="12345678 または URL全体を貼り付け"
                  className="flex-1 px-3 py-2 text-sm focus:outline-none"
                  disabled={isAnalyzing}
                />
              </div>
              <button
                onClick={handleAnalyze}
                disabled={isAnalyzing || !airbnbUrl.trim()}
                className="px-4 py-2 bg-emerald-500 text-white rounded-lg font-medium disabled:opacity-50 whitespace-nowrap"
              >
                {isAnalyzing ? (
                  <span className="flex items-center gap-1">
                    <span className="animate-spin">⏳</span>
                    分析中
                  </span>
                ) : (
                  '診断'
                )}
              </button>
            </div>
            <p className="text-xs text-gray-400 mt-2">
              💡 Airbnbの物件ページURLをコピーして貼り付けてください
            </p>
            {error && (
              <p className="text-red-500 text-sm mt-2">{error}</p>
            )}
          </div>

          {/* 選択中の物件詳細 */}
          {selectedProperty && (
            <div className="bg-white border-2 border-emerald-200 rounded-xl overflow-hidden">
              {/* 物件写真 */}
              {selectedProperty.photos && selectedProperty.photos.length > 0 && (
                <div className="aspect-video bg-gray-100 overflow-hidden">
                  <img
                    src={selectedProperty.photos[0]}
                    alt={selectedProperty.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="p-4 space-y-4">
                {/* 物件情報 */}
                <div>
                  <h3 className="font-bold text-gray-800 text-lg">
                    {selectedProperty.title || '物件名不明'}
                  </h3>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {selectedProperty.bedrooms && (
                      <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-full text-xs">
                        🛏️ {selectedProperty.bedrooms}ベッドルーム
                      </span>
                    )}
                    {selectedProperty.bathrooms && (
                      <span className="px-2 py-1 bg-purple-100 text-purple-700 rounded-full text-xs">
                        🚿 {selectedProperty.bathrooms}バスルーム
                      </span>
                    )}
                    {selectedProperty.maxGuests && (
                      <span className="px-2 py-1 bg-amber-100 text-amber-700 rounded-full text-xs">
                        👥 最大{selectedProperty.maxGuests}名
                      </span>
                    )}
                  </div>
                </div>

                {/* AI分析結果 */}
                <div className="bg-gradient-to-r from-emerald-50 to-emerald-100 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="text-2xl">🤖</span>
                    <span className="font-bold text-emerald-700">AI相場診断</span>
                    {isPeakSeason() && (
                      <span className="px-2 py-0.5 bg-red-100 text-red-600 rounded-full text-xs font-medium">
                        🔥 繁忙期
                      </span>
                    )}
                  </div>

                  {/* 推奨価格 */}
                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div className="bg-white rounded-lg p-3 text-center">
                      <p className="text-xs text-gray-500 mb-1">通常期</p>
                      <p className="font-bold text-emerald-600">
                        ¥{selectedProperty.analysis.pricing.normal.min.toLocaleString()}
                        <span className="text-gray-400 mx-1">〜</span>
                        ¥{selectedProperty.analysis.pricing.normal.max.toLocaleString()}
                      </p>
                    </div>
                    <div className={`rounded-lg p-3 text-center ${isPeakSeason() ? 'bg-red-50 ring-2 ring-red-200' : 'bg-white'}`}>
                      <p className="text-xs text-gray-500 mb-1">繁忙期(7-9月等)</p>
                      <p className={`font-bold ${isPeakSeason() ? 'text-red-600' : 'text-amber-600'}`}>
                        ¥{selectedProperty.analysis.pricing.peak.min.toLocaleString()}
                        <span className="text-gray-400 mx-1">〜</span>
                        ¥{selectedProperty.analysis.pricing.peak.max.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="bg-white rounded-lg p-3 text-center mb-3">
                    <p className="text-xs text-gray-500 mb-1">緊急対応（当日）</p>
                    <p className="font-bold text-gray-700">
                      上記 + ¥{selectedProperty.analysis.pricing.emergency.surcharge.toLocaleString()}
                    </p>
                  </div>

                  {/* 推定作業時間 */}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-600">推定清掃時間</span>
                    <span className="font-medium text-gray-800">
                      {selectedProperty.analysis.estimatedCleaningTime}
                    </span>
                  </div>
                </div>

                {/* リアルタイム市場価格 */}
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl p-4 border border-blue-200">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xl">📊</span>
                      <span className="font-bold text-blue-700">リアルタイム市場価格</span>
                      {isFetchingLivePrice && (
                        <span className="animate-spin text-sm">⏳</span>
                      )}
                    </div>
                    {selectedProperty.liveMarketPrice && (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        selectedProperty.liveMarketPrice.confidence >= 0.7
                          ? 'bg-green-100 text-green-700'
                          : selectedProperty.liveMarketPrice.confidence >= 0.4
                          ? 'bg-yellow-100 text-yellow-700'
                          : 'bg-gray-100 text-gray-600'
                      }`}>
                        信頼度: {Math.round(selectedProperty.liveMarketPrice.confidence * 100)}%
                      </span>
                    )}
                  </div>

                  {selectedProperty.liveMarketPrice ? (
                    <>
                      <div className="bg-white rounded-lg p-4 text-center mb-3">
                        <p className="text-xs text-gray-500 mb-1">現在の市場適正価格</p>
                        <p className="text-3xl font-bold text-blue-600">
                          ¥{selectedProperty.liveMarketPrice.adjustedPrice.toLocaleString()}
                        </p>
                        <p className="text-sm text-gray-500 mt-1">
                          ¥{selectedProperty.liveMarketPrice.priceRange.min.toLocaleString()}
                          <span className="mx-1">〜</span>
                          ¥{selectedProperty.liveMarketPrice.priceRange.max.toLocaleString()}
                        </p>
                      </div>

                      {/* 調整情報 */}
                      {selectedProperty.liveMarketPrice.adjustmentFactor !== 1.0 && (
                        <div className={`text-sm p-2 rounded-lg mb-2 ${
                          selectedProperty.liveMarketPrice.adjustmentFactor < 1
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-green-50 text-green-700'
                        }`}>
                          {selectedProperty.liveMarketPrice.adjustmentFactor < 1 ? '📉' : '📈'}
                          {' '}AI基準価格 ¥{selectedProperty.liveMarketPrice.basePrice.toLocaleString()} から
                          {selectedProperty.liveMarketPrice.adjustmentFactor < 1
                            ? ` ${Math.round((1 - selectedProperty.liveMarketPrice.adjustmentFactor) * 100)}%下方調整`
                            : ` ${Math.round((selectedProperty.liveMarketPrice.adjustmentFactor - 1) * 100)}%上方調整`
                          }
                        </div>
                      )}

                      <p className="text-xs text-blue-600">
                        💡 {selectedProperty.liveMarketPrice.recommendation}
                      </p>

                      <p className="text-xs text-gray-400 text-center mt-2">
                        {selectedProperty.liveMarketPrice.sampleCount}件の取引データに基づく
                        {selectedProperty.liveMarketPrice.seasonType === 'peak' ? ' | 🔥 繁忙期価格' : ''}
                      </p>
                    </>
                  ) : (
                    <div className="text-center py-4 text-gray-400">
                      <p className="animate-pulse">市場価格を取得中...</p>
                    </div>
                  )}
                </div>

                {/* エリア相場（従来のデータ - 参考用） */}
                {selectedProperty.areaStats && selectedProperty.areaStats.count > 0 && !selectedProperty.liveMarketPrice && (
                  <div className="bg-emerald-50 rounded-xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xl">📈</span>
                        <span className="font-bold text-emerald-700">エリア相場（直近30日）</span>
                      </div>
                      <button
                        onClick={() => handleRefresh(selectedProperty)}
                        disabled={isRefreshing}
                        className="text-emerald-500 text-sm hover:underline disabled:opacity-50"
                      >
                        {isRefreshing ? '更新中...' : '🔄 更新'}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <p className="text-xs text-gray-500">最低</p>
                        <p className="font-bold text-emerald-600">
                          ¥{selectedProperty.areaStats.min.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">平均</p>
                        <p className="font-bold text-emerald-700 text-lg">
                          ¥{selectedProperty.areaStats.avg.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500">最高</p>
                        <p className="font-bold text-emerald-600">
                          ¥{selectedProperty.areaStats.max.toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-emerald-500 text-center mt-2">
                      {selectedProperty.areaStats.count}件の実績データ
                    </p>
                  </div>
                )}

                {/* AIコメント */}
                {selectedProperty.analysis.recommendation && (
                  <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
                    <p className="text-sm text-yellow-800">
                      💡 {selectedProperty.analysis.recommendation}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 保存済み物件一覧 */}
          {savedProperties.length > 0 && (
            <div>
              <h3 className="font-bold text-gray-700 mb-3">📁 保存済み物件</h3>
              <div className="space-y-2">
                {savedProperties.map((property) => (
                  <button
                    key={property.id}
                    onClick={() => handleSelectProperty(property)}
                    className={`w-full p-3 rounded-xl text-left transition-all ${
                      selectedProperty?.id === property.id
                        ? 'bg-emerald-100 border-2 border-emerald-300'
                        : 'bg-gray-50 border border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {property.photos && property.photos[0] && (
                        <img
                          src={property.photos[0]}
                          alt=""
                          className="w-12 h-12 rounded-lg object-cover"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-gray-800 truncate">
                          {property.title || 'タイトル不明'}
                        </p>
                        <p className="text-sm text-emerald-600">
                          ¥{property.analysis.pricing.normal.min.toLocaleString()}〜
                        </p>
                      </div>
                      <span className="text-gray-400">→</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ローディング */}
          {isLoadingProperties && (
            <div className="text-center py-8">
              <div className="animate-spin text-3xl mb-2">⏳</div>
              <p className="text-gray-500">読み込み中...</p>
            </div>
          )}

          {/* 空状態 */}
          {!isLoadingProperties && savedProperties.length === 0 && !selectedProperty && (
            <div className="text-center py-8 text-gray-400">
              <p className="text-4xl mb-3">🏠</p>
              <p>AirbnbのURLを入力して</p>
              <p>清掃相場を診断しましょう</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
