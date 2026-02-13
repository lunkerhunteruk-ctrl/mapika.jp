import { useState, useCallback, useEffect, useMemo } from 'react';
import { TaskMap } from '@/components/map';
import { TaskDetailDrawer } from '@/components/TaskDetailDrawer';
import { TaskWorkflow } from '@/components/crew/TaskWorkflow';
import { RoleSelector } from '@/components/RoleSelector';
import {
  PriceRatingBadge,
  PRICE_RATING_FILTER_OPTIONS,
  getPriceRatingInfo,
  getPriceRatingFromAmount,
  type PriceRatingLevel,
} from '@/components/crew/PriceRating';
import { PropertyStatusDemo } from '@/components/host/PropertyStatusCard';
import { PriceAnalyzer } from '@/components/host/PriceAnalyzer';
import { liff } from '@/lib/liff';
import type { TaskForMap } from '@/types';
import type { CleaningReport } from '@/components/crew/CleaningReportForm';

// 2点間の距離を計算（km）- Haversine formula
function calculateDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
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

// 恩納村周辺の実在する物件をベースにしたデモタスク
// 座標はgeocoding.jpで取得した正確な値を使用
// 相場: 1LDK=5,000円、2LDK=7,000円、3LDK=9,000円、高級リゾート=+2,000円
const MOCK_TASKS_RAW = [
  // 1. ルネッサンスリゾート オキナワ周辺 - 山田エリア
  {
    id: 'demo-1',
    propertyId: 'prop-1',
    hostId: 'host-1',
    propertyName: 'ルネッサンス山田ヴィラ',
    address: '恩納村山田3425-2',
    geo: { lat: 26.435655, lng: 127.78776 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 15000, currency: 'jpy', estimated_hours: 3 },
    marketAverage: 11000,
    is_emergency: true,
    checkoutTime: '10:00',
    notes: '緊急！本日中に対応お願いします。高級ヴィラ3LDK、オーシャンビュー',
    rooms: 3,
  },
  // 2. カフーリゾートフチャク コンド・ホテル周辺 - 冨着エリア
  {
    id: 'demo-2',
    propertyId: 'prop-2',
    hostId: 'host-2',
    propertyName: 'カフーステイ冨着',
    address: '恩納村冨着志利福地原246-1',
    geo: { lat: 26.457642, lng: 127.811562 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 9000, currency: 'jpy', estimated_hours: 2 },
    marketAverage: 7000,
    is_emergency: false,
    checkoutTime: '11:00',
    notes: 'コンドミニアム2LDK、キッチン・洗濯機完備',
    rooms: 2,
  },
  // 3. ホテルモントレ沖縄周辺 - 冨着エリア
  {
    id: 'demo-3',
    propertyId: 'prop-3',
    hostId: 'host-3',
    propertyName: 'モントレビュー冨着',
    address: '恩納村字冨着1550-1',
    geo: { lat: 26.453748, lng: 127.805802 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 8000, currency: 'jpy', estimated_hours: 2 },
    marketAverage: 7000,
    is_emergency: false,
    checkoutTime: '10:30',
    notes: 'リゾートマンション2LDK、プール付き',
    rooms: 2,
  },
  // 4. シェラトン沖縄サンマリーナリゾート周辺
  {
    id: 'demo-4',
    propertyId: 'prop-4',
    hostId: 'host-4',
    propertyName: 'サンマリーナコンド',
    address: '恩納村冨着66-1',
    geo: { lat: 26.460894, lng: 127.811806 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 7000, currency: 'jpy', estimated_hours: 2 },
    marketAverage: 7000,
    is_emergency: false,
    checkoutTime: '11:00',
    notes: 'ビーチ徒歩3分の2LDK',
    rooms: 2,
  },
  // 5. 真栄田岬（青の洞窟）エリア
  {
    id: 'demo-5',
    propertyId: 'prop-5',
    hostId: 'host-5',
    propertyName: 'シャローズ真栄田',
    address: '恩納村真栄田3378-9',
    geo: { lat: 26.422867, lng: 127.742586 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 5500, currency: 'jpy', estimated_hours: 1.5 },
    marketAverage: 5000,
    is_emergency: false,
    checkoutTime: '10:00',
    notes: 'ダイビングスポット至近の1LDK',
    rooms: 1,
  },
  // 6. コーラルリゾートヴィラ沖縄恩納 - 前兼久エリア
  {
    id: 'demo-6',
    propertyId: 'prop-6',
    hostId: 'host-6',
    propertyName: 'コーラルヴィラ前兼久',
    address: '恩納村字前兼久523-11',
    geo: { lat: 26.450106, lng: 127.805234 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 6000, currency: 'jpy', estimated_hours: 2 },
    marketAverage: 7000,
    is_emergency: false,
    checkoutTime: '11:00',
    notes: 'オーシャンビュー2LDK、高台の絶景',
    rooms: 2,
  },
  // 7. ハレクラニ沖縄周辺 - 名嘉真エリア
  {
    id: 'demo-7',
    propertyId: 'prop-7',
    hostId: 'host-7',
    propertyName: 'ハレクラニビュー名嘉真',
    address: '恩納村名嘉真1967-1',
    geo: { lat: 26.526806, lng: 127.922645 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 12000, currency: 'jpy', estimated_hours: 2.5 },
    marketAverage: 11000,
    is_emergency: false,
    checkoutTime: '10:00',
    notes: '高級リゾートエリアの3LDK',
    rooms: 3,
  },
  // 8. ANAインターコンチネンタル万座ビーチリゾート周辺 - 瀬良垣エリア
  {
    id: 'demo-8',
    propertyId: 'prop-8',
    hostId: 'host-8',
    propertyName: '万座オーシャンテラス',
    address: '恩納村字瀬良垣2260',
    geo: { lat: 26.508983, lng: 127.858847 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 8500, currency: 'jpy', estimated_hours: 2 },
    marketAverage: 9000,
    is_emergency: false,
    checkoutTime: '10:30',
    notes: '万座毛が見える2LDK',
    rooms: 2,
  },
  // 9. ハイアットリージェンシー瀬良垣アイランド沖縄周辺
  {
    id: 'demo-9',
    propertyId: 'prop-9',
    hostId: 'host-9',
    propertyName: 'ハイアットビュー瀬良垣',
    address: '恩納村瀬良垣1108',
    geo: { lat: 26.512165, lng: 127.86893 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 4500, currency: 'jpy', estimated_hours: 1.5 },
    marketAverage: 7000,
    is_emergency: false,
    checkoutTime: '11:00',
    notes: '経験者歓迎、コンパクト1LDK',
    rooms: 1,
  },
  // 10. 沖縄かりゆしビーチリゾート周辺 - 名嘉真エリア
  {
    id: 'demo-10',
    propertyId: 'prop-10',
    hostId: 'host-10',
    propertyName: 'かりゆしコンド名嘉真',
    address: '恩納村名嘉真ヤーシ原2591-1',
    geo: { lat: 26.526478, lng: 127.930093 }, // geocoding.jp取得
    pricing: { model: 'fixed' as const, amount: 3500, currency: 'jpy', estimated_hours: 1 },
    marketAverage: 5000,
    is_emergency: false,
    checkoutTime: '10:00',
    notes: '初心者歓迎、お手伝い感覚でOK、1K',
    rooms: 1,
  },
];

// 相場に対する評価を自動計算してタスクを生成
const MOCK_TASKS: TaskForMap[] = MOCK_TASKS_RAW.map(task => ({
  id: task.id,
  propertyId: task.propertyId,
  hostId: task.hostId,
  status: 'open' as const,
  pricing: {
    model: 'fixed' as const,
    amount: task.pricing.amount,
    currency: 'jpy' as const,
    estimated_hours: task.pricing.estimated_hours,
  },
  is_emergency: task.is_emergency,
  geo: task.geo,
  assignedCrewId: null,
  matchedAt: null,
  scheduledDate: { seconds: Date.now() / 1000 + 86400 * (parseInt(task.id.split('-')[1]) || 1) } as any,
  checkoutTime: task.checkoutTime,
  notes: task.notes,
  repostedCount: task.is_emergency ? 1 : 0,
  createdAt: { seconds: Date.now() / 1000 } as any,
  updatedAt: { seconds: Date.now() / 1000 } as any,
  marketAverage: task.marketAverage,
  priceRating: getPriceRatingFromAmount(task.pricing.amount, task.marketAverage),
}));

// 沖縄中心
const OKINAWA_CENTER = { lat: 26.2124, lng: 127.6809 };

// 恩納村（デモ用）- 冨着エリア中心
const ONNA_VILLAGE = { lat: 26.455, lng: 127.805 };

// ホスト用のモック物件データ
type PropertyStatus = 'cleaning_waiting' | 'cleaning_in_progress' | 'cleaning_done' | 'vacant' | 'fully_booked' | 'partially_booked' | 'guest_staying';

