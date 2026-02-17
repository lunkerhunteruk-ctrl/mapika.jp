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
  has_smartphone_camera: boolean; // スマホカメラで写真レポート可能か
}

export interface UserStats {
  rating_avg: number;
  review_count: number;
  jobs_completed: number;
  cancel_count: number; // キャンセル回数
}

// 紹介クレジット関連
export interface ReferralInfo {
  referralCode: string;           // このユーザーの紹介コード（UID先頭8文字大文字）
  referredBy?: string;            // 紹介してくれたユーザーのUID
  referredByCode?: string;        // 使用した紹介コード
  referralBonusAwarded?: boolean; // 紹介ボーナス付与済みか（初回仕事完了時）
  referredUsers: string[];        // このユーザーが紹介したユーザーのUID一覧
  totalReferralCreditsEarned: number; // 紹介で獲得した累計クレジット
}

export interface CreditBalance {
  amount: number;                 // 現在のクレジット残高（円）
  lastUpdatedAt: Timestamp;
}

export interface CreditTransaction {
  id: string;
  userId: string;
  type: 'referral_bonus' | 'referred_bonus' | 'credit_used';
  amount: number;                 // 正: 獲得、負: 使用
  balanceAfter: number;           // 取引後の残高
  description: string;
  relatedTaskId?: string;
  relatedUserId?: string;         // 紹介関連の場合、相手のUID
  createdAt: Timestamp;
}

