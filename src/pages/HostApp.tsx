import { useState, useCallback, useEffect } from 'react';
import { useLiff } from '@/hooks/useLiff';
import { Drawer } from '@/components/ui/Drawer';
import { PropertyForm } from '@/components/host/PropertyForm';
import { TaskCreateForm, type TaskFormData } from '@/components/host/TaskCreateForm';
import { PriceAnalyzer } from '@/components/host/PriceAnalyzer';
import {
  PropertyStatusDemo,
  type PropertyStatus,
} from '@/components/host/PropertyStatusCard';
import type { Property, CreateInput } from '@/types';
import { collection, addDoc, getDoc, doc, GeoPoint, Timestamp, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useHostTasks } from '@/hooks/useTasks';

// デモ用のモック物件（ステータス付き）
// @ts-ignore - Kept for future reference
const MOCK_PROPERTIES: Array<{
  id: string;
  name: string;
  taskCount: number;
  status: PropertyStatus;
  image?: string;
  nextCheckIn?: string;
  nextCheckOut?: string;
  guestName?: string;
  crewName?: string;
  startedAt?: string;
}> = [
  {
    id: 'prop-1',
    name: 'オーシャンビュー恩納村',
    taskCount: 3,
    status: 'cleaning_waiting',
    image: 'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=200',
    nextCheckIn: '15:00',
  },
  {
    id: 'prop-2',
    name: 'サンセットテラス北谷',
    taskCount: 1,
    status: 'cleaning_in_progress',
    image: 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=200',
    crewName: '田中',
    startedAt: '10:30',
  },
  {
    id: 'prop-3',
    name: 'リゾートヴィラ読谷',
    taskCount: 2,
    status: 'cleaning_done',
    image: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?w=200',
    nextCheckIn: '14:00',
  },
  {
    id: 'prop-4',
    name: 'シーサイドコンド那覇',
    taskCount: 0,
    status: 'vacant',
    image: 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=200',
  },
  {
    id: 'prop-5',
    name: 'プレミアムスイート宜野湾',
    taskCount: 5,
    status: 'fully_booked',
    image: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?w=200',
  },
  {
    id: 'prop-6',
    name: 'ガーデンテラス糸満',
    taskCount: 2,
    status: 'partially_booked',
    image: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?w=200',
  },
  {
    id: 'prop-7',
    name: 'ビーチフロント瀬底',
    taskCount: 1,
    status: 'guest_staying',
    image: 'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?w=200',
    guestName: '山田様',
    nextCheckOut: '11:00',
  },
];

// デモ用のモックタスク
// @ts-ignore - Kept for future reference
const MOCK_TASKS = [
  {
    id: 'task-1',
    propertyName: '渋谷アパートメント101',
    status: 'open',
    scheduledDate: '2024/01/20',
    amount: 5000,
    isEmergency: true,
  },
  {
    id: 'task-2',
    propertyName: '新宿マンション502',
    status: 'in_progress',
    scheduledDate: '2024/01/21',
    amount: 8000,
    crewName: '田中太郎',
  },
  {
    id: 'task-3',
    propertyName: '渋谷アパートメント101',
    status: 'completed',
    scheduledDate: '2024/01/19',
    amount: 5000,
  },
];

type TabType = 'home' | 'properties' | 'tasks' | 'settings';
type ModalType = 'property' | 'task' | null;

