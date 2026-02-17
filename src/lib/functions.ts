import { getFunctions, httpsCallable } from 'firebase/functions';
import { doc, deleteDoc } from 'firebase/firestore';
import { app, db } from './firebase';

const functions = getFunctions(app, 'asia-northeast1');

// Cloud Function呼び出しにタイムアウトを追加
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      console.error(`[Functions] ${operation} timed out after ${timeoutMs}ms`);
      reject(new Error(`${operation} がタイムアウトしました (${timeoutMs / 1000}秒)`));
    }, timeoutMs);

    promise
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

// ============================================
// Stripe Connect
// ============================================

export interface CreateStripeAccountResult {
  accountId: string;
}

export async function createStripeAccount(userId: string, email: string) {
  const fn = httpsCallable<{ userId: string; email: string }, CreateStripeAccountResult>(
    functions,
    'createStripeAccount'
  );
  const result = await fn({ userId, email });
  return result.data;
}

export interface CreateStripeAccountLinkResult {
  url: string;
}

export async function createStripeAccountLink(
  accountId: string,
  returnUrl?: string,
  refreshUrl?: string
) {
  const fn = httpsCallable<
    { accountId: string; returnUrl?: string; refreshUrl?: string },
    CreateStripeAccountLinkResult
  >(functions, 'createStripeAccountLink');
  const result = await fn({ accountId, returnUrl, refreshUrl });
  return result.data;
}

export interface CreatePaymentIntentResult {
  clientSecret: string;
  paymentIntentId: string;
}

export async function createPaymentIntent(params: {
  taskId: string;
  amount: number;
  crewStripeAccountId: string;
}) {
  const fn = httpsCallable<typeof params, CreatePaymentIntentResult>(
    functions,
    'createPaymentIntent'
  );
  const result = await fn(params);
  return result.data;
}

export async function capturePayment(paymentIntentId: string, taskId: string) {
  const fn = httpsCallable<{ paymentIntentId: string; taskId: string }, { success: boolean }>(
    functions,
    'capturePayment'
  );
  const result = await fn({ paymentIntentId, taskId });
  return result.data;
}

export async function cancelPaymentIntent(paymentIntentId: string) {
  const fn = httpsCallable<{ paymentIntentId: string }, { success: boolean }>(
    functions,
    'cancelPayment'
  );
  const result = await fn({ paymentIntentId });
  return result.data;
}

// ============================================
// Host Stripe Customer (決済用)
// ============================================

export interface CreateHostStripeCustomerResult {
  customerId: string;
}

export async function createHostStripeCustomer(email: string, name?: string) {
  const fn = httpsCallable<
    { email: string; name?: string },
    CreateHostStripeCustomerResult
  >(functions, 'createHostStripeCustomer');
  const result = await fn({ email, name });
  return result.data;
}

export interface CreateHostSetupIntentResult {
  clientSecret: string;
}

export async function createHostSetupIntent() {
  const fn = httpsCallable<Record<string, never>, CreateHostSetupIntentResult>(
    functions,
    'createHostSetupIntent'
  );
  const result = await fn({});
  return result.data;
}

export interface HostStripeStatus {
  hasCustomer: boolean;
  hasPaymentMethod: boolean;
  customerId: string | null;
  paymentMethodId?: string | null;
}

export async function checkHostStripeStatus() {
  const fn = httpsCallable<Record<string, never>, HostStripeStatus>(
    functions,
    'checkHostStripeStatus'
  );
  const result = await fn({});
  return result.data;
}

// ============================================
// Task Operations
// ============================================

export interface PublishTaskResult {
  success: boolean;
  taskId: string;
  marketAverage?: number;
  priceRating?: number;
}

export async function publishTask(params: {
  propertyId: string;
  propertyName: string;
  address: string;
  geo: { lat: number; lng: number };
  scheduledDate: string;
  checkoutTime: string;
  cleaningStartTime?: string;
  pricing: { model: string; amount: number; currency: string; estimated_hours?: number };
  marketAverage?: number;
  isEmergency: boolean;
  requiresPhotoReport?: boolean;
  notes?: string;
  bedrooms?: number;
}) {
  const fn = httpsCallable<typeof params, PublishTaskResult>(
    functions,
    'publishTask'
  );
  const result = await fn(params);
  return result.data;
}

export type CancellationReason =
  | 'grace_period'
  | 'guest_present'
  | 'property_issue'
  | 'personal_emergency'
  | 'host_schedule_change'
  | 'other';

export interface CancelTaskResult {
  success: boolean;
  wasGracePeriod: boolean;
  penaltyApplied: boolean;
  compensationAmount: number;
  compensationPaidTo?: 'crew' | 'host';
  newStatus: string;
  isEmergency: boolean;
}

