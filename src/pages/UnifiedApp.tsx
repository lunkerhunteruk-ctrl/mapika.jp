import { useState, useCallback, useEffect, useMemo } from 'react';
import { TaskMap } from '@/components/map';
import { TaskDetailDrawer } from '@/components/TaskDetailDrawer';
import { TaskWorkflow } from '@/components/crew/TaskWorkflow';
import {
  PriceRatingBadge,
  PRICE_RATING_FILTER_OPTIONS,
  filterByPriceRating,
  getPriceRatingFromAmount,
  type PriceRatingLevel,
} from '@/components/crew/PriceRating';
import { ReferralQRSection } from '@/components/crew/ReferralQRSection';
import { CreditBalanceCard } from '@/components/crew/CreditBalanceCard';
import { NotificationBell } from '@/components/NotificationBell';
import { PropertyStatusDemo } from '@/components/host/PropertyStatusCard';
import { liff } from '@/lib/liff';
import { db, auth } from '@/lib/firebase';
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  serverTimestamp,
} from 'firebase/firestore';
import { signInWithCustomToken } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type { TaskForMap, Reservation, CleaningPhoto, AIAnalysisResult, IssueReport } from '@/types';
import { CalendarView, type CalendarEvent } from '@/components/host/CalendarView';
import { ScheduleView } from '@/components/host/ScheduleView';
import { DayDetailModal } from '@/components/host/DayDetailModal';
import { ChatInbox } from '@/components/chat/ChatInbox';
import { ReviewModal } from '@/components/review/ReviewModal';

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
  requires_photo_report: false,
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
type PropertyStatus = 'cleaning_waiting' | 'cleaning_in_progress' | 'cleaning_done' | 'vacant' | 'fully_booked' | 'partially_booked' | 'guest_staying' | 'recruiting_crew';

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

// Firestoreコレクション名
const PROPERTIES_COLLECTION = 'registeredProperties';
const PUBLISHED_TASKS_COLLECTION = 'tasks'; // Cloud Functions と統一