export function HostApp() {
  const { isReady, isLoggedIn, profile, login, logout, error } = useLiff('host');
  const [activeTab, setActiveTab] = useState<TabType>('home');
  const [activeModal, setActiveModal] = useState<ModalType>(null);
  const [properties, setProperties] = useState<Array<{ id: string; name: string; taskCount: number; status: PropertyStatus }>>([]);
  const [propertiesLoading, setPropertiesLoading] = useState(true);
  const [propertiesError, setPropertiesError] = useState<string | null>(null);
  const [showPriceAnalyzer, setShowPriceAnalyzer] = useState(false);
  const [showStatusDemo, setShowStatusDemo] = useState(false);

  // Fetch tasks from Firestore
  const { tasks: firestoreTasks } = useHostTasks(profile?.userId || '');

  // Fetch properties from Firestore
  useEffect(() => {
    if (!isLoggedIn || !profile?.userId) {
      setPropertiesLoading(false);
      return;
    }

    setPropertiesLoading(true);
    setPropertiesError(null);

    const q = query(
      collection(db, 'properties'),
      where('hostId', '==', profile.userId)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const propertyList = snapshot.docs.map((doc) => ({
          id: doc.id,
          name: doc.data().name || '無名の物件',
          taskCount: 0, // TODO: Count tasks for this property
          status: 'vacant' as PropertyStatus,
        }));
        setProperties(propertyList);
        setPropertiesLoading(false);
      },
      (err) => {
        console.error('Properties fetch error:', err);
        setPropertiesError('物件の読み込みに失敗しました');
        setPropertiesLoading(false);
      }
    );

    return () => unsubscribe();
  }, [isLoggedIn, profile?.userId]);

  // Refresh properties manually
  const refreshProperties = useCallback(() => {
    if (!profile?.userId) {
      alert('ユーザー情報が取得できません');
      return;
    }

    setPropertiesLoading(true);
    setPropertiesError(null);

    // Force re-fetch by toggling state
    const q = query(
      collection(db, 'properties'),
      where('hostId', '==', profile.userId)
    );

    onSnapshot(
      q,
      (snapshot) => {
        const propertyList = snapshot.docs.map((doc) => ({
          id: doc.id,
          name: doc.data().name || '無名の物件',
          taskCount: 0,
          status: 'vacant' as PropertyStatus,
        }));
        setProperties(propertyList);
        setPropertiesLoading(false);
      },
      (err) => {
        console.error('Properties refresh error:', err);
        setPropertiesError('物件の読み込みに失敗しました');
        setPropertiesLoading(false);
      }
    );
  }, [profile?.userId]);

  const handleAddProperty = useCallback(async (property: CreateInput<Property>) => {
    if (!profile?.userId) {
      alert('ユーザー情報が取得できません');
      return;
    }

    try {
      // Save property to Firestore
      const propertyData = {
        ...property,
        hostId: profile.userId,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };

      await addDoc(collection(db, 'properties'), propertyData);

      setActiveModal(null);
      alert('✅ 物件を登録しました！');
    } catch (error) {
      console.error('[HostApp] Add property failed:', error);
      alert('登録に失敗しました。もう一度お試しください。');
    }
  }, [profile]);

  const handleCreateTask = useCallback(async (data: TaskFormData) => {
    if (!profile?.userId) {
      alert('ユーザー情報が取得できません');
      return;
    }

    try {
      // 1. Get property details from Firestore
      const propertyDoc = await getDoc(doc(db, 'properties', data.propertyId));
      if (!propertyDoc.exists()) {
        alert('物件が見つかりません');
        return;
      }

      const propertyData = propertyDoc.data();
      const geoPoint = propertyData.location || new GeoPoint(35.6812, 139.7671); // Default: Tokyo

      // 2. Parse scheduled date
      const scheduledDateObj = new Date(data.scheduledDate + 'T' + data.checkoutTime);

      // 3. Create task in Firestore
      const taskData = {
        propertyId: data.propertyId,
        hostId: profile.userId,
        status: 'open',
        pricing: {
          model: data.pricingModel,
          amount: data.amount,
          currency: 'jpy',
          estimated_hours: data.estimatedHours,
        },
        is_emergency: data.isEmergency,
        geo: geoPoint,
        assignedCrewId: null,
        matchedAt: null,
        scheduledDate: Timestamp.fromDate(scheduledDateObj),
        checkoutTime: data.checkoutTime,
        notes: data.notes || '',
        repostedCount: 0,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };

      await addDoc(collection(db, 'tasks'), taskData);

      setActiveModal(null);
      alert('✅ 清掃依頼を作成しました！クルーのマップに表示されます。');
    } catch (error) {
      console.error('[HostApp] Create task failed:', error);
      alert('作成に失敗しました。もう一度お試しください。');
    }
  }, [profile]);

  const getStatusLabel = (status: string) => {
    const labels: Record<string, { text: string; color: string }> = {
      open: { text: '募集中', color: 'bg-blue-100 text-blue-700' },
      offered: { text: 'オファー中', color: 'bg-yellow-100 text-yellow-700' },
      in_progress: { text: '作業中', color: 'bg-purple-100 text-purple-700' },
      reviewing: { text: 'レビュー待ち', color: 'bg-orange-100 text-orange-700' },
      completed: { text: '完了', color: 'bg-gray-100 text-gray-500' },
    };
    return labels[status] || { text: status, color: 'bg-gray-100 text-gray-500' };
  };

  // 初期化中
  if (!isReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-emerald-500 border-t-transparent mx-auto mb-4" />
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
            className="px-4 py-2 bg-emerald-500 text-white rounded-lg"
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
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-emerald-500 to-emerald-600 p-4">
        <div className="text-center text-white">
          <h1 className="text-4xl font-bold mb-2">Mapika</h1>
          <p className="text-lg text-white/80 mb-8">Host App</p>
          <button
            onClick={login}
            className="px-8 py-4 bg-white text-emerald-600 font-bold rounded-xl shadow-lg hover:shadow-xl transition-shadow"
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
            <p className="text-xs text-emerald-600">Host</p>
          </div>
        </div>
        <button
          onClick={logout}
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          ログアウト
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto pb-20">
        {/* Home Tab */}
        {activeTab === 'home' && (
          <div className="p-4 space-y-4">
            {/* Stats Cards */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white rounded-xl p-4 shadow-sm">
                <p className="text-gray-500 text-sm">登録物件</p>
                <p className="text-3xl font-bold text-gray-800">{properties.length}</p>
              </div>
              <div className="bg-white rounded-xl p-4 shadow-sm">
                <p className="text-gray-500 text-sm">進行中タスク</p>
                <p className="text-3xl font-bold text-emerald-600">
                  {firestoreTasks.filter((t) => t.status !== 'completed').length}
                </p>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <h2 className="font-bold text-gray-800 mb-4">クイックアクション</h2>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setActiveModal('property')}
                  className="flex flex-col items-center p-4 bg-emerald-50 rounded-lg text-emerald-600 hover:bg-emerald-100 transition-colors"
                >
                  <svg className="w-8 h-8 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                  </svg>
                  <span className="text-sm font-medium">物件を追加</span>
                </button>
                <button
                  onClick={() => setActiveModal('task')}
                  className="flex flex-col items-center p-4 bg-blue-50 rounded-lg text-blue-600 hover:bg-blue-100 transition-colors"
                >
                  <span className="text-3xl mb-2">📝</span>
                  <span className="text-sm font-medium">清掃を依頼</span>
                </button>
              </div>
            </div>

            {/* Price Analyzer Banner */}
            <button
              onClick={() => setShowPriceAnalyzer(true)}
              className="w-full bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-xl p-4 shadow-sm text-white text-left hover:opacity-95 transition-opacity"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-bold text-lg flex items-center gap-1">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                    清掃相場診断
                  </p>
                  <p className="text-sm text-white/80">
                    AirbnbのURLを貼るだけで適正価格がわかる
                  </p>
                </div>
                <span className="text-2xl">→</span>
              </div>
            </button>

            {/* Recent Tasks */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <h2 className="font-bold text-gray-800 mb-4">最近のタスク</h2>
              {firestoreTasks.length === 0 ? (
                <div className="text-center py-8 text-gray-400">
                  <p className="text-4xl mb-2">📭</p>
                  <p>まだタスクはありません</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {firestoreTasks.slice(0, 5).map((task) => {
                    const status = getStatusLabel(task.status);
                    return (
                      <div
                        key={task.id}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-lg"
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            {task.is_emergency && (
                              <svg className="w-4 h-4 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                            )}
                            <p className="font-medium text-gray-800 text-sm">
                              {task.propertyName || '物件'}
                            </p>
                          </div>
                          <p className="text-xs text-gray-500">
                            {new Date(task.scheduledDate.seconds * 1000).toLocaleDateString('ja-JP')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-full text-xs ${status.color}`}>
                            {status.text}
                          </span>
                          <span className="text-sm font-bold text-gray-700">
                            ¥{task.pricing.amount.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Properties Tab */}
        {activeTab === 'properties' && (
          <div className="p-4 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-gray-800">登録物件</h2>
              <div className="flex gap-2">
                <button
                  onClick={refreshProperties}
                  disabled={propertiesLoading}
                  className="px-3 py-2 bg-blue-100 text-blue-600 text-xs font-medium rounded-lg hover:bg-blue-200 disabled:opacity-50 flex items-center gap-1"
                >
                  {propertiesLoading ? '⏳' : '🔄'} 更新
                </button>
                <button
                  onClick={() => setActiveModal('property')}
                  className="px-4 py-2 bg-emerald-500 text-white text-sm font-medium rounded-lg hover:bg-emerald-600"
                >
                  + 追加
                </button>
              </div>
            </div>

            {/* Loading State */}
            {propertiesLoading && properties.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-xl">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-emerald-500 border-t-transparent mx-auto mb-4" />
                <p className="text-gray-500">物件を読み込み中...</p>
              </div>
            ) : propertiesError ? (
              <div className="text-center py-12 bg-white rounded-xl">
                <div className="text-4xl mb-4 flex justify-center">
                  <svg className="w-10 h-10 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <p className="text-red-600 mb-4">{propertiesError}</p>
                <button
                  onClick={refreshProperties}
                  className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
                >
                  再読み込み
                </button>
              </div>
            ) : properties.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-xl">
                <div className="text-4xl mb-4 flex justify-center">
                  <svg className="w-10 h-10 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                  </svg>
                </div>
                <p className="text-gray-500 mb-4">物件を登録しましょう</p>
                <button
                  onClick={() => setActiveModal('property')}
                  className="px-6 py-2 bg-emerald-500 text-white rounded-lg"
                >
                  物件を追加
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {properties.map((property) => (
                  <div
                    key={property.id}
                    className="bg-white rounded-xl p-4 shadow-sm cursor-pointer hover:bg-gray-50"
                    onClick={() => {
                      // TODO: 物件詳細を開く
                      alert(`${property.name} を選択`);
                    }}
                  >
                    <h3 className="font-bold text-gray-800">{property.name}</h3>
                    <p className="text-sm text-gray-500 mt-1">
                      タスク数: {property.taskCount}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tasks Tab */}
        {activeTab === 'tasks' && (
          <div className="p-4 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-gray-800">タスク管理</h2>
              <button
                onClick={() => setActiveModal('task')}
                className="px-4 py-2 bg-blue-500 text-white text-sm font-medium rounded-lg"
              >
                + 新規依頼
              </button>
            </div>

            {/* Filter Tabs */}
            <div className="flex gap-2 overflow-x-auto hide-scrollbar">
              {['all', 'open', 'in_progress', 'completed'].map((filter) => (
                <button
                  key={filter}
                  className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap ${
                    filter === 'all'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {filter === 'all' ? 'すべて' :
                   filter === 'open' ? '募集中' :
                   filter === 'in_progress' ? '作業中' : '完了'}
                </button>
              ))}
            </div>

            {/* Task List */}
            <div className="space-y-3">
              {firestoreTasks.map((task) => {
                const status = getStatusLabel(task.status);
                return (
                  <div
                    key={task.id}
                    className={`bg-white rounded-xl p-4 shadow-sm border-l-4 ${
                      task.is_emergency ? 'border-red-500' : 'border-transparent'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          {task.is_emergency && <svg className="w-4 h-4 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>}
                          <h3 className="font-bold text-gray-800">{task.propertyName || '物件'}</h3>
                        </div>
                        <p className="text-sm text-gray-500">
                          {new Date(task.scheduledDate.seconds * 1000).toLocaleDateString('ja-JP')}
                        </p>
                      </div>
                      <span className={`px-3 py-1 rounded-full text-xs font-medium ${status.color}`}>
                        {status.text}
                      </span>
                    </div>

                    <div className="flex justify-between items-center">
                      <span className="text-lg font-bold text-gray-800">
                        ¥{task.pricing.amount.toLocaleString()}
                      </span>
                      {task.assignedCrewId && (
                        <span className="text-sm text-gray-500">
                          担当: クルー
                        </span>
                      )}
                    </div>

                    {task.status === 'in_progress' && (
                      <button className="w-full mt-3 py-2 bg-blue-50 text-blue-600 rounded-lg text-sm font-medium">
                        💬 チャットを開く
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Settings Tab */}
        {activeTab === 'settings' && (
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
              <p className="text-emerald-600 text-sm">Host</p>
            </div>

            <div className="bg-white rounded-xl shadow-sm divide-y divide-gray-100">
              <button className="w-full p-4 text-left text-gray-700 hover:bg-gray-50 flex justify-between items-center">
                <span>プロフィール編集</span>
                <span className="text-gray-400">→</span>
              </button>
              <button className="w-full p-4 text-left text-gray-700 hover:bg-gray-50 flex justify-between items-center">
                <span>通知設定</span>
                <span className="text-gray-400">→</span>
              </button>
              <button className="w-full p-4 text-left text-gray-700 hover:bg-gray-50 flex justify-between items-center">
                <span>お支払い設定</span>
                <span className="text-gray-400">→</span>
              </button>
              <button className="w-full p-4 text-left text-gray-700 hover:bg-gray-50 flex justify-between items-center">
                <span>ヘルプ・お問い合わせ</span>
                <span className="text-gray-400">→</span>
              </button>
            </div>

            <button
              onClick={logout}
              className="w-full p-4 bg-red-50 text-red-600 rounded-xl font-medium"
            >
              ログアウト
            </button>
          </div>
        )}
      </main>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-2 safe-bottom">
        <div className="flex justify-around">
          <button
            onClick={() => setActiveTab('home')}
            className={`flex flex-col items-center py-2 px-4 ${activeTab === 'home' ? 'text-emerald-500' : 'text-gray-400'}`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
            </svg>
            <span className="text-xs mt-1">ホーム</span>
          </button>
          <button
            onClick={() => setActiveTab('properties')}
            className={`flex flex-col items-center py-2 px-4 ${activeTab === 'properties' ? 'text-emerald-500' : 'text-gray-400'}`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
            </svg>
            <span className="text-xs mt-1">物件</span>
          </button>
          <button
            onClick={() => setActiveTab('tasks')}
            className={`flex flex-col items-center py-2 px-4 ${activeTab === 'tasks' ? 'text-emerald-500' : 'text-gray-400'}`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
            <span className="text-xs mt-1">タスク</span>
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`flex flex-col items-center py-2 px-4 ${activeTab === 'settings' ? 'text-emerald-500' : 'text-gray-400'}`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-xs mt-1">設定</span>
          </button>
        </div>
      </nav>

      {/* Property Form Modal */}
      <Drawer
        isOpen={activeModal === 'property'}
        onClose={() => setActiveModal(null)}
        title="物件を登録"
      >
        <div className="p-4">
          <PropertyForm
            onSubmit={handleAddProperty}
            onCancel={() => setActiveModal(null)}
            userId={profile?.userId || 'anonymous'}
          />
        </div>
      </Drawer>

      {/* Task Create Modal */}
      <Drawer
        isOpen={activeModal === 'task'}
        onClose={() => setActiveModal(null)}
        title="清掃を依頼"
      >
        <div className="p-4">
          <TaskCreateForm
            properties={properties}
            onSubmit={handleCreateTask}
            onCancel={() => setActiveModal(null)}
          />
        </div>
      </Drawer>

      {/* Price Analyzer Modal */}
      {showPriceAnalyzer && (
        <PriceAnalyzer
          hostId={profile?.userId || ''}
          onClose={() => setShowPriceAnalyzer(false)}
        />
      )}

      {/* Status Demo Modal */}
      {showStatusDemo && (
        <div className="fixed inset-0 z-50">
          <button
            onClick={() => setShowStatusDemo(false)}
            className="absolute top-4 right-4 z-10 w-10 h-10 bg-white rounded-full shadow-lg flex items-center justify-center text-gray-600 hover:bg-gray-100"
          >
            ×
          </button>
          <PropertyStatusDemo />
        </div>
      )}
    </div>
  );
}