interface MockProperty {
  id: string;
  name: string;
  status: PropertyStatus;
  nextCheckout?: string;
  nextCheckin?: string;
  cleaningCrew?: string;
  address: string;
  // 位置情報
  geo: { lat: number; lng: number };
  // 詳細情報
  photos?: string[];
  photoUrl?: string; // メイン写真URL
  rooms?: number;
  bathrooms?: number;
  maxGuests?: number;
  sqm?: number;
  airbnbUrl?: string;
  cleaningFee?: number;
  description?: string;
}

// localStorageから物件を読み込む
function loadPropertiesFromStorage(): MockProperty[] {
  try {
    const saved = localStorage.getItem('mapika_properties');
    if (saved) {
      const parsed = JSON.parse(saved);
      // INITIAL_MOCK_PROPERTIESと保存された物件をマージ
      const savedIds = new Set(parsed.map((p: MockProperty) => p.id));
      const initialNotSaved = INITIAL_MOCK_PROPERTIES.filter(p => !savedIds.has(p.id));
      return [...initialNotSaved, ...parsed];
    }
  } catch (e) {
    console.error('[Storage] Failed to load properties:', e);
  }
  return INITIAL_MOCK_PROPERTIES;
}

// localStorageに物件を保存する
function savePropertiesToStorage(properties: MockProperty[]) {
  try {
    // 初期物件以外を保存
    const initialIds = new Set(INITIAL_MOCK_PROPERTIES.map(p => p.id));
    const toSave = properties.filter(p => !initialIds.has(p.id));
    localStorage.setItem('mapika_properties', JSON.stringify(toSave));
  } catch (e) {
    console.error('[Storage] Failed to save properties:', e);
  }
}

const PROPERTY_STATUS_CONFIG: Record<PropertyStatus, { label: string; color: string; bgColor: string; borderColor: string; icon: string; animate?: boolean }> = {
  cleaning_waiting: { label: '清掃待ち', color: 'text-orange-700', bgColor: 'bg-orange-50', borderColor: 'border-orange-300', icon: '⏳' },
  cleaning_in_progress: { label: '清掃中', color: 'text-blue-700', bgColor: 'bg-blue-50', borderColor: 'border-blue-300', icon: '🧹', animate: true },
  cleaning_done: { label: '清掃完了', color: 'text-green-700', bgColor: 'bg-green-50', borderColor: 'border-green-300', icon: '✅' },
  vacant: { label: '空室', color: 'text-gray-700', bgColor: 'bg-gray-50', borderColor: 'border-gray-300', icon: '🏠' },
  fully_booked: { label: '予約満室', color: 'text-purple-700', bgColor: 'bg-purple-50', borderColor: 'border-purple-300', icon: '📅' },
  partially_booked: { label: '一部空室', color: 'text-indigo-700', bgColor: 'bg-indigo-50', borderColor: 'border-indigo-300', icon: '📆' },
  guest_staying: { label: 'ゲスト滞在中', color: 'text-pink-700', bgColor: 'bg-pink-50', borderColor: 'border-pink-300', icon: '🛏️' },
};

const INITIAL_MOCK_PROPERTIES: MockProperty[] = [
  {
    id: 'prop-1',
    name: 'カフーステイ冨着',
    status: 'cleaning_in_progress',
    cleaningCrew: '佐藤花子',
    address: '恩納村冨着志利福地原246-1',
    geo: { lat: 26.457642, lng: 127.811562 }, // geocoding.jp取得
    rooms: 2,
    bathrooms: 1,
    maxGuests: 6,
    sqm: 75,
    airbnbUrl: '',
    cleaningFee: 8000,
    photoUrl: 'https://picsum.photos/seed/prop1/800/600',
    description: 'カフーリゾート近くのコンドミニアム。オーシャンビューが美しい人気物件です。',
  },
  {
    id: 'prop-2',
    name: 'コーラルヴィラ前兼久',
    status: 'guest_staying',
    nextCheckout: '明日 10:00',
    address: '恩納村字前兼久523-11',
    geo: { lat: 26.450106, lng: 127.805234 }, // geocoding.jp取得
    rooms: 1,
    bathrooms: 1,
    maxGuests: 4,
    sqm: 45,
    airbnbUrl: '',
    cleaningFee: 6000,
    photoUrl: 'https://picsum.photos/seed/prop2/800/600',
    description: 'ムーンビーチまで徒歩5分。高台からの絶景が自慢のコンドミニアム。',
  },
  {
    id: 'prop-3',
    name: '万座オーシャンテラス',
    status: 'cleaning_waiting',
    nextCheckin: '15:00',
    address: '恩納村字瀬良垣2260',
    geo: { lat: 26.508983, lng: 127.858847 }, // geocoding.jp取得
    rooms: 3,
    bathrooms: 2,
    maxGuests: 8,
    sqm: 120,
    airbnbUrl: '',
    cleaningFee: 12000,
    photoUrl: 'https://picsum.photos/seed/prop3/800/600',
    description: '万座毛を望む絶景ロケーション。大人数でのステイに最適な広々空間。',
  },
];

// デモモード判定
const isDemo = () => {
  const params = new URLSearchParams(window.location.search);
  return params.get('demo') === '1' || params.get('demo') === 'true';
};

type UserRole = 'crew' | 'host' | null;
type TabType = 'map' | 'list' | 'mypage' | 'register';
type HostViewMode = 'properties' | 'map';

// Airbnbから取得した物件データ
interface AirbnbPropertyData {
  name: string;
  address: string;
  rooms: number;
  bathrooms: number;
  maxGuests: number;
  sqm: number;
  photos: string[];
  photoUrl: string; // メイン写真URL
  amenities: string[];
  description: string;
}

// 清掃相場計算（部屋数、㎡、バスルーム数などから算出）
function calculateCleaningEstimate(data: AirbnbPropertyData): { min: number; max: number; recommended: number } {
  // 基本料金: 3,000円
  const baseFee = 3000;
  // 部屋あたり: 1,500円
  const roomFee = data.rooms * 1500;
  // バスルームあたり: 1,000円
  const bathroomFee = data.bathrooms * 1000;
  // 面積による追加: 50㎡以上は+1,000円/20㎡
  const areeFee = data.sqm > 50 ? Math.floor((data.sqm - 50) / 20) * 1000 : 0;
  // 人数キャパによる追加: 6名以上は+500円/人
  const guestFee = data.maxGuests > 6 ? (data.maxGuests - 6) * 500 : 0;

  const recommended = baseFee + roomFee + bathroomFee + areeFee + guestFee;
  const min = Math.round(recommended * 0.8);
  const max = Math.round(recommended * 1.2);

  return { min, max, recommended };
}

// Airbnb URLから物件IDを抽出
function extractAirbnbId(url: string): string | null {
  const match = url.match(/rooms\/(\d+)/);
  return match ? match[1] : null;
}

// 文字列から安定したハッシュ値を生成（長いIDでも問題なし）
function simpleHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash);
}

// Airbnb物件情報をフェッチ（デモ用シミュレーション）
async function fetchAirbnbProperty(url: string): Promise<AirbnbPropertyData | null> {
  const listingId = extractAirbnbId(url);
  if (!listingId) return null;

  // 実際にはAirbnbの非公開APIやスクレイピングが必要
  // ここではデモ用にシミュレーション
  await new Promise(resolve => setTimeout(resolve, 1500)); // APIコール風の遅延

  // デモ用: IDのハッシュ値に基づいてデータを生成（長いIDでも安定）
  const seed = simpleHash(listingId);
  const rooms = (seed % 4) + 1; // 1-4部屋
  const bathrooms = Math.max(1, Math.floor(rooms / 2) + ((seed >> 4) % 2));
  const maxGuests = rooms * 2 + ((seed >> 8) % 3);
  const sqm = 30 + rooms * 20 + ((seed >> 12) % 30);

  // 恩納村を最優先で表示（民泊が多いエリア）
  const areaNames = ['恩納村', '恩納村', '恩納村', '北谷町', '読谷村'];
  const areaIndex = seed % areaNames.length;
  const addressNum = ((seed >> 16) % 900) + 100;

  // サンプル物件写真（picsum.photos を使用）
  const photoUrl = `https://picsum.photos/seed/${listingId.slice(-8)}/800/600`;

  return {
    name: `${areaNames[areaIndex]}のリゾートステイ`,
    address: `沖縄県国頭郡${areaNames[areaIndex]}字冨着${addressNum}`,
    rooms,
    bathrooms,
    maxGuests,
    sqm,
    photos: [photoUrl],
    photoUrl,
    amenities: ['WiFi', 'エアコン', 'キッチン', '洗濯機', 'バルコニー', 'オーシャンビュー'],
    description: `${areaNames[areaIndex]}の素敵なリゾート宿泊施設。${maxGuests}名様まで宿泊可能。海まで徒歩圏内です。`,
  };
}