// Firestoreに物件を保存
async function savePropertyToFirestore(property: MockProperty): Promise<boolean> {
  try {
    const docRef = doc(db, PROPERTIES_COLLECTION, property.id);
    await setDoc(docRef, {
      ...property,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    console.log('[Firestore] Saved property:', property.id);
    return true;
  } catch (e) {
    console.error('[Firestore] Failed to save property:', e);
  }
  return false;
}

// Firestoreで物件のステータスを更新
async function updatePropertyStatusInFirestore(propertyId: string, status: PropertyStatus): Promise<boolean> {
  try {
    const docRef = doc(db, PROPERTIES_COLLECTION, propertyId);
    await setDoc(docRef, {
      status: status,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    console.log('[Firestore] Updated property status:', propertyId, status);
    return true;
  } catch (e) {
    console.error('[Firestore] Failed to update property status:', e);
  }
  return false;
}

// publishTask Cloud Function を使用してタスクを公開
async function savePublishedTaskToFirestore(task: TaskForMap): Promise<string | null> {
  try {
    const { publishTask } = await import('@/lib/functions');

    const result = await publishTask({
      propertyId: task.propertyId,
      propertyName: task.propertyName || '',
      address: task.address || '',
      geo: task.geo,
      scheduledDate: task.checkoutTime,
      checkoutTime: task.checkoutTime,
      pricing: {
        model: task.pricing.model,
        amount: task.pricing.amount,
        currency: task.pricing.currency,
        estimated_hours: task.pricing.estimated_hours,
      },
      marketAverage: task.marketAverage,
      isEmergency: task.is_emergency,
      notes: task.notes || '',
    });

    console.log('[Firestore] Published task:', result.taskId);
    return result.taskId;
  } catch (e) {
    console.error('[Firestore] Failed to publish task:', e);
    alert('タスクの公開に失敗しました: ' + (e as Error).message);
  }
  return null;
}

// ホストのStripe設定状態をチェック
async function checkHostStripeSetup(): Promise<{ ready: boolean; hasCustomer: boolean; hasPaymentMethod: boolean }> {
  try {
    const { checkHostStripeStatus } = await import('@/lib/functions');
    const status = await checkHostStripeStatus();
    return {
      ready: status.hasCustomer && status.hasPaymentMethod,
      hasCustomer: status.hasCustomer,
      hasPaymentMethod: status.hasPaymentMethod,
    };
  } catch (e) {
    console.error('[Stripe] Failed to check status:', e);
    return { ready: false, hasCustomer: false, hasPaymentMethod: false };
  }
}

// Firestoreから物件を削除
async function deletePropertiesFromFirestore(ids: string[]): Promise<boolean> {
  try {
    const deletePromises = ids.map(id => {
      const docRef = doc(db, PROPERTIES_COLLECTION, id);
      return deleteDoc(docRef);
    });
    await Promise.all(deletePromises);
    console.log('[Firestore] Deleted properties:', ids);
    return true;
  } catch (e) {
    console.error('[Firestore] Failed to delete properties:', e);
  }
  return false;
}

// 初期表示用（同期的にINITIAL_MOCK_PROPERTIESを返す）
function getInitialProperties(): MockProperty[] {
  return INITIAL_MOCK_PROPERTIES;
}

// ブランドカラー
const BRAND_GREEN = '#00BF00';
const _BRAND_GREEN_LIGHT = '#E8F9E8'; // 将来使用予定
const _BRAND_GREEN_DARK = '#00A000'; // 将来使用予定
void _BRAND_GREEN_LIGHT; void _BRAND_GREEN_DARK; // TSエラー回避

const PROPERTY_STATUS_CONFIG: Record<PropertyStatus, { label: string; color: string; bgColor: string; borderColor: string; iconType: 'clock' | 'sparkle' | 'check' | 'home' | 'calendar' | 'calendarCheck' | 'bed' | 'search'; animate?: boolean }> = {
  cleaning_waiting: { label: '清掃待ち', color: 'text-amber-600', bgColor: 'bg-amber-50', borderColor: 'border-amber-200', iconType: 'clock' },
  cleaning_in_progress: { label: '清掃中', color: 'text-sky-600', bgColor: 'bg-sky-50', borderColor: 'border-sky-200', iconType: 'sparkle', animate: true },
  cleaning_done: { label: '清掃完了', color: 'text-emerald-600', bgColor: 'bg-emerald-50', borderColor: 'border-emerald-200', iconType: 'check' },
  vacant: { label: '空室', color: 'text-gray-500', bgColor: 'bg-gray-50', borderColor: 'border-gray-200', iconType: 'home' },
  fully_booked: { label: '予約満室', color: 'text-violet-600', bgColor: 'bg-violet-50', borderColor: 'border-violet-200', iconType: 'calendar' },
  partially_booked: { label: '一部空室', color: 'text-indigo-600', bgColor: 'bg-indigo-50', borderColor: 'border-indigo-200', iconType: 'calendarCheck' },
  guest_staying: { label: 'ゲスト滞在中', color: 'text-rose-600', bgColor: 'bg-rose-50', borderColor: 'border-rose-200', iconType: 'bed' },
  recruiting_crew: { label: 'クルー募集中', color: 'text-emerald-600', bgColor: 'bg-emerald-50', borderColor: 'border-emerald-200', iconType: 'search', animate: true },
};

// SVGアイコンコンポーネント
const StatusIcon = ({ type, className = "w-4 h-4", style }: { type: string; className?: string; style?: React.CSSProperties }) => {
  const icons: Record<string, JSX.Element> = {
    clock: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>,
    sparkle: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/><circle cx="12" cy="12" r="4"/></svg>,
    check: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>,
    home: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>,
    calendar: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
    calendarCheck: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg>,
    bed: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M3 7v11m0-4h18m0 4V8a1 1 0 00-1-1H8v5"/><circle cx="7" cy="11" r="2"/></svg>,
    search: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>,
    location: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>,
    user: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
    plus: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>,
    map: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>,
    list: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>,
    chat: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>,
    refresh: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/></svg>,
    trash: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>,
    x: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
    chevronRight: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polyline points="9 18 15 12 9 6"/></svg>,
    building: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="9" y1="6" x2="9" y2="6.01"/><line x1="15" y1="6" x2="15" y2="6.01"/><line x1="9" y1="10" x2="9" y2="10.01"/><line x1="15" y1="10" x2="15" y2="10.01"/><line x1="9" y1="14" x2="9" y2="14.01"/><line x1="15" y1="14" x2="15" y2="14.01"/><line x1="9" y1="18" x2="15" y2="18"/></svg>,
    bath: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M4 12h16a1 1 0 011 1v3a4 4 0 01-4 4H7a4 4 0 01-4-4v-3a1 1 0 011-1zM6 12V5a2 2 0 012-2h3v2.25"/><circle cx="12" cy="5" r="1"/></svg>,
    users: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>,
    maximize: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>,
    chart: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
    alert: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
    filter: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>,
    coin: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="12" r="10"/><path d="M12 6v12M8 10h8M8 14h8"/></svg>,
    emergency: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
    target: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>,
    loader: <svg className={`${className} animate-spin`} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="12" r="10" strokeDasharray="60" strokeDashoffset="20"/></svg>,
    inbox: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>,
    clipboard: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 14l2 2 4-4"/></svg>,
    money: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="12" r="10"/><path d="M12 6v12M8 10h8M8 14h8"/></svg>,
    hourglass: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2M7 22v-4.172a2 2 0 0 1 .586-1.414L12 12 7.586 7.414A2 2 0 0 1 7 6.172V2"/></svg>,
    star: <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>,
    emptyInbox: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path d="M3 12h4l3 9 4-18 3 9h4M3 12v7a2 2 0 002 2h14a2 2 0 002-2v-7"/></svg>,
    package: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M16.5 9.4l-9-5.19M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>,
    creditCard: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>,
    fire: <svg className={className} style={style} fill="currentColor" viewBox="0 0 24 24"><path d="M13.5 4.06c0 1.336-1.616 2.005-2.56 1.06l-.5-.5a1 1 0 00-1.414 0l-1.06 1.06a1 1 0 000 1.414l.5.5c.945.945.276 2.56-1.06 2.56H6.03a1 1 0 00-1 1v1.5a1 1 0 001 1h1.376c1.336 0 2.005 1.616 1.06 2.56l-.5.5a1 1 0 000 1.414l1.06 1.06a1 1 0 001.414 0l.5-.5c.945-.945 2.56-.276 2.56 1.06v1.376a1 1 0 001 1h1.5a1 1 0 001-1v-1.376c0-1.336 1.616-2.005 2.56-1.06l.5.5a1 1 0 001.414 0l1.06-1.06a1 1 0 000-1.414l-.5-.5c-.945-.945-.276-2.56 1.06-2.56h1.376a1 1 0 001-1v-1.5a1 1 0 00-1-1h-1.376c-1.336 0-2.005-1.616-1.06-2.56l.5-.5a1 1 0 000-1.414l-1.06-1.06a1 1 0 00-1.414 0l-.5.5c-.945.945-2.56.276-2.56-1.06V4.06a1 1 0 00-1-1h-1.5a1 1 0 00-1 1zM12 13a1 1 0 100-2 1 1 0 000 2z"/></svg>,
    thumbsup: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5"/></svg>,
    book: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"/></svg>,
    handshake: <svg className={className} style={style} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11"/></svg>,
  };
  return icons[type] || null;
};

// モックデータは非表示（本番環境）
const INITIAL_MOCK_PROPERTIES: MockProperty[] = [];

// デモモード判定
const isDemo = () => {
  const params = new URLSearchParams(window.location.search);
  return params.get('demo') === '1' || params.get('demo') === 'true';
};

type UserRole = 'crew' | 'host' | null;
// ホスト用: calendar, schedule, map, properties, active
// クルー用: map, list, in_progress, completed, mypage
type TabType = 'map' | 'list' | 'mypage' | 'register' | 'in_progress' | 'completed' | 'calendar' | 'schedule' | 'properties' | 'active' | 'chat';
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

// Airbnb物件情報をフェッチ（実際のOGP情報を取得 + Google Places で詳細住所取得）
async function fetchAirbnbProperty(url: string): Promise<AirbnbPropertyData | null> {
  const listingId = extractAirbnbId(url);
  if (!listingId) return null;

  try {
    // PHPプロキシ経由でAirbnbのOGP情報を取得（Google Places連携あり）
    const apiUrl = `https://mapika.jp/api/airbnb-proxy.php?url=${encodeURIComponent(url)}`;
    const response = await fetch(apiUrl);
    const data = await response.json();

    if (data.error) {
      console.error('[Airbnb] API error:', data.error);
      return null;
    }

    // OGP情報から物件データを構築
    // propertyName（【】で囲まれた名前）があればそれを優先、なければ説明文を使用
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
  } catch (error) {
    console.error('[Airbnb] Fetch error:', error);
    return null;
  }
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
  const [stripeAccountId, setStripeAccountId] = useState<string | null>(null);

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

  // UI状態
  // ホストはcalendarをデフォルトに、クルーはmapをデフォルトに
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const savedRole = localStorage.getItem('mapika_user_role');
    return savedRole === 'host' ? 'calendar' : 'map';
  });
  const [selectedTask, setSelectedTask] = useState<TaskForMap | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [workflowTask, setWorkflowTask] = useState<TaskForMap | null>(null);

  // 評価モーダル
  const [reviewModalTask, setReviewModalTask] = useState<TaskForMap | null>(null);
  const [reviewModalHostId, setReviewModalHostId] = useState<string | null>(null);

  // Phase 5: Photo reports and AI analysis
  const [cleaningPhotos, setCleaningPhotos] = useState<CleaningPhoto[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysisResult | null>(null);
  const [issueReports, setIssueReports] = useState<IssueReport[]>([]);

  // フィルター
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [selectedRadius, setSelectedRadius] = useState<number>(0); // デフォルトは全て表示
  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [showFilters, setShowFilters] = useState(false);

  // 並べ替え・金額フィルター
  const [sortBy, setSortBy] = useState<'none' | 'price-high' | 'distance' | 'rating'>('none');
  const [priceMin, setPriceMin] = useState<number>(0);
  const [priceMax, setPriceMax] = useState<number>(0);

  // 日付・時刻フィルター（クルー用）
  const [filterDate, setFilterDate] = useState<string>(''); // YYYY-MM-DD形式
  const [filterTimeStart, setFilterTimeStart] = useState<string>(''); // HH:MM形式
  const [filterTimeEnd, setFilterTimeEnd] = useState<string>(''); // HH:MM形式

  // Host用
  const [showStatusDemo, setShowStatusDemo] = useState(false);
  const [selectedProperty, setSelectedProperty] = useState<MockProperty | null>(null);
  const [hostViewMode, setHostViewMode] = useState<HostViewMode>('properties');
  const [properties, setProperties] = useState<MockProperty[]>(getInitialProperties());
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
  const [showAirbnbUrlInput, setShowAirbnbUrlInput] = useState(false);
  const [detailedAddress, setDetailedAddress] = useState('');
  const [isGeocodingAddress, setIsGeocodingAddress] = useState(false);
  const [isSearchingCrew, setIsSearchingCrew] = useState(false);
  const [showPublishedModal, setShowPublishedModal] = useState(false);
  const [customCleaningFee, setCustomCleaningFee] = useState<number | null>(null);
  const [publishedTasks, setPublishedTasks] = useState<TaskForMap[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [showPropertyRegisterModal, setShowPropertyRegisterModal] = useState(false);
  const [isLoadingProperties, setIsLoadingProperties] = useState(true);
  const [, setLastRefreshed] = useState<Date | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Stripe設定モーダル
  const [showStripeSetupModal, setShowStripeSetupModal] = useState(false);
  // マピカとは モーダル
  const [showAboutModal, setShowAboutModal] = useState(false);
  // プライバシーポリシー モーダル
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [isCheckingStripe, setIsCheckingStripe] = useState(false);
  const [stripeSetupStep, setStripeSetupStep] = useState<'check' | 'customer' | 'payment' | 'complete'>('check');
  const [, setStripeClientSecret] = useState<string | null>(null);

  // カレンダー日付詳細モーダル
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedDateEvents, setSelectedDateEvents] = useState<CalendarEvent[]>([]);
  const [isDayDetailOpen, setIsDayDetailOpen] = useState(false);

  // Firebase Authヘルパー - LIFF認証後にカスタムトークンでサインイン
  const signInWithLiffProfile = useCallback(async (userProfile: UserProfile) => {
    try {
      console.log('[Firebase Auth] Creating custom token for LIFF user:', userProfile.userId);

      const functions = getFunctions(undefined, 'asia-northeast1');
      const createFirebaseToken = httpsCallable(functions, 'createFirebaseToken');

      const result = await createFirebaseToken({
        liffUserId: userProfile.userId,
        displayName: userProfile.displayName,
        pictureUrl: userProfile.pictureUrl,
      });

      const token = (result.data as { token: string }).token;

      if (!token) {
        throw new Error('Custom token is empty');
      }

      console.log('[Firebase Auth] Custom token received, signing in...');
      await signInWithCustomToken(auth, token);
      console.log('[Firebase Auth] Successfully signed in!');

      // 認証状態が反映されるまで少し待つ
      await new Promise(resolve => setTimeout(resolve, 500));
    } catch (error: any) {
      console.error('[Firebase Auth] Failed to sign in:', error);
      // エラーが発生した場合のみユーザーに通知
      alert('認証エラーが発生しました。ページを再読み込みしてください。');
    }
  }, []);

  // Stripe アカウント ID を取得・更新
  useEffect(() => {
    if (!profile?.userId) return;

    const fetchStripeAccount = async () => {
      try {
        const { getDoc } = await import('firebase/firestore');
        const userDocRef = doc(db, 'users', profile.userId);
        const userDoc = await getDoc(userDocRef);

        if (userDoc.exists()) {
          const userData = userDoc.data();
          if (userData?.stripeAccountId) {
            setStripeAccountId(userData.stripeAccountId);
            console.log('[Stripe] Account ID loaded:', userData.stripeAccountId);
          }
        }
      } catch (error) {
        console.error('[Stripe] Failed to fetch account ID:', error);
      }
    };

    fetchStripeAccount();

    // URL パラメータで onboarding=complete をチェック
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('onboarding') === 'complete') {
      console.log('[Stripe] Onboarding complete, refreshing account status...');
      // URL をクリーンアップ
      window.history.replaceState({}, '', window.location.pathname);
      // アカウント ID を再取得
      setTimeout(fetchStripeAccount, 1000);
      alert('✅ Stripe 登録が完了しました！案件に応募できます。');
    }
  }, [profile?.userId]);

  // 手動で物件データを再読み込み
  const handleRefreshProperties = useCallback(async () => {
    setIsRefreshing(true);
    console.log('[Firestore] Manual refresh started...');

    try {
      // 物件データを再取得
      const propertiesSnapshot = await getDocs(collection(db, PROPERTIES_COLLECTION));
      const firestoreProperties: MockProperty[] = propertiesSnapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      })) as MockProperty[];

      const firestoreIds = new Set(firestoreProperties.map(p => p.id));
      const initialNotInFirestore = INITIAL_MOCK_PROPERTIES.filter(p => !firestoreIds.has(p.id));
      setProperties([...initialNotInFirestore, ...firestoreProperties]);

      // 公開タスクも再取得
      const tasksSnapshot = await getDocs(collection(db, PUBLISHED_TASKS_COLLECTION));
      const firestoreTasks: TaskForMap[] = tasksSnapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
      })) as TaskForMap[];
      setPublishedTasks(firestoreTasks);

      setLastRefreshed(new Date());
      console.log('[Firestore] Manual refresh completed:', firestoreProperties.length, 'properties,', firestoreTasks.length, 'tasks');
    } catch (error) {
      console.error('[Firestore] Manual refresh error:', error);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // LIFF初期化（バックグラウンドで実行、UIはブロックしない）
  useEffect(() => {
    // 即座にUIを表示（認証はバックグラウンドで実行）
    setIsLiffReady(true);

    let retryCount = 0;
    const maxRetries = 5;
    let retryTimeout: NodeJS.Timeout | null = null;
    let isComponentMounted = true;

    async function initLiff(): Promise<boolean> {
      // デモモードの場合はLIFFログインをスキップ
      const params = new URLSearchParams(window.location.search);
      const isDemoMode = params.get('demo') === '1' || params.get('demo') === 'true';
      if (isDemoMode) {
        console.log('[LIFF] Demo mode - skipping login');
        return true;
      }

      // LIFF認証後のリダイレクトかどうかをチェック
      const hasLiffState = params.has('liff.state') ||
                           params.has('code') ||
                           params.has('access_token');

      console.log('[LIFF] Has LIFF auth params:', hasLiffState);
      console.log('[LIFF] Attempt:', retryCount + 1, '/', maxRetries);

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

        if (!isComponentMounted) return false;
        setIsInLineApp(inClient);

        // LIFF認証パラメータがURLにある場合、クリーンなURLに置換
        if (hasLiffState && loggedIn) {
          console.log('[LIFF] Cleaning URL after login redirect');
          window.history.replaceState({}, '', pathname);
        }

        // ログイン済みの場合、プロフィール取得
        if (loggedIn) {
          console.log('[LIFF] User is logged in, getting profile...');
          if (!isComponentMounted) return false;
          setIsUserLoggedIn(true);
          try {
            const userProfile = await liff.getProfile();
            if (!isComponentMounted) return false;
            const profileData = {
              userId: userProfile.userId,
              displayName: userProfile.displayName,
              pictureUrl: userProfile.pictureUrl,
            };
            setProfile(profileData);
            console.log('[LIFF] Profile loaded:', userProfile.displayName);

            // Firebase Auth にサインイン
            await signInWithLiffProfile(profileData);

            // URLからロールを自動設定
            if (urlRole && !localStorage.getItem('mapika_user_role')) {
              localStorage.setItem('mapika_user_role', urlRole);
              setUserRole(urlRole);
              console.log('[LIFF] Role set from URL:', urlRole);
            }
          } catch (profileError) {
            console.error('[LIFF] Failed to get profile:', profileError);
            // プロフィール取得失敗でもログイン自体は成功
          }
          if (!isComponentMounted) return false;
          return true; // 成功
        } else {
          // 未ログイン状態 - 自動リダイレクトはせず、地図を表示
          // ユーザーがログインボタンを押したときにログインする
          console.log('[LIFF] User NOT logged in - showing map without login');
          console.log('[LIFF] User can login manually via button');
          return true; // LIFF初期化自体は成功
        }
      } catch (error) {
        console.error('[LIFF] Init error:', error);
        // エラー詳細をログ
        if (error instanceof Error) {
          console.error('[LIFF] Error message:', error.message);
          console.error('[LIFF] Error stack:', error.stack);
        }
        return false; // 失敗
      }
    }

    async function initWithRetry() {
      const success = await initLiff();

      if (!success && isComponentMounted && retryCount < maxRetries) {
        retryCount++;
        // 指数バックオフ: 1秒, 2秒, 4秒, 8秒, 16秒
        const delay = Math.min(1000 * Math.pow(2, retryCount - 1), 16000);
        console.log(`[LIFF] Retrying in ${delay}ms (attempt ${retryCount}/${maxRetries})...`);

        retryTimeout = setTimeout(() => {
          if (isComponentMounted) {
            initWithRetry();
          }
        }, delay);
      } else if (!success && retryCount >= maxRetries) {
        // 最大リトライ回数に達した場合（UIは既に表示済み）
        console.log('[LIFF] Max retries reached. Continuing without login.');
      }
    }

    initWithRetry();

    // クリーンアップ
    return () => {
      isComponentMounted = false;
      if (retryTimeout) {
        clearTimeout(retryTimeout);
      }
    };
  }, []);

  // バックグラウンドで定期的に認証状態をチェック（未ログイン時のみ）
  useEffect(() => {
    let checkInterval: NodeJS.Timeout | null = null;
    let isComponentMounted = true;
    let hasCompletedAuth = false;

    const checkAuthStatus = async () => {
      // 既に認証完了している場合はスキップ
      if (hasCompletedAuth) return;

      try {
        // liff.isLoggedIn()は軽量なチェック
        if (typeof liff !== 'undefined' && liff.isLoggedIn && liff.isLoggedIn()) {
          console.log('[LIFF] Background check: User logged in!');
          if (!isComponentMounted) return;

          // 認証完了フラグを設定（以降のチェックをスキップ）
          hasCompletedAuth = true;

          setIsUserLoggedIn(true);

          try {
            const userProfile = await liff.getProfile();
            if (!isComponentMounted) return;
            const profileData = {
              userId: userProfile.userId,
              displayName: userProfile.displayName,
              pictureUrl: userProfile.pictureUrl,
            };
            setProfile(profileData);
            console.log('[LIFF] Background: Profile loaded:', userProfile.displayName);

            // Firebase Auth にサインイン
            await signInWithLiffProfile(profileData);

            // URLからロールを自動設定
            const urlRole = detectRoleFromUrl();
            if (urlRole && !localStorage.getItem('mapika_user_role')) {
              localStorage.setItem('mapika_user_role', urlRole);
              setUserRole(urlRole);
            }
          } catch (e) {
            console.error('[LIFF] Background: Profile fetch failed:', e);
            hasCompletedAuth = false; // エラー時はリトライ可能にする
          }

          // ログインできたらインターバルをクリア
          if (checkInterval) {
            clearInterval(checkInterval);
            checkInterval = null;
          }
        }
      } catch (e) {
        // エラーは無視（バックグラウンドチェックなので）
      }
    };

    // 即座に最初のチェックを実行
    checkAuthStatus();

    // 2秒ごとにチェック（より頻繁に）
    checkInterval = setInterval(checkAuthStatus, 2000);

    return () => {
      isComponentMounted = false;
      if (checkInterval) {
        clearInterval(checkInterval);
      }
    };
  }, []); // 依存配列を空にして、マウント時のみ実行

  // デモモードフラグ
  const [demoMode] = useState(isDemo);

  // Firestoreからリアルタイムで物件データを読み込む（リトライ付き）
  useEffect(() => {
    // 認証完了まで待つ（デモモードは除く）
    if (!demoMode && userRole === 'host' && !profile?.userId) {
      console.log('[Firestore] Waiting for authentication before loading properties...');
      return;
    }

    let unsubscribe: (() => void) | null = null;
    let retryTimeout: NodeJS.Timeout | null = null;
    let retryCount = 0;
    let isComponentMounted = true;

    const setupListener = () => {
      setIsLoadingProperties(true);
      console.log('[Firestore] Loading properties... (attempt', retryCount + 1, ')');

      try {
        unsubscribe = onSnapshot(
          collection(db, PROPERTIES_COLLECTION),
          (snapshot) => {
            if (!isComponentMounted) return;

            const firestoreProperties: MockProperty[] = snapshot.docs.map(doc => ({
              ...doc.data(),
              id: doc.id,
            })) as MockProperty[];

            console.log('[Firestore] ✓ Properties loaded:', firestoreProperties.length);

            // Firestoreの物件と初期物件をマージ
            const firestoreIds = new Set(firestoreProperties.map(p => p.id));
            const initialNotInFirestore = INITIAL_MOCK_PROPERTIES.filter(p => !firestoreIds.has(p.id));
            setProperties([...initialNotInFirestore, ...firestoreProperties]);
            setIsLoadingProperties(false);
            setLastRefreshed(new Date());
            retryCount = 0; // 成功したらリトライカウントをリセット
          },
          (error) => {
            console.error('[Firestore] ✗ Snapshot error:', error);

            if (!isComponentMounted) return;

            // エラーが起きたら指数バックオフでリトライ
            retryCount++;
            const delay = Math.min(1000 * Math.pow(2, retryCount - 1), 30000); // 最大30秒
            console.log(`[Firestore] Retrying in ${delay}ms...`);

            setIsLoadingProperties(false);

            retryTimeout = setTimeout(() => {
              if (isComponentMounted) {
                // 前のリスナーをクリーンアップしてから再試行
                if (unsubscribe) {
                  unsubscribe();
                  unsubscribe = null;
                }
                setupListener();
              }
            }, delay);
          }
        );
      } catch (error) {
        console.error('[Firestore] Setup error:', error);
        if (!isComponentMounted) return;

        // セットアップエラーの場合もリトライ
        retryCount++;
        const delay = Math.min(1000 * Math.pow(2, retryCount - 1), 30000);
        console.log(`[Firestore] Setup failed, retrying in ${delay}ms...`);

        retryTimeout = setTimeout(() => {
          if (isComponentMounted) {
            setupListener();
          }
        }, delay);
      }
    };

    // 初回読み込み開始
    setupListener();

    // クリーンアップ
    return () => {
      isComponentMounted = false;
      if (unsubscribe) unsubscribe();
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [demoMode, userRole, profile?.userId]); // 認証完了時に再実行

  // Firestoreからリアルタイムで公開タスクを読み込む（リトライ付き）
  useEffect(() => {
    // 認証完了まで待つ（デモモードまたはクルーの場合）
    if (!demoMode && !profile?.userId) {
      console.log('[Firestore] Waiting for authentication before loading tasks...');
      return;
    }

    let unsubscribe: (() => void) | null = null;
    let retryTimeout: NodeJS.Timeout | null = null;
    let retryCount = 0;
    let isComponentMounted = true;

    const setupListener = () => {
      console.log('[Firestore] Loading published tasks... (attempt', retryCount + 1, ')');

      try {
        unsubscribe = onSnapshot(
          collection(db, PUBLISHED_TASKS_COLLECTION),
          (snapshot) => {
            if (!isComponentMounted) return;

            const firestoreTasks: TaskForMap[] = snapshot.docs.map(doc => ({
              ...doc.data(),
              id: doc.id,
            })) as TaskForMap[];

            console.log('[Firestore] ✓ Published tasks loaded:', firestoreTasks.length);
            setPublishedTasks(firestoreTasks);
            retryCount = 0; // 成功したらリトライカウントをリセット
          },
          (error) => {
            console.error('[Firestore] ✗ Published tasks error:', error);

            if (!isComponentMounted) return;

            // エラーが起きたら指数バックオフでリトライ
            retryCount++;
            const delay = Math.min(1000 * Math.pow(2, retryCount - 1), 30000);
            console.log(`[Firestore] Retrying tasks in ${delay}ms...`);

            retryTimeout = setTimeout(() => {
              if (isComponentMounted) {
                if (unsubscribe) {
                  unsubscribe();
                  unsubscribe = null;
                }
                setupListener();
              }
            }, delay);
          }
        );
      } catch (error) {
        console.error('[Firestore] Tasks setup error:', error);
        if (!isComponentMounted) return;

        retryCount++;
        const delay = Math.min(1000 * Math.pow(2, retryCount - 1), 30000);
        console.log(`[Firestore] Tasks setup failed, retrying in ${delay}ms...`);

        retryTimeout = setTimeout(() => {
          if (isComponentMounted) {
            setupListener();
          }
        }, delay);
      }
    };

    // 初回読み込み開始
    setupListener();

    // クリーンアップ
    return () => {
      isComponentMounted = false;
      if (unsubscribe) unsubscribe();
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, [demoMode, profile?.userId]); // 認証完了時に再実行

  // Firestoreからリアルタイムで予約データを読み込む（ホスト用）
  useEffect(() => {
    // ホストのみ予約データを読み込む
    if (userRole !== 'host' || (!demoMode && !profile?.userId)) {
      return;
    }

    let unsubscribe: (() => void) | null = null;
    let isComponentMounted = true;

    const setupListener = () => {
      console.log('[Firestore] Loading reservations...');

      try {
        unsubscribe = onSnapshot(
          collection(db, 'reservations'),
          (snapshot) => {
            if (!isComponentMounted) return;

            const firestoreReservations: Reservation[] = snapshot.docs.map(doc => ({
              ...doc.data(),
              id: doc.id,
            })) as Reservation[];

            console.log('[Firestore] ✓ Reservations loaded:', firestoreReservations.length);
            setReservations(firestoreReservations);
          },
          (error) => {
            console.error('[Firestore] ✗ Reservations error:', error);
          }
        );
      } catch (error) {
        console.error('[Firestore] Reservations setup error:', error);
      }
    };

    setupListener();

    return () => {
      isComponentMounted = false;
      if (unsubscribe) unsubscribe();
    };
  }, [demoMode, userRole, profile?.userId]);

  // 位置情報取得
  useEffect(() => {
    if (isLiffReady) {
      // デモモード時またはホストは恩納村に固定
      if (demoMode || userRole === 'host') {
        setUserLocation(ONNA_VILLAGE);
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLocation({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
        },
        () => {
          // 位置情報取得失敗時は沖縄をデフォルトに
          setUserLocation(OKINAWA_CENTER);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    }
  }, [isLiffReady, demoMode, userRole]);

  // 緊急モード判定関数
  // 条件: チェックイン3時間前まで未マッチング かつ 相場の1.5倍以上で募集
  const calculateEmergencyStatus = useCallback((task: TaskForMap): boolean => {
    // 既にマッチング済みなら緊急ではない
    if (task.status !== 'open') return false;

    // 相場の1.5倍以上でないなら緊急ではない
    if (!task.marketAverage || task.pricing.amount < task.marketAverage * 1.5) return false;

    // チェックイン時刻を計算（scheduledDate + checkoutTime + 清掃時間を考慮）
    // 通常チェックインはチェックアウトの数時間後
    if (!task.scheduledDate?.seconds) return false;

    const now = new Date();
    const taskDate = new Date(task.scheduledDate.seconds * 1000);

    // チェックアウト時刻をパース
    const checkoutTime = task.checkoutTime || '10:00';
    const [checkoutHours, checkoutMinutes] = checkoutTime.split(':').map(Number);
    taskDate.setHours(checkoutHours, checkoutMinutes, 0, 0);

    // チェックアウト時刻から3時間以内なら緊急
    const threeHoursInMs = 3 * 60 * 60 * 1000;
    const timeUntilCheckout = taskDate.getTime() - now.getTime();

    // チェックアウト3時間前以内で、まだチェックアウト時刻を過ぎていない
    return timeUntilCheckout <= threeHoursInMs && timeUntilCheckout > 0;
  }, []);

  // タスクフィルタリング（MOCK_TASKSと公開されたタスクを結合）
  // クルービューではモックデータを非表示（userRoleがnullの場合も非表示）
  const allTasks = useMemo(() => {
    const baseTasks = userRole === 'host'
      ? [...MOCK_TASKS, ...publishedTasks]
      : publishedTasks;

    // 緊急ステータスを動的に計算
    return baseTasks.map(task => ({
      ...task,
      is_emergency: task.is_emergency || calculateEmergencyStatus(task),
    }));
  }, [publishedTasks, userRole, calculateEmergencyStatus]);

  // ホスト用: 緊急ステータス付きの公開タスク
  const publishedTasksWithEmergency = useMemo(() => {
    return publishedTasks.map(task => ({
      ...task,
      is_emergency: task.is_emergency || calculateEmergencyStatus(task),
    }));
  }, [publishedTasks, calculateEmergencyStatus]);

  const { tasks } = useMemo(() => {
    let filtered = allTasks;

    // クルービューでは「募集中(open)」のタスクのみ表示
    // マッチング済み・進行中のタスクは非表示（スロット売り切れ）
    if (userRole === 'crew' || userRole === null) {
      filtered = filtered.filter((task) => task.status === 'open');
    }

    // 日付フィルター（クルー用）
    if (filterDate && userRole === 'crew') {
      const filterDateObj = new Date(filterDate);
      filtered = filtered.filter((task) => {
        if (!task.scheduledDate?.seconds) return true;
        const taskDate = new Date(task.scheduledDate.seconds * 1000);
        return (
          taskDate.getFullYear() === filterDateObj.getFullYear() &&
          taskDate.getMonth() === filterDateObj.getMonth() &&
          taskDate.getDate() === filterDateObj.getDate()
        );
      });
    }

    // 時刻フィルター（クルー用）- 清掃開始時刻でフィルタリング
    if ((filterTimeStart || filterTimeEnd) && userRole === 'crew') {
      filtered = filtered.filter((task) => {
        const cleaningTime = task.cleaningStartTime || task.checkoutTime || '10:00';
        const [hours, minutes] = cleaningTime.split(':').map(Number);
        const taskMinutes = hours * 60 + minutes;

        if (filterTimeStart) {
          const [startH, startM] = filterTimeStart.split(':').map(Number);
          const startMinutes = startH * 60 + startM;
          if (taskMinutes < startMinutes) return false;
        }

        if (filterTimeEnd) {
          const [endH, endM] = filterTimeEnd.split(':').map(Number);
          const endMinutes = endH * 60 + endM;
          if (taskMinutes > endMinutes) return false;
        }

        return true;
      });
    }

    // 距離フィルター
    if (userLocation && selectedRadius > 0) {
      filtered = filtered.filter((task) => {
        const distance = calculateDistance(
          userLocation.lat, userLocation.lng,
          task.geo.lat, task.geo.lng
        );
        return distance <= selectedRadius;
      });
    }

    // レーティングフィルター（カラー別: 0=すべて, 5=ゴールド, 4=ブルー, 3=グリーン, -1=グレー(★1-2)）
    if (selectedRating !== 0) {
      filtered = filtered.filter((task) => filterByPriceRating(task.priceRating || 3, selectedRating));
    }

    // 金額範囲フィルター
    if (priceMin > 0 || priceMax > 0) {
      filtered = filtered.filter((task) => {
        const amount = task.pricing.amount;
        if (priceMin > 0 && amount < priceMin) return false;
        if (priceMax > 0 && amount > priceMax) return false;
        return true;
      });
    }

    // 並べ替え
    if (sortBy === 'price-high') {
      filtered = [...filtered].sort((a, b) => b.pricing.amount - a.pricing.amount);
    } else if (sortBy === 'distance' && userLocation) {
      filtered = [...filtered].sort((a, b) => {
        const distA = calculateDistance(userLocation.lat, userLocation.lng, a.geo.lat, a.geo.lng);
        const distB = calculateDistance(userLocation.lat, userLocation.lng, b.geo.lat, b.geo.lng);
        return distA - distB;
      });
    } else if (sortBy === 'rating') {
      filtered = [...filtered].sort((a, b) => (b.priceRating || 3) - (a.priceRating || 3));
    }

    return { tasks: filtered, nearbyCount: filtered.length, totalCount: allTasks.length };
  }, [allTasks, userLocation, selectedRadius, selectedRating, priceMin, priceMax, sortBy, userRole, filterDate, filterTimeStart, filterTimeEnd]);

  // 進行中タスク（自分が担当しているタスク）
  const inProgressTasks = useMemo(() => {
    if (!profile?.userId) return [];
    return allTasks.filter(
      (task) =>
        task.assignedCrewId === profile.userId &&
        (task.status === 'matched' || task.status === 'in_progress' || task.status === 'reviewing')
    );
  }, [allTasks, profile?.userId]);

  // 完了済みタスク（自分が担当したタスク）
  const completedTasks = useMemo(() => {
    if (!profile?.userId) return [];
    return allTasks.filter(
      (task) => task.assignedCrewId === profile.userId && task.status === 'completed'
    );
  }, [allTasks, profile?.userId]);

  // ハンドラー
  const handleTaskClick = useCallback(async (task: TaskForMap) => {
    setSelectedTask(task);
    setIsDrawerOpen(true);

    // Reset previous data
    setCleaningPhotos([]);
    setAiAnalysis(null);
    setIssueReports([]);

    // Fetch photo reports, AI analysis, and issue reports for completed/reviewing tasks
    if (['in_progress', 'reviewing', 'completed'].includes(task.status)) {
      try {
        // Fetch cleaning photos
        const photosSnapshot = await getDocs(collection(db, 'tasks', task.id, 'cleaningPhotos'));
        const photos = photosSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
        })) as CleaningPhoto[];
        setCleaningPhotos(photos);

        // Fetch AI analysis
        const analysisSnapshot = await getDocs(collection(db, 'tasks', task.id, 'aiAnalysis'));
        if (!analysisSnapshot.empty) {
          const analysisDoc = analysisSnapshot.docs[0];
          setAiAnalysis({
            id: analysisDoc.id,
            ...analysisDoc.data(),
          } as AIAnalysisResult);
        }

        // Fetch issue reports
        const issuesSnapshot = await getDocs(collection(db, 'tasks', task.id, 'issueReports'));
        const issues = issuesSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
        })) as IssueReport[];
        setIssueReports(issues);
      } catch (error) {
        console.error('[TaskDetail] Failed to fetch photo reports:', error);
      }
    }
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    setTimeout(() => {
      setSelectedTask(null);
      setCleaningPhotos([]);
      setAiAnalysis(null);
      setIssueReports([]);
    }, 300);
  }, []);

  const handleLogin = useCallback(async () => {
    try {
      if (!liff.isLoggedIn()) {
        liff.login();
      } else {
        // 既にログイン済みの場合、プロフィールを再取得
        const userProfile = await liff.getProfile();
        const profileData = {
          userId: userProfile.userId,
          displayName: userProfile.displayName,
          pictureUrl: userProfile.pictureUrl,
        };
        setProfile(profileData);
        setIsUserLoggedIn(true);

        // Firebase Auth にサインイン
        await signInWithLiffProfile(profileData);
      }
    } catch (error) {
      console.error('[Login] Error:', error);
      alert('ログインに失敗しました。再度お試しください。');
    }
  }, [signInWithLiffProfile]);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('mapika_user_role');
    setUserRole(null);
    if (liff.isLoggedIn()) {
      liff.logout();
      window.location.reload();
    }
  }, []);

  const handleApply = useCallback(async (taskId: string) => {
    if (!isUserLoggedIn) {
      handleLogin();
      return;
    }
    if (!profile?.userId) {
      alert('ユーザー情報が取得できません');
      return;
    }

    try {
      console.log('[UnifiedApp] Apply to task:', taskId);
      const { matchTask } = await import('@/lib/functions');
      const result = await matchTask(taskId, profile.userId);

      if (result.success) {
        alert('案件に応募しました！マッチングが完了しました。');
        handleCloseDrawer();
        // タスクリストはonSnapshotで自動更新される
      }
    } catch (error) {
      console.error('[UnifiedApp] Apply error:', error);
      const errorMessage = error instanceof Error ? error.message : '応募に失敗しました';
      alert(`応募に失敗しました: ${errorMessage}`);
    }
  }, [isUserLoggedIn, handleLogin, handleCloseDrawer, profile]);

  const handleStartWork = useCallback((task: TaskForMap) => {
    if (!isUserLoggedIn) {
      handleLogin();
      return;
    }
    setWorkflowTask(task);
    handleCloseDrawer();
  }, [isUserLoggedIn, handleLogin, handleCloseDrawer]);

  const handleCleaningComplete = useCallback(() => {
    // CleaningCompletionFlowが内部で全ての処理（写真アップロード、AI評価、ステータス更新）を実行するため、
    // ここではworkflowを閉じて評価モーダルを表示
    console.log('[UnifiedApp] Cleaning completed');
    if (workflowTask) {
      setReviewModalTask(workflowTask);
      setReviewModalHostId(workflowTask.hostId);
    }
    setWorkflowTask(null);
  }, [workflowTask]);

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
        // Google Placesから取得した住所を自動入力
        if (data.address) {
          setDetailedAddress(data.address);
        }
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

  // 物件登録完了（Google Places APIで住所→座標変換）
  const handleRegisterProperty = useCallback(async () => {
    if (!fetchedPropertyData || !cleaningEstimate || !detailedAddress.trim()) return;

    setIsGeocodingAddress(true);

    try {
      // Google Places プロキシで住所から座標を取得
      console.log('[Register] Geocoding address:', detailedAddress);
      const placesUrl = `https://mapika.jp/api/google-places-proxy.php?query=${encodeURIComponent(detailedAddress)}&region=jp`;
      const placesResponse = await fetch(placesUrl);
      const placesData = await placesResponse.json();

      console.log('[Register] Geocoding result:', placesData);

      // 座標取得に失敗した場合はエラー表示
      if (!placesData.success || !placesData.lat || !placesData.lng) {
        const errorMsg = placesData.error || '住所が見つかりませんでした';
        console.error('[Register] Geocoding failed:', errorMsg);
        alert(
          `❌ 住所から位置情報を取得できませんでした。\n\n` +
          `入力された住所: ${detailedAddress}\n` +
          `エラー: ${errorMsg}\n\n` +
          `より詳しい住所（都道府県、市区町村、番地など）を入力してください。`
        );
        setIsGeocodingAddress(false);
        return;
      }

      const geo = { lat: placesData.lat, lng: placesData.lng };
      console.log('[Register] Coordinates obtained:', geo);

      // 新しい物件を作成
      const newProperty: MockProperty = {
        id: `prop-${Date.now()}`,
        name: fetchedPropertyData.name,
        status: 'vacant',
        address: detailedAddress, // 入力された詳細住所を使用
        geo: geo,
        rooms: fetchedPropertyData.rooms,
        bathrooms: fetchedPropertyData.bathrooms,
        maxGuests: fetchedPropertyData.maxGuests,
        sqm: fetchedPropertyData.sqm,
        airbnbUrl: airbnbUrl,
        cleaningFee: cleaningEstimate.recommended,
        description: fetchedPropertyData.description,
        photoUrl: fetchedPropertyData.photoUrl,
        photos: fetchedPropertyData.photos,
      };

      // 物件リストに追加してサーバーに保存
      setProperties(prev => [...prev, newProperty]);
      savePropertyToFirestore(newProperty);

      console.log('[Property Register] Registered:', newProperty);

      // リセットして管理物件タブへ移動
      setAirbnbUrl('');
      setFetchedPropertyData(null);
      setCleaningEstimate(null);
      setFetchError(null);
      setDetailedAddress('');
      setActiveTab('list');
    } catch (error) {
      console.error('[Geocoding] Error:', error);
      alert('住所の処理中にエラーが発生しました。もう一度お試しください。');
    } finally {
      setIsGeocodingAddress(false);
    }
  }, [fetchedPropertyData, cleaningEstimate, airbnbUrl, detailedAddress]);

  // 物件削除
  const handleDeleteProperties = useCallback(() => {
    if (selectedForDelete.size === 0) return;

    const idsToDelete = Array.from(selectedForDelete);

    // サーバーから削除
    deletePropertiesFromFirestore(idsToDelete);

    // ローカルステートから削除
    setProperties(prev => prev.filter(p => !selectedForDelete.has(p.id)));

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
    console.log('[Jump] Button clicked! Properties count:', properties.length);

    if (properties.length === 0) {
      console.log('[Jump] No properties found');
      alert('登録されている物件がありません');
      return;
    }

    // 清掃料金が設定されている物件のみをフィルター
    const propertiesWithFee = properties.filter(p => (p.cleaningFee || 0) > 0);
    console.log('[Jump] Properties with cleaning fee:', propertiesWithFee.length);

    if (propertiesWithFee.length === 0) {
      console.log('[Jump] No properties with cleaning fee found');
      // cleaningFeeがない場合は最初の物件に移動
      const firstProperty = properties[0];
      console.log('[Jump] Using first property:', firstProperty.name, 'location:', firstProperty.geo);
      setHostViewMode('properties');
      setUserLocation({ lat: firstProperty.geo.lat, lng: firstProperty.geo.lng });
      return;
    }

    // 清掃料金が最も高い物件を見つける
    const highestProperty = propertiesWithFee.reduce((max, prop) => {
      console.log('[Jump] Checking property:', prop.name, 'cleaningFee:', prop.cleaningFee);
      return (prop.cleaningFee || 0) > (max.cleaningFee || 0) ? prop : max;
    }, propertiesWithFee[0]);

    console.log('[Jump] Highest property:', highestProperty.name, 'fee:', highestProperty.cleaningFee, 'location:', highestProperty.geo);

    // 物件ビューに切り替えてから位置へマップを移動
    setHostViewMode('properties');
    setUserLocation({ lat: highestProperty.geo.lat, lng: highestProperty.geo.lng });
  }, [properties]);

  // クイック場所選択（沖縄の主要エリア）
  const quickLocations = [
    { name: '那覇', lat: 26.2124, lng: 127.6809 },
    { name: '北谷', lat: 26.3344, lng: 127.7580 },
    { name: '恩納村', lat: 26.4417, lng: 127.7692 },
    { name: '名護', lat: 26.5916, lng: 127.9772 },
    { name: '宜野湾', lat: 26.2816, lng: 127.7785 },
  ];

  // ローディング画面は表示せず、すぐに地図を表示
  // 認証はバックグラウンドで実行される

  return (
    <div className="fixed inset-0 bg-gray-50 flex flex-col overflow-hidden">
      {/* Header */}
      <header className="bg-white shadow-sm px-4 py-3 flex items-center justify-between flex-shrink-0 safe-top z-[100] relative">
        <div className="flex items-center gap-2">
          {isUserLoggedIn && profile?.displayName ? (
            <h1 className="text-lg font-bold text-gray-800">
              {profile.displayName}
            </h1>
          ) : (
            <h1 className="text-xl font-bold" style={{ color: BRAND_GREEN }}>
              マピカ
            </h1>
          )}
          {userRole && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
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
                    className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 transition-colors"
                    title="場所検索"
                  >
                    <StatusIcon type="search" className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => setShowFilters(!showFilters)}
                    className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
                      showFilters || selectedRating > 0 || selectedRadius > 0
                        ? 'text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                    style={showFilters || selectedRating > 0 || selectedRadius > 0 ? { backgroundColor: BRAND_GREEN } : undefined}
                    title="フィルター"
                  >
                    <StatusIcon type="filter" className="w-5 h-5" />
                  </button>
                </>
              )}
              {/* 最高清掃料物件へジャンプ（常に表示） */}
              <button
                onClick={handleJumpToHighestFeeProperty}
                className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-emerald-100 flex items-center justify-center text-gray-600 hover:text-emerald-600 transition-colors"
                title="最高清掃料物件へ移動"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="4" />
                  <line x1="12" y1="2" x2="12" y2="6" />
                  <line x1="12" y1="18" x2="12" y2="22" />
                  <line x1="2" y1="12" x2="6" y2="12" />
                  <line x1="18" y1="12" x2="22" y2="12" />
                </svg>
              </button>
              {/* ビュー切り替え */}
              <button
                onClick={() => setHostViewMode(hostViewMode === 'map' ? 'properties' : 'map')}
                className="w-11 h-11 rounded-xl text-white flex items-center justify-center"
                style={{ backgroundColor: BRAND_GREEN }}
                title={hostViewMode === 'map' ? '案件ビュー' : '物件ビュー'}
              >
                <StatusIcon type={hostViewMode === 'map' ? 'location' : 'home'} className="w-5 h-5" />
              </button>
            </>
          )}

          {/* クルー用: マップタブ時のボタン */}
          {userRole === 'crew' && activeTab === 'map' && (
            <>
              {/* 現在地に戻るボタン */}
              {userLocation && (
                <button
                  onClick={() => {
                    setUserLocation({ ...userLocation });
                  }}
                  className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors"
                  title="現在地に戻る"
                >
                  <div className="w-5 h-5 bg-emerald-500 rounded-full border-2 border-white" style={{ boxShadow: '0 0 0 2px #10B981' }} />
                </button>
              )}
              <button
                onClick={() => setShowLocationSearch(true)}
                className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 transition-colors"
                title="場所検索"
              >
                <StatusIcon type="search" className="w-5 h-5" />
              </button>
              <button
                onClick={() => setShowFilters(!showFilters)}
                className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${
                  showFilters || selectedRating > 0 || selectedRadius > 0
                    ? 'text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
                style={showFilters || selectedRating > 0 || selectedRadius > 0 ? { backgroundColor: BRAND_GREEN } : undefined}
                title="フィルター"
              >
                <StatusIcon type="filter" className="w-5 h-5" />
              </button>
            </>
          )}

          {/* 通知ベル */}
          {isUserLoggedIn && profile?.userId && (
            <NotificationBell
              userId={profile.userId}
              onNotificationClick={(notification) => {
                // タスク関連の通知の場合、該当タスクを開く
                if (notification.data?.taskId) {
                  const task = tasks.find(t => t.id === notification.data?.taskId);
                  if (task) {
                    setSelectedTask(task);
                  }
                }
              }}
            />
          )}

          {/* プロフィール/ログインボタン */}
          {isUserLoggedIn && profile ? (
            <div className="flex items-center justify-center w-11 h-11">
              {profile.pictureUrl ? (
                <img src={profile.pictureUrl} alt="" className="w-9 h-9 rounded-full border-2 border-green-400" />
              ) : (
                <div className="w-9 h-9 rounded-full bg-green-100 flex items-center justify-center text-green-600 text-base">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
              )}
            </div>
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

      {/* Main Content */}
      <main className="flex-1 relative overflow-hidden">
        {/* ホスト: カレンダータブ */}
        {activeTab === 'calendar' && userRole === 'host' && (
          <div className="h-full w-full">
            <CalendarView
              tasks={publishedTasks}
              reservations={reservations}
              properties={properties.map(p => ({ id: p.id, name: p.name }))}
              onDateClick={(date, events) => {
                setSelectedDate(date);
                setSelectedDateEvents(events);
                setIsDayDetailOpen(true);
              }}
            />
          </div>
        )}

        {/* ホスト: スケジュールタブ */}
        {activeTab === 'schedule' && userRole === 'host' && (
          <div className="h-full w-full">
            <ScheduleView
              tasks={publishedTasksWithEmergency}
              reservations={reservations}
              properties={properties.map(p => ({ id: p.id, name: p.name }))}
              onTaskClick={handleTaskClick}
              onAddCleaning={(propertyId, date) => {
                console.log('[Schedule] Add cleaning for:', propertyId, date);
                // TODO: タスク作成ダイアログ
              }}
              onPropertyClick={(propertyId) => {
                const prop = properties.find(p => p.id === propertyId);
                if (prop) setSelectedProperty(prop);
              }}
            />
          </div>
        )}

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
                            <p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><StatusIcon type="location" className="w-3 h-3" /> 距離</p>
                            <div className="flex gap-1 flex-wrap">
                              {RADIUS_OPTIONS.map((option) => (
                                <button
                                  key={option.value}
                                  onClick={() => setSelectedRadius(option.value)}
                                  className={`px-2 py-1 rounded-full text-xs font-medium ${
                                    selectedRadius === option.value
                                      ? 'bg-emerald-500 text-white'
                                      : 'bg-gray-100 text-gray-600'
                                  }`}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><StatusIcon type="coin" className="w-3 h-3" /> 報酬ランク</p>
                            <div className="flex gap-1 flex-wrap">
                              {PRICE_RATING_FILTER_OPTIONS.map((option) => (
                                <button
                                  key={option.value}
                                  onClick={() => setSelectedRating(option.value)}
                                  className={`px-2.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                                    selectedRating === option.value
                                      ? 'text-white shadow-md'
                                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                  }`}
                                  style={selectedRating === option.value ? {
                                    backgroundColor: option.color || BRAND_GREEN
                                  } : undefined}
                                >
                                  {option.label}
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
                {/* フィルターパネル */}
                {showFilters && (
                  <div className="absolute top-2 left-2 right-2 bg-white rounded-xl shadow-lg p-3 z-[1000]">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-sm font-medium text-gray-700">絞り込み</p>
                      <button onClick={() => setShowFilters(false)} className="text-gray-400 text-lg">×</button>
                    </div>
                    <div className="space-y-3">
                      <div>
                        <p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><StatusIcon type="location" className="w-3 h-3" /> 距離</p>
                        <div className="flex gap-1 flex-wrap">
                          {RADIUS_OPTIONS.map((option) => (
                            <button
                              key={option.value}
                              onClick={() => setSelectedRadius(option.value)}
                              className={`px-2 py-1 rounded-full text-xs font-medium ${
                                selectedRadius === option.value
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 mb-1 flex items-center gap-1"><StatusIcon type="coin" className="w-3 h-3" /> 報酬ランク</p>
                        <div className="flex gap-1 flex-wrap">
                          {PRICE_RATING_FILTER_OPTIONS.map((option) => (
                            <button
                              key={option.value}
                              onClick={() => setSelectedRating(option.value)}
                              className={`px-2.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                                selectedRating === option.value
                                  ? 'text-white shadow-md'
                                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                              }`}
                              style={selectedRating === option.value ? {
                                backgroundColor: option.color || BRAND_GREEN
                              } : undefined}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {/* 日付フィルター */}
                      <div>
                        <p className="text-xs text-gray-500 mb-1 flex items-center gap-1">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          日付
                        </p>
                        <div className="flex gap-2 items-center">
                          <input
                            type="date"
                            value={filterDate}
                            onChange={(e) => setFilterDate(e.target.value)}
                            className="flex-1 px-2 py-1 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                          />
                          {filterDate && (
                            <button
                              onClick={() => setFilterDate('')}
                              className="text-gray-400 hover:text-gray-600"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </div>
                      {/* 時間帯フィルター */}
                      <div>
                        <p className="text-xs text-gray-500 mb-1 flex items-center gap-1">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          時間帯
                        </p>
                        <div className="flex gap-2 items-center">
                          <input
                            type="time"
                            value={filterTimeStart}
                            onChange={(e) => setFilterTimeStart(e.target.value)}
                            className="flex-1 px-2 py-1 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            placeholder="開始"
                          />
                          <span className="text-gray-400 text-xs">〜</span>
                          <input
                            type="time"
                            value={filterTimeEnd}
                            onChange={(e) => setFilterTimeEnd(e.target.value)}
                            className="flex-1 px-2 py-1 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            placeholder="終了"
                          />
                          {(filterTimeStart || filterTimeEnd) && (
                            <button
                              onClick={() => {
                                setFilterTimeStart('');
                                setFilterTimeEnd('');
                              }}
                              className="text-gray-400 hover:text-gray-600"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </div>
                      {/* フィルタークリアボタン */}
                      {(filterDate || filterTimeStart || filterTimeEnd || selectedRadius > 0 || selectedRating > 0) && (
                        <button
                          onClick={() => {
                            setFilterDate('');
                            setFilterTimeStart('');
                            setFilterTimeEnd('');
                            setSelectedRadius(0);
                            setSelectedRating(0);
                          }}
                          className="w-full py-1.5 text-xs text-gray-500 bg-gray-100 rounded-lg hover:bg-gray-200"
                        >
                          フィルターをクリア
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ホスト: 物件タブ (旧 管理物件リスト) */}
        {activeTab === 'properties' && userRole === 'host' && (
          <div className="p-4 space-y-4 overflow-y-auto h-full pb-40">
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
                  <div className="flex items-center gap-1">
                    {/* 物件追加ボタン */}
                    <button
                      onClick={() => setShowPropertyRegisterModal(true)}
                      className="p-2 rounded-lg hover:bg-gray-100 text-emerald-500 hover:text-emerald-600 transition-colors"
                      title="物件を追加"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="12" y1="5" x2="12" y2="19"></line>
                        <line x1="5" y1="12" x2="19" y2="12"></line>
                      </svg>
                    </button>
                    {/* 更新ボタン */}
                    <button
                      onClick={handleRefreshProperties}
                      disabled={isRefreshing}
                      className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-emerald-500 transition-colors disabled:opacity-50"
                      title="データを更新"
                    >
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={isRefreshing ? 'animate-spin' : ''}
                      >
                        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                        <path d="M21 3v5h-5" />
                      </svg>
                    </button>
                    {/* 削除ボタン */}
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
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(['recruiting_crew', 'cleaning_waiting', 'cleaning_in_progress', 'cleaning_done', 'guest_staying'] as PropertyStatus[]).map(status => {
                  const config = PROPERTY_STATUS_CONFIG[status];
                  const count = properties.filter(p => p.status === status).length;
                  if (count === 0) return null;
                  return (
                    <span key={status} className={`px-3 py-1 rounded-full text-xs font-medium ${config.bgColor} ${config.color} border ${config.borderColor} flex items-center gap-1`}>
                      <StatusIcon type={config.iconType} className="w-3 h-3" /> {config.label}: {count}
                    </span>
                  );
                })}
                {isLoadingProperties ? (
                  <span className="px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500 flex items-center gap-1">
                    <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    読み込み中...
                  </span>
                ) : properties.length === 0 ? (
                  <span className="px-3 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500">
                    物件がありません
                  </span>
                ) : null}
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
                    onClick={() => {
                      if (isDeleteMode) {
                        toggleDeleteSelection(property.id);
                      } else {
                        setSelectedProperty(property);
                      }
                    }}
                    className={`rounded-xl border-2 overflow-hidden cursor-pointer active:scale-[0.98] transition-transform ${config.bgColor} ${config.borderColor} ${config.animate ? 'animate-border-pulse' : ''} ${isSelected ? 'ring-2 ring-red-500 ring-offset-2' : ''}`}
                  >
                    {/* 物件写真プレビュー */}
                    {property.photoUrl && (
                      <div className="w-full h-32 bg-gray-200 relative">
                        <img
                          src={property.photoUrl}
                          alt={property.name}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                        {isDeleteMode && isSelected && (
                          <div className="absolute inset-0 bg-red-500/30 flex items-center justify-center">
                            <div className="w-10 h-10 rounded-full bg-red-500 flex items-center justify-center">
                              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3">
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="p-4">
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex items-start gap-3">
                        {isDeleteMode && !property.photoUrl && (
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
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${config.bgColor} ${config.color} border ${config.borderColor} flex items-center gap-1 ${config.animate ? 'animate-pulse-slow' : ''}`}>
                        <StatusIcon type={config.iconType} className="w-3 h-3" /> {config.label}
                      </span>
                    </div>

                    {property.status === 'cleaning_in_progress' && property.cleaningCrew && (
                      <p className="text-sm text-sky-600 mt-2 flex items-center gap-1">
                        <StatusIcon type="sparkle" className="w-4 h-4" /> {property.cleaningCrew}さんが清掃中
                      </p>
                    )}
                    {property.status === 'cleaning_waiting' && property.nextCheckin && (
                      <p className="text-sm text-amber-600 mt-2 flex items-center gap-1">
                        <StatusIcon type="clock" className="w-4 h-4" /> 次のチェックイン: {property.nextCheckin}
                      </p>
                    )}
                    {property.status === 'cleaning_done' && property.nextCheckin && (
                      <p className="text-sm text-emerald-600 mt-2 flex items-center gap-1">
                        <StatusIcon type="check" className="w-4 h-4" /> 準備完了 - チェックイン: {property.nextCheckin}
                      </p>
                    )}
                    {property.status === 'guest_staying' && property.nextCheckout && (
                      <p className="text-sm text-rose-600 mt-2 flex items-center gap-1">
                        <StatusIcon type="bed" className="w-4 h-4" /> チェックアウト: {property.nextCheckout}
                      </p>
                    )}

                    {(property.status === 'cleaning_waiting' || property.status === 'cleaning_in_progress') && (
                      <div className="flex gap-2 mt-3">
                        {property.status === 'cleaning_waiting' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedProperty(property);
                            }}
                            className="flex-1 py-2 text-white rounded-lg text-sm font-medium"
                            style={{ backgroundColor: BRAND_GREEN }}
                          >
                            クルーを探す
                          </button>
                        )}
                        {property.status === 'cleaning_in_progress' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedProperty(property);
                            }}
                            className="flex-1 py-2 bg-emerald-500 text-white rounded-lg text-sm font-medium"
                          >
                            進捗を確認
                          </button>
                        )}
                      </div>
                    )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* クルー: 案件リスト */}
        {activeTab === 'list' && userRole !== 'host' && (
          <div className="flex flex-col h-full pb-24">
            {/* ヘッダー：タイトルとフィルターボタン */}
            <div className="flex items-center justify-between p-4 pb-2">
              <h2 className="font-bold text-lg text-gray-800">募集中の案件</h2>
              <button
                onClick={() => setShowFilters(!showFilters)}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-sm font-medium transition-colors ${
                  showFilters || selectedRating > 0 || selectedRadius > 0 || priceMin > 0 || priceMax > 0 || sortBy !== 'none' || filterDate || filterTimeStart || filterTimeEnd
                    ? 'text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
                style={showFilters || selectedRating > 0 || selectedRadius > 0 || priceMin > 0 || priceMax > 0 || sortBy !== 'none' || filterDate || filterTimeStart || filterTimeEnd ? { backgroundColor: BRAND_GREEN } : undefined}
              >
                <StatusIcon type="filter" className="w-4 h-4" />
                絞り込み
              </button>
            </div>

            {/* フィルター・ソートパネル */}
            {showFilters && (
              <div className="mx-4 mb-3 bg-white rounded-xl shadow-lg p-3 border border-gray-100">
                <div className="space-y-3">
                  {/* 並べ替え */}
                  <div>
                    <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="14" y2="18"/>
                      </svg>
                      並べ替え
                    </p>
                    <div className="flex gap-1.5 flex-wrap">
                      <button
                        onClick={() => setSortBy('none')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          sortBy === 'none' ? 'text-white' : 'bg-gray-100 text-gray-600'
                        }`}
                        style={sortBy === 'none' ? { backgroundColor: BRAND_GREEN } : undefined}
                      >
                        デフォルト
                      </button>
                      <button
                        onClick={() => setSortBy('price-high')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          sortBy === 'price-high' ? 'text-white' : 'bg-gray-100 text-gray-600'
                        }`}
                        style={sortBy === 'price-high' ? { backgroundColor: BRAND_GREEN } : undefined}
                      >
                        金額が高い順
                      </button>
                      <button
                        onClick={() => setSortBy('distance')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          sortBy === 'distance' ? 'text-white' : 'bg-gray-100 text-gray-600'
                        }`}
                        style={sortBy === 'distance' ? { backgroundColor: BRAND_GREEN } : undefined}
                        disabled={!userLocation}
                      >
                        距離が近い順
                      </button>
                      <button
                        onClick={() => setSortBy('rating')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          sortBy === 'rating' ? 'text-white' : 'bg-gray-100 text-gray-600'
                        }`}
                        style={sortBy === 'rating' ? { backgroundColor: BRAND_GREEN } : undefined}
                      >
                        高ランク順
                      </button>
                    </div>
                  </div>

                  {/* 金額範囲 */}
                  <div>
                    <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                      <StatusIcon type="coin" className="w-3 h-3" />
                      金額範囲
                    </p>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={priceMin || ''}
                        onChange={(e) => setPriceMin(parseInt(e.target.value) || 0)}
                        placeholder="下限"
                        className="flex-1 px-2 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <span className="text-gray-400 text-xs">〜</span>
                      <input
                        type="number"
                        value={priceMax || ''}
                        onChange={(e) => setPriceMax(parseInt(e.target.value) || 0)}
                        placeholder="上限"
                        className="flex-1 px-2 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <span className="text-xs text-gray-500">円</span>
                    </div>
                  </div>

                  {/* ランク */}
                  <div>
                    <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                      <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/>
                      </svg>
                      ランク
                    </p>
                    <div className="flex gap-1.5 flex-wrap">
                      {[0, 3, 4, 5].map((rating) => (
                        <button
                          key={rating}
                          onClick={() => setSelectedRating(rating)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            selectedRating === rating ? 'text-white' : 'bg-gray-100 text-gray-600'
                          }`}
                          style={selectedRating === rating ? { backgroundColor: BRAND_GREEN } : undefined}
                        >
                          {rating === 0 ? '全て' : (
                            <span className="flex items-center gap-0.5">
                              <StatusIcon type="star" className="w-3 h-3" />
                              {rating}以上
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 距離 */}
                  <div>
                    <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                      <StatusIcon type="location" className="w-3 h-3" />
                      距離
                    </p>
                    <div className="flex gap-1.5 flex-wrap">
                      {RADIUS_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          onClick={() => setSelectedRadius(option.value)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            selectedRadius === option.value ? 'text-white' : 'bg-gray-100 text-gray-600'
                          }`}
                          style={selectedRadius === option.value ? { backgroundColor: BRAND_GREEN } : undefined}
                          disabled={option.value > 0 && !userLocation}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 日付 */}
                  <div>
                    <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      日付
                    </p>
                    <div className="flex gap-2 items-center">
                      <input
                        type="date"
                        value={filterDate}
                        onChange={(e) => setFilterDate(e.target.value)}
                        className="flex-1 px-2 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      {filterDate && (
                        <button
                          onClick={() => setFilterDate('')}
                          className="text-gray-400 hover:text-gray-600 text-sm"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 時間帯 */}
                  <div>
                    <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      時間帯
                    </p>
                    <div className="flex gap-2 items-center">
                      <input
                        type="time"
                        value={filterTimeStart}
                        onChange={(e) => setFilterTimeStart(e.target.value)}
                        className="flex-1 px-2 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <span className="text-gray-400 text-xs">〜</span>
                      <input
                        type="time"
                        value={filterTimeEnd}
                        onChange={(e) => setFilterTimeEnd(e.target.value)}
                        className="flex-1 px-2 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      {(filterTimeStart || filterTimeEnd) && (
                        <button
                          onClick={() => {
                            setFilterTimeStart('');
                            setFilterTimeEnd('');
                          }}
                          className="text-gray-400 hover:text-gray-600 text-sm"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>

                  {/* クリアボタン */}
                  {(selectedRating > 0 || selectedRadius > 0 || priceMin > 0 || priceMax > 0 || sortBy !== 'none' || filterDate || filterTimeStart || filterTimeEnd) && (
                    <button
                      onClick={() => {
                        setSelectedRating(0);
                        setSelectedRadius(0);
                        setPriceMin(0);
                        setPriceMax(0);
                        setSortBy('none');
                        setFilterDate('');
                        setFilterTimeStart('');
                        setFilterTimeEnd('');
                      }}
                      className="w-full py-2 bg-gray-100 text-gray-600 rounded-lg text-xs font-medium hover:bg-gray-200 transition-colors"
                    >
                      すべてクリア
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 案件リスト */}
            <div className="flex-1 overflow-y-auto px-4 space-y-3">
            {tasks.length === 0 ? (
                <div className="text-center py-16 text-gray-400">
                  <div className="flex justify-center mb-4">
                    <StatusIcon type="emptyInbox" className="w-16 h-16 text-gray-300" />
                  </div>
                  <p className="font-medium text-gray-600">条件に合う案件がありません</p>
                  <p className="text-sm text-gray-400 mt-1">フィルター条件を変更してみてください</p>
                </div>
              ) : (
                tasks.map((task) => {
                  const rating = task.priceRating || 3;
                  const distance = userLocation
                    ? calculateDistance(userLocation.lat, userLocation.lng, task.geo.lat, task.geo.lng)
                    : null;

                  // カラースキーム（Fortniteスタイル）
                  // 緊急: 赤い高速点滅（チェックイン3時間前 & 相場1.5倍以上）
                  // ★1-2: スレートグレー（お手軽）- Appleスタイルの洗練されたグレー
                  // ★3: グリーン（標準）- ブランドカラー
                  // ★4: ブルー（好条件）- リッチな演出
                  // ★5: ゴールド（お宝）- ポワンポワンエフェクト
                  const getCardStyle = () => {
                    if (task.is_emergency) {
                      return {
                        container: 'bg-red-50 border-2 border-red-400 shadow-lg animate-emergency-border-pulse',
                        isGold: false,
                        isEmergency: true,
                      };
                    }
                    switch (rating) {
                      case 5: // ゴールド - お宝案件
                        return {
                          container: 'bg-amber-50 border-2 border-amber-400 shadow-lg animate-border-pulse',
                          isGold: true,
                          isEmergency: false,
                        };
                      case 4: // ブルー - 好条件
                        return {
                          container: 'bg-blue-50 border-2 border-blue-400 shadow-md',
                          isGold: false,
                          isEmergency: false,
                        };
                      case 3: // グリーン - 標準（ブランドカラー）
                        return {
                          container: 'bg-white border-2 border-emerald-400 shadow-sm',
                          isGold: false,
                          isEmergency: false,
                        };
                      case 2: // スレートグレー - お手軽
                      case 1:
                      default:
                        return {
                          container: 'bg-slate-50 border border-slate-200 shadow-sm',
                          isGold: false,
                          isEmergency: false,
                        };
                    }
                  };

                  const cardStyle = getCardStyle();

                  return (
                    <button
                      key={task.id}
                      onClick={() => handleTaskClick(task)}
                      className={`w-full rounded-2xl text-left transition-all hover:shadow-lg active:scale-[0.98] overflow-hidden ${cardStyle.container}`}
                    >
                      <div className="flex">
                        {/* 左側: タスク情報 */}
                        <div className="flex-1 p-4">
                          <div className="flex justify-between items-start mb-2">
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium flex items-center gap-1 ${
                              task.is_emergency ? 'bg-red-100 text-red-700' :
                              rating === 5 ? 'bg-amber-100 text-amber-700' :
                              rating === 4 ? 'bg-blue-100 text-blue-700' :
                              rating === 3 ? 'bg-emerald-100 text-emerald-700' :
                              'bg-slate-100 text-slate-600'
                            }`}>
                              <StatusIcon type={task.is_emergency ? 'emergency' : rating >= 4 ? 'sparkle' : 'clock'} className="w-3 h-3" />
                              {task.is_emergency ? '緊急' :
                               rating === 5 ? 'お宝' :
                               rating === 4 ? '好条件' :
                               rating === 3 ? '標準' : 'お手軽'}
                            </span>
                            <span className={`font-bold text-lg ${
                              task.is_emergency ? 'text-red-600' :
                              rating === 5 ? 'text-amber-600' :
                              rating === 4 ? 'text-blue-600' :
                              rating === 3 ? 'text-emerald-600' :
                              'text-slate-700'
                            }`}>
                              ¥{task.pricing.amount.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center justify-between mb-2">
                            <PriceRatingBadge level={rating as PriceRatingLevel} size="sm" />
                            {task.marketAverage && (
                              <span className="text-xs text-gray-400">相場 ¥{task.marketAverage.toLocaleString()}</span>
                            )}
                          </div>
                          <div className="flex items-center justify-between">
                            <p className="text-sm text-gray-600">{task.checkoutTime} チェックアウト</p>
                            {distance !== null && (
                              <span className="text-xs text-gray-500 flex items-center gap-1">
                                <StatusIcon type="location" className="w-3 h-3" />
                                {distance < 1 ? `${Math.round(distance * 1000)}m` : `${distance.toFixed(1)}km`}
                              </span>
                            )}
                          </div>
                          {task.notes && <p className="text-xs text-gray-400 mt-1 truncate">{task.notes}</p>}
                        </div>

                        {/* 右側: 物件サムネイル */}
                        <div className="w-24 flex-shrink-0 relative">
                          {task.photoUrl ? (
                            <img
                              src={task.photoUrl}
                              alt={task.propertyName || '物件'}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center">
                              <svg className="w-8 h-8 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                              </svg>
                            </div>
                          )}
                          {/* ゴールドのキラキラエフェクト */}
                          {cardStyle.isGold && (
                            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                              <div className="absolute top-1 right-1 text-amber-400 animate-sparkle-star text-sm">✦</div>
                              <div className="absolute bottom-2 left-1 text-amber-300 animate-sparkle-star-delayed text-xs">✦</div>
                            </div>
                          )}
                          {/* 緊急マーク */}
                          {cardStyle.isEmergency && (
                            <div className="absolute inset-0 pointer-events-none flex items-center justify-center bg-red-500/20">
                              <span className="text-3xl animate-pulse">🚨</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* クルー: 進行中タブ */}
        {activeTab === 'in_progress' && userRole !== 'host' && (
          <div className="flex flex-col h-full pb-24">
            <div className="p-4 pb-2">
              <h2 className="font-bold text-lg text-gray-800">進行中の案件</h2>
              <p className="text-xs text-gray-500 mt-1">
                {inProgressTasks.length}件の案件を進行中
              </p>
            </div>

            <div className="flex-1 overflow-y-auto px-4 space-y-3">
              {inProgressTasks.length === 0 ? (
                <div className="text-center py-16 text-gray-400">
                  <div className="flex justify-center mb-4">
                    <StatusIcon type="clipboard" className="w-16 h-16 text-gray-300" />
                  </div>
                  <p className="font-medium text-gray-600">進行中の案件はありません</p>
                  <p className="text-sm text-gray-400 mt-1">案件に応募すると、ここに表示されます</p>
                </div>
              ) : (
                inProgressTasks.map((task) => {
                  const statusLabel =
                    task.status === 'matched' ? '清掃開始待ち' :
                    task.status === 'in_progress' ? '作業中' :
                    task.status === 'reviewing' ? 'レビュー待ち' : task.status;

                  const statusColor =
                    task.status === 'matched' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                    task.status === 'in_progress' ? 'bg-green-50 text-green-700 border-green-200' :
                    'bg-yellow-50 text-yellow-700 border-yellow-200';

                  const statusIcon =
                    task.status === 'matched' ? 'clock' :
                    task.status === 'in_progress' ? 'sparkle' :
                    'hourglass';

                  return (
                    <button
                      key={task.id}
                      onClick={() => handleTaskClick(task)}
                      className="w-full p-4 rounded-2xl text-left bg-white border border-gray-200 shadow-sm transition-all hover:shadow-md active:scale-[0.98]"
                    >
                      <div className="flex justify-between items-start mb-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${statusColor} flex items-center gap-1`}>
                          <StatusIcon type={statusIcon} className="w-3 h-3" />
                          {statusLabel}
                        </span>
                        <span className="font-bold text-gray-800 text-lg">
                          ¥{task.pricing.amount.toLocaleString()}
                        </span>
                      </div>
                      <p className="font-medium text-gray-800 mb-1">{task.propertyName || '物件名未設定'}</p>
                      <p className="text-sm text-gray-600">{task.checkoutTime} チェックアウト</p>
                      <p className="text-xs text-gray-400 mt-1">{task.address || '住所未設定'}</p>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* クルー: 完了済みタブ */}
        {activeTab === 'completed' && userRole !== 'host' && (
          <div className="flex flex-col h-full pb-24">
            <div className="p-4 pb-2">
              <h2 className="font-bold text-lg text-gray-800">完了済みの案件</h2>
              <p className="text-xs text-gray-500 mt-1">
                {completedTasks.length}件の案件を完了
              </p>
            </div>

            <div className="flex-1 overflow-y-auto px-4 space-y-3">
              {completedTasks.length === 0 ? (
                <div className="text-center py-16 text-gray-400">
                  <div className="flex justify-center mb-4">
                    <StatusIcon type="package" className="w-16 h-16 text-gray-300" />
                  </div>
                  <p className="font-medium text-gray-600">完了した案件はありません</p>
                  <p className="text-sm text-gray-400 mt-1">完了した案件がここに表示されます</p>
                </div>
              ) : (
                completedTasks.map((task) => {
                  const crewPayout = task.payment?.crewPayout || Math.round(task.pricing.amount * 0.8);
                  const isPaid = task.payment?.capturedAt != null;

                  return (
                    <button
                      key={task.id}
                      onClick={() => handleTaskClick(task)}
                      className="w-full p-4 rounded-2xl text-left shadow-sm hover:shadow-md bg-white border border-gray-100 transition-all active:scale-[0.98]"
                    >
                      <div className="flex justify-between items-start mb-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-gray-50 text-gray-700 border border-gray-200 flex items-center gap-1">
                            <StatusIcon type="check" className="w-3 h-3" />
                            完了
                          </span>
                          {isPaid ? (
                            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700 border border-green-200 flex items-center gap-1">
                              <StatusIcon type="creditCard" className="w-3 h-3" />
                              入金済み
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-50 text-yellow-700 border border-yellow-200 flex items-center gap-1">
                              <StatusIcon type="hourglass" className="w-3 h-3" />
                              入金処理中
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-gray-500">受取額</p>
                          <p className="font-bold text-green-600 text-lg">
                            ¥{crewPayout.toLocaleString()}
                          </p>
                        </div>
                      </div>
                      <p className="font-medium text-gray-800 mb-1">{task.propertyName || '物件名未設定'}</p>
                      <p className="text-sm text-gray-600">
                        {task.updatedAt
                          ? new Date((task.updatedAt as any).seconds * 1000).toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' })
                          : '日付不明'}
                      </p>
                      <p className="text-xs text-gray-400 mt-1">{task.address || '住所未設定'}</p>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ホスト: 進行中タブ (現在進行中の清掃タスク) */}
        {activeTab === 'active' && userRole === 'host' && (
          <div className="h-full w-full overflow-y-auto p-4 pb-24">
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-gray-800">進行中のタスク</h2>
              {publishedTasks.filter(t => ['matched', 'in_progress', 'reviewing'].includes(t.status)).length === 0 ? (
                <div className="text-center py-12">
                  <svg className="w-16 h-16 mx-auto text-gray-300 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
                  </svg>
                  <p className="text-gray-500">進行中のタスクはありません</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {publishedTasks
                    .filter(t => ['matched', 'in_progress', 'reviewing'].includes(t.status))
                    .map(task => {
                      const property = properties.find(p => p.id === task.propertyId);
                      return (
                        <button
                          key={task.id}
                          onClick={() => handleTaskClick(task)}
                          className="w-full bg-white rounded-xl p-4 shadow-sm hover:shadow-md transition-shadow text-left"
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <h3 className="font-bold text-gray-800">
                                  {property?.name || task.propertyName || '物件'}
                                </h3>
                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                                  task.status === 'matched' ? 'bg-green-100 text-green-700' :
                                  task.status === 'in_progress' ? 'bg-yellow-100 text-yellow-700' :
                                  'bg-purple-100 text-purple-700'
                                }`}>
                                  {task.status === 'matched' ? 'マッチング済' :
                                   task.status === 'in_progress' ? '清掃中' : 'レビュー待ち'}
                                </span>
                              </div>
                              <p className="text-sm text-gray-600">
                                {task.scheduledDate?.seconds
                                  ? new Date(task.scheduledDate.seconds * 1000).toLocaleDateString('ja-JP', {
                                      month: 'numeric',
                                      day: 'numeric',
                                      weekday: 'short',
                                    })
                                  : ''} {task.checkoutTime}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-lg font-bold text-emerald-600">
                                ¥{task.pricing.amount.toLocaleString()}
                              </p>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ホスト: 物件登録タブ */}
        {activeTab === 'register' && userRole === 'host' && (
          <div className="p-4 space-y-4 overflow-y-auto h-full pb-24">
            {/* Step 1: Airbnb URL入力 */}
            <div className="bg-gradient-to-r from-emerald-50 to-emerald-100 rounded-xl p-4 border border-emerald-200">
              <div className="flex items-center gap-2 mb-3">
                <span className="w-6 h-6 bg-[#00BF00] text-white rounded-full flex items-center justify-center text-sm font-bold">1</span>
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
                  className="px-4 py-3 bg-[#00BF00] text-white rounded-xl text-sm font-medium disabled:opacity-50 min-w-[80px]"
                >
                  {isFetchingAirbnb ? (
                    <StatusIcon type="loader" className="w-5 h-5" />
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
                    <span className="w-6 h-6 bg-[#00BF00] text-white rounded-full flex items-center justify-center text-sm font-bold">2</span>
                    <h3 className="font-bold text-gray-800">取得した物件情報</h3>
                    <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">取得完了</span>
                  </div>

                  {/* 物件名 */}
                  <div className="mb-2">
                    <p className="text-lg font-bold text-gray-800">{fetchedPropertyData.name}</p>
                    <p className="text-sm text-gray-400">{fetchedPropertyData.address}</p>
                  </div>

                  {/* 詳細住所入力 */}
                  <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <label className="text-sm font-medium text-amber-700 mb-1 flex items-center gap-1">
                      <StatusIcon type="location" className="w-4 h-4" /> 詳細住所（必須）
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
              <div className="bg-gradient-to-r from-emerald-50 to-emerald-100 rounded-xl p-4 border border-emerald-200">
                <div className="flex items-center gap-2 mb-3">
                  <span className="w-6 h-6 bg-emerald-500 text-white rounded-full flex items-center justify-center text-sm font-bold">3</span>
                  <h3 className="font-bold text-gray-800">清掃相場価格</h3>
                  <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">AI算出</span>
                </div>

                <div className="bg-white rounded-xl p-4 mb-3">
                  <div className="text-center">
                    <p className="text-sm text-gray-500 mb-1">推奨清掃料金</p>
                    <p className="text-3xl font-bold text-emerald-600">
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
              <div className="space-y-3">
                {!detailedAddress.trim() && (
                  <p className="text-center text-sm text-amber-600 flex items-center justify-center gap-1">
                    <StatusIcon type="alert" className="w-4 h-4" /> 詳細住所を入力してください
                  </p>
                )}
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setFetchedPropertyData(null);
                      setCleaningEstimate(null);
                      setAirbnbUrl('');
                      setFetchError(null);
                      setDetailedAddress('');
                    }}
                    disabled={isGeocodingAddress}
                    className="flex-1 py-4 bg-gray-200 text-gray-700 rounded-xl font-bold text-lg hover:bg-gray-300 transition-colors disabled:opacity-50"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={handleRegisterProperty}
                    disabled={!detailedAddress.trim() || isGeocodingAddress}
                    className="flex-1 py-4 bg-[#00BF00] text-white rounded-xl font-bold text-lg shadow-lg hover:bg-[#00A000] transition-colors disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none"
                  >
                    {isGeocodingAddress ? '登録中...' : '登録する'}
                  </button>
                </div>
              </div>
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

        {/* チャットタブ */}
        {activeTab === 'chat' && profile && (
          <div className="h-full pb-20">
            <ChatInbox
              userId={profile.userId}
              userRole={userRole || 'crew'}
            />
          </div>
        )}

        {activeTab === 'mypage' && (
          <div className="p-4 space-y-4 pb-24 overflow-y-auto h-full">
            {isUserLoggedIn && profile ? (
              <>
                {/* プロフィールカード */}
                <div className="bg-white rounded-xl p-6 shadow-sm text-center">
                  {profile.pictureUrl && (
                    <img src={profile.pictureUrl} alt="" className="w-20 h-20 rounded-full mx-auto mb-4" />
                  )}
                  <h2 className="text-xl font-bold text-gray-800">{profile.displayName}</h2>
                  <p className={`text-sm ${userRole === 'crew' ? 'text-blue-600' : 'text-emerald-600'}`}>
                    {userRole === 'crew' ? 'クルー' : userRole === 'host' ? 'ホスト' : '役割未設定'}
                  </p>
                </div>

                {/* ホスト用: 統計情報 */}
                {userRole === 'host' && (
                  <div className="bg-white rounded-xl p-4 shadow-sm">
                    <h3 className="font-medium text-gray-800 mb-3">統計</h3>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="text-center p-3 bg-emerald-50 rounded-lg">
                        <p className="text-2xl font-bold text-emerald-600">{properties.length}</p>
                        <p className="text-xs text-gray-500">物件数</p>
                      </div>
                      <div className="text-center p-3 bg-blue-50 rounded-lg">
                        <p className="text-2xl font-bold text-blue-600">
                          {allTasks.filter(t => t.status === 'completed').length}
                        </p>
                        <p className="text-xs text-gray-500">完了タスク</p>
                      </div>
                      <div className="text-center p-3 bg-orange-50 rounded-lg">
                        <p className="text-2xl font-bold text-orange-600">
                          {allTasks.filter(t => ['open', 'matched', 'in_progress'].includes(t.status)).length}
                        </p>
                        <p className="text-xs text-gray-500">進行中</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* クルー用: 実績情報 */}
                {userRole === 'crew' && (
                  <div className="bg-white rounded-xl p-4 shadow-sm">
                    <h3 className="font-medium text-gray-800 mb-3">実績</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="text-center p-3 bg-emerald-50 rounded-lg">
                        <p className="text-2xl font-bold text-emerald-600">{completedTasks.length}</p>
                        <p className="text-xs text-gray-500">完了タスク</p>
                      </div>
                      <div className="text-center p-3 bg-yellow-50 rounded-lg">
                        <p className="text-2xl font-bold text-yellow-600">⭐ 4.8</p>
                        <p className="text-xs text-gray-500">評価</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* 設定 */}
                <div className="bg-white rounded-xl p-4 shadow-sm">
                  <h3 className="font-medium text-gray-800 mb-3">設定</h3>
                  <div className="space-y-1">
                    <button className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center">
                          <svg className="w-4 h-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/>
                          </svg>
                        </div>
                        <span>通知設定</span>
                      </div>
                      <span className="text-gray-400">→</span>
                    </button>

                    {/* マピカとは */}
                    <button
                      onClick={() => setShowAboutModal(true)}
                      className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${BRAND_GREEN}20` }}>
                          <span className="text-lg">🗺️</span>
                        </div>
                        <span>マピカ（Mapika）とは</span>
                      </div>
                      <span className="text-gray-400">→</span>
                    </button>

                    {/* プライバシーポリシー */}
                    <button
                      onClick={() => setShowPrivacyModal(true)}
                      className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-gray-100">
                          <svg className="w-4 h-4 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/>
                          </svg>
                        </div>
                        <span>プライバシーポリシー</span>
                      </div>
                      <span className="text-gray-400">→</span>
                    </button>

                    {/* クルー用: 報酬受取設定 (Stripe Connect) */}
                    {userRole === 'crew' && (
                      <button
                        onClick={async () => {
                          if (stripeAccountId) {
                            alert('Stripe設定は完了しています。');
                          } else {
                            if (!profile?.userId) return;
                            try {
                              const { createStripeAccount, createStripeAccountLink } = await import('@/lib/functions');
                              const accountResult = await createStripeAccount(
                                profile.userId,
                                `user_${profile.userId}@mapika.jp`
                              );
                              const linkResult = await createStripeAccountLink(
                                accountResult.accountId,
                                `${window.location.origin}/?onboarding=complete`,
                                `${window.location.origin}/?onboarding=refresh`
                              );
                              window.location.href = linkResult.url;
                            } catch (error) {
                              console.error('Stripe setup error:', error);
                              alert('Stripe設定の開始に失敗しました。');
                            }
                          }
                        }}
                        className="w-full p-3 text-left text-gray-700 hover:bg-gray-50 rounded-lg flex items-center justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-emerald-100 rounded-lg flex items-center justify-center">
                            <svg className="w-4 h-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/>
                            </svg>
                          </div>
                          <div>
                            <span>報酬受取設定</span>
                            {stripeAccountId ? (
                              <p className="text-xs text-emerald-600">✓ 設定済み</p>
                            ) : (
                              <p className="text-xs text-orange-600">未設定</p>
                            )}
                          </div>
                        </div>
                        <span className="text-gray-400">→</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* クルー用: クレジット残高 */}
                {userRole === 'crew' && profile?.userId && (
                  <CreditBalanceCard userId={profile.userId} />
                )}

                {/* クルー用: 友達紹介QRコード */}
                {userRole === 'crew' && profile?.userId && (
                  <ReferralQRSection
                    crewId={profile.userId}
                    displayName={profile.displayName}
                  />
                )}

                {/* 役割切り替え（ホストのみ） */}
                {userRole === 'host' && (
                  <div className="bg-white rounded-xl p-4 shadow-sm">
                    <h3 className="font-medium text-gray-800 mb-3">役割を切り替え</h3>
                    <div className="flex gap-2">
                      <button
                        className="flex-1 py-3 rounded-lg font-medium bg-emerald-500 text-white"
                      >
                        ホスト
                      </button>
                      <button
                        onClick={() => {
                          setUserRole('crew');
                          localStorage.setItem('mapika_user_role', 'crew');
                          setActiveTab('map');
                        }}
                        className="flex-1 py-3 rounded-lg font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
                      >
                        クルー
                      </button>
                    </div>
                  </div>
                )}

                {/* ログアウト */}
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
                  <StatusIcon type="user" className="w-10 h-10 text-gray-400" />
                </div>
                <p className="text-lg font-medium text-gray-800 mb-2">未ログイン</p>
                <p className="text-gray-500 mb-6 text-sm">
                  LINEでログインすると案件への応募や<br/>
                  清掃依頼ができるようになります
                </p>
                <button
                  onClick={handleLogin}
                  className="flex items-center justify-center gap-3 px-8 py-4 bg-[#00B900] text-white font-bold rounded-xl text-lg shadow-lg"
                >
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63h2.386c.349 0 .63.285.63.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.627-.63.349 0 .631.285.631.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.281.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314"/>
                  </svg>
                  LINE でログイン
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Navigation - Frosted Glass Style */}
      <nav className="fixed bottom-0 left-0 right-0 z-[5000]" style={{ touchAction: 'none', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div
          className="flex justify-around items-center py-2 px-2 rounded-full"
          style={{
            background: 'rgba(255, 255, 255, 0.85)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            boxShadow: '0 4px 30px rgba(0, 0, 0, 0.1), 0 1px 3px rgba(0, 0, 0, 0.05)',
            border: '1px solid rgba(255, 255, 255, 0.3)',
          }}
        >
          {userRole === 'host' ? (
            /* ホスト用ナビ（5タブ: カレンダー、スケジュール、マップ、物件、マイページ） */
            <>
              <button
                onClick={() => setActiveTab('calendar')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'calendar' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'calendar' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="calendar" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">カレンダー</span>
              </button>
              <button
                onClick={() => setActiveTab('schedule')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'schedule' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'schedule' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="list" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">スケジュール</span>
              </button>
              <button
                onClick={() => setActiveTab('map')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'map' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'map' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="map" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">マップ</span>
              </button>
              <button
                onClick={() => setActiveTab('properties')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'properties' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'properties' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="building" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">物件</span>
              </button>
              <button
                onClick={() => setActiveTab('chat')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all relative ${
                  activeTab === 'chat' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'chat' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="chat" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">チャット</span>
              </button>
              <button
                onClick={() => setActiveTab('mypage')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'mypage' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'mypage' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="user" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">マイページ</span>
              </button>
            </>
          ) : (
            /* クルー用ナビ（6タブ） */
            <>
              <button
                onClick={() => setActiveTab('map')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'map' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'map' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="map" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">マップ</span>
              </button>
              <button
                onClick={() => setActiveTab('list')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'list' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'list' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="list" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">案件</span>
              </button>
              <button
                onClick={() => setActiveTab('in_progress')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'in_progress' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'in_progress' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="sparkle" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">進行中</span>
              </button>
              <button
                onClick={() => setActiveTab('completed')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'completed' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'completed' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="check" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">完了済み</span>
              </button>
              <button
                onClick={() => setActiveTab('chat')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all relative ${
                  activeTab === 'chat' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'chat' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="chat" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">チャット</span>
              </button>
              <button
                onClick={() => setActiveTab('mypage')}
                className={`flex flex-col items-center py-2 px-3 rounded-full transition-all ${
                  activeTab === 'mypage' ? 'bg-white shadow-sm' : ''
                }`}
                style={{ color: activeTab === 'mypage' ? BRAND_GREEN : '#6B7280' }}
              >
                <StatusIcon type="user" className="w-5 h-5" />
                <span className="text-[9px] mt-0.5 font-medium">マイページ</span>
              </button>
            </>
          )}
        </div>
      </nav>

      {/* Day Detail Modal (Calendar) */}
      <DayDetailModal
        isOpen={isDayDetailOpen}
        date={selectedDate}
        events={selectedDateEvents}
        onClose={() => setIsDayDetailOpen(false)}
        onTaskClick={(task) => {
          setIsDayDetailOpen(false);
          handleTaskClick(task);
        }}
        onPublishTask={async (task) => {
          if (confirm('この清掃タスクの募集を開始しますか？')) {
            try {
              const { updateDoc, doc } = await import('firebase/firestore');
              await updateDoc(doc(db, 'tasks', task.id), {
                status: 'open',
                updatedAt: new Date(),
              });
              alert('募集を開始しました');
              setIsDayDetailOpen(false);
            } catch (error) {
              console.error('Failed to publish task:', error);
              alert('募集開始に失敗しました');
            }
          }
        }}
      />

      {/* Task Detail Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        property={
          selectedTask
            ? properties.find(p => p.id === selectedTask.propertyId)
              ? {
                  name: properties.find(p => p.id === selectedTask.propertyId)!.name,
                  photos: properties.find(p => p.id === selectedTask.propertyId)!.photos?.map(url => ({
                    url,
                    uploadedAt: new Date().toISOString()
                  })),
                  rooms: properties.find(p => p.id === selectedTask.propertyId)!.rooms,
                }
              : null
            : null
        }
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        onApply={handleApply}
        currentUserId={profile?.userId}
        userRole={userRole || 'crew'}
        stripeAccountId={stripeAccountId}
        onStartWork={handleStartWork}
        onLocationClick={
          selectedTask
            ? () => {
                setIsDrawerOpen(false);
                setActiveTab('map');
                // Center map on property
                if (selectedTask.geo) {
                  // Map will automatically center based on task location
                }
              }
            : undefined
        }
        // Phase 5: Photo reports and AI analysis
        cleaningPhotos={cleaningPhotos}
        aiAnalysis={aiAnalysis}
        issueReports={issueReports}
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

      {/* Review Modal (Crew → Host) */}
      {reviewModalTask && reviewModalHostId && profile && (
        <ReviewModal
          isOpen={true}
          onClose={() => {
            setReviewModalTask(null);
            setReviewModalHostId(null);
          }}
          taskId={reviewModalTask.id}
          revieweeId={reviewModalHostId}
          revieweeName="オーナー"
          reviewerId={profile.userId}
          reviewType="crew_to_host"
          onSubmitted={() => {
            setReviewModalTask(null);
            setReviewModalHostId(null);
          }}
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
              <div className="flex items-center gap-2">
                {/* 地図で位置を確認ボタン */}
                <button
                  onClick={() => {
                    // 物件詳細を閉じる
                    setSelectedProperty(null);
                    // マップタブに切り替え
                    setActiveTab('map');
                    // 物件マップビューに切り替え
                    setHostViewMode('properties');
                    // 物件の位置にマップを移動
                    setUserLocation({ lat: selectedProperty.geo.lat, lng: selectedProperty.geo.lng });
                  }}
                  className="w-10 h-10 flex items-center justify-center bg-emerald-50 hover:bg-emerald-100 rounded-full text-emerald-600 transition-all"
                  title="地図で位置を確認"
                >
                  <StatusIcon type="location" className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setSelectedProperty(null)}
                  className="w-10 h-10 flex items-center justify-center bg-gray-100 hover:bg-gray-200 rounded-full text-gray-600 text-xl"
                >
                  ×
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto pb-32">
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
                    <StatusIcon type="home" className="w-12 h-12 text-gray-300" />
                    <p className="text-sm mt-2 text-gray-400">物件写真</p>
                  </div>
                </div>
              )}

              <div className="p-4 space-y-4">
                {/* 物件名・ステータス */}
                <div>
                  <div className="flex items-start justify-between">
                    <h3 className="text-xl font-bold text-gray-800">{selectedProperty.name}</h3>
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${PROPERTY_STATUS_CONFIG[selectedProperty.status].bgColor} ${PROPERTY_STATUS_CONFIG[selectedProperty.status].color} border ${PROPERTY_STATUS_CONFIG[selectedProperty.status].borderColor} flex items-center gap-1`}>
                      <StatusIcon type={PROPERTY_STATUS_CONFIG[selectedProperty.status].iconType} className="w-3 h-3" /> {PROPERTY_STATUS_CONFIG[selectedProperty.status].label}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500 mt-1 flex items-center gap-1">
                    <StatusIcon type="location" className="w-4 h-4" /> {selectedProperty.address}
                  </p>
                </div>

                {/* スペック */}
                <div className="bg-gray-50 rounded-xl p-4">
                  <p className="text-sm font-medium text-gray-600 mb-3">物件スペック</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center">
                        <StatusIcon type="building" className="w-4 h-4 text-gray-500" />
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">部屋数</p>
                        <p className="font-medium text-gray-800">{selectedProperty.rooms || '-'}部屋</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center">
                        <StatusIcon type="bath" className="w-4 h-4 text-gray-500" />
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">バスルーム</p>
                        <p className="font-medium text-gray-800">{selectedProperty.bathrooms || '-'}室</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center">
                        <StatusIcon type="users" className="w-4 h-4 text-gray-500" />
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">最大人数</p>
                        <p className="font-medium text-gray-800">{selectedProperty.maxGuests || '-'}名</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center">
                        <StatusIcon type="maximize" className="w-4 h-4 text-gray-500" />
                      </div>
                      <div>
                        <p className="text-xs text-gray-400">広さ</p>
                        <p className="font-medium text-gray-800">{selectedProperty.sqm || '-'}㎡</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* iCal連携設定 */}
                <div className="bg-blue-50 rounded-xl p-4 border border-blue-200">
                  <div className="flex items-center gap-2 mb-3">
                    <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
                    </svg>
                    <p className="text-sm font-bold text-blue-800">iCal連携</p>
                  </div>

                  {/* iCal URLがある場合 */}
                  {(selectedProperty as any).icalUrl ? (
                    <div className="space-y-3">
                      <div className="text-xs text-blue-700 bg-blue-100 rounded-lg p-2 break-all">
                        {(selectedProperty as any).icalUrl}
                      </div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs text-blue-600">
                          最終同期: {(selectedProperty as any).lastSynced || '未同期'}
                        </p>
                        <button
                          onClick={async () => {
                            try {
                              const { manualSyncIcal } = await import('@/lib/functions');
                              const result = await manualSyncIcal(selectedProperty.id);
                              alert(`同期完了: ${result.syncedCount}件の予約を取得しました`);
                            } catch (error) {
                              console.error('iCal sync failed:', error);
                              alert('同期に失敗しました');
                            }
                          }}
                          className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-1"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
                          </svg>
                          今すぐ同期
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-blue-700">
                        iCal URLを設定すると、予約情報を自動取得し、清掃タスクを自動生成できます。
                      </p>
                      <input
                        type="text"
                        placeholder="https://www.airbnb.com/calendar/ical/xxxxx.ics"
                        className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            const input = e.target as HTMLInputElement;
                            const url = input.value.trim();
                            if (!url) return;
                            try {
                              const { setDoc, doc } = await import('firebase/firestore');
                              await setDoc(doc(db, 'registeredProperties', selectedProperty.id), {
                                icalUrl: url,
                                updatedAt: new Date(),
                              }, { merge: true });
                              alert('iCal URLを保存しました');
                              // 同期実行
                              const { manualSyncIcal } = await import('@/lib/functions');
                              const result = await manualSyncIcal(selectedProperty.id);
                              alert(`同期完了: ${result.syncedCount}件の予約を取得しました`);
                            } catch (error) {
                              console.error('Failed to save iCal URL:', error);
                              alert('保存に失敗しました');
                            }
                          }
                        }}
                      />
                      <p className="text-[10px] text-blue-500">
                        Airbnb / Booking.com などのiCal URLを入力してEnterキーで保存
                      </p>
                    </div>
                  )}
                </div>

                {/* 説明 */}
                {selectedProperty.description && (
                  <div>
                    <p className="text-sm font-medium text-gray-600 mb-2">物件説明</p>
                    <p className="text-sm text-gray-700">{selectedProperty.description}</p>
                  </div>
                )}

                {/* 清掃料金 */}
                <div className="bg-gray-50 rounded-xl p-4 border border-gray-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm text-gray-500">現在の清掃料金</p>
                      <p className="text-2xl font-bold" style={{ color: BRAND_GREEN }}>
                        ¥{(selectedProperty.cleaningFee || 0).toLocaleString()}
                      </p>
                    </div>
                    <button
                      onClick={() => setShowAirbnbUrlInput(true)}
                      className="px-4 py-2 text-white rounded-lg text-sm font-medium flex items-center gap-1 shadow-sm"
                      style={{ backgroundColor: BRAND_GREEN }}
                    >
                      <StatusIcon type="chart" className="w-4 h-4" /> 相場診断
                    </button>
                  </div>

                  {/* Airbnb URL入力（折りたたみ式） */}
                  <div className="mt-3 pt-3 border-t border-gray-200">
                    <button
                      onClick={() => setShowAirbnbUrlInput(!showAirbnbUrlInput)}
                      className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700"
                    >
                      <StatusIcon type="chevronRight" className={`w-3 h-3 transition-transform ${showAirbnbUrlInput ? 'rotate-90' : ''}`} />
                      Airbnb URLから情報を取得
                    </button>
                    {showAirbnbUrlInput && (
                      <div className="mt-3">
                        <p className="text-xs text-gray-500 mb-2">
                          URLを入力すると自動で物件情報を取得し、適正価格を診断できます
                        </p>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="https://www.airbnb.com/rooms/..."
                            defaultValue={selectedProperty.airbnbUrl || ''}
                            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2"
                            style={{ '--tw-ring-color': BRAND_GREEN } as React.CSSProperties}
                          />
                          <button
                            className="px-4 py-2 text-white rounded-lg text-sm font-medium"
                            style={{ backgroundColor: BRAND_GREEN }}
                          >
                            取得
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* ステータス別アクション */}
                {selectedProperty.status === 'cleaning_in_progress' && (
                  <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-200">
                    <p className="text-sm font-medium text-emerald-700 mb-2 flex items-center gap-1"><StatusIcon type="sparkle" className="w-4 h-4" /> 清掃中</p>
                    <p className="text-xs text-emerald-600 mb-3">
                      担当: {selectedProperty.cleaningCrew || '未割当'}
                    </p>
                    <button className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold">
                      チャットで連絡
                    </button>
                  </div>
                )}

                {selectedProperty.status === 'guest_staying' && (
                  <div className="bg-pink-50 rounded-xl p-4 border border-pink-200">
                    <p className="text-sm font-medium text-pink-700 mb-2 flex items-center gap-1"><StatusIcon type="bed" className="w-4 h-4" /> ゲスト滞在中</p>
                    <p className="text-xs text-pink-600 mb-3">
                      チェックアウト: {selectedProperty.nextCheckout || '未設定'}
                    </p>
                    <button className="w-full py-3 bg-pink-500 text-white rounded-xl font-bold">
                      チェックアウト後の清掃を予約
                    </button>
                  </div>
                )}

                {selectedProperty.status === 'recruiting_crew' && (
                  <button
                    onClick={async () => {
                      if (confirm('クルーの募集を停止しますか？')) {
                        // Firestoreに保存
                        await updatePropertyStatusInFirestore(selectedProperty.id, 'vacant');

                        // ローカルステートを更新
                        const updated = properties.map(p =>
                          p.id === selectedProperty.id
                            ? { ...p, status: 'vacant' as PropertyStatus }
                            : p
                        );
                        setProperties(updated);
                        setSelectedProperty({ ...selectedProperty, status: 'vacant' as PropertyStatus });
                      }
                    }}
                    className="w-full text-left rounded-xl p-4 border-2 transition-all"
                    style={{
                      backgroundColor: `${BRAND_GREEN}10`,
                      borderColor: `${BRAND_GREEN}40`,
                    }}
                  >
                    <p className="text-sm font-medium mb-2 flex items-center gap-1" style={{ color: BRAND_GREEN }}>
                      <StatusIcon type="search" className="w-4 h-4" /> クルー募集中
                    </p>
                    <p className="text-xs" style={{ color: `${BRAND_GREEN}cc` }}>
                      清掃クルーからの応募をお待ちください
                    </p>
                    <p className="text-xs mt-2 opacity-60" style={{ color: BRAND_GREEN }}>
                      タップで募集停止
                    </p>
                  </button>
                )}

                {/* クルーを探す / 清掃待ちの場合は専用カード */}
                {selectedProperty.status !== 'recruiting_crew' &&
                 selectedProperty.status !== 'cleaning_in_progress' &&
                 selectedProperty.status !== 'guest_staying' && (
                  selectedProperty.status === 'cleaning_waiting' ? (() => {
                    // 清掃料金と緊急モード判定
                    const baseCleaningFee = selectedProperty.cleaningFee || 5000;
                    const marketAvg = Math.round(baseCleaningFee * 0.85);
                    const emergencyThreshold = Math.ceil(marketAvg * 1.5);
                    const actualFee = customCleaningFee ?? baseCleaningFee;
                    const isEmergencyPrice = actualFee >= emergencyThreshold;

                    // チェックインまでの時間を計算（nextCheckinから）
                    const parseCheckinTime = () => {
                      const checkin = selectedProperty.nextCheckin;
                      if (!checkin) return null;
                      const [hours, minutes] = checkin.split(':').map(Number);
                      if (isNaN(hours) || isNaN(minutes)) return null;
                      const now = new Date();
                      const checkinDate = new Date();
                      checkinDate.setHours(hours, minutes, 0, 0);
                      // もし過去の時刻なら明日と仮定
                      if (checkinDate < now) checkinDate.setDate(checkinDate.getDate() + 1);
                      return checkinDate;
                    };
                    const checkinTime = parseCheckinTime();
                    const hoursUntilCheckin = checkinTime
                      ? Math.max(0, (checkinTime.getTime() - Date.now()) / (1000 * 60 * 60))
                      : null;
                    const isUrgentTiming = hoursUntilCheckin !== null && hoursUntilCheckin <= 3;

                    return (
                    // 清掃待ちステータス: オレンジカードスタイル
                    <div className="bg-orange-50 rounded-xl p-4 border border-orange-200">
                      <p className="text-sm font-medium text-orange-700 mb-1 flex items-center gap-1"><StatusIcon type="clock" className="w-4 h-4" /> 清掃待ち</p>
                      <p className="text-xs text-orange-600 mb-3">
                        次のチェックイン: {selectedProperty.nextCheckin || '未設定'}
                        {hoursUntilCheckin !== null && hoursUntilCheckin <= 3 && (
                          <span className="ml-2 text-red-600 font-bold">（あと{Math.floor(hoursUntilCheckin)}時間{Math.round((hoursUntilCheckin % 1) * 60)}分）</span>
                        )}
                      </p>

                      {/* 緊急モード案内 - チェックイン3時間以内の場合 */}
                      {isUrgentTiming && (
                        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
                          <div className="flex items-start gap-2">
                            <span className="text-xl">🚨</span>
                            <div className="flex-1">
                              <p className="text-sm font-bold text-red-700">緊急モードが利用可能</p>
                              <p className="text-xs text-red-600 mt-1">
                                <span className="font-bold">¥{emergencyThreshold.toLocaleString()}以上</span>で募集すると、
                                緊急モードが発動し、マップ上で目立つ赤い点滅表示になります。
                              </p>
                              <p className="text-xs text-gray-500 mt-1">
                                （相場 ¥{marketAvg.toLocaleString()} の1.5倍以上）
                              </p>
                            </div>
                          </div>

                          {/* 料金調整 */}
                          <div className="mt-3 pt-3 border-t border-red-200">
                            <div className="flex items-center gap-2">
                              <span className="text-sm text-gray-700">募集料金:</span>
                              <div className="flex-1 relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">¥</span>
                                <input
                                  type="number"
                                  value={actualFee}
                                  onChange={(e) => setCustomCleaningFee(Number(e.target.value))}
                                  min={1000}
                                  step={500}
                                  className="w-full pl-7 pr-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-400"
                                />
                              </div>
                            </div>
                            <div className="flex gap-2 mt-2">
                              <button
                                onClick={() => setCustomCleaningFee(baseCleaningFee)}
                                className={`flex-1 py-1.5 text-xs rounded-lg border transition-colors ${
                                  actualFee === baseCleaningFee
                                    ? 'bg-gray-200 border-gray-300 text-gray-700'
                                    : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                                }`}
                              >
                                通常 ¥{baseCleaningFee.toLocaleString()}
                              </button>
                              <button
                                onClick={() => setCustomCleaningFee(emergencyThreshold)}
                                className={`flex-1 py-1.5 text-xs rounded-lg border transition-colors ${
                                  isEmergencyPrice
                                    ? 'bg-red-500 border-red-500 text-white'
                                    : 'bg-white border-red-300 text-red-600 hover:bg-red-50'
                                }`}
                              >
                                🚨 緊急 ¥{emergencyThreshold.toLocaleString()}
                              </button>
                            </div>
                            {isEmergencyPrice && (
                              <p className="text-xs text-red-600 mt-2 font-medium text-center">
                                ✓ 緊急モードで募集されます
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      <button
                        onClick={async () => {
                          if (!selectedProperty) return;
                          setIsCheckingStripe(true);

                          // Stripe設定をチェック
                          const stripeStatus = await checkHostStripeSetup();
                          setIsCheckingStripe(false);
                          if (!stripeStatus.ready) {
                            setStripeSetupStep(stripeStatus.hasCustomer ? 'payment' : 'customer');
                            setShowStripeSetupModal(true);
                            return;
                          }

                          setIsSearchingCrew(true);

                          const cleaningFee = actualFee;
                          const newTask: TaskForMap = {
                            id: `task-${selectedProperty.id}-${Date.now()}`,
                            propertyId: selectedProperty.id,
                            hostId: 'current-host',
                            propertyName: selectedProperty.name,
                            address: selectedProperty.address,
                            geo: selectedProperty.geo,
                            status: 'open' as const,
                            pricing: {
                              model: 'fixed' as const,
                              amount: cleaningFee,
                              currency: 'jpy' as const,
                              estimated_hours: Math.ceil((selectedProperty.rooms || 1) * 0.75 + (selectedProperty.bathrooms || 1) * 0.5),
                            },
                            is_emergency: isUrgentTiming && isEmergencyPrice,
                            requires_photo_report: false,
                            assignedCrewId: null,
                            matchedAt: null,
                            scheduledDate: { seconds: Date.now() / 1000 + 86400 } as any,
                            checkoutTime: selectedProperty.nextCheckin || '11:00',
                            notes: selectedProperty.description || '',
                            repostedCount: 0,
                            createdAt: { seconds: Date.now() / 1000 } as any,
                            updatedAt: { seconds: Date.now() / 1000 } as any,
                            marketAverage: marketAvg,
                            priceRating: getPriceRatingFromAmount(cleaningFee, marketAvg),
                            rooms: selectedProperty.rooms || 1,
                            photoUrl: selectedProperty.photoUrl,
                          };

                          await savePublishedTaskToFirestore(newTask);
                          await updatePropertyStatusInFirestore(selectedProperty.id, 'recruiting_crew');
                          setIsSearchingCrew(false);
                          setCustomCleaningFee(null); // リセット
                          setShowPublishedModal(true);
                        }}
                        disabled={isSearchingCrew || isCheckingStripe}
                        className={`w-full py-3 text-white rounded-xl font-bold shadow-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-2 ${
                          isUrgentTiming && isEmergencyPrice ? 'animate-emergency-border-pulse' : ''
                        }`}
                        style={{ backgroundColor: isUrgentTiming && isEmergencyPrice ? '#EF4444' : BRAND_GREEN }}
                      >
                        {isSearchingCrew || isCheckingStripe ? (
                          <>
                            <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            {isCheckingStripe ? '決済設定を確認中...' : 'クルーを探しています...'}
                          </>
                        ) : isUrgentTiming && isEmergencyPrice ? (
                          <><span className="text-lg">🚨</span> 緊急募集を開始</>
                        ) : (
                          <><StatusIcon type="search" className="w-5 h-5" /> 清掃クルーを探す</>
                        )}
                      </button>
                    </div>
                    );
                  })() : (
                    // その他ステータス（空室など）: 青ボタン
                    <button
                      onClick={async () => {
                        if (!selectedProperty) return;
                        setIsCheckingStripe(true);

                        // Stripe設定をチェック
                        const stripeStatus = await checkHostStripeSetup();
                        setIsCheckingStripe(false);
                        if (!stripeStatus.ready) {
                          setStripeSetupStep(stripeStatus.hasCustomer ? 'payment' : 'customer');
                          setShowStripeSetupModal(true);
                          return;
                        }

                        setIsSearchingCrew(true);

                        const cleaningFee = selectedProperty.cleaningFee || 5000;
                        const marketAvg = Math.round(cleaningFee * 0.85);
                        const newTask: TaskForMap = {
                          id: `task-${selectedProperty.id}-${Date.now()}`,
                          propertyId: selectedProperty.id,
                          hostId: 'current-host',
                          propertyName: selectedProperty.name,
                          address: selectedProperty.address,
                          geo: selectedProperty.geo,
                          status: 'open' as const,
                          pricing: {
                            model: 'fixed' as const,
                            amount: cleaningFee,
                            currency: 'jpy' as const,
                            estimated_hours: Math.ceil((selectedProperty.rooms || 1) * 0.75 + (selectedProperty.bathrooms || 1) * 0.5),
                          },
                          is_emergency: false,
                          assignedCrewId: null,
                          requires_photo_report: false,
                          matchedAt: null,
                          scheduledDate: { seconds: Date.now() / 1000 + 86400 } as any,
                          checkoutTime: '11:00',
                          notes: selectedProperty.description || '',
                          repostedCount: 0,
                          createdAt: { seconds: Date.now() / 1000 } as any,
                          updatedAt: { seconds: Date.now() / 1000 } as any,
                          marketAverage: marketAvg,
                          priceRating: getPriceRatingFromAmount(cleaningFee, marketAvg),
                          rooms: selectedProperty.rooms || 1,
                          photoUrl: selectedProperty.photoUrl,
                        };

                        await savePublishedTaskToFirestore(newTask);
                        await updatePropertyStatusInFirestore(selectedProperty.id, 'recruiting_crew');
                        setIsSearchingCrew(false);
                        setShowPublishedModal(true);
                      }}
                      disabled={isSearchingCrew || isCheckingStripe}
                      className="w-full py-4 text-white rounded-xl font-bold text-lg shadow-lg transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                      style={{ backgroundColor: BRAND_GREEN }}
                    >
                      {isSearchingCrew || isCheckingStripe ? (
                        <>
                          <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                          {isCheckingStripe ? '決済設定を確認中...' : 'クルーを探しています...'}
                        </>
                      ) : (
                        <><StatusIcon type="search" className="w-5 h-5" /> クルーを探す</>
                      )}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Property Registration Modal */}
      {showPropertyRegisterModal && (
        <div className="fixed inset-0 bg-black/50 z-[9999] flex flex-col">
          <div className="bg-white flex-1 flex flex-col overflow-hidden mt-12 rounded-t-3xl">
            {/* Header */}
            <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between shrink-0">
              <h2 className="font-bold text-gray-800 text-lg">物件を追加</h2>
              <button
                onClick={() => {
                  setShowPropertyRegisterModal(false);
                  setFetchedPropertyData(null);
                  setCleaningEstimate(null);
                  setAirbnbUrl('');
                  setFetchError(null);
                  setDetailedAddress('');
                }}
                className="text-gray-400 hover:text-gray-600 text-2xl"
              >
                ×
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-24">
              {/* Step 1: Airbnb URL入力 */}
              <div className="bg-gradient-to-r from-emerald-50 to-emerald-100 rounded-xl p-4 border border-emerald-200">
                <div className="flex items-center gap-2 mb-3">
                  <span className="w-6 h-6 bg-[#00BF00] text-white rounded-full flex items-center justify-center text-sm font-bold">1</span>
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
                    className="px-4 py-3 bg-[#00BF00] text-white rounded-xl text-sm font-medium disabled:opacity-50 min-w-[80px]"
                  >
                    {isFetchingAirbnb ? (
                      <StatusIcon type="loader" className="w-5 h-5" />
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
                      <span className="w-6 h-6 bg-[#00BF00] text-white rounded-full flex items-center justify-center text-sm font-bold">2</span>
                      <h3 className="font-bold text-gray-800">取得した物件情報</h3>
                      <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">取得完了</span>
                    </div>

                    <div className="mb-2">
                      <p className="text-lg font-bold text-gray-800">{fetchedPropertyData.name}</p>
                      <p className="text-sm text-gray-400">{fetchedPropertyData.address}</p>
                    </div>

                    {/* 詳細住所入力 */}
                    <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                      <label className="text-sm font-medium text-amber-700 mb-1 flex items-center gap-1">
                        <StatusIcon type="location" className="w-4 h-4" /> 詳細住所（必須）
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
                  </div>
                </div>
              )}

              {/* Step 3: 清掃相場 */}
              {cleaningEstimate && (
                <div className="bg-gradient-to-r from-emerald-50 to-emerald-100 rounded-xl p-4 border border-emerald-200">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="w-6 h-6 bg-emerald-500 text-white rounded-full flex items-center justify-center text-sm font-bold">3</span>
                    <h3 className="font-bold text-gray-800">清掃相場価格</h3>
                    <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">AI算出</span>
                  </div>

                  <div className="bg-white rounded-xl p-4 mb-3">
                    <div className="text-center">
                      <p className="text-sm text-gray-500 mb-1">推奨清掃料金</p>
                      <p className="text-3xl font-bold text-emerald-600">
                        ¥{cleaningEstimate.recommended.toLocaleString()}
                      </p>
                      <p className="text-xs text-gray-400 mt-1">
                        相場範囲: ¥{cleaningEstimate.min.toLocaleString()} 〜 ¥{cleaningEstimate.max.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 登録ボタン */}
              {fetchedPropertyData && cleaningEstimate && (
                <div className="space-y-3">
                  {!detailedAddress.trim() && (
                    <p className="text-center text-sm text-amber-600 flex items-center justify-center gap-1">
                      <StatusIcon type="alert" className="w-4 h-4" /> 詳細住所を入力してください
                    </p>
                  )}
                  <div className="flex gap-3">
                    <button
                      onClick={() => {
                        setFetchedPropertyData(null);
                        setCleaningEstimate(null);
                        setAirbnbUrl('');
                        setFetchError(null);
                        setDetailedAddress('');
                      }}
                      disabled={isGeocodingAddress}
                      className="flex-1 py-4 bg-gray-200 text-gray-700 rounded-xl font-bold text-lg hover:bg-gray-300 transition-colors disabled:opacity-50"
                    >
                      リセット
                    </button>
                    <button
                      onClick={async () => {
                        await handleRegisterProperty();
                        setShowPropertyRegisterModal(false);
                      }}
                      disabled={!detailedAddress.trim() || isGeocodingAddress}
                      className="flex-1 py-4 bg-[#00BF00] text-white rounded-xl font-bold text-lg shadow-lg hover:bg-[#00A000] transition-colors disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none"
                    >
                      {isGeocodingAddress ? '登録中...' : '登録する'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Published Modal */}
      {showPublishedModal && (
        <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-xl">
            <div className="p-6 text-center">
              <div className="w-20 h-20 mx-auto mb-4 rounded-full flex items-center justify-center" style={{ backgroundColor: '#E8F9E8' }}>
                <StatusIcon type="check" className="w-10 h-10" style={{ color: BRAND_GREEN }} />
              </div>
              <h3 className="text-xl font-bold text-gray-800 mb-2">公開されました！</h3>
              <p className="text-sm text-gray-500 mb-6">
                清掃クルーがあなたの物件を見つけられるようになりました。<br />
                マッチングをお待ちください。
              </p>
              <button
                onClick={() => {
                  setShowPublishedModal(false);
                  setSelectedProperty(null);
                }}
                className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold text-lg"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* About Mapika Modal */}
      {showAboutModal && (
        <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center px-4" onClick={() => setShowAboutModal(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[85vh] overflow-hidden shadow-xl" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="sticky top-0 bg-white border-b px-4 py-3 flex items-center justify-between z-10">
              <h2 className="font-bold text-lg text-gray-800">マピカ（Mapika）とは</h2>
              <button
                onClick={() => setShowAboutModal(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100"
              >
                <svg className="w-5 h-5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Content */}
            <div className="overflow-y-auto p-4 space-y-6" style={{ maxHeight: 'calc(85vh - 60px)' }}>
              {/* Hero Section */}
              <div className="text-center py-4">
                <div className="w-20 h-20 mx-auto mb-4 rounded-2xl flex items-center justify-center" style={{ backgroundColor: `${BRAND_GREEN}15` }}>
                  <span className="text-4xl">🗺️</span>
                </div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">マピカ</h3>
                <p className="text-sm text-gray-500">民泊清掃マッチングプラットフォーム</p>
                <p className="text-xs text-gray-400 mt-1">マップがピカッと光る ✨</p>
              </div>

              {/* キャッチコピー */}
              <div className="bg-gradient-to-r from-emerald-50 to-blue-50 rounded-xl p-4 text-center">
                <p className="text-lg font-bold text-gray-700">
                  「民泊清掃の"めんどくさい"をゼロに」
                </p>
              </div>

              {/* オーナー向け機能 */}
              <div>
                <h4 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center">🏠</span>
                  オーナー向け機能
                </h4>
                <div className="space-y-2 text-sm text-gray-600">
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <div><span className="font-medium">iCal連携</span>: Airbnb・Booking.comと自動同期</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <div><span className="font-medium">完全自動化</span>: 予約検出→タスク作成→募集まで全自動</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <div><span className="font-medium">AI料金提案</span>: 物件情報から適正価格を自動算出</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <div><span className="font-medium">品質管理</span>: AIによる清掃写真の自動評価</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <div><span className="font-medium">チャット</span>: クルーとリアルタイムでやり取り</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-red-500 mt-0.5">🚨</span>
                    <div><span className="font-medium">緊急募集</span>: 直前でも目立つ表示で即マッチング</div>
                  </div>
                </div>
              </div>

              {/* クルー向け機能 */}
              <div>
                <h4 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center">🧹</span>
                  クルー向け機能
                </h4>
                <div className="space-y-2 text-sm text-gray-600">
                  <div className="flex items-start gap-2">
                    <span className="text-blue-500 mt-0.5">✓</span>
                    <div><span className="font-medium">マップ検索</span>: 現在地周辺の案件を地図で表示</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-blue-500 mt-0.5">✓</span>
                    <div><span className="font-medium">報酬ランク表示</span>: お宝🟡・好条件🔵・標準🟢で一目瞭然</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-blue-500 mt-0.5">✓</span>
                    <div><span className="font-medium">即日振込</span>: Stripe連携で清掃完了後に自動入金</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-blue-500 mt-0.5">✓</span>
                    <div><span className="font-medium">エスクロー決済</span>: 報酬は事前確保で未払いリスクゼロ</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-blue-500 mt-0.5">✓</span>
                    <div><span className="font-medium">10分キャンセル猶予</span>: マッチング後10分以内なら影響なし</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-blue-500 mt-0.5">✓</span>
                    <div><span className="font-medium">紹介ボーナス</span>: 友達紹介で¥2,000クレジット獲得</div>
                  </div>
                </div>
              </div>

              {/* 安心・安全 */}
              <div>
                <h4 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 rounded-lg bg-purple-100 flex items-center justify-center">🔒</span>
                  安心・安全
                </h4>
                <div className="space-y-2 text-sm text-gray-600">
                  <div className="flex items-start gap-2">
                    <span className="text-purple-500 mt-0.5">✓</span>
                    <div><span className="font-medium">本人確認</span>: Stripe Identityによる厳格な認証</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-purple-500 mt-0.5">✓</span>
                    <div><span className="font-medium">双方向評価</span>: オーナー・クルー相互の評価システム</div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="text-purple-500 mt-0.5">✓</span>
                    <div><span className="font-medium">リアルタイム通知</span>: ステータス変化を即時プッシュ通知</div>
                  </div>
                </div>
              </div>

              {/* 技術 */}
              <div className="bg-gray-50 rounded-xl p-4">
                <h4 className="font-medium text-gray-700 mb-2 text-sm">技術スタック</h4>
                <div className="flex flex-wrap gap-2">
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">Firebase</span>
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">Stripe Connect</span>
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">Google Maps</span>
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">Vertex AI</span>
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">Gemini 2.5</span>
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">LINE LIFF</span>
                  <span className="px-2 py-1 bg-white rounded-full text-xs text-gray-600 border">PWA</span>
                </div>
              </div>

              {/* Footer */}
              <div className="text-center text-xs text-gray-400 pt-2 pb-4">
                <p>© 2024 株式会社LUFIS. All rights reserved.</p>
                <p className="mt-1">Application developed in Okinawa</p>
                <button
                  onClick={() => {
                    setShowAboutModal(false);
                    setShowPrivacyModal(true);
                  }}
                  className="mt-2 text-emerald-600 hover:underline"
                >
                  プライバシーポリシー
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Privacy Policy Modal */}
      {showPrivacyModal && (
        <div className="fixed inset-0 bg-black/50 z-[10000] flex items-center justify-center px-4" onClick={() => setShowPrivacyModal(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-hidden shadow-xl" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="sticky top-0 bg-white border-b px-4 py-3 flex items-center justify-between z-10">
              <h2 className="font-bold text-lg text-gray-800">プライバシーポリシー</h2>
              <button
                onClick={() => setShowPrivacyModal(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100"
              >
                <svg className="w-5 h-5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Content */}
            <div className="overflow-y-auto p-4 space-y-6 text-sm text-gray-700" style={{ maxHeight: 'calc(90vh - 60px)' }}>
              {/* 運営者情報 */}
              <div className="bg-gray-50 rounded-xl p-4">
                <h3 className="font-bold text-gray-800 mb-2">運営者情報</h3>
                <div className="space-y-1 text-gray-600">
                  <p><span className="font-medium">運営会社:</span> 株式会社LUFIS</p>
                  <p><span className="font-medium">運営責任者:</span> 川崎祥央</p>
                  <p><span className="font-medium">所在地:</span> 〒803-0279 福岡県北九州市小倉南区徳吉南1-1-22</p>
                  <p><span className="font-medium">電話番号:</span> 050-6867-2592</p>
                  <p><span className="font-medium">お問い合わせ:</span> info@lufis.co.jp</p>
                </div>
              </div>

              {/* 第1条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第1条（個人情報の定義）</h3>
                <p className="leading-relaxed">
                  本プライバシーポリシーにおいて「個人情報」とは、個人情報保護法に定める個人情報を指し、
                  生存する個人に関する情報であって、氏名、生年月日、住所、電話番号、メールアドレス、
                  その他の記述等により特定の個人を識別できるもの、及び個人識別符号が含まれるものをいいます。
                </p>
              </div>

              {/* 第2条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第2条（収集する情報）</h3>
                <p className="leading-relaxed mb-2">
                  当社は、本サービスの提供にあたり、以下の情報を収集します。
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>LINE アカウント情報（表示名、プロフィール画像、ユーザーID）</li>
                  <li>連絡先情報（メールアドレス、電話番号）</li>
                  <li>位置情報（清掃物件の所在地、現在地）</li>
                  <li>決済情報（Stripe を通じた銀行口座情報、クレジットカード情報）</li>
                  <li>本人確認情報（Stripe Identity を通じた身分証明書情報）</li>
                  <li>サービス利用履歴（清掃依頼履歴、清掃実績、評価情報）</li>
                  <li>清掃報告写真および関連データ</li>
                </ul>
              </div>

              {/* 第3条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第3条（利用目的）</h3>
                <p className="leading-relaxed mb-2">
                  当社は、収集した個人情報を以下の目的で利用します。
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>本サービスの提供・運営・改善</li>
                  <li>ユーザー認証およびアカウント管理</li>
                  <li>清掃依頼者とクルー間のマッチング</li>
                  <li>報酬の支払い処理（Stripe Connect を利用）</li>
                  <li>本人確認の実施（不正利用防止）</li>
                  <li>お問い合わせへの対応</li>
                  <li>サービスに関する重要なお知らせの通知</li>
                  <li>利用状況の分析およびサービス改善</li>
                  <li>AI による清掃品質の評価（Google Vertex AI を利用）</li>
                </ul>
              </div>

              {/* 第4条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第4条（第三者提供）</h3>
                <p className="leading-relaxed mb-2">
                  当社は、以下の場合を除き、ユーザーの同意なく個人情報を第三者に提供しません。
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>法令に基づく場合</li>
                  <li>人の生命、身体または財産の保護のために必要な場合</li>
                  <li>サービス提供に必要な業務委託先への提供（Stripe、Google、LINE 等）</li>
                  <li>清掃依頼者とクルー間で必要な情報の共有</li>
                </ul>
              </div>

              {/* 第5条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第5条（外部サービスの利用）</h3>
                <p className="leading-relaxed mb-2">
                  本サービスでは、以下の外部サービスを利用しており、
                  各サービスのプライバシーポリシーが適用されます。
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li><span className="font-medium">Stripe:</span> 決済処理・本人確認</li>
                  <li><span className="font-medium">Google (Firebase, Maps, Vertex AI):</span> データ管理・地図表示・AI分析</li>
                  <li><span className="font-medium">LINE:</span> ユーザー認証・通知</li>
                </ul>
              </div>

              {/* 第6条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第6条（情報の保護）</h3>
                <p className="leading-relaxed">
                  当社は、個人情報の漏洩、滅失、毀損を防止するため、適切なセキュリティ対策を講じます。
                  データは暗号化して保存され、アクセス権限は必要最小限に制限されています。
                </p>
              </div>

              {/* 第7条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第7条（情報の開示・訂正・削除）</h3>
                <p className="leading-relaxed">
                  ユーザーは、当社が保有する自己の個人情報について、開示、訂正、削除を請求することができます。
                  請求は下記のお問い合わせ先までご連絡ください。本人確認の上、合理的な期間内に対応いたします。
                </p>
              </div>

              {/* 第8条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第8条（Cookie・アクセス解析）</h3>
                <p className="leading-relaxed">
                  本サービスでは、サービス改善のためにCookieおよびアクセス解析ツールを使用する場合があります。
                  これらはユーザーを個人として特定するものではありません。
                </p>
              </div>

              {/* 第9条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第9条（ポリシーの変更）</h3>
                <p className="leading-relaxed">
                  当社は、法令の改正やサービス内容の変更に伴い、本ポリシーを変更することがあります。
                  変更後のポリシーは、本サービス上に掲載した時点から効力を生じるものとします。
                </p>
              </div>

              {/* 第10条 */}
              <div>
                <h3 className="font-bold text-gray-800 mb-2">第10条（お問い合わせ）</h3>
                <p className="leading-relaxed">
                  本ポリシーに関するお問い合わせは、下記までご連絡ください。
                </p>
                <div className="mt-2 p-3 bg-gray-50 rounded-lg">
                  <p>株式会社LUFIS</p>
                  <p>運営責任者: 川崎祥央</p>
                  <p>〒803-0279 福岡県北九州市小倉南区徳吉南1-1-22</p>
                  <p>TEL: 050-6867-2592</p>
                  <p>Email: info@lufis.co.jp</p>
                </div>
              </div>

              {/* Footer */}
              <div className="text-center text-xs text-gray-400 pt-4 pb-2 border-t">
                <p>最終更新日: 2024年12月</p>
                <p className="mt-1">© 2024 株式会社LUFIS. All rights reserved.</p>
                <p className="mt-1">Application developed in Okinawa</p>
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
                  className="flex-1 px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  autoFocus
                />
                <button
                  onClick={handleLocationSearch}
                  disabled={isSearching || !searchQuery.trim()}
                  className="px-4 py-3 bg-emerald-500 text-white rounded-xl font-medium disabled:opacity-50"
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

      {/* Stripe Setup Modal */}
      {showStripeSetupModal && (
        <div className="fixed inset-0 bg-black/50 z-[9999] flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="p-6">
              {/* ヘッダー */}
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold text-gray-800">決済設定</h3>
                <button
                  onClick={() => setShowStripeSetupModal(false)}
                  className="text-gray-400 hover:text-gray-600 text-2xl"
                >
                  ×
                </button>
              </div>

              {/* 説明 */}
              <div className="bg-blue-50 rounded-xl p-4 mb-6">
                <div className="flex gap-3">
                  <div className="shrink-0">
                    <svg className="w-6 h-6 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div>
                    <p className="text-sm text-blue-800 font-medium">決済登録が必要です</p>
                    <p className="text-xs text-blue-600 mt-1">
                      クルーの募集を開始するには、決済用のクレジットカードを登録する必要があります。
                      マッチング時に料金が一時保留され、清掃完了後に確定されます。
                    </p>
                  </div>
                </div>
              </div>

              {/* ステップ表示 */}
              <div className="space-y-4 mb-6">
                <div className={`flex items-center gap-3 p-3 rounded-lg ${stripeSetupStep === 'customer' ? 'bg-emerald-50 border border-emerald-200' : 'bg-gray-50'}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${stripeSetupStep === 'customer' ? 'bg-emerald-500 text-white' : 'bg-gray-300 text-white'}`}>
                    1
                  </div>
                  <div>
                    <p className={`font-medium ${stripeSetupStep === 'customer' ? 'text-emerald-700' : 'text-gray-500'}`}>アカウント作成</p>
                    <p className="text-xs text-gray-500">Stripeアカウントを作成します</p>
                  </div>
                </div>

                <div className={`flex items-center gap-3 p-3 rounded-lg ${stripeSetupStep === 'payment' ? 'bg-emerald-50 border border-emerald-200' : 'bg-gray-50'}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${stripeSetupStep === 'payment' ? 'bg-emerald-500 text-white' : 'bg-gray-300 text-white'}`}>
                    2
                  </div>
                  <div>
                    <p className={`font-medium ${stripeSetupStep === 'payment' ? 'text-emerald-700' : 'text-gray-500'}`}>カード登録</p>
                    <p className="text-xs text-gray-500">クレジットカードを登録します</p>
                  </div>
                </div>

                <div className={`flex items-center gap-3 p-3 rounded-lg ${stripeSetupStep === 'complete' ? 'bg-emerald-50 border border-emerald-200' : 'bg-gray-50'}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${stripeSetupStep === 'complete' ? 'bg-emerald-500 text-white' : 'bg-gray-300 text-white'}`}>
                    ✓
                  </div>
                  <div>
                    <p className={`font-medium ${stripeSetupStep === 'complete' ? 'text-emerald-700' : 'text-gray-500'}`}>完了</p>
                    <p className="text-xs text-gray-500">クルーの募集を開始できます</p>
                  </div>
                </div>
              </div>

              {/* アクションボタン */}
              {stripeSetupStep === 'customer' && (
                <button
                  onClick={async () => {
                    try {
                      setIsCheckingStripe(true);
                      const { createHostStripeCustomer } = await import('@/lib/functions');
                      // profileからemailを取得、なければLIFF IDを使用
                      const email = profile?.userId ? `${profile.userId}@mapika.jp` : 'host@mapika.jp';
                      await createHostStripeCustomer(email, profile?.displayName);
                      setStripeSetupStep('payment');
                    } catch (e) {
                      console.error('Failed to create Stripe customer:', e);
                      alert('アカウント作成に失敗しました');
                    } finally {
                      setIsCheckingStripe(false);
                    }
                  }}
                  disabled={isCheckingStripe}
                  className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isCheckingStripe ? (
                    <>
                      <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      作成中...
                    </>
                  ) : (
                    'アカウントを作成'
                  )}
                </button>
              )}

              {stripeSetupStep === 'payment' && (
                <button
                  onClick={async () => {
                    try {
                      setIsCheckingStripe(true);
                      const { createHostSetupIntent } = await import('@/lib/functions');
                      const result = await createHostSetupIntent();
                      setStripeClientSecret(result.clientSecret);
                      // Stripe Checkout URLにリダイレクト（実際のStripe Elementsの実装が必要）
                      // 今はシンプルにアラートを表示
                      alert('Stripe決済設定ページを開きます。カード情報を登録してください。\n\n※ 開発中: Stripe Elementsの統合が必要です');
                      // 仮に完了とする
                      setStripeSetupStep('complete');
                    } catch (e) {
                      console.error('Failed to create setup intent:', e);
                      alert('設定に失敗しました');
                    } finally {
                      setIsCheckingStripe(false);
                    }
                  }}
                  disabled={isCheckingStripe}
                  className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isCheckingStripe ? (
                    <>
                      <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      準備中...
                    </>
                  ) : (
                    'カードを登録'
                  )}
                </button>
              )}

              {stripeSetupStep === 'complete' && (
                <button
                  onClick={() => {
                    setShowStripeSetupModal(false);
                    setStripeSetupStep('check');
                  }}
                  className="w-full py-3 bg-emerald-500 text-white rounded-xl font-bold"
                >
                  完了
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