export async function cancelTask(
  taskId: string,
  reason: CancellationReason,
  cancelledBy: 'crew' | 'host',
  reasonText?: string,
  evidencePhotos?: string[]
) {
  const fn = httpsCallable<
    {
      taskId: string;
      reason: CancellationReason;
      cancelledBy: 'crew' | 'host';
      reasonText?: string;
      evidencePhotos?: string[];
    },
    CancelTaskResult
  >(functions, 'cancelTask');
  const result = await fn({ taskId, reason, cancelledBy, reasonText, evidencePhotos });
  return result.data;
}

export interface MatchTaskResult {
  success: boolean;
  crewStripeAccountId: string;
  paymentIntentId?: string;
  paymentStatus?: string;
}

export async function matchTask(taskId: string, crewId: string) {
  const fn = httpsCallable<{ taskId: string; crewId: string }, MatchTaskResult>(
    functions,
    'matchTask'
  );
  const result = await fn({ taskId, crewId });
  return result.data;
}

// ============================================
// AI Analysis
// ============================================

export interface AnalysisResult {
  taskId: string;
  status: 'approved' | 'rejected';
  overallScore?: number; // 100点満点のスコア
  quality: {
    overall: number;
    cleanliness: number;
    completeness: number;
    attention_to_detail: number;
  };
  scoreReasons?: {
    cleanliness?: string;
    completeness?: string;
    attention_to_detail?: string;
  };
  detectedAreas?: string[];
  missingAreas?: string[];
  issues: string[];
  positivePoints?: string[];
  feedback?: string;
  crewFeedback?: string;
  analyzedAt: unknown;
}

export async function analyzeCleaningReport(taskId: string, imageUrls: string[]) {
  const fn = httpsCallable<{ taskId: string; imageUrls: string[] }, AnalysisResult>(
    functions,
    'analyzeCleaningReport'
  );
  const result = await fn({ taskId, imageUrls });
  return result.data;
}

// ============================================
// Airbnb Property Analysis
// ============================================

export interface PropertyPricing {
  normal: { min: number; max: number };
  peak: { min: number; max: number };
  emergency: { surcharge: number };
}

export interface PropertyAnalysis {
  propertyType: string;
  estimatedSize: string;
  estimatedCleaningTime: string;
  pricing: PropertyPricing;
  factors: string[];
  recommendation: string;
}

export interface AreaStats {
  avg: number;
  min: number;
  max: number;
  count: number;
}

