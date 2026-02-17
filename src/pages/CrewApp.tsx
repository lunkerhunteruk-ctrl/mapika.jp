import { useState, useCallback, useEffect, useMemo } from 'react';
import { useLiff } from '@/hooks/useLiff';
import { useOpenTasks } from '@/hooks/useTasks';
import { TaskMap } from '@/components/map';
import { TaskDetailDrawer } from '@/components/TaskDetailDrawer';
import { TaskWorkflow } from '@/components/crew/TaskWorkflow';
import {
  PriceRatingBadge,
  PRICE_RATING_FILTER_OPTIONS,
  getPriceRatingInfo,
  type PriceRatingLevel,
} from '@/components/crew/PriceRating';
import type { TaskForMap } from '@/types';
import { createStripeAccount, createStripeAccountLink } from '@/lib/functions';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { User } from '@/types/schema';

// 2点間の距離を計算（km）- Haversine formula
function calculateDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371; // 地球の半径（km）
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// 半径オプション
const RADIUS_OPTIONS = [
  { value: 1, label: '1km' },
  { value: 3, label: '3km' },
  { value: 5, label: '5km' },
  { value: 10, label: '10km' },
  { value: 0, label: '全て' },
];

// デモ用のモックタスク（Firestoreに接続前に表示確認用）
// priceRating: 1-5（1=相場より低い、5=絶好の条件）
const MOCK_TASKS: TaskForMap[] = [
  {
    id: 'demo-1',
    propertyId: 'prop-1',
    hostId: 'host-1',
    status: 'open',
    pricing: { model: 'fixed', amount: 9000, currency: 'jpy', estimated_hours: 2 },
    is_emergency: true,
    requires_photo_report: true,
    geo: { lat: 35.6812, lng: 139.7671 },
    assignedCrewId: null,
    matchedAt: null,
    scheduledDate: { seconds: Date.now() / 1000 + 86400 } as any,
    checkoutTime: '10:00',
    notes: '緊急！本日中に対応お願いします',
    repostedCount: 1,
    createdAt: { seconds: Date.now() / 1000 } as any,
    updatedAt: { seconds: Date.now() / 1000 } as any,
    marketAverage: 6000,
    priceRating: 5, // 絶好の条件！
  },
  {
    id: 'demo-2',
    propertyId: 'prop-2',
    hostId: 'host-1',
    status: 'open',
    pricing: { model: 'fixed', amount: 7500, currency: 'jpy', estimated_hours: 3 },
    is_emergency: false,
    requires_photo_report: false,
    geo: { lat: 35.6595, lng: 139.7005 },
    assignedCrewId: null,
    matchedAt: null,
    scheduledDate: { seconds: Date.now() / 1000 + 172800 } as any,
    checkoutTime: '11:00',
    repostedCount: 0,
    createdAt: { seconds: Date.now() / 1000 } as any,
    updatedAt: { seconds: Date.now() / 1000 } as any,
    marketAverage: 6500,
    priceRating: 4, // 好条件
  },
  {
    id: 'demo-3',
    propertyId: 'prop-3',
    hostId: 'host-2',
    status: 'open',
    pricing: { model: 'fixed', amount: 6000, currency: 'jpy', estimated_hours: 2.5 },
    is_emergency: false,
    requires_photo_report: false,
    geo: { lat: 35.6896, lng: 139.6917 },
    assignedCrewId: null,
    matchedAt: null,
    scheduledDate: { seconds: Date.now() / 1000 + 259200 } as any,
    checkoutTime: '10:30',
    notes: 'ベッドメイキングも含みます',
    repostedCount: 0,
    createdAt: { seconds: Date.now() / 1000 } as any,
    updatedAt: { seconds: Date.now() / 1000 } as any,
    marketAverage: 6000,
    priceRating: 3, // 適正価格
  },
  {
    id: 'demo-4',
    propertyId: 'prop-4',
    hostId: 'host-3',
    status: 'open',
    pricing: { model: 'fixed', amount: 4500, currency: 'jpy', estimated_hours: 2 },
    is_emergency: false,
    requires_photo_report: false,
    geo: { lat: 35.6762, lng: 139.6503 },
    assignedCrewId: null,
    matchedAt: null,
    scheduledDate: { seconds: Date.now() / 1000 + 345600 } as any,
    checkoutTime: '10:00',
    repostedCount: 0,
    createdAt: { seconds: Date.now() / 1000 } as any,
    updatedAt: { seconds: Date.now() / 1000 } as any,
    marketAverage: 5500,
    priceRating: 2, // 経験重視
  },
  {
    id: 'demo-5',
    propertyId: 'prop-5',
    hostId: 'host-4',
    status: 'open',
    pricing: { model: 'fixed', amount: 3500, currency: 'jpy', estimated_hours: 1.5 },
    is_emergency: false,
    requires_photo_report: false,
    geo: { lat: 35.6580, lng: 139.7016 },
    assignedCrewId: null,
    matchedAt: null,
    scheduledDate: { seconds: Date.now() / 1000 + 432000 } as any,
    checkoutTime: '11:00',
    notes: '小さめのワンルームです',
    repostedCount: 0,
    createdAt: { seconds: Date.now() / 1000 } as any,
    updatedAt: { seconds: Date.now() / 1000 } as any,
    marketAverage: 5000,
    priceRating: 1, // お手伝い案件
  },
];

