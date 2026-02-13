/**
 * Mapika Firestore Schema Type Definitions
 *
 * Stripe Connect連携、キャンセルロジック対応版
 */

import { GeoPoint, Timestamp } from 'firebase/firestore';

// ============================================
// User Types
// ============================================

export type UserRole = 'crew' | 'host';

export type TransportationType = 'car' | 'bike' | 'public';

export interface UserProfile {
  displayName: string;
  lineId: string;
  avatarUrl: string;
  address_area: string;
}

export interface CrewCapabilities {
  can_emergency_response: boolean;
  can_restock_supplies: boolean;
  transportation: TransportationType;
}

export interface UserStats {
  rating_avg: number;
  review_count: number;
  jobs_completed: number;
  cancel_count: number; // キャンセル回数
}

export interface User {
  uid: string;
  role: UserRole;
  stripeAccountId: string | null; // Stripe Connect (Express) ID
  stripeCustomerId?: string;      // Host用: Stripe Customer ID
  profile: UserProfile;
  crew_capabilities?: CrewCapabilities;
  stats: UserStats;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ============================================
// Property Types
// ============================================

export interface PropertySettings {
  defaultCheckoutTime: string;
  required_supplies: string[];
}

export interface PropertyPhoto {
  url: string;
  uploadedAt: string;
}

export interface Property {
  id: string;
  hostId: string;
  name: string;
  location: GeoPoint;
  icalUrl: string;
  settings: PropertySettings;
  photos?: PropertyPhoto[];  // 物件写真（最大6枚、1000x1000 JPEG）
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ============================================
// Task Types (清掃案件)
// ============================================

export type TaskStatus =
  | 'open'        // 募集中
  | 'matched'     // マッチング済み（Auth済み）
  | 'in_progress' // 作業中
  | 'reviewing'   // レビュー待ち（AI判定中）
  | 'completed'   // 完了
  | 'cancelled';  // キャンセル済み

export type PricingModel = 'fixed' | 'hourly';

export interface TaskPricing {
  model: PricingModel;
  amount: number;
  currency: 'jpy';
  estimated_hours?: number;
}

export interface TaskPayment {
  stripePaymentIntentId: string | null;  // Auth用
  capturedAt: Timestamp | null;          // Capture日時
  platformFee: number;                   // プラットフォーム手数料
  crewPayout: number;                    // Crewへの支払い額
}

export interface TaskCancelInfo {
  cancelledAt: Timestamp;
  cancelledBy: 'crew' | 'host' | 'system';
  reason: string;
  wasGracePeriod: boolean;  // 10分以内のキャンセルか
  penaltyApplied: boolean;
}

export interface Task {
  id: string;
  propertyId: string;
  hostId: string;
  status: TaskStatus;
  pricing: TaskPricing;
  payment?: TaskPayment;
  is_emergency: boolean;
  geo: GeoPoint;
  assignedCrewId: string | null;
  matchedAt: Timestamp | null;        // マッチング日時（Grace Period計算用）
  scheduledDate: Timestamp;
  checkoutTime: string;
  notes?: string;
  cancelInfo?: TaskCancelInfo;        // キャンセル情報
  repostedCount: number;              // 再募集回数
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ============================================
// Review Types
// ============================================

export type ReviewType = 'host_to_crew' | 'crew_to_host';

export interface ReviewMetrics {
  communication: 1 | 2 | 3 | 4 | 5;
  quality: 1 | 2 | 3 | 4 | 5;
  speed: 1 | 2 | 3 | 4 | 5;
}

export interface Review {
  id: string;
  taskId: string;
  fromUserId: string;
  toUserId: string;
  type: ReviewType;
  metrics: ReviewMetrics;
  comment: string;
  createdAt: Timestamp;
}

// ============================================
// Chat Types
// ============================================

export interface ChatMessage {
  id: string;
  taskId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  type: 'text' | 'image' | 'system';
  imageUrl?: string;
  timestamp: Timestamp;
}

// ============================================
// Notification Types
// ============================================

export type NotificationType =
  | 'task_matched'
  | 'task_cancelled'
  | 'task_reposted'
  | 'task_completed'
  | 'payment_received'
  | 'review_received'
  | 'emergency_task';

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
  read: boolean;
  createdAt: Timestamp;
}

// ============================================
// Stripe Connect Types
// ============================================

export type StripeAccountStatus =
  | 'pending'      // 作成中
  | 'onboarding'   // 本人確認フロー中
  | 'active'       // アクティブ（支払い受取可能）
  | 'restricted'   // 制限あり
  | 'disabled';    // 無効

export interface StripeAccountInfo {
  accountId: string;
  status: StripeAccountStatus;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  onboardingComplete: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ============================================
// Helper Types for Frontend
// ============================================

/** 地図表示用のタスク（GeoPointをlatLngに変換済み） */
export interface TaskForMap extends Omit<Task, 'geo'> {
  geo: {
    lat: number;
    lng: number;
  };
  /** エリアの相場（オプション） */
  marketAverage?: number;
  /** 報酬魅力度 1-5（オプション、marketAverageから計算） */
  priceRating?: 1 | 2 | 3 | 4 | 5;
  /** 物件名（表示用） */
  propertyName?: string;
  /** 住所（表示用） */
  address?: string;
  /** 部屋数（表示用） */
  rooms?: number;
  /** 写真URL（表示用） */
  photoUrl?: string;
}

/** Firestore Converter用の型 */
export type WithId<T> = T & { id: string };

/** 新規作成時の型 */
export type CreateInput<T> = Omit<T, 'id' | 'createdAt' | 'updatedAt'>;

/** 更新時の型 */
export type UpdateInput<T> = Partial<Omit<T, 'id' | 'createdAt'>>;

// ============================================
// Constants
// ============================================

/** Grace Period（キャンセルペナルティなし期間）: 10分 */
export const GRACE_PERIOD_MS = 10 * 60 * 1000;

/** プラットフォーム手数料率: 20% */
export const PLATFORM_FEE_RATE = 0.20;

/** キャンセル時のレーティング減点 */
export const CANCEL_RATING_PENALTY = 0.5;