interface UserProfile {
  userId: string;
  displayName: string;
  pictureUrl?: string;
}

export function UnifiedApp() {
  // LIFF状態
  const [isLiffReady, setIsLiffReady] = useState(false);
  const [isUserLoggedIn, setIsUserLoggedIn] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isInLineApp, setIsInLineApp] = useState(false);

  // URLからロールを判定
  const detectRoleFromUrl = (): UserRole => {
    const url = window.location.href.toLowerCase();
    const path = window.location.pathname.toLowerCase();
    // URLに'host'が含まれていればホスト、そうでなければクルー
    if (url.includes('host') || path.includes('host')) {
      return 'host';
    }
    if (url.includes('crew') || path.includes('crew')) {
      return 'crew';
    }
    return null;
  };

  // 役割（URLから自動判定、なければlocalStorageから）
  const [userRole, setUserRole] = useState<UserRole>(() => {
    const urlRole = detectRoleFromUrl();
    if (urlRole) {
      localStorage.setItem('mapika_user_role', urlRole);
      return urlRole;
    }
    const saved = localStorage.getItem('mapika_user_role');
    return (saved as UserRole) || null;
  });
  const [showRoleSelector, setShowRoleSelector] = useState(false);

  // UI状態
  const [activeTab, setActiveTab] = useState<TabType>('map');
  const [selectedTask, setSelectedTask] = useState<TaskForMap | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [workflowTask, setWorkflowTask] = useState<TaskForMap | null>(null);

  // フィルター
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [selectedRadius, setSelectedRadius] = useState<number>(0); // デフォルトは全て表示
  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [showFilters, setShowFilters] = useState(false);
  const [isLocating, setIsLocating] = useState(false);

  // Host用
  const [showPriceAnalyzer, setShowPriceAnalyzer] = useState(false);
  const [showStatusDemo, setShowStatusDemo] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState<MockProperty | null>(null);
  const [hostViewMode, setHostViewMode] = useState<HostViewMode>('map');
  const [properties, setProperties] = useState<MockProperty[]>(() => loadPropertiesFromStorage());
  const [isDeleteMode, setIsDeleteMode] = useState(false);
  const [selectedForDelete, setSelectedForDelete] = useState<Set<string>>(new Set());
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // 場所検索
  const [showLocationSearch, setShowLocationSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // 物件登録
  const [airbnbUrl, setAirbnbUrl] = useState('');
  const [isFetchingAirbnb, setIsFetchingAirbnb] = useState(false);
  const [fetchedPropertyData, setFetchedPropertyData] = useState<AirbnbPropertyData | null>(null);
  const [cleaningEstimate, setCleaningEstimate] = useState<{ min: number; max: number; recommended: number } | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // LIFF初期化
  useEffect(() => {
    async function init() {
      // デモモードの場合はLIFFログインをスキップ
      const params = new URLSearchParams(window.location.search);
      const isDemoMode = params.get('demo') === '1' || params.get('demo') === 'true';
      if (isDemoMode) {
        console.log('[LIFF] Demo mode - skipping login');
        setIsLiffReady(true);
        return;
      }

      // LIFF認証後のリダイレクトかどうかをチェック
      const hasLiffState = params.has('liff.state') ||
                           params.has('code') ||
                           params.has('access_token');

      console.log('[LIFF] Has LIFF auth params:', hasLiffState);

      try {
        // URLからロールを判定してLIFF IDを選択
        const urlRole = detectRoleFromUrl();
        const liffId = urlRole === 'host'
          ? (import.meta.env.VITE_LIFF_ID_HOST || '2009119170-Zn9SINOi')
          : (import.meta.env.VITE_LIFF_ID_CREW || '2009119170-QRoM98xM');

        // パス名の末尾にスラッシュを確保（LINE Developers設定と一致させる）
        let pathname = window.location.pathname;
        if (!pathname.endsWith('/')) {
          pathname += '/';
        }
        const cleanRedirectUrl = `${window.location.origin}${pathname}`;

        console.log('[LIFF] ===================');
        console.log('[LIFF] Starting initialization');
        console.log('[LIFF] Role:', urlRole || 'default');
        console.log('[LIFF] LIFF ID:', liffId);
        console.log('[LIFF] Current URL:', window.location.href);
        console.log('[LIFF] Redirect URL:', cleanRedirectUrl);

        await liff.init({ liffId });

        console.log('[LIFF] Init successful');

        const inClient = liff.isInClient();
        const loggedIn = liff.isLoggedIn();
        const os = liff.getOS();
        const context = liff.getContext();

        console.log('[LIFF] isInClient:', inClient);
        console.log('[LIFF] isLoggedIn:', loggedIn);
        console.log('[LIFF] OS:', os);
        console.log('[LIFF] Context:', context);

        setIsInLineApp(inClient);

        // LIFF認証パラメータがURLにある場合、クリーンなURLに置換
        if (hasLiffState && loggedIn) {
          console.log('[LIFF] Cleaning URL after login redirect');
          window.history.replaceState({}, '', pathname);
        }

        // ログイン済みの場合、プロフィール取得
        if (loggedIn) {
          console.log('[LIFF] User is logged in, getting profile...');
          setIsUserLoggedIn(true);
          try {
            const userProfile = await liff.getProfile();
            setProfile({
              userId: userProfile.userId,
              displayName: userProfile.displayName,
              pictureUrl: userProfile.pictureUrl,
            });
            console.log('[LIFF] Profile loaded:', userProfile.displayName);

            // URLからロールを自動設定
            if (urlRole && !localStorage.getItem('mapika_user_role')) {
              localStorage.setItem('mapika_user_role', urlRole);
              setUserRole(urlRole);
              console.log('[LIFF] Role set from URL:', urlRole);
            }
          } catch (profileError) {
            console.error('[LIFF] Failed to get profile:', profileError);
          }
          setIsLiffReady(true);
        } else {
          // 未ログインの場合は自動でLINEログインにリダイレクト
          console.log('[LIFF] User NOT logged in');
          console.log('[LIFF] Initiating auto-login redirect...');
          console.log('[LIFF] Redirect URL:', cleanRedirectUrl);

          // LIFFクライアント内の場合は即座にログイン可能
          if (inClient) {
            console.log('[LIFF] In LINE client - login should be automatic');
          }

          liff.login({ redirectUri: cleanRedirectUrl });
          // リダイレクトするのでここで終了（setIsLiffReadyは呼ばない）
          return;
        }
      } catch (error) {
        console.error('[LIFF] Init error:', error);
        // エラー詳細をログ
        if (error instanceof Error) {
          console.error('[LIFF] Error message:', error.message);
          console.error('[LIFF] Error stack:', error.stack);
        }
        // LIFF初期化エラーの場合、デモモードとして続行
        console.log('[LIFF] Falling back to demo mode due to error');
        setIsLiffReady(true);
      }
    }
    init();
  }, []);

  // デモモードフラグ
  const [demoMode] = useState(isDemo);

  // 位置情報取得
  useEffect(() => {
    if (isLiffReady) {
      // デモモード時は恩納村に固定
      if (demoMode) {
        setUserLocation(ONNA_VILLAGE);
        setIsLocating(false);
        return;
      }

      setIsLocating(true);
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
          setIsLocating(false);
        },
        () => {
          // 位置情報取得失敗時は沖縄をデフォルトに
          setUserLocation(OKINAWA_CENTER);
          setIsLocating(false);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }
  }, [isLiffReady, demoMode]);

  // タスクフィルタリング
  const allTasks = MOCK_TASKS;
  const { tasks, nearbyCount, totalCount } = useMemo(() => {
    let filtered = allTasks;

    if (userLocation && selectedRadius > 0) {
      filtered = filtered.filter((task) => {
        const distance = calculateDistance(
          userLocation.lat, userLocation.lng,
          task.geo.lat, task.geo.lng
        );
        return distance <= selectedRadius;
      });
    }

    if (selectedRating > 0) {
      filtered = filtered.filter((task) => (task.priceRating || 3) >= selectedRating);
    }

    return { tasks: filtered, nearbyCount: filtered.length, totalCount: allTasks.length };
  }, [allTasks, userLocation, selectedRadius, selectedRating]);

  // ハンドラー
  const handleTaskClick = useCallback((task: TaskForMap) => {
    setSelectedTask(task);
    setIsDrawerOpen(true);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    setTimeout(() => setSelectedTask(null), 300);
  }, []);

  const handleLogin = useCallback(async () => {
    try {
      if (!liff.isLoggedIn()) {
        liff.login();
      } else {
        // 既にログイン済みの場合、プロフィールを再取得
        const userProfile = await liff.getProfile();
        setProfile({
          userId: userProfile.userId,
          displayName: userProfile.displayName,
          pictureUrl: userProfile.pictureUrl,
        });
        setIsUserLoggedIn(true);
        // 役割未設定なら選択画面を表示
        if (!userRole) {
          setShowRoleSelector(true);
        }
      }
    } catch (error) {
      console.error('[Login] Error:', error);
      alert('ログインに失敗しました。再度お試しください。');
    }
  }, [userRole]);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('mapika_user_role');
    setUserRole(null);
    if (liff.isLoggedIn()) {
      liff.logout();
      window.location.reload();
    }
  }, []);

  const handleRoleSelect = useCallback((role: 'crew' | 'host') => {
    setUserRole(role);
    localStorage.setItem('mapika_user_role', role);
    setShowRoleSelector(false);
  }, []);

  const handleApply = useCallback((taskId: string) => {
    if (!isUserLoggedIn) {
      handleLogin();
      return;
    }
    if (!userRole) {
      setShowRoleSelector(true);
      return;
    }
    console.log('[UnifiedApp] Apply to task:', taskId);
    alert('案件に応募しました！');
    handleCloseDrawer();
  }, [isUserLoggedIn, userRole, handleLogin, handleCloseDrawer]);

  const handleStartWork = useCallback((task: TaskForMap) => {
    if (!isUserLoggedIn) {
      handleLogin();
      return;
    }
    setWorkflowTask(task);
    handleCloseDrawer();
  }, [isUserLoggedIn, handleLogin, handleCloseDrawer]);

  const handleCleaningComplete = useCallback((report: CleaningReport) => {
    console.log('[UnifiedApp] Cleaning completed:', report);
    alert('清掃レポートを送信しました！');
    setWorkflowTask(null);
  }, []);

  // 場所検索
  const handleLocationSearch = useCallback(async () => {
    if (!searchQuery.trim()) return;

    setIsSearching(true);
    setSearchError(null);

    try {
      const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
      const response = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(searchQuery)}&key=${apiKey}&language=ja`
      );
      const data = await response.json();

      if (data.status === 'OK' && data.results.length > 0) {
        const location = data.results[0].geometry.location;
        setUserLocation({ lat: location.lat, lng: location.lng });
        setShowLocationSearch(false);
        setSearchQuery('');
      } else {
        setSearchError('場所が見つかりませんでした');
      }
    } catch (error) {
      console.error('[Search] Error:', error);
      setSearchError('検索エラーが発生しました');
    } finally {
      setIsSearching(false);
    }
  }, [searchQuery]);

  // Airbnb物件情報取得
  const handleFetchAirbnb = useCallback(async () => {
    if (!airbnbUrl.trim()) return;

    setIsFetchingAirbnb(true);
    setFetchError(null);
    setFetchedPropertyData(null);
    setCleaningEstimate(null);

    try {
      const data = await fetchAirbnbProperty(airbnbUrl);
      if (data) {
        setFetchedPropertyData(data);
        const estimate = calculateCleaningEstimate(data);
        setCleaningEstimate(estimate);
      } else {
        setFetchError('URLから物件情報を取得できませんでした。正しいAirbnb URLを入力してください。');
      }
    } catch (error) {
      console.error('[Airbnb Fetch] Error:', error);
      setFetchError('物件情報の取得中にエラーが発生しました。');
    } finally {
      setIsFetchingAirbnb(false);
    }
  }, [airbnbUrl]);

  // 物件登録完了
  const handleRegisterProperty = useCallback(() => {
    if (!fetchedPropertyData || !cleaningEstimate) return;

    // 新しい物件を作成
    const newProperty: MockProperty = {
      id: `prop-${Date.now()}`,
      name: fetchedPropertyData.name,
      status: 'vacant',
      address: fetchedPropertyData.address,
      geo: { lat: 26.455 + (Math.random() - 0.5) * 0.02, lng: 127.805 + (Math.random() - 0.5) * 0.02 }, // 恩納村周辺にランダム配置
      rooms: fetchedPropertyData.rooms,
      bathrooms: fetchedPropertyData.bathrooms,
      maxGuests: fetchedPropertyData.maxGuests,
      sqm: fetchedPropertyData.sqm,
      airbnbUrl: airbnbUrl,
      cleaningFee: cleaningEstimate.recommended,
      description: fetchedPropertyData.description,
      photoUrl: fetchedPropertyData.photoUrl, // メイン写真URL
      photos: fetchedPropertyData.photos,
    };

    // 物件リストに追加してlocalStorageに保存
    setProperties(prev => {
      const updated = [...prev, newProperty];
      savePropertiesToStorage(updated);
      return updated;
    });

    console.log('[Property Register] Registered:', newProperty);

    // リセットして管理物件タブへ移動
    setAirbnbUrl('');
    setFetchedPropertyData(null);
    setCleaningEstimate(null);
    setFetchError(null);
    setActiveTab('list');
  }, [fetchedPropertyData, cleaningEstimate, airbnbUrl]);

  // 物件削除
  const handleDeleteProperties = useCallback(() => {
    if (selectedForDelete.size === 0) return;

    setProperties(prev => {
      const updated = prev.filter(p => !selectedForDelete.has(p.id));
      savePropertiesToStorage(updated);
      return updated;
    });

    // リセット
    setSelectedForDelete(new Set());
    setIsDeleteMode(false);
    setShowDeleteConfirm(false);
  }, [selectedForDelete]);

  // 削除選択トグル
  const toggleDeleteSelection = useCallback((propertyId: string) => {
    setSelectedForDelete(prev => {
      const newSet = new Set(prev);
      if (newSet.has(propertyId)) {
        newSet.delete(propertyId);
      } else {
        newSet.add(propertyId);
      }
      return newSet;
    });
  }, []);

  // 最高清掃料物件へジャンプ
  const handleJumpToHighestFeeProperty = useCallback(() => {
    if (properties.length === 0) return;

    // 清掃料金が最も高い物件を見つける
    const highestProperty = properties.reduce((max, prop) =>
      (prop.cleaningFee || 0) > (max.cleaningFee || 0) ? prop : max
    , properties[0]);

    // その物件の位置へマップを移動
    setUserLocation({ lat: highestProperty.geo.lat, lng: highestProperty.geo.lng });

    // 物件を選択状態にする
    setSelectedProperty(highestProperty);
  }, []);

  // クイック場所選択（沖縄の主要エリア）
  const quickLocations = [
    { name: '那覇', lat: 26.2124, lng: 127.6809 },
    { name: '北谷', lat: 26.3344, lng: 127.7580 },
    { name: '恩納村', lat: 26.4417, lng: 127.7692 },
    { name: '名護', lat: 26.5916, lng: 127.9772 },
    { name: '宜野湾', lat: 26.2816, lng: 127.7785 },
  ];

  // ローディング
  if (!isLiffReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-500 to-emerald-500">
        <div className="text-center text-white">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-white border-t-transparent mx-auto mb-4" />
          <p>読み込み中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between flex-shrink-0 safe-top z-[100] relative">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold bg-gradient-to-r from-blue-500 to-emerald-500 bg-clip-text text-transparent">
            Mapika
          </h1>
          {userRole && (
            <span className={`text-xs px-2 py-0.5 rounded-full ${
              userRole === 'crew' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'
            }`}>
              {userRole === 'crew' ? 'クルー' : 'ホスト'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* ホスト用: マップタブ時のボタン */}
          {userRole === 'host' && activeTab === 'map' && (
            <>
              {/* 案件ビュー時のみ: 住所検索・範囲絞り込み */}
              {hostViewMode === 'map' && (
                <>
                  <button
                    onClick={() => setShowLocationSearch(true)}
                    className="px-2 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200"
                  >
                    🔍 検索
                  </button>
                  <button
                    onClick={() => setShowFilters(!showFilters)}
                    className={`px-2 py-1.5 rounded-lg text-xs font-medium ${
                      showFilters || selectedRating > 0 || selectedRadius > 0
                        ? 'bg-blue-500 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    📍 範囲
                  </button>
                </>
              )}
              {/* 物件ビュー時: 最高清掃料物件へジャンプ */}
              {hostViewMode === 'properties' && (
                <button
                  onClick={handleJumpToHighestFeeProperty}
                  className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-emerald-100 flex items-center justify-center text-gray-600 hover:text-emerald-600 transition-colors"
                  title="最高清掃料物件へ移動"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="4" />
                    <line x1="12" y1="2" x2="12" y2="6" />
                    <line x1="12" y1="18" x2="12" y2="22" />
                    <line x1="2" y1="12" x2="6" y2="12" />
                    <line x1="18" y1="12" x2="22" y2="12" />
                  </svg>
                </button>
              )}
              {/* ビュー切り替え */}
              <button
                onClick={() => setHostViewMode(hostViewMode === 'map' ? 'properties' : 'map')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  hostViewMode === 'map'
                    ? 'bg-blue-500 text-white'
                    : 'bg-emerald-500 text-white'
                }`}
              >
                {hostViewMode === 'map' ? '📍 案件' : '🏠 物件'}
              </button>
            </>
          )}

          {/* プロフィール/ログインボタン */}
          {isUserLoggedIn && profile ? (
            <button
              onClick={() => setShowRoleSelector(true)}
              className="flex items-center gap-1 px-1 py-1 rounded-lg hover:bg-gray-100 transition-colors"
            >
              {profile.pictureUrl ? (
                <img src={profile.pictureUrl} alt="" className="w-7 h-7 rounded-full border-2 border-green-400" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-green-100 flex items-center justify-center text-green-600 text-sm">
                  ✓
                </div>
              )}
            </button>
          ) : isUserLoggedIn && !profile ? (
            <button
              onClick={handleLogin}
              className="flex items-center gap-2 px-2 py-1 bg-green-50 border border-green-200 rounded-lg"
            >
              <span className="text-green-600 text-xs">✓</span>
            </button>
          ) : isInLineApp ? (
            <button
              onClick={handleLogin}
              className="px-2 py-1 bg-[#00B900] text-white text-xs font-medium rounded-lg"
            >
              認証
            </button>
          ) : (
            <button
              onClick={handleLogin}
              className="px-2 py-1 bg-[#00B900] text-white text-xs font-medium rounded-lg"
            >
              ログイン
            </button>
          )}
        </div>
      </header>

      {/* Filter Bar - クルー専用 */}
      {activeTab === 'map' && userRole !== 'host' && (
        <div className="bg-gradient-to-r from-blue-500 to-blue-600 text-white z-10">
          <div className="px-4 py-3">
            <div className="flex items-center justify-between">
              <div>
                {isLocating ? (
                  <span className="animate-pulse">📍 位置情報取得中...</span>
                ) : (
                  <div>
                    <p className="font-bold text-lg">
                      🎯 <span className="text-yellow-300">{nearbyCount}件</span>
                      <span className="text-sm text-white/70 ml-1">/ {totalCount}件中</span>
                    </p>
                    <p className="text-xs text-white/70">
                      {selectedRadius > 0 ? `${selectedRadius}km以内` : '全エリア'}
                      {selectedRating > 0 && ` / ★${selectedRating}以上`}
                    </p>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowLocationSearch(true)}
                  className="px-4 py-2 rounded-full text-sm font-medium transition-all bg-white/20 text-white hover:bg-white/30"
                >
                  🔍 場所
                </button>
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                    showFilters || selectedRating > 0
                      ? 'bg-white text-blue-600'
                      : 'bg-white/20 text-white hover:bg-white/30'
                  }`}
                >
                  🎚️ フィルター
                </button>
              </div>
            </div>
          </div>

          {showFilters && (
            <div className="px-4 pb-4 space-y-3 border-t border-white/20 pt-3">
              <div>
                <p className="text-xs text-white/70 mb-2">📍 距離</p>
                <div className="flex gap-1 flex-wrap">
                  {RADIUS_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      onClick={() => setSelectedRadius(option.value)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                        selectedRadius === option.value
                          ? 'bg-white text-blue-600'
                          : 'bg-white/20 text-white hover:bg-white/30'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs text-white/70 mb-2">💰 報酬の魅力度</p>
                <div className="flex gap-1 flex-wrap">
                  {PRICE_RATING_FILTER_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      onClick={() => setSelectedRating(option.value)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all flex items-center gap-1 ${
                        selectedRating === option.value
                          ? 'bg-white text-blue-600'
                          : 'bg-white/20 text-white hover:bg-white/30'
                      }`}
                    >
                      <span>{option.emoji}</span>
                      <span>{option.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 relative overflow-hidden">
        {/* マップタブ */}
        {activeTab === 'map' && (
          <>
            {/* ホスト: マップ（案件/物件切り替え） */}
            {userRole === 'host' && (
              <>
                {/* 案件マップ */}
                {hostViewMode === 'map' && (
                  <>
                    <div className="absolute inset-0">
                      <TaskMap
                        tasks={tasks}
                        onTaskClick={handleTaskClick}
                        loading={false}
                        userLocation={userLocation}
                        defaultCenter={demoMode ? ONNA_VILLAGE : OKINAWA_CENTER}
                      />
                    </div>
                    {/* フィルターパネル */}
                    {showFilters && (
                      <div className="absolute top-2 left-2 right-2 bg-white rounded-xl shadow-lg p-3 z-[1000]">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-sm font-medium text-gray-700">絞り込み</p>
                          <button onClick={() => setShowFilters(false)} className="text-gray-400 text-lg">×</button>
                        </div>
                        <div className="space-y-3">
                          <div>
                            <p className="text-xs text-gray-500 mb-1">📍 距離</p>
                            <div className="flex gap-1 flex-wrap">
                              {RADIUS_OPTIONS.map((option) => (
                                <button
                                  key={option.value}
                                  onClick={() => setSelectedRadius(option.value)}
                                  className={`px-2 py-1 rounded-full text-xs font-medium ${
                                    selectedRadius === option.value
                                      ? 'bg-blue-500 text-white'
                                      : 'bg-gray-100 text-gray-600'
                                  }`}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 mb-1">💰 報酬</p>
                            <div className="flex gap-1 flex-wrap">
                              {PRICE_RATING_FILTER_OPTIONS.map((option) => (
                                <button
                                  key={option.value}
                                  onClick={() => setSelectedRating(option.value)}
                                  className={`px-2 py-1 rounded-full text-xs font-medium ${
                                    selectedRating === option.value
                                      ? 'bg-blue-500 text-white'
                                      : 'bg-gray-100 text-gray-600'
                                  }`}
                                >
                                  {option.emoji} {option.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* 物件マップ */}
                {hostViewMode === 'properties' && (
                  <div className="absolute inset-0">
                    <TaskMap
                      properties={properties}
                      onPropertyClick={(property) => {
                        const fullProperty = properties.find(p => p.id === property.id);
                        if (fullProperty) setSelectedProperty(fullProperty);
                      }}
                      loading={false}
                      userLocation={userLocation}
                      defaultCenter={{ lat: 26.478, lng: 127.844 }}
                    />
                  </div>
                )}

                {userLocation && (
                  <button
                    onClick={() => {
                      setIsLocating(true);
                      navigator.geolocation.getCurrentPosition(
                        (pos) => {
                          setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                          setIsLocating(false);
                        },
                        () => setIsLocating(false)
                      );
                    }}
                    className="absolute bottom-24 right-4 w-12 h-12 bg-white rounded-full shadow-lg flex items-center justify-center text-xl z-10"
                  >
                    {isLocating ? '⏳' : '📍'}
                  </button>
                )}
              </>
            )}

            {/* クルー: マップビュー（タスクを表示） */}
            {userRole !== 'host' && (
              <>
                <div className="absolute inset-0">
                  <TaskMap
                    tasks={tasks}
                    onTaskClick={handleTaskClick}
                    loading={false}
                    userLocation={userLocation}
                    defaultCenter={demoMode ? ONNA_VILLAGE : OKINAWA_CENTER}
                  />
                </div>
                {userLocation && (
                  <button
                    onClick={() => {
                      setIsLocating(true);
                      navigator.geolocation.getCurrentPosition(
                        (pos) => {
                          setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                          setIsLocating(false);
                        },
                        () => setIsLocating(false)
                      );
                    }}
                    className="absolute bottom-24 right-4 w-12 h-12 bg-white rounded-full shadow-lg flex items-center justify-center text-xl z-10"
                  >
                    {isLocating ? '⏳' : '📍'}
                  </button>
                )}
              </>
            )}
          </>
        )}

        {/* ホスト: 管理物件リスト */}
        {activeTab === 'list' && userRole === 'host' && (
          <div className="p-4 space-y-4 overflow-y-auto h-full pb-24">
            {/* ステータス別サマリー */}
            <div className="bg-white rounded-xl p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm text-gray-500">ステータス概要</p>
                {isDeleteMode ? (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        if (selectedForDelete.size > 0) {
                          setShowDeleteConfirm(true);
                        }
                      }}
                      disabled={selectedForDelete.size === 0}
                      className={`px-3 py-1 rounded-lg text-xs font-medium ${
                        selectedForDelete.size > 0
                          ? 'bg-red-500 text-white'
                          : 'bg-gray-200 text-gray-400'
                      }`}
                    >
                      {selectedForDelete.size}件削除
                    </button>
                    <button
                      onClick={() => {
                        setIsDeleteMode(false);
                        setSelectedForDelete(new Set());
                      }}
                      className="px-3 py-1 rounded-lg text-xs font-medium bg-gray-100 text-gray-600"
                    >
                      キャンセル
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setIsDeleteMode(true)}
                    className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-red-500 transition-colors"
                    title="物件を削除"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                      <line x1="10" y1="11" x2="10" y2="17"></line>
                      <line x1="14" y1="11" x2="14" y2="17"></line>
                    </svg>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(['cleaning_waiting', 'cleaning_in_progress', 'cleaning_done', 'guest_staying'] as PropertyStatus[]).map(status => {
                  const config = PROPERTY_STATUS_CONFIG[status];
                  const count = properties.filter(p => p.status === status).length;
                  if (count === 0) return null;
                  return (
                    <span key={status} className={`px-3 py-1 rounded-full text-xs font-medium ${config.bgColor} ${config.color} border ${config.borderColor}`}>
                      {config.icon} {config.label}: {count}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* 物件リスト */}
            <div className="space-y-3">
              {properties.map(property => {
                const config = PROPERTY_STATUS_CONFIG[property.status];
                const isSelected = selectedForDelete.has(property.id);
                return (
                  <div
                    key={property.id}
                    onClick={isDeleteMode ? () => toggleDeleteSelection(property.id) : undefined}
                    className={`p-4 rounded-xl border-2 ${config.bgColor} ${config.borderColor} ${config.animate ? 'animate-pulse-slow' : ''} ${
                      isDeleteMode ? 'cursor-pointer' : ''
                    } ${isSelected ? 'ring-2 ring-red-500 ring-offset-2' : ''}`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex items-start gap-3">
                        {isDeleteMode && (
                          <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center mt-0.5 ${
                            isSelected ? 'bg-red-500 border-red-500 text-white' : 'border-gray-300'
                          }`}>
                            {isSelected && (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                            )}
                          </div>
                        )}
                        <div>
                          <p className="font-bold text-gray-800">{property.name}</p>
                          <p className="text-xs text-gray-500">{property.address}</p>
                        </div>
                      </div>
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${config.bgColor} ${config.color} border ${config.borderColor}`}>
                        {config.icon} {config.label}
                      </span>
                    </div>

                    {property.status === 'cleaning_in_progress' && property.cleaningCrew && (
                      <p className="text-sm text-blue-600 mt-2">🧹 {property.cleaningCrew}さんが清掃中</p>
                    )}
                    {property.status === 'cleaning_waiting' && property.nextCheckin && (
                      <p className="text-sm text-orange-600 mt-2">⏰ 次のチェックイン: {property.nextCheckin}</p>
                    )}
                    {property.status === 'cleaning_done' && property.nextCheckin && (
                      <p className="text-sm text-green-600 mt-2">✨ 準備完了 - チェックイン: {property.nextCheckin}</p>
                    )}
                    {property.status === 'guest_staying' && property.nextCheckout && (
                      <p className="text-sm text-pink-600 mt-2">🚪 チェックアウト: {property.nextCheckout}</p>
                    )}

                    <div className="flex gap-2 mt-3">
                      {property.status === 'cleaning_waiting' && (
                        <button
                          onClick={() => setSelectedProperty(property)}
                          className="flex-1 py-2 bg-orange-500 text-white rounded-lg text-sm font-medium"
                        >
                          クルーを探す
                        </button>
                      )}
                      {property.status === 'cleaning_in_progress' && (
                        <button
                          onClick={() => setSelectedProperty(property)}
                          className="flex-1 py-2 bg-blue-500 text-white rounded-lg text-sm font-medium"
                        >
                          進捗を確認
                        </button>
                      )}
                      <button
                        onClick={() => setSelectedProperty(property)}
                        className="px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm text-gray-600"
                      >
                        詳細
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* クルー: 案件リスト */}
        {activeTab === 'list' && userRole !== 'host' && (
          <div className="p-4 space-y-3 overflow-y-auto h-full pb-24">
            <h2 className="font-bold text-lg text-gray-800">募集中の案件</h2>
            {tasks.length === 0 ? (
                <div className="text-center py-12 text-gray-400">
                  <p className="text-4xl mb-2">📭</p>
                  <p>条件に合う案件がありません</p>
                </div>
              ) : (
                tasks.map((task) => {
                  const rating = task.priceRating || 3;
                  const ratingInfo = getPriceRatingInfo(rating as PriceRatingLevel);
                  return (
                    <button
                      key={task.id}
                      onClick={() => handleTaskClick(task)}
                      className={`w-full p-4 rounded-xl text-left shadow-sm transition-all ${
                        task.is_emergency
                          ? 'bg-red-50 border-2 border-red-200'
                          : rating >= 4
                            ? `${ratingInfo.bgColor} border-2 ${ratingInfo.borderColor}`
                            : 'bg-white border border-gray-100'
                      }`}
                    >
                      <div className="flex justify-between items-start mb-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          task.is_emergency ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'
                        }`}>
                          {task.is_emergency ? '🚨 緊急' : '🧹 通常'}
                        </span>
                        <span className="font-bold text-gray-800 text-lg">
                          ¥{task.pricing.amount.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between mb-2">
                        <PriceRatingBadge level={rating as PriceRatingLevel} size="sm" />
                        {task.marketAverage && (
                          <span className="text-xs text-gray-400">相場 ¥{task.marketAverage.toLocaleString()}</span>
                        )}
                      </div>
                      <p className="text-sm text-gray-600">{task.checkoutTime} チェックアウト</p>
                      {task.notes && <p className="text-xs text-gray-400 mt-1 truncate">{task.notes}</p>}
                    </button>
                  );
                })
              )}
          </div>
        )}

        {/* ホスト: 物件登録タブ */}
        {activeTab === 'register' && userRole === 'host' && (
          <div className="p-4 space-y-4 overflow-y-auto h-full pb-24">
            {/* Step 1: Airbnb URL入力 */}
            <div className="bg-gradient-to-r from-emerald-50 to-teal-50 rounded-xl p-4 border border-emerald-200">
              <div className="flex items-center gap-2 mb-3">
                <span className="w-6 h-6 bg-emerald-500 text-white rounded-full flex items-center justify-center text-sm font-bold">1</span>
                <h3 className="font-bold text-gray-800">Airbnb URLをペースト</h3>
              </div>
              <p className="text-xs text-gray-500 mb-3">
                Airbnbの物件ページURLを貼り付けると、物件情報と清掃相場を自動取得します
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={airbnbUrl}
                  onChange={(e) => setAirbnbUrl(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleFetchAirbnb()}
                  placeholder="https://www.airbnb.com/rooms/12345678"
                  className="flex-1 px-3 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  onClick={handleFetchAirbnb}
                  disabled={isFetchingAirbnb || !airbnbUrl.trim()}
                  className="px-4 py-3 bg-emerald-500 text-white rounded-xl text-sm font-medium disabled:opacity-50 min-w-[80px]"
                >
                  {isFetchingAirbnb ? (
                    <span className="animate-spin inline-block">⏳</span>
                  ) : (
                    '取得'
                  )}
                </button>
              </div>
              {fetchError && (
                <p className="text-red-500 text-sm mt-2">{fetchError}</p>
              )}
            </div>

            {/* Step 2: 取得した物件情報 */}
            {fetchedPropertyData && (
              <div className="bg-white rounded-xl overflow-hidden border-2 border-emerald-300 shadow-sm">
                {/* 物件写真 */}
                {fetchedPropertyData.photoUrl && (
                  <div className="h-40 bg-gray-200">
                    <img
                      src={fetchedPropertyData.photoUrl}
                      alt={fetchedPropertyData.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="w-6 h-6 bg-emerald-500 text-white rounded-full flex items-center justify-center text-sm font-bold">2</span>
                    <h3 className="font-bold text-gray-800">取得した物件情報</h3>
                    <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">取得完了</span>
                  </div>

                  {/* 物件名・住所 */}
                  <div className="mb-4">
                    <p className="text-lg font-bold text-gray-800">{fetchedPropertyData.name}</p>
                    <p className="text-sm text-gray-500">{fetchedPropertyData.address}</p>
                  </div>

                {/* スペック */}
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div className="bg-gray-50 rounded-lg p-3">
                    <p className="text-xs text-gray-400">部屋数</p>
                    <p className="font-bold text-gray-800">{fetchedPropertyData.rooms}部屋</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-3">
                    <p className="text-xs text-gray-400">バスルーム</p>
                    <p className="font-bold text-gray-800">{fetchedPropertyData.bathrooms}室</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-3">
                    <p className="text-xs text-gray-400">最大人数</p>
                    <p className="font-bold text-gray-800">{fetchedPropertyData.maxGuests}名</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-3">
                    <p className="text-xs text-gray-400">広さ</p>
                    <p className="font-bold text-gray-800">{fetchedPropertyData.sqm}㎡</p>
                  </div>
                </div>

                {/* 設備 */}
                <div className="mb-4">
                  <p className="text-xs text-gray-400 mb-2">主な設備</p>
                  <div className="flex flex-wrap gap-1">
                    {fetchedPropertyData.amenities.map((amenity, i) => (
                      <span key={i} className="px-2 py-1 bg-gray-100 text-gray-600 rounded-full text-xs">
                        {amenity}
                      </span>
                    ))}
                  </div>
                </div>

                {/* 説明 */}
                <div>
                  <p className="text-xs text-gray-400 mb-1">物件説明</p>
                  <p className="text-sm text-gray-600">{fetchedPropertyData.description}</p>
                </div>
                </div>
              </div>
            )}

            {/* Step 3: 清掃相場 */}
            {cleaningEstimate && (
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl p-4 border border-blue-200">
                <div className="flex items-center gap-2 mb-3">
                  <span className="w-6 h-6 bg-blue-500 text-white rounded-full flex items-center justify-center text-sm font-bold">3</span>
                  <h3 className="font-bold text-gray-800">清掃相場価格</h3>
                  <span className="ml-auto text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded-full">AI算出</span>
                </div>

                <div className="bg-white rounded-xl p-4 mb-3">
                  <div className="text-center">
                    <p className="text-sm text-gray-500 mb-1">推奨清掃料金</p>
                    <p className="text-3xl font-bold text-blue-600">
                      ¥{cleaningEstimate.recommended.toLocaleString()}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      相場範囲: ¥{cleaningEstimate.min.toLocaleString()} 〜 ¥{cleaningEstimate.max.toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 text-xs text-gray-500">
                  <p>算出根拠:</p>
                  <ul className="list-disc list-inside space-y-1 text-gray-600">
                    <li>基本料金: ¥3,000</li>
                    <li>部屋数({fetchedPropertyData?.rooms}室): +¥{((fetchedPropertyData?.rooms || 0) * 1500).toLocaleString()}</li>
                    <li>バスルーム({fetchedPropertyData?.bathrooms}室): +¥{((fetchedPropertyData?.bathrooms || 0) * 1000).toLocaleString()}</li>
                    {(fetchedPropertyData?.sqm || 0) > 50 && (
                      <li>面積加算({fetchedPropertyData?.sqm}㎡): +¥{(Math.floor(((fetchedPropertyData?.sqm || 0) - 50) / 20) * 1000).toLocaleString()}</li>
                    )}
                    {(fetchedPropertyData?.maxGuests || 0) > 6 && (
                      <li>大人数対応({fetchedPropertyData?.maxGuests}名): +¥{(((fetchedPropertyData?.maxGuests || 0) - 6) * 500).toLocaleString()}</li>
                    )}
                  </ul>
                </div>
              </div>
            )}

            {/* 登録ボタン */}
            {fetchedPropertyData && cleaningEstimate && (
              <button
                onClick={handleRegisterProperty}
                className="w-full py-4 bg-emerald-500 text-white rounded-xl font-bold text-lg shadow-lg hover:bg-emerald-600 transition-colors"
              >
                この物件を登録する
              </button>
            )}

            {/* ヘルプ */}
            {!fetchedPropertyData && (
              <div className="bg-gray-50 rounded-xl p-4">
                <p className="text-sm font-medium text-gray-700 mb-2">Airbnb URLの取得方法</p>
                <ol className="text-xs text-gray-500 space-y-2 list-decimal list-inside">
                  <li>Airbnbアプリまたはウェブサイトで物件ページを開く</li>
                  <li>「共有」ボタンをタップ</li>
                  <li>「リンクをコピー」を選択</li>
                  <li>上の入力欄にペースト</li>
                </ol>
              </div>
            )}
          </div>
        )}

        {activeTab === 'mypage' && (
          <div className="p-4 space-y-4 pb-24">
            {isUserLoggedIn && profile ? (
              <>
                <div className="bg-white rounded-xl p-6 shadow-sm text-center">
                  {profile.pictureUrl && (
                    <img src={profile.pictureUrl} alt="" className="w-20 h-20 rounded-full mx-auto mb-4" />
                  )}
                  <h2 className="text-xl font-bold text-gray-800">{profile.displayName}</h2>
                  <p className={`text-sm ${userRole === 'crew' ? 'text-blue-600' : 'text-emerald-600'}`}>
                    {userRole === 'crew' ? 'クルー' : userRole === 'host' ? 'ホスト' : '役割未設定'}
                  </p>
                </div>

                <div className="bg-white rounded-xl p-4 shadow-sm">
                  <h3 className="font-medium text-gray-800 mb-3">設定</h3>
                  <div className="space-y-2">
                    <button
                      onClick={() => setShowRoleSelector(true)}
                      className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex justify-between"
                    >
                      <span>役割を変更</span>
                      <span className="text-gray-400">→</span>
                    </button>
                    <button className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex justify-between">
                      <span>通知設定</span>
                      <span className="text-gray-400">→</span>
                    </button>
                    <button className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex justify-between">
                      <span>報酬受取設定</span>
                      <span className="text-gray-400">→</span>
                    </button>
                  </div>
                </div>

                <button
                  onClick={handleLogout}
                  className="w-full p-4 bg-red-50 text-red-600 rounded-xl font-medium"
                >
                  ログアウト
                </button>
              </>
            ) : (
              <div className="text-center py-12">
                <div className="w-20 h-20 mx-auto mb-4 bg-gray-100 rounded-full flex items-center justify-center">
                  <span className="text-4xl">👤</span>
                </div>
                <p className="text-lg font-medium text-gray-800 mb-2">未ログイン</p>
                <p className="text-gray-500 mb-6 text-sm">
                  LINEでログインすると案件への応募や<br/>
                  清掃依頼ができるようになります
                </p>
                <button
                  onClick={handleLogin}
                  className="px-8 py-4 bg-[#00B900] text-white font-bold rounded-xl text-lg shadow-lg"
                >
                  LINE でログイン
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-2 safe-bottom z-[5000] shadow-lg">
        <div className="flex justify-around">
          {userRole === 'host' ? (
            /* ホスト用ナビ（4タブ: マップ、管理物件、物件登録、マイページ） */
            <>
              <button
                onClick={() => setActiveTab('map')}
                className={`flex flex-col items-center py-2 px-3 ${activeTab === 'map' ? 'text-emerald-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">🗺️</span>
                <span className="text-xs mt-1">マップ</span>
              </button>
              <button
                onClick={() => setActiveTab('list')}
                className={`flex flex-col items-center py-2 px-3 ${activeTab === 'list' ? 'text-emerald-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">🏠</span>
                <span className="text-xs mt-1">管理物件</span>
              </button>
              <button
                onClick={() => setActiveTab('register')}
                className={`flex flex-col items-center py-2 px-3 ${activeTab === 'register' ? 'text-emerald-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">➕</span>
                <span className="text-xs mt-1">物件登録</span>
              </button>
              <button
                onClick={() => setActiveTab('mypage')}
                className={`flex flex-col items-center py-2 px-3 ${activeTab === 'mypage' ? 'text-emerald-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">👤</span>
                <span className="text-xs mt-1">マイページ</span>
              </button>
            </>
          ) : (
            /* クルー用ナビ */
            <>
              <button
                onClick={() => setActiveTab('map')}
                className={`flex flex-col items-center py-2 px-4 ${activeTab === 'map' ? 'text-blue-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">🗺️</span>
                <span className="text-xs mt-1">マップ</span>
              </button>
              <button
                onClick={() => setActiveTab('list')}
                className={`flex flex-col items-center py-2 px-4 ${activeTab === 'list' ? 'text-blue-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">📋</span>
                <span className="text-xs mt-1">案件</span>
              </button>
              <button
                onClick={() => setActiveTab('mypage')}
                className={`flex flex-col items-center py-2 px-4 ${activeTab === 'mypage' ? 'text-blue-500' : 'text-gray-400'}`}
              >
                <span className="text-2xl">👤</span>
                <span className="text-xs mt-1">マイページ</span>
              </button>
            </>
          )}
        </div>
      </nav>

      {/* Task Detail Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        onApply={handleApply}
        currentUserId={profile?.userId}
        userRole={userRole || 'crew'}
        onStartWork={handleStartWork}
      />

      {/* Task Workflow */}
      {workflowTask && (
        <TaskWorkflow
          task={workflowTask}
          crewId={profile?.userId || ''}
          propertyName={`物件 ${workflowTask.propertyId}`}
          onClose={() => setWorkflowTask(null)}
          onComplete={handleCleaningComplete}
        />
      )}

      {/* Role Selector Modal */}
      {showRoleSelector && (
        <RoleSelector
          onSelect={handleRoleSelect}
          onClose={() => setShowRoleSelector(false)}
          currentRole={userRole}
        />
      )}

      {/* Price Analyzer (Host) */}
      {showPriceAnalyzer && (
        <PriceAnalyzer
          hostId={profile?.userId || 'demo'}
          onClose={() => setShowPriceAnalyzer(false)}
        />
      )}

      {/* Status Demo (Host) */}
      {showStatusDemo && (
        <div className="fixed inset-0 z-50">
          <button
            onClick={() => setShowStatusDemo(false)}
            className="absolute top-4 right-4 z-10 w-10 h-10 bg-white rounded-full shadow-lg flex items-center justify-center"
          >
            ×
          </button>
          <PropertyStatusDemo />
        </div>
      )}

      {/* Property Detail Modal (Host) */}
      {selectedProperty && (
        <div className="fixed inset-0 bg-black/50 z-[9999] flex flex-col">
          <div className="bg-white flex-1 flex flex-col overflow-hidden mt-12 rounded-t-3xl">
            {/* Header */}
            <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
              <h2 className="font-bold text-gray-800 text-lg">物件詳細</h2>
              <button
                onClick={() => setSelectedProperty(null)}
                className="w-10 h-10 flex items-center justify-center bg-gray-100 hover:bg-gray-200 rounded-full text-gray-600 text-xl"
              >
                ×
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto">
              {/* 物件写真 */}
              {selectedProperty.photoUrl ? (
                <div className="h-48 bg-gray-200">
                  <img
                    src={selectedProperty.photoUrl}
                    alt={selectedProperty.name}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      // 画像読み込み失敗時はプレースホルダーを表示
                      (e.target as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              ) : (
                <div className="bg-gray-200 h-48 flex items-center justify-center">
                  <div className="text-center text-gray-400">
                    <span className="text-5xl">🏠</span>
                    <p className="text-sm mt-2">物件写真</p>
                  </div>
                </div>
              )}

              <div className="p-4 space-y-4">
                {/* 物件名・ステータス */}
                <div>
                  <div className="flex items-start justify-between">
                    <h3 className="text-xl font-bold text-gray-800">{selectedProperty.name}</h3>
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${PROPERTY_STATUS_CONFIG[selectedProperty.status].bgColor} ${PROPERTY_STATUS_CONFIG[selectedProperty.status].color} border ${PROPERTY_STATUS_CONFIG[selectedProperty.status].borderColor}`}>
                      {PROPERTY_STATUS_CONFIG[selectedProperty.status].icon} {PROPERTY_STATUS_CONFIG[selectedProperty.status].label}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500 mt-1">📍 {selectedProperty.address}</p>
                </div>

                {/* スペック */}
                <div className="bg-gray-50 rounded-xl p-4">
                  <p className="text-sm font-medium text-gray-600 mb-3">物件スペック</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">🛏️</span>
                      <div>
                        <p className="text-xs text-gray-400">部屋数</p>
                        <p className="font-medium text-gray-800">{selectedProperty.rooms || '-'}部屋</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg">🚿</span>
                      <div>
                        <p className="text-xs text-gray-400">バスルーム</p>
                        <p className="font-medium text-gray-800">{selectedProperty.bathrooms || '-'}室</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg">👥</span>
                      <div>
                        <p className="text-xs text-gray-400">最大人数</p>
                        <p className="font-medium text-gray-800">{selectedProperty.maxGuests || '-'}名</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg">📐</span>
                      <div>
                        <p className="text-xs text-gray-400">広さ</p>
                        <p className="font-medium text-gray-800">{selectedProperty.sqm || '-'}㎡</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 説明 */}
                {selectedProperty.description && (
                  <div>
                    <p className="text-sm font-medium text-gray-600 mb-2">物件説明</p>
                    <p className="text-sm text-gray-700">{selectedProperty.description}</p>
                  </div>
                )}

                {/* 清掃料金 */}
                <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-emerald-600">現在の清掃料金</p>
                      <p className="text-2xl font-bold text-emerald-700">
                        ¥{(selectedProperty.cleaningFee || 0).toLocaleString()}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedProperty(null);
                        setShowPriceAnalyzer(true);
                      }}
                      className="px-4 py-2 bg-emerald-500 text-white rounded-lg text-sm font-medium"
                    >
                      📊 相場診断
                    </button>
                  </div>
                </div>

                {/* Airbnb URL入力 */}
                <div className="bg-white rounded-xl p-4 border border-gray-200">
                  <p className="text-sm font-medium text-gray-600 mb-2">Airbnb リスティングURL</p>
                  <p className="text-xs text-gray-400 mb-3">
                    URLを入力すると自動で物件情報を取得し、適正価格を診断できます
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="https://www.airbnb.com/rooms/..."
                      defaultValue={selectedProperty.airbnbUrl || ''}
                      className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <button className="px-4 py-2 bg-gray-800 text-white rounded-lg text-sm font-medium">
                      取得
                    </button>
                  </div>
                </div>

                {/* ステータス別アクション */}
                {selectedProperty.status === 'cleaning_waiting' && (
                  <div className="bg-orange-50 rounded-xl p-4 border border-orange-200">
                    <p className="text-sm font-medium text-orange-700 mb-2">⏳ 清掃待ち</p>
                    <p className="text-xs text-orange-600 mb-3">
                      次のチェックイン: {selectedProperty.nextCheckin || '未設定'}
                    </p>
                    <button className="w-full py-3 bg-orange-500 text-white rounded-xl font-bold">
                      清掃クルーを募集する
                    </button>
                  </div>
                )}

                {selectedProperty.status === 'cleaning_in_progress' && (
                  <div className="bg-blue-50 rounded-xl p-4 border border-blue-200">
                    <p className="text-sm font-medium text-blue-700 mb-2">🧹 清掃中</p>
                    <p className="text-xs text-blue-600 mb-3">
                      担当: {selectedProperty.cleaningCrew || '未割当'}
                    </p>
                    <button className="w-full py-3 bg-blue-500 text-white rounded-xl font-bold">
                      チャットで連絡
                    </button>
                  </div>
                )}

                {selectedProperty.status === 'guest_staying' && (
                  <div className="bg-pink-50 rounded-xl p-4 border border-pink-200">
                    <p className="text-sm font-medium text-pink-700 mb-2">🛏️ ゲスト滞在中</p>
                    <p className="text-xs text-pink-600 mb-3">
                      チェックアウト: {selectedProperty.nextCheckout || '未設定'}
                    </p>
                    <button className="w-full py-3 bg-pink-500 text-white rounded-xl font-bold">
                      チェックアウト後の清掃を予約
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/50 z-[9999] flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-xl">
            <div className="p-6 text-center">
              <div className="w-16 h-16 mx-auto mb-4 bg-red-100 rounded-full flex items-center justify-center">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6"></polyline>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                </svg>
              </div>
              <h3 className="text-lg font-bold text-gray-800 mb-2">物件を削除しますか？</h3>
              <p className="text-sm text-gray-500 mb-6">
                {selectedForDelete.size}件の物件を削除します。<br />
                この操作は取り消せません。
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-medium"
                >
                  キャンセル
                </button>
                <button
                  onClick={handleDeleteProperties}
                  className="flex-1 py-3 bg-red-500 text-white rounded-xl font-medium"
                >
                  削除する
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Location Search Modal */}
      {showLocationSearch && (
        <div className="fixed inset-0 bg-black/50 z-[9999] flex items-start justify-center pt-20 px-4">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-xl z-[10000]">
            <div className="p-4 border-b border-gray-100">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-gray-800">場所を検索</h3>
                <button
                  onClick={() => {
                    setShowLocationSearch(false);
                    setSearchQuery('');
                    setSearchError(null);
                  }}
                  className="text-gray-400 hover:text-gray-600 text-xl"
                >
                  ×
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleLocationSearch()}
                  placeholder="例: 恩納村、那覇市"
                  className="flex-1 px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoFocus
                />
                <button
                  onClick={handleLocationSearch}
                  disabled={isSearching || !searchQuery.trim()}
                  className="px-4 py-3 bg-blue-500 text-white rounded-xl font-medium disabled:opacity-50"
                >
                  {isSearching ? '...' : '検索'}
                </button>
              </div>
              {searchError && (
                <p className="text-red-500 text-sm mt-2">{searchError}</p>
              )}
            </div>

            <div className="p-4">
              <p className="text-xs text-gray-500 mb-3">沖縄の主要エリア</p>
              <div className="flex flex-wrap gap-2">
                {quickLocations.map((loc) => (
                  <button
                    key={loc.name}
                    onClick={() => {
                      setUserLocation({ lat: loc.lat, lng: loc.lng });
                      setShowLocationSearch(false);
                    }}
                    className="px-4 py-2 bg-gray-100 hover:bg-blue-100 hover:text-blue-700 rounded-full text-sm transition-colors"
                  >
                    {loc.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