export interface User {
  uid: string;
  role: UserRole;
  stripeAccountId: string | null; // Stripe Connect (Express) ID
  stripeCustomerId?: string;      // Host用: Stripe Customer ID
  profile: UserProfile;
  crew_capabilities?: CrewCapabilities;
  stats: UserStats;
  referral?: ReferralInfo;        // 紹介情報
  creditBalance?: CreditBalance;  // クレジット残高
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ============================================
// Property Types
// ============================================

// デフォルトの清掃チェックリスト項目
export const DEFAULT_CLEANING_CHECKLIST = {
  garbage: [
    { id: 'garbage_disposal', label: 'ゴミ捨て完了', default: true },
    { id: 'garbage_bag_replace', label: 'ゴミ箱に新しい袋をセット', default: true },
    { id: 'garbage_separation', label: '分別ゴミの確認', default: false },
  ],
  supplies: [
    { id: 'toilet_paper', label: 'トイレットペーパー補充', default: true },
    { id: 'tissue', label: 'ティッシュ補充', default: true },
    { id: 'shampoo', label: 'シャンプー・ボディソープ補充', default: true },
    { id: 'detergent', label: '洗剤類補充', default: false },
    { id: 'garbage_bags', label: 'ゴミ袋補充', default: false },
  ],
  appliances: [
    { id: 'aircon_off', label: 'エアコンOFF（または設定温度）', default: true },
    { id: 'lights_off', label: '照明全OFF', default: true },
    { id: 'tv_off', label: 'テレビOFF', default: true },
    { id: 'water_heater', label: '給湯器の確認', default: false },
    { id: 'ventilation_off', label: '換気扇OFF', default: false },
  ],
  security: [
    { id: 'windows_locked', label: '窓の施錠確認', default: true },
    { id: 'balcony_locked', label: 'ベランダ/バルコニー施錠', default: false },
    { id: 'door_locked', label: '玄関ドア施錠確認', default: true },
  ],
  linen: [
    { id: 'sheets_changed', label: 'シーツ交換済み', default: true },
    { id: 'towels_changed', label: 'タオル交換・セット完了', default: true },
    { id: 'pillow_covers', label: '枕カバー交換', default: false },
  ],
  other: [
    { id: 'lost_items', label: '忘れ物確認', default: true },
    { id: 'fridge_check', label: '冷蔵庫内確認', default: false },
    { id: 'dishes_done', label: '食器洗い・片付け完了', default: false },
  ],
} as const;

export type ChecklistCategory = keyof typeof DEFAULT_CLEANING_CHECKLIST;

export interface ChecklistItem {
  id: string;
  label: string;
  enabled: boolean;
  isCustom?: boolean;
}

export interface CleaningChecklist {
  garbage: ChecklistItem[];
  supplies: ChecklistItem[];
  appliances: ChecklistItem[];
  security: ChecklistItem[];
  linen: ChecklistItem[];
  other: ChecklistItem[];
}

export interface PropertySettings {
  defaultCheckoutTime: string;
  cleaningStartTime?: string;  // デフォルト清掃開始時間（固定時刻）
  cleaningStartOffset?: {      // チェックアウトからのオフセット（レガシー）
    hours: number;
    minutes: number;
  };
  cleaningStartOffsetMinutes?: number;  // チェックアウトから清掃開始までの分数（0-120、10分刻み）
  useOffsetForCleaningStart?: boolean;  // オフセット方式を使用するか
  required_supplies: string[];
  requires_photo_report: boolean; // 清掃レポート写真必須か
  autoCreateTasks?: boolean;  // iCal同期時に自動でタスク下書き作成
  autoPublishTasks?: boolean; // 自動で募集開始まで行う（完全自動化）
  defaultCleaningFee?: number;  // デフォルト清掃料金
  cleaningChecklist?: CleaningChecklist;  // カスタマイズされたチェックリスト
}

export interface PropertyPhoto {
  url: string;
  uploadedAt: string;
}

// iCalソース設定
export interface ICalSource {
  url: string;
  source: 'airbnb' | 'booking' | 'vrbo' | 'other';
  label?: string;  // 表示用ラベル（例: "Airbnb メイン"）
  lastSynced?: Timestamp;
  lastError?: string;
}

export interface Property {
  id: string;
  hostId: string;
  name: string;
  location: GeoPoint;
  icalUrl: string;  // 後方互換性のため維持（単一URLの場合）
  icalSources?: ICalSource[];  // 複数iCal URL対応
  settings: PropertySettings;
  photos?: PropertyPhoto[];  // 物件写真（最大6枚、1000x1000 JPEG）
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ============================================
// Task Types (清掃案件)
// ============================================

export type TaskStatus =
  | 'draft'       // 下書き（iCal連動で自動作成）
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

export type CancellationReason =
  | 'grace_period'           // 10分以内の自由キャンセル
  | 'guest_present'          // ゲストがまだ滞在中
  | 'property_issue'         // 物件の問題（設備故障、危険等）
  | 'personal_emergency'     // クルー個人の緊急事態
  | 'host_schedule_change'   // ホスト都合の予定変更
  | 'other';                 // その他

export interface TaskCancelInfo {
  cancelledAt: Timestamp;
  cancelledBy: 'crew' | 'host' | 'system';
  reason: CancellationReason;
  reasonText?: string;           // 詳細説明
  wasGracePeriod: boolean;       // 10分以内のキャンセルか
  compensationAmount: number;    // 補償金額（キャンセルされた側への支払い）
  compensationPaidTo?: 'crew' | 'host';  // 補償金の受取人
  paymentIntentCancelled: boolean;  // Stripe保留がキャンセルされたか
  evidencePhotos?: string[];     // 証拠写真URL（ゲスト滞在等の場合）
}

export interface Task {
  id: string;
  propertyId: string;
  hostId: string;
  status: TaskStatus;
  pricing: TaskPricing;
  payment?: TaskPayment;
  is_emergency: boolean;
  requires_photo_report: boolean;     // 写真レポート必須か
  geo: GeoPoint;
  assignedCrewId: string | null;
  matchedAt: Timestamp | null;        // マッチング日時（Grace Period計算用）
  startedAt?: Timestamp | null;       // 清掃開始日時
  reviewStartedAt?: Timestamp | null; // 写真提出・レビュー開始日時
  scheduledDate: Timestamp;
  checkoutTime: string;
  cleaningStartTime?: string;         // 清掃開始時刻
  entrancePhotoUrl?: string | null;   // 到着時の玄関写真URL
  startLocation?: { lat: number; lng: number } | null; // 開始時の位置情報
  notes?: string;
  cancelInfo?: TaskCancelInfo;        // キャンセル情報
  repostedCount: number;              // 再募集回数
  cleaningChecklist?: CleaningChecklist;  // 物件から引き継いだチェックリスト
  completedChecklistItems?: string[]; // クルーが完了したチェック項目ID
  hostReviewed?: boolean;             // ホストがクルーを評価済みか
  crewReviewed?: boolean;             // クルーがホストを評価済みか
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

export interface ChatThread {
  id: string;  // taskId をそのまま使用
  taskId: string;
  propertyId: string;
  propertyName: string;
  hostId: string;
  crewId: string;
  crewName: string;
  crewAvatar?: string;
  taskDate: Timestamp;  // scheduledDate
  taskStatus: TaskStatus;
  lastMessage?: string;
  lastMessageAt?: Timestamp;
  lastMessageSenderId?: string;
  unreadCountHost: number;
  unreadCountCrew: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ChatMessage {
  id: string;
  taskId: string;
  threadId: string;  // ChatThread.id と同じ (= taskId)
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  senderRole: 'host' | 'crew';
  text: string;
  type: 'text' | 'image' | 'system';
  imageUrl?: string;
  read: boolean;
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
// Reservation Types (iCal統合)
// ============================================

export interface Reservation {
  id: string;
  propertyId: string;
  guestName?: string;
  guestCount?: number;
  checkIn: Timestamp;
  checkOut: Timestamp;
  source: 'airbnb' | 'booking' | 'manual';
  icalEventId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CleaningPhoto {
  id: string;
  taskId: string;
  area: 'bathroom' | 'kitchen' | 'living' | 'bedroom' | 'entrance' | 'balcony' | 'other';
  url: string;
  thumbnailUrl?: string;
  uploadedAt: Timestamp;
  uploadedBy: string;
  aiAnalysis?: {
    cleanliness: number;
    issues: string[];
    confidence: number;
  };
  location?: { lat: number; lng: number };
  metadata?: {
    width: number;
    height: number;
    takenAt?: Timestamp;
  };
}

export interface IssueReport {
  id: string;
  taskId: string;
  propertyId: string;
  reportedBy: string;
  reportedAt: Timestamp;
  category: 'damage' | 'malfunction' | 'missing_item' | 'cleanliness' | 'safety' | 'other';
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  description: string;
  photos: { id: string; url: string; thumbnailUrl?: string }[];
  aiAnalysis?: {
    detectedIssue: string;
    suggestedAction: string;
    estimatedCost?: number;
  };
  status: 'pending' | 'acknowledged' | 'in_progress' | 'resolved';
  ownerComment?: string;
  resolvedAt?: Timestamp | null;
}

export interface AIAnalysisResult {
  id: string;
  taskId: string;
  analyzedAt: Timestamp;
  overallScore: number;
  approved: boolean;
  areaScores: {
    bathroom?: { score: number; issues: string[] };
    kitchen?: { score: number; issues: string[] };
    living?: { score: number; issues: string[] };
    bedroom?: { score: number; issues: string[] };
  };
  feedback: string;
  suggestedImprovements?: string[];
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
// Market Pricing Types (自動調整型相場システム)
// ============================================

export type BedroomCluster = '1' | '2' | '3' | '4plus';
export type SeasonType = 'peak' | 'normal';

/** 価格データポイント（個別の取引記録） */
export interface PriceDataPoint {
  taskId: string;
  aiSuggestedPrice: number;      // AI提案価格
  actualListedPrice: number;      // 実際の掲載価格
  matched: boolean;               // マッチング成功したか
  matchTimeMinutes?: number;      // マッチングまでの時間（分）
  bedroomCount: number;
  seasonType: SeasonType;
  createdAt: Timestamp;
}

/** 地域別市場価格データ（geohash + 部屋数クラスター） */
export interface MarketPricingRegion {
  id: string;                     // e.g., "xn76_2bed_peak"
  geohashPrefix: string;          // 4文字geohash (約20km四方)
  prefecture?: string;            // 都道府県名
  bedroomCluster: BedroomCluster;
  seasonType: SeasonType;

  // 現在の市場基準価格（自動調整される）
  basePrice: number;

  // 移動平均データ
  avgListedPrice: number;         // 掲載価格の平均
  avgMatchedPrice: number;        // マッチング成功した価格の平均
  matchRate: number;              // マッチング成功率 (0-1)
  avgMatchTimeMinutes: number;    // 平均マッチング時間

  // 調整係数（AI基準価格に掛ける）
  adjustmentFactor: number;       // 例: 0.85 = AIより15%低い傾向

  // 統計
  sampleCount: number;            // サンプル数
  lastUpdatedAt: Timestamp;
  createdAt: Timestamp;
}

/** 市場価格計算結果 */
export interface MarketPriceResult {
  basePrice: number;              // AI基準価格
  adjustedPrice: number;          // 調整後の市場価格
  adjustmentFactor: number;       // 適用された調整係数
  confidence: number;             // 信頼度 (0-1)
  priceRange: {
    min: number;
    max: number;
  };
  seasonType: SeasonType;
  regionId: string;
  sampleCount: number;
  recommendation: string;
}

// ============================================
// Constants
// ============================================

/** Grace Period（キャンセルペナルティなし期間）: 10分 */
export const GRACE_PERIOD_MS = 10 * 60 * 1000;

/** プラットフォーム手数料率: 20% */
export const PLATFORM_FEE_RATE = 0.20;

/** キャンセル時のレーティング減点 */
export const CANCEL_RATING_PENALTY = 0.5;

// ============================================
// Cancellation Compensation Rules
// ============================================

/** 最低補償金額 */
export const MIN_COMPENSATION_AMOUNT = 2000;

/** 補償率: ゲスト滞在中等の物件問題 */
export const COMPENSATION_RATE_PROPERTY_ISSUE = 0.20;

/** 補償率: ホスト都合キャンセル（24時間以上前） */
export const COMPENSATION_RATE_HOST_EARLY = 0.20;

/** 補償率: ホスト都合キャンセル（24時間以内） */
export const COMPENSATION_RATE_HOST_LATE = 0.50;

/** ホストキャンセルの24時間境界（ミリ秒） */
export const HOST_CANCEL_LATE_THRESHOLD_MS = 24 * 60 * 60 * 1000;

/**
 * キャンセル補償金額を計算
 * @param taskAmount タスクの報酬額
 * @param cancelledBy キャンセル実行者
 * @param reason キャンセル理由
 * @param hoursUntilStart 作業開始までの時間（時間）
 * @returns 補償金額
 */
export function calculateCancellationCompensation(
  taskAmount: number,
  cancelledBy: 'crew' | 'host',
  reason: CancellationReason,
  hoursUntilStart?: number
): number {
  // Grace Period内は補償なし
  if (reason === 'grace_period') {
    return 0;
  }

  // クルー都合（個人的理由）の場合は補償なし
  if (cancelledBy === 'crew' && reason === 'personal_emergency') {
    return 0;
  }

  // クルーキャンセルで物件問題（ゲスト滞在等）の場合
  if (cancelledBy === 'crew' && (reason === 'guest_present' || reason === 'property_issue')) {
    const calculated = Math.round(taskAmount * COMPENSATION_RATE_PROPERTY_ISSUE);
    return Math.max(calculated, MIN_COMPENSATION_AMOUNT);
  }

  // ホスト都合キャンセルの場合
  if (cancelledBy === 'host') {
    // 24時間以上前
    if (hoursUntilStart !== undefined && hoursUntilStart >= 24) {
      const calculated = Math.round(taskAmount * COMPENSATION_RATE_HOST_EARLY);
      return Math.max(calculated, MIN_COMPENSATION_AMOUNT);
    }
    // 24時間以内
    const calculated = Math.round(taskAmount * COMPENSATION_RATE_HOST_LATE);
    return calculated;
  }

  return 0;
}