type TabType = 'map' | 'tasks' | 'profile';

export function CrewApp() {
  const { isReady, isLoggedIn, profile, login, logout, error } = useLiff('crew');
  const { tasks: firestoreTasks, loading: tasksLoading } = useOpenTasks();

  const [selectedTask, setSelectedTask] = useState<TaskForMap | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('map');
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [selectedRadius, setSelectedRadius] = useState<number>(5); // デフォルト5km
  const [selectedRating, setSelectedRating] = useState<number>(0); // 0=すべて、1-5=その評価以上
  const [isLocating, setIsLocating] = useState(false);
  const [workflowTask, setWorkflowTask] = useState<TaskForMap | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [stripeAccountId, setStripeAccountId] = useState<string | null>(null);
  const [isSettingUpStripe, setIsSettingUpStripe] = useState(false);

  // 位置情報取得
  useEffect(() => {
    if (isLoggedIn && !userLocation) {
      setIsLocating(true);
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
          setIsLocating(false);
        },
        (err) => {
          console.warn('位置情報取得エラー:', err);
          setIsLocating(false);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }
  }, [isLoggedIn, userLocation]);

  // Stripe Account ID取得
  useEffect(() => {
    if (!profile?.userId) return;

    const fetchStripeAccount = async () => {
      try {
        const userDoc = await getDoc(doc(db, 'users', profile.userId));
        if (userDoc.exists()) {
          const userData = userDoc.data() as User;
          setStripeAccountId(userData.stripeAccountId || null);
        }
      } catch (error) {
        console.error('Failed to fetch Stripe account:', error);
      }
    };

    fetchStripeAccount();
  }, [profile?.userId]);

  // Firestoreタスクがあればそれを、なければモックを使用
  const allTasks = firestoreTasks.length > 0 ? firestoreTasks : MOCK_TASKS;

  // フィルタリング（距離 + 報酬評価）
  const { tasks, nearbyCount, totalCount, ratingCounts } = useMemo(() => {
    // まず評価ごとのカウントを計算
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    allTasks.forEach((task) => {
      const rating = task.priceRating || 3;
      counts[rating]++;
    });

    let filtered = allTasks;

    // 距離フィルター
    if (userLocation && selectedRadius > 0) {
      filtered = filtered.filter((task) => {
        const distance = calculateDistance(
          userLocation.lat,
          userLocation.lng,
          task.geo.lat,
          task.geo.lng
        );
        return distance <= selectedRadius;
      });
    }

    // 評価フィルター（選択した評価以上のみ表示）
    if (selectedRating > 0) {
      filtered = filtered.filter((task) => {
        const rating = task.priceRating || 3;
        return rating >= selectedRating;
      });
    }

    return {
      tasks: filtered,
      nearbyCount: filtered.length,
      totalCount: allTasks.length,
      ratingCounts: counts,
    };
  }, [allTasks, userLocation, selectedRadius, selectedRating]);

  const handleTaskClick = useCallback((task: TaskForMap) => {
    setSelectedTask(task);
    setIsDrawerOpen(true);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    // アニメーション後にタスクをクリア
    setTimeout(() => setSelectedTask(null), 300);
  }, []);

  // Stripe Connect設定
  const handleSetupStripe = useCallback(async () => {
    if (!profile?.userId) return;

    setIsSettingUpStripe(true);
    try {
      let accountId = stripeAccountId;

      // 1. Stripe Accountがなければ作成
      if (!accountId) {
        const result = await createStripeAccount(
          profile.userId,
          profile.userId + '@mapika.jp' // 仮のメールアドレス
        );
        accountId = result.accountId;
        setStripeAccountId(accountId);
      }

      // 2. Onboarding Link作成
      const returnUrl = window.location.origin + '/crew';
      const refreshUrl = window.location.origin + '/crew';

      const linkResult = await createStripeAccountLink(
        accountId,
        returnUrl,
        refreshUrl
      );

      // 3. Stripe Onboarding画面へ遷移
      window.location.href = linkResult.url;
    } catch (error) {
      console.error('Stripe setup failed:', error);
      alert('報酬受取設定の開始に失敗しました。もう一度お試しください。');
    } finally {
      setIsSettingUpStripe(false);
    }
  }, [profile, stripeAccountId]);

  const handleApply = useCallback((taskId: string) => {
    // TODO: Firestore更新処理
    console.log('[CrewApp] Apply to task:', taskId);
    alert(`案件 ${taskId} に応募しました！（デモ）`);
    handleCloseDrawer();
  }, [handleCloseDrawer]);

  // 作業開始（マッチング済みのタスク）
  const handleStartWork = useCallback((task: TaskForMap) => {
    setWorkflowTask(task);
    handleCloseDrawer();
  }, [handleCloseDrawer]);

  // 清掃完了
  // CleaningCompletionFlowが内部で全ての処理（写真アップロード、AI評価、決済処理）を実行するため、
  // ここではworkflowを閉じるだけでOK
  const handleCleaningComplete = useCallback(() => {
    console.log('[CrewApp] Cleaning completed');
    setWorkflowTask(null);
  }, []);

  // 初期化中
  if (!isReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-500 border-t-transparent mx-auto mb-4" />
          <p className="text-gray-600">読み込み中...</p>
        </div>
      </div>
    );
  }

  // エラー
  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <div className="text-center">
          <div className="text-red-500 text-5xl mb-4">
            <svg className="w-12 h-12 mx-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-gray-800 mb-2">初期化エラー</h2>
          <p className="text-gray-600 mb-4">{error.message}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-[#00BF00] text-white rounded-lg hover:bg-[#00A000]"
          >
            再読み込み
          </button>
        </div>
      </div>
    );
  }

  // 未ログイン
  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-500 to-blue-600 p-4">
        <div className="text-center text-white">
          <h1 className="text-4xl font-bold mb-2">Mapika</h1>
          <p className="text-lg text-white/80 mb-8">Crew App</p>
          <button
            onClick={login}
            className="px-8 py-4 bg-white text-[#00BF00] font-bold rounded-xl shadow-lg hover:shadow-xl transition-shadow"
          >
            LINEでログイン
          </button>
        </div>
      </div>
    );
  }

  // ログイン済み - メイン画面
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between flex-shrink-0 safe-top">
        <div className="flex items-center gap-3">
          {profile?.pictureUrl && (
            <img
              src={profile.pictureUrl}
              alt={profile.displayName}
              className="w-10 h-10 rounded-full"
            />
          )}
          <div>
            <p className="font-bold text-gray-800">{profile?.displayName}</p>
            <p className="text-xs text-gray-500">Crew</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          ログアウト
        </button>
      </header>

      {/* Blue Info Bar (Map tab only) */}
      {activeTab === 'map' && (
        <div className="bg-[#3B82F6] px-4 py-3 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2 text-white">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
              <path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
            </svg>
            <span className="font-bold text-yellow-300 text-lg">{nearbyCount}件</span>
            <span className="text-sm">/ {totalCount}件中</span>
            {selectedRadius > 0 && (
              <span className="text-xs opacity-80">
                {selectedRadius}km以内
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setIsLocating(true);
                navigator.geolocation.getCurrentPosition(
                  (pos) => {
                    setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                    setIsLocating(false);
                  },
                  () => setIsLocating(false),
                  { enableHighAccuracy: true, timeout: 5000 }
                );
              }}
              disabled={isLocating}
              className="px-4 py-2 bg-white/20 hover:bg-white/30 rounded-full text-white text-sm flex items-center gap-1 transition-colors disabled:opacity-50"
            >
              {isLocating ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                </svg>
              )}
              場所
            </button>
            <button
              onClick={() => setShowFilters(!showFilters)}
              className="px-4 py-2 bg-white/20 hover:bg-white/30 rounded-full text-white text-sm flex items-center gap-1 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"/>
              </svg>
              フィルター
            </button>
          </div>
        </div>
      )}

      {/* Filter Panel (below blue bar when active) */}
      {activeTab === 'map' && showFilters && (
        <div className="bg-white border-b shadow-sm flex-shrink-0">
          <div className="px-4 py-3 space-y-3">
            {/* 案件数表示 */}
            <div className="text-sm">
              <span className="font-bold text-[#00BF00]">{nearbyCount}件</span>
              <span className="text-gray-500"> の案件</span>
              <span className="text-xs text-gray-400 ml-2">
                {selectedRadius > 0 ? `${selectedRadius}km以内` : '全エリア'}
                {selectedRating > 0 && ` / ★${selectedRating}以上`}
              </span>
            </div>

            {/* 距離フィルター */}
            <div>
              <p className="text-xs text-gray-500 mb-1">📍 距離</p>
              <div className="flex gap-1 flex-wrap">
                {RADIUS_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setSelectedRadius(option.value)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                      selectedRadius === option.value
                        ? 'bg-[#00BF00] text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 報酬評価フィルター */}
            <div>
              <p className="text-xs text-gray-500 mb-1 flex items-center gap-1">
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                報酬の魅力度
              </p>
              <div className="flex gap-1 flex-wrap">
                {PRICE_RATING_FILTER_OPTIONS.map((option) => {
                  const count = option.value === 0
                    ? totalCount
                    : Object.entries(ratingCounts)
                        .filter(([k]) => Number(k) >= option.value)
                        .reduce((sum, [, v]) => sum + v, 0);
                  return (
                    <button
                      key={option.value}
                      onClick={() => setSelectedRating(option.value)}
                      className={`px-2 py-1 rounded-full text-xs font-medium transition-all flex items-center gap-1 ${
                        selectedRating === option.value
                          ? 'bg-[#00BF00] text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}
                    >
                      {option.value > 0 && (
                        <span className="flex items-center gap-0.5">
                          {Array.from({ length: option.value }).map((_, i) => (
                            <svg key={i} className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                            </svg>
                          ))}
                        </span>
                      )}
                      <span>{option.label}</span>
                      <span className="opacity-60">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* フィルターリセット */}
            {(selectedRadius !== 5 || selectedRating > 0) && (
              <button
                onClick={() => {
                  setSelectedRadius(5);
                  setSelectedRating(0);
                }}
                className="text-xs text-gray-500 hover:text-gray-700 underline"
              >
                フィルターをリセット
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 relative overflow-hidden h-full">
        {activeTab === 'map' && (
          <div className="w-full h-full">
            <TaskMap
              tasks={tasks}
              onTaskClick={handleTaskClick}
              loading={tasksLoading}
              userLocation={userLocation}
            />
          </div>
        )}

        {activeTab === 'tasks' && (
          <div className="p-4 space-y-3 overflow-y-auto h-full">
            <h2 className="font-bold text-lg text-gray-800">募集中の案件</h2>
            {tasks.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <svg className="w-16 h-16 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"/>
                </svg>
                <p>現在募集中の案件はありません</p>
              </div>
            ) : (
              tasks.map((task) => {
                const rating = task.priceRating || 3;
                const ratingInfo = getPriceRatingInfo(rating as PriceRatingLevel);
                return (
                  <button
                    key={task.id}
                    onClick={() => handleTaskClick(task)}
                    className={`
                      w-full p-4 rounded-xl text-left shadow-sm transition-all
                      ${task.is_emergency
                        ? 'bg-red-50 border-2 border-red-200'
                        : rating >= 4
                          ? `${ratingInfo.bgColor} border-2 ${ratingInfo.borderColor}`
                          : 'bg-white border border-gray-100'
                      }
                    `}
                  >
                    {/* 上段: 緊急/通常 + 報酬額 */}
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex items-center gap-2">
                        <span className={`
                          px-2 py-0.5 rounded-full text-xs font-medium
                          ${task.is_emergency
                            ? 'bg-red-100 text-red-700'
                            : 'bg-blue-100 text-blue-700'
                          }
                        `}>
                          {task.is_emergency ? (
                            <span className="flex items-center gap-0.5">
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                              緊急
                            </span>
                          ) : (
                            <span className="flex items-center gap-0.5">
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg>
                              通常
                            </span>
                          )}
                        </span>
                      </div>
                      <span className="font-bold text-gray-800 text-lg">
                        ¥{task.pricing.amount.toLocaleString()}
                      </span>
                    </div>

                    {/* 中段: 報酬評価バッジ */}
                    <div className="flex items-center justify-between mb-2">
                      <PriceRatingBadge level={rating as PriceRatingLevel} size="sm" />
                      {task.marketAverage && (
                        <span className="text-xs text-gray-400">
                          相場 ¥{task.marketAverage.toLocaleString()}
                        </span>
                      )}
                    </div>

                    {/* 下段: チェックアウト時間 + メモ */}
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-gray-600">
                        {task.checkoutTime} チェックアウト
                      </p>
                    </div>
                    {task.notes && (
                      <p className="text-xs text-gray-400 mt-1 truncate">
                        {task.notes}
                      </p>
                    )}

                    {/* 高評価案件のハイライトメッセージ */}
                    {rating === 5 && (
                      <div className="mt-2 pt-2 border-t border-amber-200">
                        <p className="text-xs font-medium text-amber-600 flex items-center gap-1">
                          <span>🔥</span>
                          <span>相場より大幅に高い報酬！早い者勝ち！</span>
                        </p>
                      </div>
                    )}
                    {rating === 4 && (
                      <div className="mt-2 pt-2 border-t border-emerald-200">
                        <p className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                          <span>✨</span>
                          <span>相場より高めの好条件です</span>
                        </p>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="p-4 space-y-4">
            <div className="bg-white rounded-xl p-6 shadow-sm text-center">
              {profile?.pictureUrl && (
                <img
                  src={profile.pictureUrl}
                  alt={profile.displayName}
                  className="w-20 h-20 rounded-full mx-auto mb-4"
                />
              )}
              <h2 className="text-xl font-bold text-gray-800">
                {profile?.displayName}
              </h2>
              <p className="text-gray-500 text-sm">Crew</p>
            </div>

            <div className="bg-white rounded-xl p-4 shadow-sm">
              <h3 className="font-medium text-gray-800 mb-3">統計</h3>
              <div className="grid grid-cols-3 gap-4 text-center">
                <div>
                  <p className="text-2xl font-bold text-blue-500">0</p>
                  <p className="text-xs text-gray-500">完了案件</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-yellow-500">-</p>
                  <p className="text-xs text-gray-500">評価</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-emerald-500">¥0</p>
                  <p className="text-xs text-gray-500">今月の収入</p>
                </div>
              </div>
            </div>

            {/* Stripe Connect設定 */}
            <div className={`rounded-xl p-4 shadow-sm border-2 ${
              stripeAccountId
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-yellow-50 border-yellow-200'
            }`}>
              <div className="flex items-start gap-3">
                <span className="text-2xl">
                  {stripeAccountId ? (
                    <svg className="w-6 h-6 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  ) : (
                    <svg className="w-6 h-6 text-yellow-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                  )}
                </span>
                <div className="flex-1">
                  <h3 className="font-bold text-gray-800 mb-1">
                    {stripeAccountId ? '報酬受取設定 完了' : '報酬受取設定が必要です'}
                  </h3>
                  <p className="text-sm text-gray-600 mb-3">
                    {stripeAccountId
                      ? '案件に応募できます。報酬は銀行口座に振り込まれます。'
                      : '案件に応募するには、報酬を受け取る銀行口座の設定が必要です。'}
                  </p>
                  {!stripeAccountId && (
                    <button
                      onClick={handleSetupStripe}
                      disabled={isSettingUpStripe}
                      className="w-full py-3 bg-[#00BF00] text-white font-bold rounded-lg hover:bg-[#00A000] disabled:opacity-50"
                    >
                      {isSettingUpStripe ? '処理中...' : '今すぐ設定する（3分で完了）'}
                    </button>
                  )}
                  {stripeAccountId && (
                    <button
                      onClick={handleSetupStripe}
                      disabled={isSettingUpStripe}
                      className="w-full py-2 bg-emerald-100 text-emerald-700 font-medium rounded-lg hover:bg-emerald-200"
                    >
                      設定を確認・更新
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl p-4 shadow-sm">
              <h3 className="font-medium text-gray-800 mb-3">設定</h3>
              <div className="space-y-2">
                <button className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg">
                  プロフィール編集
                </button>
                <button className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg">
                  対応可能オプション
                </button>
                <button className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg">
                  通知設定
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Navigation (hidden when workflow is active) */}
      {!workflowTask && (
      <nav className="bg-white border-t border-gray-200 px-4 py-2 flex-shrink-0 safe-bottom">
        <div className="flex justify-around">
          <button
            onClick={() => setActiveTab('map')}
            className={`flex flex-col items-center py-2 px-4 ${
              activeTab === 'map' ? 'text-blue-500' : 'text-gray-400'
            }`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"/>
            </svg>
            <span className="text-xs mt-1">マップ</span>
          </button>
          <button
            onClick={() => setActiveTab('tasks')}
            className={`flex flex-col items-center py-2 px-4 ${
              activeTab === 'tasks' ? 'text-blue-500' : 'text-gray-400'
            }`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"/>
            </svg>
            <span className="text-xs mt-1">案件</span>
          </button>
          <button
            onClick={() => setActiveTab('profile')}
            className={`flex flex-col items-center py-2 px-4 ${
              activeTab === 'profile' ? 'text-blue-500' : 'text-gray-400'
            }`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
            </svg>
            <span className="text-xs mt-1">マイページ</span>
          </button>
        </div>
      </nav>
      )}

      {/* Task Detail Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        onApply={handleApply}
        currentUserId={profile?.userId}
        userRole="crew"
        stripeAccountId={stripeAccountId}
        onStartWork={handleStartWork}
      />

      {/* Task Workflow (作業中) */}
      {workflowTask && (
        <TaskWorkflow
          task={workflowTask}
          crewId={profile?.userId || ''}
          propertyName={workflowTask.propertyName || '物件名未設定'}
          propertyPhotoUrl={workflowTask.photoUrl}
          onClose={() => setWorkflowTask(null)}
          onComplete={handleCleaningComplete}
        />
      )}
    </div>
  );
}