export interface AnalyzedProperty {
  id: string;
  hostId: string;
  airbnbUrl: string;
  title: string;
  bedrooms: number | null;
  bathrooms: number | null;
  maxGuests: number | null;
  location: string;
  photos: string[];
  analysis: PropertyAnalysis;
  areaStats: AreaStats;
  isPeakSeason?: boolean;
  analyzedAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export async function analyzeAirbnbProperty(airbnbUrl: string, hostId: string) {
  const fn = httpsCallable<
    { airbnbUrl: string; hostId: string },
    { success: boolean; property: AnalyzedProperty }
  >(functions, 'analyzeAirbnbProperty');
  const result = await fn({ airbnbUrl, hostId });
  return result.data;
}

export async function refreshPropertyPricing(propertyId: string) {
  const fn = httpsCallable<
    { propertyId: string },
    { success: boolean; areaStats: AreaStats; isPeakSeason: boolean; analysis: PropertyAnalysis }
  >(functions, 'refreshPropertyPricing');
  const result = await fn({ propertyId });
  return result.data;
}

export async function getAnalyzedProperties(hostId: string) {
  const fn = httpsCallable<
    { hostId: string },
    { success: boolean; properties: AnalyzedProperty[] }
  >(functions, 'getAnalyzedProperties');
  const result = await fn({ hostId });
  return result.data;
}

// ============================================
// Market Pricing (自動調整型相場システム)
// ============================================

export type SeasonType = 'peak' | 'normal';

export interface MarketPriceResult {
  success: boolean;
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

export async function getMarketPrice(params: {
  lat: number;
  lng: number;
  bedrooms: number;
  targetDate?: string;
}) {
  const fn = httpsCallable<typeof params, MarketPriceResult>(
    functions,
    'getMarketPrice'
  );
  const result = await fn(params);
  return result.data;
}

export interface ApplyLatestPriceResult {
  success: boolean;
  taskId: string;
  previousPrice: number;
  newPrice: number;
  marketAverage: number;
  priceRange: { min: number; max: number };
  seasonType: SeasonType;
  confidence: number;
}

/**
 * タスクに最新の市場価格をワンタップで適用
 */
export async function applyLatestPriceToTask(taskId: string) {
  const fn = httpsCallable<{ taskId: string }, ApplyLatestPriceResult>(
    functions,
    'applyLatestPriceToTask'
  );
  const result = await fn({ taskId });
  return result.data;
}

// ============================================
// Cleaning Operations
// ============================================

export interface StartCleaningResult {
  success: boolean;
  startedAt: string;
  paymentIntentId?: string;
  paymentStatus?: string;
}

export async function startCleaning(
  taskId: string,
  crewId: string,
  location?: { lat: number; lng: number },
  entrancePhotoUrl?: string
) {
  const fn = httpsCallable<
    { taskId: string; crewId: string; location?: { lat: number; lng: number }; entrancePhotoUrl?: string },
    StartCleaningResult
  >(functions, 'startCleaning');
  const result = await fn({ taskId, crewId, location, entrancePhotoUrl });
  return result.data;
}

// ============================================
// Issue Reporting
// ============================================

export type IssueSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IssueCategory =
  | 'water_leak'
  | 'wall_damage'
  | 'furniture_damage'
  | 'appliance_issue'
  | 'floor_damage'
  | 'cleaning_required'
  | 'missing_item'
  | 'safety_hazard'
  | 'pest'
  | 'other';

export interface IssueAnalysis {
  category: IssueCategory;
  severity: IssueSeverity;
  title: string;
  description: string;
  suggestedAction: string;
  requiresImmediateAttention: boolean;
}

export interface ReportIssueResult {
  success: boolean;
  reportId: string;
  issues: IssueAnalysis[];
}

export async function reportIssue(
  taskId: string,
  crewId: string,
  photos: { url: string }[],
  manualNote?: string
) {
  const fn = httpsCallable<
    { taskId: string; crewId: string; photos: { url: string }[]; manualNote?: string },
    ReportIssueResult
  >(functions, 'reportIssue');
  const result = await fn({ taskId, crewId, photos, manualNote });
  return result.data;
}

export async function acknowledgeIssueReport(reportId: string, comment?: string) {
  const fn = httpsCallable<
    { reportId: string; comment?: string },
    { success: boolean }
  >(functions, 'acknowledgeIssueReport');
  const result = await fn({ reportId, comment });
  return result.data;
}

// ============================================
// iCal Integration
// ============================================

export interface SyncIcalResult {
  success: boolean;
  syncedCount: number;
  lastSynced: string;
}

export async function manualSyncIcal(propertyId: string) {
  const fn = httpsCallable<
    { propertyId: string },
    SyncIcalResult
  >(functions, 'manualSyncIcal');
  const result = await fn({ propertyId });
  return result.data;
}

// ============================================
// Referral & Credit System
// ============================================

export interface RegisterReferralResult {
  success: boolean;
  referrerId: string;
  message: string;
}

export async function registerWithReferralCode(referralCode: string) {
  const fn = httpsCallable<
    { referralCode: string },
    RegisterReferralResult
  >(functions, 'registerWithReferralCode');
  const result = await fn({ referralCode });
  return result.data;
}

export interface CreditUsageResult {
  creditBalance: number;
  maxUsable: number;
  usableAmount: number;
  taskAmount: number;
}

export async function calculateCreditUsage(taskId: string) {
  const fn = httpsCallable<
    { taskId: string },
    CreditUsageResult
  >(functions, 'calculateCreditUsage');
  const result = await fn({ taskId });
  return result.data;
}

export interface StartCleaningWithCreditResult {
  success: boolean;
  startedAt: string;
  paymentIntentId: string;
  paymentStatus: string;
  creditUsed: number;
  crewPayout: number;
}

export async function startCleaningWithCredit(
  taskId: string,
  crewId: string,
  creditToUse: number,
  location?: { lat: number; lng: number },
  entrancePhotoUrl?: string
) {
  const fn = httpsCallable<
    {
      taskId: string;
      crewId: string;
      creditToUse: number;
      location?: { lat: number; lng: number };
      entrancePhotoUrl?: string;
    },
    StartCleaningWithCreditResult
  >(functions, 'startCleaningWithCredit');
  const result = await fn({ taskId, crewId, creditToUse, location, entrancePhotoUrl });
  return result.data;
}

// ============================================
// Task Deletion (Direct Firestore)
// ============================================

/**
 * タスクを削除する（ホスト専用）
 * Firestore rulesでhostIdチェックが行われる
 */
export async function deleteTask(taskId: string): Promise<{ success: boolean }> {
  const taskRef = doc(db, 'tasks', taskId);
  await deleteDoc(taskRef);
  return { success: true };
}

export async function manualCompleteTask(taskId: string): Promise<{ success: boolean; taskId: string }> {
  const fn = httpsCallable<{ taskId: string }, { success: boolean; taskId: string }>(functions, 'manualCompleteTask');
  const result = await fn({ taskId });
  return result.data;
}

// ============================================
// Airbnb OGP Fetcher (Cloud Function版)
// ============================================

export interface AirbnbOgpResult {
  listingId: string;
  url: string;
  name: string | null;
  description: string | null;
  image: string | null;
  location: string | null;
  rooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  guests: number | null;
  propertyName: string | null;
  checkoutTime: string;
}

export async function fetchAirbnbOgp(url: string): Promise<AirbnbOgpResult> {
  const fn = httpsCallable<{ url: string }, AirbnbOgpResult>(functions, 'fetchAirbnbOgp');
  const result = await fn({ url });
  return result.data;
}

// ============================================
// ユーザーデータ取得（LINE内ブラウザ対応）
// ============================================

export interface CreditTransactionData {
  id: string;
  userId: string;
  type: string;
  amount: number;
  balanceAfter: number;
  description: string;
  createdAt: { seconds: number; nanoseconds: number };
}

export interface UserCreditDataResult {
  creditBalance: number;
  transactions: CreditTransactionData[];
}

export async function getUserCreditData(userId: string): Promise<UserCreditDataResult> {
  const fn = httpsCallable<{ userId: string }, UserCreditDataResult>(functions, 'getUserCreditData');
  const result = await fn({ userId });
  return result.data;
}

export interface ChatThreadData {
  id: string;
  hostId: string;
  crewId: string;
  propertyId: string;
  propertyName: string;
  taskId: string;
  taskDate: { seconds: number; nanoseconds: number };
  taskStatus: string;
  crewName: string;
  crewAvatar?: string;
  hostName?: string;
  hostAvatar?: string;
  lastMessage?: string;
  lastMessageAt?: { seconds: number; nanoseconds: number };
  unreadCountHost: number;
  unreadCountCrew: number;
}

export interface ChatThreadsResult {
  threads: ChatThreadData[];
}

export async function getChatThreads(userId: string, userRole: 'host' | 'crew'): Promise<ChatThreadsResult> {
  console.log('[getChatThreads] Starting call...', { userId, userRole });
  const fn = httpsCallable<{ userId: string; userRole: 'host' | 'crew' }, ChatThreadsResult>(functions, 'getChatThreads');
  const result = await withTimeout(fn({ userId, userRole }), 30000, 'getChatThreads');
  console.log('[getChatThreads] Completed', result.data);
  return result.data;
}

// ============================================
// タスク・物件取得（LINE内ブラウザ対応）
// ============================================

export interface PublishedTasksResult {
  tasks: Record<string, unknown>[];
}

export async function getPublishedTasks(options?: { hostId?: string; crewId?: string }): Promise<PublishedTasksResult> {
  console.log('[getPublishedTasks] Starting call...', options);
  const fn = httpsCallable<{ hostId?: string; crewId?: string }, PublishedTasksResult>(functions, 'getPublishedTasks');
  const result = await withTimeout(fn(options || {}), 30000, 'getPublishedTasks');
  console.log('[getPublishedTasks] Completed', result.data?.tasks?.length, 'tasks');
  return result.data;
}

export interface PropertiesResult {
  properties: Record<string, unknown>[];
}

export async function getProperties(hostId?: string): Promise<PropertiesResult> {
  console.log('[getProperties] Starting call...', { hostId });
  const fn = httpsCallable<{ hostId?: string }, PropertiesResult>(functions, 'getProperties');
  const result = await withTimeout(fn({ hostId }), 30000, 'getProperties');
  console.log('[getProperties] Completed', result.data);
  return result.data;
}

// ============================================
// 物件登録（Cloud Function経由 - hostId自動設定）
// ============================================

export interface RegisterPropertyParams {
  name: string;
  address: string;
  geo: { lat: number; lng: number };
  rooms?: number;
  bathrooms?: number;
  maxGuests?: number;
  sqm?: number;
  airbnbUrl?: string;
  cleaningFee?: number;
  description?: string;
  photoUrl?: string;
  photos?: string[];
  icalUrl?: string;
  settings?: Record<string, unknown>;
}

export interface RegisterPropertyResult {
  success: boolean;
  propertyId: string;
  property: Record<string, unknown>;
}

export async function registerProperty(params: RegisterPropertyParams): Promise<RegisterPropertyResult> {
  console.log('[registerProperty] Starting call...', params.name);
  const fn = httpsCallable<RegisterPropertyParams, RegisterPropertyResult>(functions, 'registerProperty');
  const result = await withTimeout(fn(params), 30000, 'registerProperty');
  console.log('[registerProperty] Completed', result.data);
  return result.data;
}
