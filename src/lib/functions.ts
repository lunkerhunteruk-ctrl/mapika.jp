import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from './firebase';

const functions = getFunctions(app, 'asia-northeast1');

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
// Task Operations
// ============================================

export interface CancelTaskResult {
  success: boolean;
  wasGracePeriod: boolean;
  penaltyApplied: boolean;
  newStatus: string;
  isEmergency: boolean;
}

export async function cancelTask(
  taskId: string,
  reason: string,
  cancelledBy: 'crew' | 'host'
) {
  const fn = httpsCallable<
    { taskId: string; reason: string; cancelledBy: 'crew' | 'host' },
    CancelTaskResult
  >(functions, 'cancelTask');
  const result = await fn({ taskId, reason, cancelledBy });
  return result.data;
}

export interface MatchTaskResult {
  success: boolean;
  crewStripeAccountId: string;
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
  quality: {
    overall: number;
    cleanliness: number;
    completeness: number;
    attention_to_detail: number;
  };
  issues: string[];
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
// Cleaning Operations
// ============================================

export interface StartCleaningResult {
  success: boolean;
  startedAt: string;
}

export async function startCleaning(
  taskId: string,
  crewId: string,
  location?: { lat: number; lng: number }
) {
  const fn = httpsCallable<
    { taskId: string; crewId: string; location?: { lat: number; lng: number } },
    StartCleaningResult
  >(functions, 'startCleaning');
  const result = await fn({ taskId, crewId, location });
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
