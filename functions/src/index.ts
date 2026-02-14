/**
 * Mapika Cloud Functions
 *
 * Stripe Connect, キャンセル/再募集, Vertex AI品質判定, FCM通知
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onCall, onRequest, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getAuth } from 'firebase-admin/auth';
import Stripe from 'stripe';
import { VertexAI } from '@google-cloud/vertexai';

// Initialize Firebase Admin
initializeApp();
const db = getFirestore();
const messaging = getMessaging();
const adminAuth = getAuth();

// Define secrets
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY');
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET');

// Lazy Stripe initialization
let stripeInstance: Stripe | null = null;
function getStripe(): Stripe {
  if (!stripeInstance) {
    // Trim the secret key to remove any whitespace/newlines
    const secretKey = stripeSecretKey.value().trim();
    stripeInstance = new Stripe(secretKey, {
      apiVersion: '2025-02-24.acacia',
    });
  }
  return stripeInstance;
}

// Lazy Vertex AI initialization
let vertexAIInstance: VertexAI | null = null;
function getVertexAI(): VertexAI {
  if (!vertexAIInstance) {
    vertexAIInstance = new VertexAI({
      project: process.env.GCLOUD_PROJECT || 'mapika-487214',
      location: 'asia-northeast1',
    });
  }
  return vertexAIInstance;
}

// Constants
const GRACE_PERIOD_MS = 10 * 60 * 1000;
const PLATFORM_FEE_RATE = 0.20;
const CANCEL_RATING_PENALTY = 0.5;

// ============================================
// Market Pricing System (自動調整型相場システム)
// ============================================

type BedroomCluster = '1' | '2' | '3' | '4plus';
type SeasonType = 'peak' | 'normal';

// Geohash encoding for location clustering (simplified implementation)
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

function encodeGeohash(lat: number, lng: number, precision: number = 4): string {
  let minLat = -90, maxLat = 90;
  let minLng = -180, maxLng = 180;
  let hash = '';
  let isEven = true;
  let bit = 0;
  let ch = 0;

  while (hash.length < precision) {
    if (isEven) {
      const mid = (minLng + maxLng) / 2;
      if (lng > mid) {
        ch |= (1 << (4 - bit));
        minLng = mid;
      } else {
        maxLng = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat > mid) {
        ch |= (1 << (4 - bit));
        minLat = mid;
      } else {
        maxLat = mid;
      }
    }
    isEven = !isEven;
    if (bit < 4) {
      bit++;
    } else {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

// Decode geohash to get bounding box for queries
function decodeGeohashBounds(geohash: string): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  let minLat = -90, maxLat = 90;
  let minLng = -180, maxLng = 180;
  let isEven = true;

  for (const c of geohash) {
    const cd = BASE32.indexOf(c);
    for (let i = 4; i >= 0; i--) {
      const bit = (cd >> i) & 1;
      if (isEven) {
        const mid = (minLng + maxLng) / 2;
        if (bit === 1) {
          minLng = mid;
        } else {
          maxLng = mid;
        }
      } else {
        const mid = (minLat + maxLat) / 2;
        if (bit === 1) {
          minLat = mid;
        } else {
          maxLat = mid;
        }
      }
      isEven = !isEven;
    }
  }
  return { minLat, maxLat, minLng, maxLng };
}

// 日本の祝日・繁忙期判定（より詳細）
function getSeasonType(date?: Date): SeasonType {
  const d = date || new Date();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const dayOfWeek = d.getDay(); // 0=日, 6=土

  // === 確定の繁忙期 ===

  // 年末年始 (12/28 - 1/5) - 最も高い
  if ((month === 12 && day >= 28) || (month === 1 && day <= 5)) return 'peak';

  // お盆 (8/10 - 8/17)
  if (month === 8 && day >= 10 && day <= 17) return 'peak';

  // ゴールデンウィーク (4/27 - 5/7)
  if ((month === 4 && day >= 27) || (month === 5 && day <= 7)) return 'peak';

  // シルバーウィーク (9月第3週 - 概算: 9/14-9/24)
  if (month === 9 && day >= 14 && day <= 24) return 'peak';

  // === 月単位の繁忙期 ===

  // 夏休みシーズン (7/20 - 8/31)
  if ((month === 7 && day >= 20) || month === 8) return 'peak';

  // 春休み (3/20 - 4/7)
  if ((month === 3 && day >= 20) || (month === 4 && day <= 7)) return 'peak';

  // 冬休み (12/20 - 1/10)
  if ((month === 12 && day >= 20) || (month === 1 && day <= 10)) return 'peak';

  // === 三連休の判定 ===
  // 日本の祝日リスト (2024-2026)
  const jpHolidays = [
    // 2024
    '01-08', // 成人の日
    '02-11', '02-12', // 建国記念日
    '02-23', // 天皇誕生日
    '03-20', // 春分の日
    '07-15', // 海の日
    '08-11', '08-12', // 山の日
    '09-16', // 敬老の日
    '09-22', '09-23', // 秋分の日
    '10-14', // スポーツの日
    '11-03', '11-04', // 文化の日
    '11-23', // 勤労感謝の日
    // 2025
    '01-13', // 成人の日
    '07-21', // 海の日
    '10-13', // スポーツの日
    '11-24', // 勤労感謝の日振替
    // 2026
    '01-12', // 成人の日
    '07-20', // 海の日
    '10-12', // スポーツの日
  ];

  const mmdd = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // 祝日当日
  if (jpHolidays.includes(mmdd)) return 'peak';

  // 三連休の前後日チェック（土日 + 祝日隣接）
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    const prevDay = new Date(d);
    prevDay.setDate(day - 1);
    const nextDay = new Date(d);
    nextDay.setDate(day + 1);
    const prevMmdd = `${String(prevDay.getMonth() + 1).padStart(2, '0')}-${String(prevDay.getDate()).padStart(2, '0')}`;
    const nextMmdd = `${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;

    if (jpHolidays.includes(prevMmdd) || jpHolidays.includes(nextMmdd)) {
      return 'peak';
    }
  }

  return 'normal';
}

// Determine bedroom cluster
function getBedroomCluster(bedrooms: number): BedroomCluster {
  if (bedrooms <= 1) return '1';
  if (bedrooms === 2) return '2';
  if (bedrooms === 3) return '3';
  return '4plus';
}

// Get market pricing region ID
function getMarketRegionId(geohash: string, bedroomCluster: BedroomCluster, seasonType: SeasonType): string {
  return `${geohash}_${bedroomCluster}bed_${seasonType}`;
}

// Regional base prices (AI baseline before market adjustment)
const REGIONAL_BASE_PRICES: Record<string, Record<BedroomCluster, { normal: number; peak: number }>> = {
  // Okinawa (xn prefix geohashes)
  'xn': {
    '1': { normal: 4500, peak: 5500 },
    '2': { normal: 6000, peak: 7500 },
    '3': { normal: 8000, peak: 10000 },
    '4plus': { normal: 11000, peak: 14000 },
  },
  // Tokyo (xn2 prefix)
  'xn2': {
    '1': { normal: 5000, peak: 6000 },
    '2': { normal: 7000, peak: 8500 },
    '3': { normal: 9000, peak: 11000 },
    '4plus': { normal: 12000, peak: 15000 },
  },
  // Osaka (xn0 prefix)
  'xn0': {
    '1': { normal: 4500, peak: 5500 },
    '2': { normal: 6500, peak: 8000 },
    '3': { normal: 8500, peak: 10500 },
    '4plus': { normal: 11000, peak: 14000 },
  },
  // Default (fallback)
  'default': {
    '1': { normal: 4500, peak: 5500 },
    '2': { normal: 6000, peak: 7500 },
    '3': { normal: 8000, peak: 10000 },
    '4plus': { normal: 10000, peak: 13000 },
  },
};

// Get regional base price
function getRegionalBasePrice(geohash: string, bedroomCluster: BedroomCluster, seasonType: SeasonType): number {
  // Try exact prefix match, then fallback
  const prefixes = [geohash.slice(0, 3), geohash.slice(0, 2), 'default'];
  for (const prefix of prefixes) {
    if (REGIONAL_BASE_PRICES[prefix]) {
      return REGIONAL_BASE_PRICES[prefix][bedroomCluster][seasonType];
    }
  }
  return REGIONAL_BASE_PRICES['default'][bedroomCluster][seasonType];
}

interface MarketPriceResult {
  basePrice: number;
  adjustedPrice: number;
  adjustmentFactor: number;
  confidence: number;
  priceRange: { min: number; max: number };
  seasonType: SeasonType;
  regionId: string;
  sampleCount: number;
  recommendation: string;
}

/**
 * Calculate market-adjusted price for a property
 * Uses DEX-like auto-adjustment based on actual market behavior
 */
async function calculateMarketPrice(
  lat: number,
  lng: number,
  bedrooms: number,
  targetDate?: Date
): Promise<MarketPriceResult> {
  const geohash = encodeGeohash(lat, lng, 4);
  const bedroomCluster = getBedroomCluster(bedrooms);
  const seasonType = getSeasonType(targetDate);
  const regionId = getMarketRegionId(geohash, bedroomCluster, seasonType);

  // Get AI baseline price
  const basePrice = getRegionalBasePrice(geohash, bedroomCluster, seasonType);

  // Try to get market adjustment data
  const marketDoc = await db.collection('marketPricingRegions').doc(regionId).get();

  let adjustmentFactor = 1.0;
  let confidence = 0.3; // Low confidence if no data
  let sampleCount = 0;

  if (marketDoc.exists) {
    const marketData = marketDoc.data()!;
    adjustmentFactor = marketData.adjustmentFactor || 1.0;
    sampleCount = marketData.sampleCount || 0;

    // Confidence based on sample count (max 0.95 at 50+ samples)
    confidence = Math.min(0.95, 0.3 + (sampleCount * 0.013));
  } else {
    // No regional data - try to get nearby region data
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const bounds = decodeGeohashBounds(geohash);

    // Query tasks in this geographic area
    const nearbyTasksSnapshot = await db
      .collection('tasks')
      .where('status', '==', 'completed')
      .where('createdAt', '>=', Timestamp.fromDate(thirtyDaysAgo))
      .limit(100)
      .get();

    // Filter by geo bounds and bedroom cluster
    const relevantTasks = nearbyTasksSnapshot.docs.filter(doc => {
      const data = doc.data();
      const taskLat = data.geo?._latitude || data.geo?.latitude;
      const taskLng = data.geo?._longitude || data.geo?.longitude;
      const taskBedrooms = data.bedrooms || 2;

      // Check if within geo bounds (roughly 20km)
      const inBounds = taskLat >= bounds.minLat && taskLat <= bounds.maxLat &&
                       taskLng >= bounds.minLng && taskLng <= bounds.maxLng;

      // Check if similar property size (same cluster)
      const sameCluster = getBedroomCluster(taskBedrooms) === bedroomCluster;

      return inBounds && sameCluster;
    });

    if (relevantTasks.length > 0) {
      const prices = relevantTasks.map(doc => doc.data().pricing?.amount || 0).filter(p => p > 0);
      if (prices.length > 0) {
        const avgPrice = prices.reduce((a, b) => a + b, 0) / prices.length;
        adjustmentFactor = avgPrice / basePrice;
        sampleCount = prices.length;
        confidence = Math.min(0.8, 0.3 + (sampleCount * 0.02));
      }
    }
  }

  // Clamp adjustment factor to reasonable range (0.6 - 1.5)
  adjustmentFactor = Math.max(0.6, Math.min(1.5, adjustmentFactor));

  // 50円単位でラウンド（心理的に自然な価格に）
  const roundTo50 = (price: number) => Math.round(price / 50) * 50;
  const adjustedPrice = roundTo50(basePrice * adjustmentFactor);

  // Calculate price range (±15%)
  const priceRange = {
    min: roundTo50(adjustedPrice * 0.85),
    max: roundTo50(adjustedPrice * 1.15),
  };

  // Generate recommendation
  let recommendation = '';
  if (sampleCount < 5) {
    recommendation = 'この地域のデータが少ないため、基準価格を使用しています。実際の取引が増えると精度が向上します。';
  } else if (adjustmentFactor < 0.9) {
    recommendation = `この地域では平均${Math.round((1 - adjustmentFactor) * 100)}%低い価格で取引されています。競争力のある価格設定をお勧めします。`;
  } else if (adjustmentFactor > 1.1) {
    recommendation = `この地域では平均${Math.round((adjustmentFactor - 1) * 100)}%高い価格で取引されています。`;
  } else {
    recommendation = 'この価格帯は地域の相場に合っています。';
  }

  return {
    basePrice,
    adjustedPrice,
    adjustmentFactor,
    confidence,
    priceRange,
    seasonType,
    regionId,
    sampleCount,
    recommendation,
  };
}

/**
 * Record a price data point (called when task is created)
 * This feeds the market adjustment algorithm
 */
async function recordPriceDataPoint(
  taskId: string,
  lat: number,
  lng: number,
  bedrooms: number,
  aiSuggestedPrice: number,
  actualListedPrice: number,
  seasonType: SeasonType
): Promise<void> {
  const geohash = encodeGeohash(lat, lng, 4);
  const bedroomCluster = getBedroomCluster(bedrooms);
  const regionId = getMarketRegionId(geohash, bedroomCluster, seasonType);

  // Add to price data points collection
  await db.collection('priceDataPoints').add({
    taskId,
    regionId,
    geohash,
    bedroomCluster,
    seasonType,
    aiSuggestedPrice,
    actualListedPrice,
    matched: false,
    matchTimeMinutes: null,
    createdAt: Timestamp.now(),
  });

  console.log(`[MarketPricing] Recorded data point for region ${regionId}: AI=${aiSuggestedPrice}, Listed=${actualListedPrice}`);
}

/**
 * Update market pricing region when task is matched
 * This is where the DEX-like auto-adjustment happens
 */
async function updateMarketPricingOnMatch(
  taskId: string,
  matchTimeMinutes: number
): Promise<void> {
  // Find the price data point for this task
  const dataPointSnapshot = await db
    .collection('priceDataPoints')
    .where('taskId', '==', taskId)
    .limit(1)
    .get();

  if (dataPointSnapshot.empty) {
    console.log(`[MarketPricing] No data point found for task ${taskId}`);
    return;
  }

  const dataPointDoc = dataPointSnapshot.docs[0];
  const dataPoint = dataPointDoc.data();

  // Update the data point with match info
  await dataPointDoc.ref.update({
    matched: true,
    matchTimeMinutes,
    matchedAt: Timestamp.now(),
  });

  // Now update the regional market pricing
  const regionId = dataPoint.regionId;
  const regionRef = db.collection('marketPricingRegions').doc(regionId);

  await db.runTransaction(async (transaction) => {
    const regionDoc = await transaction.get(regionRef);

    if (!regionDoc.exists) {
      // Create new region document
      const basePrice = getRegionalBasePrice(
        dataPoint.geohash,
        dataPoint.bedroomCluster,
        dataPoint.seasonType
      );

      transaction.set(regionRef, {
        id: regionId,
        geohashPrefix: dataPoint.geohash,
        bedroomCluster: dataPoint.bedroomCluster,
        seasonType: dataPoint.seasonType,
        basePrice,
        avgListedPrice: dataPoint.actualListedPrice,
        avgMatchedPrice: dataPoint.actualListedPrice,
        matchRate: 1.0,
        avgMatchTimeMinutes: matchTimeMinutes,
        adjustmentFactor: dataPoint.actualListedPrice / basePrice,
        sampleCount: 1,
        lastUpdatedAt: Timestamp.now(),
        createdAt: Timestamp.now(),
      });
    } else {
      // Update existing region with exponential moving average
      const regionData = regionDoc.data()!;
      const alpha = 0.1; // Smoothing factor (lower = slower adjustment)

      const newAvgListedPrice = regionData.avgListedPrice * (1 - alpha) + dataPoint.actualListedPrice * alpha;
      const newAvgMatchedPrice = regionData.avgMatchedPrice * (1 - alpha) + dataPoint.actualListedPrice * alpha;
      const newAvgMatchTime = regionData.avgMatchTimeMinutes * (1 - alpha) + matchTimeMinutes * alpha;
      const newSampleCount = regionData.sampleCount + 1;

      // Calculate new adjustment factor based on actual market behavior
      // If people consistently list lower than AI suggests and still get matches, lower the base
      const newAdjustmentFactor = newAvgMatchedPrice / regionData.basePrice;

      // Match rate (simple rolling average)
      const newMatchRate = (regionData.matchRate * regionData.sampleCount + 1) / newSampleCount;

      transaction.update(regionRef, {
        avgListedPrice: Math.round(newAvgListedPrice),
        avgMatchedPrice: Math.round(newAvgMatchedPrice),
        avgMatchTimeMinutes: Math.round(newAvgMatchTime),
        adjustmentFactor: Math.max(0.6, Math.min(1.5, newAdjustmentFactor)),
        matchRate: newMatchRate,
        sampleCount: newSampleCount,
        lastUpdatedAt: Timestamp.now(),
      });
    }
  });

  console.log(`[MarketPricing] Updated region ${regionId} after match`);
}

/**
 * Get market price for a location (callable function)
 */
export const getMarketPrice = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{
    lat: number;
    lng: number;
    bedrooms: number;
    targetDate?: string;
  }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { lat, lng, bedrooms, targetDate } = request.data;

    try {
      const date = targetDate ? new Date(targetDate) : undefined;
      const result = await calculateMarketPrice(lat, lng, bedrooms, date);

      return {
        success: true,
        ...result,
      };
    } catch (error) {
      console.error('[getMarketPrice] Error:', error);
      throw new HttpsError('internal', 'Failed to calculate market price');
    }
  }
);

/**
 * タスクに最新の市場価格を適用（ワンタップ更新）
 * draft/open ステータスのタスクのみ更新可能
 */
export const applyLatestPriceToTask = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ taskId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId } = request.data;

    try {
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // オーナーのみ実行可能
      if (task.hostId !== request.auth.uid) {
        throw new HttpsError('permission-denied', 'Not authorized');
      }

      // draft/open のみ更新可能
      if (!['draft', 'open'].includes(task.status)) {
        throw new HttpsError('failed-precondition', 'Can only update draft or open tasks');
      }

      // 位置情報を取得
      const lat = task.geo?._latitude || task.geo?.latitude;
      const lng = task.geo?._longitude || task.geo?.longitude;

      if (!lat || !lng) {
        throw new HttpsError('failed-precondition', 'Task has no location data');
      }

      // タスクの予定日を取得
      const scheduledDate = task.scheduledDate?.toDate() || new Date();
      const bedrooms = task.bedrooms || 2;

      // 最新の市場価格を計算
      const marketPrice = await calculateMarketPrice(lat, lng, bedrooms, scheduledDate);

      // 50円単位でラウンドされた価格
      const newPrice = marketPrice.adjustedPrice;

      // 価格評価を再計算
      let priceRating = 3;
      const ratio = newPrice / marketPrice.adjustedPrice;
      if (ratio >= 1.3) priceRating = 5;
      else if (ratio >= 1.1) priceRating = 4;
      else if (ratio >= 0.9) priceRating = 3;
      else if (ratio >= 0.7) priceRating = 2;
      else priceRating = 1;

      // タスクを更新
      await taskRef.update({
        'pricing.amount': newPrice,
        marketAverage: newPrice,
        aiSuggestedPrice: marketPrice.basePrice,
        priceRating,
        priceLastUpdatedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      console.log(`[applyLatestPriceToTask] Task ${taskId} updated: ¥${task.pricing?.amount} → ¥${newPrice}`);

      return {
        success: true,
        taskId,
        previousPrice: task.pricing?.amount,
        newPrice,
        marketAverage: marketPrice.adjustedPrice,
        priceRange: marketPrice.priceRange,
        seasonType: marketPrice.seasonType,
        confidence: marketPrice.confidence,
      };
    } catch (error) {
      console.error('[applyLatestPriceToTask] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to apply latest price');
    }
  }
);

// ============================================
// FCM Push Notification Helper
// ============================================

interface NotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

async function sendPushNotification(
  userId: string,
  payload: NotificationPayload
): Promise<void> {
  try {
    const userDoc = await db.collection('users').doc(userId).get();
    if (!userDoc.exists) return;

    const userData = userDoc.data();
    const fcmTokens: string[] = userData?.fcmTokens || [];

    if (fcmTokens.length === 0) {
      console.log(`[FCM] No tokens for user ${userId}`);
      return;
    }

    const message = {
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: payload.data || {},
      tokens: fcmTokens,
    };

    const response = await messaging.sendEachForMulticast(message);
    console.log(`[FCM] Sent to ${response.successCount}/${fcmTokens.length} devices`);

    // 無効なトークンを削除
    if (response.failureCount > 0) {
      const tokensToRemove: string[] = [];
      response.responses.forEach((resp: { success: boolean; error?: { code: string } }, idx: number) => {
        if (!resp.success) {
          const error = resp.error;
          if (
            error?.code === 'messaging/invalid-registration-token' ||
            error?.code === 'messaging/registration-token-not-registered'
          ) {
            tokensToRemove.push(fcmTokens[idx]);
          }
        }
      });

      if (tokensToRemove.length > 0) {
        await db.collection('users').doc(userId).update({
          fcmTokens: FieldValue.arrayRemove(...tokensToRemove),
        });
        console.log(`[FCM] Removed ${tokensToRemove.length} invalid tokens`);
      }
    }
  } catch (error) {
    console.error('[FCM] Error sending notification:', error);
  }
}

// ============================================
// Stripe Connect Functions
// ============================================

export const createStripeAccount = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ userId: string; email: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { userId, email } = request.data;

    try {
      const account = await getStripe().accounts.create({
        type: 'express',
        country: 'JP',
        email: email,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        business_type: 'individual',
        metadata: {
          userId: userId,
          platform: 'mapika',
        },
      });

      await db.collection('users').doc(userId).update({
        stripeAccountId: account.id,
        updatedAt: Timestamp.now(),
      });

      console.log(`[createStripeAccount] Created account ${account.id} for user ${userId}`);
      return { accountId: account.id };
    } catch (error) {
      console.error('[createStripeAccount] Error:', error);
      throw new HttpsError('internal', 'Failed to create Stripe account');
    }
  }
);

export const createStripeAccountLink = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ accountId: string; returnUrl?: string; refreshUrl?: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { accountId, returnUrl, refreshUrl } = request.data;

    try {
      const accountLink = await getStripe().accountLinks.create({
        account: accountId,
        refresh_url: refreshUrl || 'https://mapika.jp/crew/onboarding/refresh',
        return_url: returnUrl || 'https://mapika.jp/crew/onboarding/complete',
        type: 'account_onboarding',
      });

      return { url: accountLink.url };
    } catch (error) {
      console.error('[createStripeAccountLink] Error:', error);
      throw new HttpsError('internal', 'Failed to create account link');
    }
  }
);

// ============================================
// Host Stripe Customer Functions (決済用)
// ============================================

/**
 * ホスト用のStripe Customerを作成
 * ホストがクルーへの支払いを行うために必要
 */
export const createHostStripeCustomer = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ email: string; name?: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const userId = request.auth.uid;
    const { email, name } = request.data;

    try {
      // 既存のCustomerがあるか確認
      const userDoc = await db.collection('users').doc(userId).get();
      const userData = userDoc.data();

      if (userData?.stripeCustomerId) {
        console.log(`[createHostStripeCustomer] Customer already exists for user ${userId}`);
        return { customerId: userData.stripeCustomerId };
      }

      // 新規Customer作成
      const customer = await getStripe().customers.create({
        email: email,
        name: name || '',
        metadata: {
          userId: userId,
          platform: 'mapika',
          role: 'host',
        },
      });

      // FirestoreにCustomer IDを保存
      await db.collection('users').doc(userId).update({
        stripeCustomerId: customer.id,
        updatedAt: Timestamp.now(),
      });

      console.log(`[createHostStripeCustomer] Created customer ${customer.id} for user ${userId}`);
      return { customerId: customer.id };
    } catch (error) {
      console.error('[createHostStripeCustomer] Error:', error);
      throw new HttpsError('internal', 'Failed to create Stripe customer');
    }
  }
);

/**
 * ホスト用のSetupIntentを作成
 * カード情報を保存するために使用
 */
export const createHostSetupIntent = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<Record<string, never>>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const userId = request.auth.uid;

    try {
      const userDoc = await db.collection('users').doc(userId).get();
      const userData = userDoc.data();

      if (!userData?.stripeCustomerId) {
        throw new HttpsError('failed-precondition', 'Host must have a Stripe customer account');
      }

      const setupIntent = await getStripe().setupIntents.create({
        customer: userData.stripeCustomerId,
        payment_method_types: ['card'],
        metadata: {
          userId: userId,
          platform: 'mapika',
        },
      });

      console.log(`[createHostSetupIntent] Created setup intent for user ${userId}`);
      return { clientSecret: setupIntent.client_secret };
    } catch (error) {
      console.error('[createHostSetupIntent] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to create setup intent');
    }
  }
);

/**
 * ホストのStripe設定状態を確認
 */
export const checkHostStripeStatus = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<Record<string, never>>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const userId = request.auth.uid;

    try {
      const userDoc = await db.collection('users').doc(userId).get();
      const userData = userDoc.data();

      if (!userData?.stripeCustomerId) {
        return {
          hasCustomer: false,
          hasPaymentMethod: false,
          customerId: null
        };
      }

      // 支払い方法があるかチェック
      const paymentMethods = await getStripe().paymentMethods.list({
        customer: userData.stripeCustomerId,
        type: 'card',
        limit: 1,
      });

      return {
        hasCustomer: true,
        hasPaymentMethod: paymentMethods.data.length > 0,
        customerId: userData.stripeCustomerId,
        paymentMethodId: paymentMethods.data[0]?.id || null,
      };
    } catch (error) {
      console.error('[checkHostStripeStatus] Error:', error);
      throw new HttpsError('internal', 'Failed to check Stripe status');
    }
  }
);

/**
 * LIFF認証からFirebase Authへの認証ブリッジ
 * LIFFログイン後にこの関数を呼び出してカスタムトークンを取得し、
 * signInWithCustomTokenでFirebase Authにサインイン
 */
export const createFirebaseToken = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ liffUserId: string; displayName?: string; pictureUrl?: string }>) => {
    const { liffUserId, displayName, pictureUrl } = request.data;

    if (!liffUserId) {
      throw new HttpsError('invalid-argument', 'liffUserId is required');
    }

    try {
      // ユーザードキュメントを確認/作成
      const userRef = db.collection('users').doc(liffUserId);
      const userDoc = await userRef.get();

      if (!userDoc.exists) {
        // 新規ユーザーの場合、ドキュメントを作成
        await userRef.set({
          id: liffUserId,
          profile: {
            userId: liffUserId,
            displayName: displayName || '',
            pictureUrl: pictureUrl || '',
          },
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        }, { merge: true });
        console.log(`[createFirebaseToken] Created user document for ${liffUserId}`);
      } else {
        // 既存ユーザーの場合、プロフィールを更新
        await userRef.update({
          'profile.displayName': displayName || '',
          'profile.pictureUrl': pictureUrl || '',
          updatedAt: Timestamp.now(),
        });
      }

      // Firebase Auth カスタムトークンを生成
      const customToken = await adminAuth.createCustomToken(liffUserId);

      console.log(`[createFirebaseToken] Created custom token for ${liffUserId}`);
      return { token: customToken };
    } catch (error) {
      console.error('[createFirebaseToken] Error:', error);
      throw new HttpsError('internal', 'Failed to create Firebase token');
    }
  }
);

export const createPaymentIntent = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ taskId: string; amount: number; crewStripeAccountId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, amount, crewStripeAccountId } = request.data;

    if (!taskId || !amount || !crewStripeAccountId) {
      throw new HttpsError('invalid-argument', 'Missing required parameters');
    }

    try {
      const platformFee = Math.round(amount * PLATFORM_FEE_RATE);

      const paymentIntent = await getStripe().paymentIntents.create({
        amount: amount,
        currency: 'jpy',
        capture_method: 'manual',
        transfer_data: {
          destination: crewStripeAccountId,
        },
        application_fee_amount: platformFee,
        metadata: {
          taskId: taskId,
          platform: 'mapika',
        },
      });

      await db.collection('tasks').doc(taskId).update({
        'payment.stripePaymentIntentId': paymentIntent.id,
        'payment.platformFee': platformFee,
        'payment.crewPayout': amount - platformFee,
        updatedAt: Timestamp.now(),
      });

      return {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
      };
    } catch (error) {
      console.error('[createPaymentIntent] Error:', error);
      throw new HttpsError('internal', 'Failed to create payment intent');
    }
  }
);

export const capturePayment = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ paymentIntentId: string; taskId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { paymentIntentId, taskId } = request.data;

    try {
      const paymentIntent = await getStripe().paymentIntents.capture(paymentIntentId);

      await db.collection('tasks').doc(taskId).update({
        'payment.capturedAt': Timestamp.now(),
        status: 'completed',
        updatedAt: Timestamp.now(),
      });

      console.log(`[capturePayment] Captured payment ${paymentIntentId} for task ${taskId}`);
      return { success: true, paymentIntent };
    } catch (error) {
      console.error('[capturePayment] Error:', error);
      throw new HttpsError('internal', 'Failed to capture payment');
    }
  }
);

export const cancelPayment = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ paymentIntentId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { paymentIntentId } = request.data;

    try {
      await getStripe().paymentIntents.cancel(paymentIntentId);
      console.log(`[cancelPayment] Cancelled payment ${paymentIntentId}`);
      return { success: true };
    } catch (error) {
      console.error('[cancelPayment] Error:', error);
      throw new HttpsError('internal', 'Failed to cancel payment');
    }
  }
);

// ============================================
// Referral Credit System (紹介クレジット)
// ============================================

// 定数
const REFERRER_BONUS = 5000;  // 紹介者ボーナス（円）
const REFERRED_BONUS = 1000;  // 被紹介者ボーナス（円）
const CREDIT_USAGE_LIMIT_PERCENT = 0.1; // 仕事価格の10%まで使用可能

/**
 * 紹介コードを使って登録（新規ユーザーがサインアップ時に呼び出し）
 */
export const registerWithReferralCode = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ referralCode: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const userId = request.auth.uid;
    const { referralCode } = request.data;

    if (!referralCode || referralCode.length < 6) {
      throw new HttpsError('invalid-argument', 'Invalid referral code');
    }

    try {
      // 自分自身のコードでないか確認
      const selfCode = userId.slice(0, 8).toUpperCase();
      if (referralCode.toUpperCase() === selfCode) {
        throw new HttpsError('invalid-argument', 'Cannot use your own referral code');
      }

      // 紹介コードからユーザーを検索
      const usersSnapshot = await db.collection('users').get();
      let referrerId: string | null = null;

      for (const userDoc of usersSnapshot.docs) {
        const userIdPrefix = userDoc.id.slice(0, 8).toUpperCase();
        if (userIdPrefix === referralCode.toUpperCase()) {
          referrerId = userDoc.id;
          break;
        }
      }

      if (!referrerId) {
        throw new HttpsError('not-found', 'Referral code not found');
      }

      // 紹介者の検証（Stripeアカウント本人確認済み必須）
      const referrerDoc = await db.collection('users').doc(referrerId).get();
      const referrerData = referrerDoc.data();
      if (!referrerData?.stripeAccountId) {
        throw new HttpsError('failed-precondition', 'Referrer account is not fully verified');
      }

      // 紹介者のStripeアカウントが本人確認済みか確認
      try {
        const referrerStripeAccount = await getStripe().accounts.retrieve(referrerData.stripeAccountId);
        if (!referrerStripeAccount.details_submitted || !referrerStripeAccount.payouts_enabled) {
          throw new HttpsError('failed-precondition', 'Referrer Stripe account is not fully verified');
        }
      } catch (e) {
        if (e instanceof HttpsError) throw e;
        throw new HttpsError('failed-precondition', 'Failed to verify referrer account');
      }

      // 既に紹介済みでないか確認
      const userDoc = await db.collection('users').doc(userId).get();
      const userData = userDoc.data();
      if (userData?.referral?.referredBy) {
        throw new HttpsError('already-exists', 'Already registered with a referral code');
      }

      const now = Timestamp.now();

      // 新規ユーザーの紹介情報を設定
      await db.collection('users').doc(userId).update({
        'referral.referralCode': selfCode,
        'referral.referredBy': referrerId,
        'referral.referredByCode': referralCode.toUpperCase(),
        'referral.referralBonusAwarded': false,
        'referral.referredUsers': [],
        'referral.totalReferralCreditsEarned': 0,
        'creditBalance.amount': 0,
        'creditBalance.lastUpdatedAt': now,
        updatedAt: now,
      });

      // 紹介者の紹介リストに追加
      await db.collection('users').doc(referrerId).update({
        'referral.referredUsers': FieldValue.arrayUnion(userId),
        updatedAt: now,
      });

      console.log(`[registerWithReferralCode] User ${userId} registered with referral code from ${referrerId}`);

      return {
        success: true,
        referrerId: referrerId,
        message: '紹介コードが適用されました。初回仕事完了時にボーナスが付与されます！',
      };
    } catch (error) {
      console.error('[registerWithReferralCode] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to register referral code');
    }
  }
);

/**
 * 紹介ボーナス付与（初回仕事完了時に呼び出し）
 * analyzeCleaningReport内で status='completed' になった時に呼ばれる
 *
 * ボーナス付与条件:
 * 1. 紹介コードを使って登録済み
 * 2. 初回仕事完了（referralBonusAwardedで一度のみ保証）
 * 3. Stripeアカウント登録・本人確認済み（不正防止）
 * 4. 同一Stripeアカウントの重複使用なし
 */
async function awardReferralBonusIfEligible(crewId: string, taskId: string): Promise<void> {
  try {
    const userDoc = await db.collection('users').doc(crewId).get();
    const userData = userDoc.data();

    // 紹介されていない、または既にボーナス付与済みの場合はスキップ
    // referralBonusAwarded フラグで同一ユーザーへの二重付与を完全防止
    if (!userData?.referral?.referredBy || userData.referral.referralBonusAwarded) {
      return;
    }

    // 初回仕事完了か確認（jobs_completed が 1 になった直後）
    if (userData.stats?.jobs_completed !== 1) {
      return;
    }

    // 不正防止チェック: Stripeアカウントが必須（本人確認済み）
    if (!userData.stripeAccountId) {
      console.log(`[awardReferralBonus] Skipped: User ${crewId} has no Stripe account`);
      return;
    }

    // Stripeアカウントの本人確認状態を確認
    try {
      const stripeAccount = await getStripe().accounts.retrieve(userData.stripeAccountId);

      // 本人確認が完了していない場合はスキップ
      if (!stripeAccount.details_submitted || !stripeAccount.payouts_enabled) {
        console.log(`[awardReferralBonus] Skipped: User ${crewId} Stripe account not fully verified`);
        return;
      }

      // Stripeアカウントの重複チェック（同一Stripeアカウントを複数ユーザーで共有防止）
      const duplicateStripeCheck = await db.collection('users')
        .where('stripeAccountId', '==', userData.stripeAccountId)
        .get();

      if (duplicateStripeCheck.size > 1) {
        console.log(`[awardReferralBonus] Skipped: Duplicate Stripe account detected for ${crewId}`);
        return;
      }

      // Stripeの本人確認情報を記録（監査用）
      const verificationInfo = {
        stripeAccountId: userData.stripeAccountId,
        chargesEnabled: stripeAccount.charges_enabled,
        payoutsEnabled: stripeAccount.payouts_enabled,
        detailsSubmitted: stripeAccount.details_submitted,
        verifiedAt: Timestamp.now(),
      };

      await db.collection('users').doc(crewId).update({
        'referral.stripeVerification': verificationInfo,
      });

    } catch (stripeError) {
      console.error(`[awardReferralBonus] Stripe verification failed for ${crewId}:`, stripeError);
      return;
    }

    // 紹介者の検証
    const referrerId = userData.referral.referredBy;
    const referrerDoc = await db.collection('users').doc(referrerId).get();
    const referrerData = referrerDoc.data();

    // 紹介者もStripeアカウントが必須
    if (!referrerData?.stripeAccountId) {
      console.log(`[awardReferralBonus] Skipped: Referrer ${referrerId} has no Stripe account`);
      return;
    }

    // 紹介者のStripeアカウントも本人確認済みか確認
    try {
      const referrerStripeAccount = await getStripe().accounts.retrieve(referrerData.stripeAccountId);
      if (!referrerStripeAccount.details_submitted || !referrerStripeAccount.payouts_enabled) {
        console.log(`[awardReferralBonus] Skipped: Referrer ${referrerId} Stripe account not fully verified`);
        return;
      }
    } catch {
      console.log(`[awardReferralBonus] Skipped: Failed to verify referrer ${referrerId} Stripe account`);
      return;
    }

    const now = Timestamp.now();

    // 被紹介者にボーナス付与
    const newReferredBalance = (userData.creditBalance?.amount || 0) + REFERRED_BONUS;
    await db.collection('users').doc(crewId).update({
      'creditBalance.amount': newReferredBalance,
      'creditBalance.lastUpdatedAt': now,
      'referral.referralBonusAwarded': true,
      updatedAt: now,
    });

    // 被紹介者のクレジット履歴
    await db.collection('creditTransactions').add({
      userId: crewId,
      type: 'referred_bonus',
      amount: REFERRED_BONUS,
      balanceAfter: newReferredBalance,
      description: '紹介登録ボーナス',
      relatedTaskId: taskId,
      relatedUserId: referrerId,
      createdAt: now,
    });

    // 紹介者の現在の残高を取得（最新の値を使用）
    const referrerDocLatest = await db.collection('users').doc(referrerId).get();
    const referrerDataLatest = referrerDocLatest.data();
    const newReferrerBalance = (referrerDataLatest?.creditBalance?.amount || 0) + REFERRER_BONUS;

    // 紹介者にボーナス付与
    await db.collection('users').doc(referrerId).update({
      'creditBalance.amount': newReferrerBalance,
      'creditBalance.lastUpdatedAt': now,
      'referral.totalReferralCreditsEarned': FieldValue.increment(REFERRER_BONUS),
      updatedAt: now,
    });

    // 紹介者のクレジット履歴
    await db.collection('creditTransactions').add({
      userId: referrerId,
      type: 'referral_bonus',
      amount: REFERRER_BONUS,
      balanceAfter: newReferrerBalance,
      description: `紹介ボーナス（${userData.profile?.displayName || 'ユーザー'}さんの初回仕事完了）`,
      relatedTaskId: taskId,
      relatedUserId: crewId,
      createdAt: now,
    });

    // 通知（被紹介者）
    await db.collection('notifications').add({
      userId: crewId,
      type: 'credit_earned',
      title: '🎁 紹介ボーナス獲得！',
      body: `初回仕事完了で¥${REFERRED_BONUS.toLocaleString()}のクレジットを獲得しました！`,
      data: { amount: String(REFERRED_BONUS) },
      read: false,
      createdAt: now,
    });

    await sendPushNotification(crewId, {
      title: '🎁 紹介ボーナス獲得！',
      body: `¥${REFERRED_BONUS.toLocaleString()}のクレジットを獲得しました`,
      data: { type: 'credit_earned', amount: String(REFERRED_BONUS) },
    });

    // 通知（紹介者）
    await db.collection('notifications').add({
      userId: referrerId,
      type: 'credit_earned',
      title: '🎉 紹介ボーナス獲得！',
      body: `あなたが紹介した${userData.profile?.displayName || 'ユーザー'}さんが初仕事を完了！¥${REFERRER_BONUS.toLocaleString()}のクレジットを獲得しました！`,
      data: { amount: String(REFERRER_BONUS), referredUserId: crewId },
      read: false,
      createdAt: now,
    });

    await sendPushNotification(referrerId, {
      title: '🎉 紹介ボーナス獲得！',
      body: `紹介した方が初仕事完了！¥${REFERRER_BONUS.toLocaleString()}獲得`,
      data: { type: 'credit_earned', amount: String(REFERRER_BONUS) },
    });

    console.log(`[awardReferralBonus] Awarded bonuses: ${crewId} +${REFERRED_BONUS}, ${referrerId} +${REFERRER_BONUS}`);
  } catch (error) {
    console.error('[awardReferralBonus] Error:', error);
    // ボーナス付与失敗してもメイン処理は続行
  }
}

/**
 * クレジット使用可能額を計算
 */
export const calculateCreditUsage = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ taskId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const userId = request.auth.uid;
    const { taskId } = request.data;

    try {
      // ユーザーのクレジット残高を取得
      const userDoc = await db.collection('users').doc(userId).get();
      const userData = userDoc.data();
      const creditBalance = userData?.creditBalance?.amount || 0;

      // タスク情報を取得
      const taskDoc = await db.collection('tasks').doc(taskId).get();
      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }
      const task = taskDoc.data()!;

      // 使用可能額を計算（仕事価格の10%まで）
      const maxUsable = Math.floor(task.pricing.amount * CREDIT_USAGE_LIMIT_PERCENT);
      const usableAmount = Math.min(creditBalance, maxUsable);

      return {
        creditBalance,
        maxUsable,
        usableAmount,
        taskAmount: task.pricing.amount,
      };
    } catch (error) {
      console.error('[calculateCreditUsage] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to calculate credit usage');
    }
  }
);

/**
 * クレジットを使用して仕事を開始（startCleaningの拡張版）
 * クレジット使用時の報酬計算:
 * - 通常: 仕事額 - 20%手数料 = クルー受取
 * - クレジット使用: 仕事額 - 20%手数料 + クレジット = クルー受取
 */
export const startCleaningWithCredit = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{
    taskId: string;
    crewId: string;
    creditToUse: number;
    location?: { lat: number; lng: number };
    entrancePhotoUrl?: string;
  }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, crewId, creditToUse, location, entrancePhotoUrl } = request.data;

    try {
      // クレジット使用額の検証
      if (creditToUse > 0) {
        const userDoc = await db.collection('users').doc(crewId).get();
        const userData = userDoc.data();
        const creditBalance = userData?.creditBalance?.amount || 0;

        const taskDoc = await db.collection('tasks').doc(taskId).get();
        const task = taskDoc.data()!;
        const maxUsable = Math.floor(task.pricing.amount * CREDIT_USAGE_LIMIT_PERCENT);

        if (creditToUse > creditBalance) {
          throw new HttpsError('failed-precondition', 'Insufficient credit balance');
        }
        if (creditToUse > maxUsable) {
          throw new HttpsError('failed-precondition', `Credit usage limited to ¥${maxUsable}`);
        }

        // クレジット残高を減らす
        const newBalance = creditBalance - creditToUse;
        const now = Timestamp.now();

        await db.collection('users').doc(crewId).update({
          'creditBalance.amount': newBalance,
          'creditBalance.lastUpdatedAt': now,
          updatedAt: now,
        });

        // クレジット使用履歴
        await db.collection('creditTransactions').add({
          userId: crewId,
          type: 'credit_used',
          amount: -creditToUse,
          balanceAfter: newBalance,
          description: `クレジット使用（タスク: ${task.propertyName}）`,
          relatedTaskId: taskId,
          createdAt: now,
        });

        // タスクにクレジット使用情報を保存
        await db.collection('tasks').doc(taskId).update({
          'payment.creditUsed': creditToUse,
          updatedAt: now,
        });

        console.log(`[startCleaningWithCredit] User ${crewId} used ¥${creditToUse} credit for task ${taskId}`);
      }

      // 通常のstartCleaning処理を呼び出し（内部的に）
      // ここでは簡略化のため、必要な処理を直接実行
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      if (task.assignedCrewId !== crewId) {
        throw new HttpsError('permission-denied', 'Not assigned to this task');
      }

      if (task.status !== 'matched') {
        throw new HttpsError('failed-precondition', 'Task must be in matched status to start');
      }

      // クルー情報を取得
      const crewDoc = await db.collection('users').doc(crewId).get();
      const crew = crewDoc.data();
      if (!crew) {
        throw new HttpsError('not-found', 'Crew not found');
      }
      const crewName = crew.profile?.displayName || '清掃員';

      // ホストの情報を取得
      const hostDoc = await db.collection('users').doc(task.hostId).get();
      if (!hostDoc.exists) {
        throw new HttpsError('not-found', 'Host not found');
      }
      const host = hostDoc.data()!;

      if (!host.stripeCustomerId) {
        throw new HttpsError('failed-precondition', 'Host must complete Stripe payment setup');
      }

      const paymentMethods = await getStripe().paymentMethods.list({
        customer: host.stripeCustomerId,
        type: 'card',
        limit: 1,
      });

      if (paymentMethods.data.length === 0) {
        throw new HttpsError('failed-precondition', 'Host must add a payment method');
      }

      if (!crew.stripeAccountId) {
        throw new HttpsError('failed-precondition', 'Crew must complete Stripe onboarding');
      }

      const amount = task.pricing.amount;
      // プラットフォーム手数料 = 20% - クレジット使用分
      // クレジット使用分はプラットフォームが負担
      const basePlatformFee = Math.round(amount * 0.20);
      const platformFee = Math.max(0, basePlatformFee - creditToUse);

      const paymentIntent = await getStripe().paymentIntents.create({
        amount: amount,
        currency: 'jpy',
        customer: host.stripeCustomerId,
        payment_method: paymentMethods.data[0].id,
        capture_method: 'manual',
        confirm: true,
        off_session: true,
        transfer_data: {
          destination: crew.stripeAccountId,
        },
        application_fee_amount: platformFee,
        metadata: {
          taskId: taskId,
          hostId: task.hostId,
          crewId: crewId,
          creditUsed: String(creditToUse),
          platform: 'mapika',
        },
      });

      console.log(`[startCleaningWithCredit] PaymentIntent ${paymentIntent.id} created, platformFee: ${platformFee}, creditUsed: ${creditToUse}`);

      const now = Timestamp.now();

      await taskRef.update({
        status: 'in_progress',
        startedAt: now,
        startLocation: location ? { lat: location.lat, lng: location.lng } : null,
        entrancePhotoUrl: entrancePhotoUrl || null,
        updatedAt: now,
        'payment.stripePaymentIntentId': paymentIntent.id,
        'payment.platformFee': platformFee,
        'payment.creditUsed': creditToUse,
        'payment.crewPayout': amount - platformFee, // クルーの受取額（クレジット分含む）
        'payment.authorizedAt': now,
      });

      // 玄関写真をcleaningPhotosコレクションにも保存
      if (entrancePhotoUrl) {
        await db.collection('cleaningPhotos').add({
          taskId: taskId,
          propertyId: task.propertyId,
          uploadedBy: crewId,
          url: entrancePhotoUrl,
          area: 'entrance',
          photoType: 'arrival',
          createdAt: now,
          updatedAt: now,
        });
      }

      // 物件情報を取得
      const propertyDoc = await db.collection('properties').doc(task.propertyId).get();
      const propertyName = propertyDoc.data()?.name || '物件';

      // オーナーに通知
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'cleaning_started',
        title: '🧹 清掃が開始されました',
        body: `${crewName}さんが${propertyName}の清掃を開始しました`,
        data: { taskId, crewId, entrancePhotoUrl },
        read: false,
        createdAt: now,
      });

      await sendPushNotification(task.hostId, {
        title: '🧹 清掃開始',
        body: `${crewName}さんが到着し、清掃を開始しました`,
        data: { taskId, crewId, type: 'cleaning_started' },
      });

      return {
        success: true,
        startedAt: now.toDate().toISOString(),
        paymentIntentId: paymentIntent.id,
        paymentStatus: paymentIntent.status,
        creditUsed: creditToUse,
        crewPayout: amount - platformFee,
      };
    } catch (error) {
      console.error('[startCleaningWithCredit] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to start cleaning');
    }
  }
);

// ============================================
// Task Cancel & Auto-Repost Logic
// ============================================

export const cancelTask = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ taskId: string; reason: string; cancelledBy: 'crew' | 'host' }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, reason, cancelledBy } = request.data;
    const userId = request.auth.uid;

    try {
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      if (!['matched', 'in_progress'].includes(task.status)) {
        throw new HttpsError('failed-precondition', 'Task cannot be cancelled in current status');
      }

      if (cancelledBy === 'crew' && task.assignedCrewId !== userId) {
        throw new HttpsError('permission-denied', 'Not authorized to cancel this task');
      }
      if (cancelledBy === 'host' && task.hostId !== userId) {
        throw new HttpsError('permission-denied', 'Not authorized to cancel this task');
      }

      const now = Timestamp.now();
      const matchedAt = task.matchedAt?.toDate() || new Date();
      const elapsedMs = now.toDate().getTime() - matchedAt.getTime();
      const isGracePeriod = elapsedMs < GRACE_PERIOD_MS;

      // Payment Intent キャンセル
      if (task.payment?.stripePaymentIntentId) {
        try {
          await getStripe().paymentIntents.cancel(task.payment.stripePaymentIntentId);
        } catch (e) {
          console.warn('[cancelTask] Failed to cancel payment intent:', e);
        }
      }

      // ペナルティ処理
      let penaltyApplied = false;
      if (cancelledBy === 'crew' && !isGracePeriod) {
        penaltyApplied = true;
        const crewRef = db.collection('users').doc(task.assignedCrewId);
        await crewRef.update({
          'stats.rating_avg': FieldValue.increment(-CANCEL_RATING_PENALTY),
          'stats.cancel_count': FieldValue.increment(1),
          updatedAt: Timestamp.now(),
        });
        console.log(`[cancelTask] Applied penalty to crew ${task.assignedCrewId}`);
      }

      // 再募集
      const updateData: Record<string, unknown> = {
        status: 'open',
        assignedCrewId: null,
        matchedAt: null,
        is_emergency: !isGracePeriod,
        repostedCount: FieldValue.increment(1),
        cancelInfo: {
          cancelledAt: now,
          cancelledBy: cancelledBy,
          reason: reason || 'No reason provided',
          wasGracePeriod: isGracePeriod,
          penaltyApplied: penaltyApplied,
        },
        'payment.stripePaymentIntentId': null,
        updatedAt: now,
      };

      await taskRef.update(updateData);

      // DB通知
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'task_reposted',
        title: '案件が再募集されました',
        body: isGracePeriod
          ? 'Crewがキャンセルしたため、案件を再募集中です。'
          : '⚠️ 緊急: Crewがキャンセルしたため、緊急案件として再募集中です。',
        data: { taskId: taskId },
        read: false,
        createdAt: now,
      });

      // Push通知
      await sendPushNotification(task.hostId, {
        title: isGracePeriod ? '🔄 再募集中' : '🚨 緊急再募集',
        body: isGracePeriod
          ? 'Crewがキャンセルしました。再募集中です。'
          : '緊急！Crewがキャンセルしました。緊急案件として再募集中。',
        data: { taskId, type: 'task_reposted' },
      });

      console.log(`[cancelTask] Task ${taskId} cancelled and reposted. Grace period: ${isGracePeriod}`);

      return {
        success: true,
        wasGracePeriod: isGracePeriod,
        penaltyApplied: penaltyApplied,
        newStatus: 'open',
        isEmergency: !isGracePeriod,
      };
    } catch (error) {
      console.error('[cancelTask] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to cancel task');
    }
  }
);

// ============================================
// Task Publishing
// ============================================

export const publishTask = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{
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
  }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { propertyId, propertyName, address, geo, scheduledDate, checkoutTime, cleaningStartTime, pricing, isEmergency, requiresPhotoReport, notes, bedrooms: inputBedrooms } = request.data;

    try {
      const now = Timestamp.now();

      // 物件情報から部屋数を取得（入力がなければ）
      let bedrooms = inputBedrooms || 2;
      if (!inputBedrooms && propertyId) {
        const propertyDoc = await db.collection('properties').doc(propertyId).get();
        if (propertyDoc.exists) {
          bedrooms = propertyDoc.data()?.bedrooms || 2;
        }
      }

      // サーバー側で市場価格を計算（位置情報、部屋数、季節を考慮）
      const targetDate = new Date(scheduledDate);
      let marketAverage = pricing.amount;
      let aiSuggestedPrice = pricing.amount;

      if (geo.lat && geo.lng) {
        try {
          const marketPrice = await calculateMarketPrice(geo.lat, geo.lng, bedrooms, targetDate);
          marketAverage = marketPrice.adjustedPrice;
          aiSuggestedPrice = marketPrice.basePrice;
          console.log(`[publishTask] Market price calculated: AI=${aiSuggestedPrice}, Market=${marketAverage}, Listed=${pricing.amount}`);
        } catch (err) {
          console.error('[publishTask] Failed to calculate market price:', err);
        }
      }

      // 相場に対する評価を計算 (1-5)
      let priceRating = 3;
      if (marketAverage > 0) {
        const ratio = pricing.amount / marketAverage;
        if (ratio >= 1.3) priceRating = 5;      // 30%以上高い = クルーにとって魅力的
        else if (ratio >= 1.1) priceRating = 4; // 10-30%高い
        else if (ratio >= 0.9) priceRating = 3; // ±10%（相場通り）
        else if (ratio >= 0.7) priceRating = 2; // 10-30%低い
        else priceRating = 1;                    // 30%以上低い
      }

      // タスクをFirestoreに保存
      const taskRef = await db.collection('tasks').add({
        propertyId,
        hostId: request.auth.uid,
        propertyName,
        address,
        geo,
        bedrooms,
        scheduledDate,
        checkoutTime,
        cleaningStartTime: cleaningStartTime || checkoutTime,
        pricing,
        marketAverage,
        aiSuggestedPrice,
        priceRating,
        is_emergency: isEmergency,
        requires_photo_report: requiresPhotoReport || false,
        notes: notes || '',
        status: 'open',
        assignedCrewId: null,
        matchedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      console.log(`[publishTask] Task ${taskRef.id} published for property ${propertyId}`);

      // 価格データポイントを記録（市場価格の自動調整用）
      if (geo.lat && geo.lng) {
        const seasonType = getSeasonType(targetDate);
        await recordPriceDataPoint(
          taskRef.id,
          geo.lat,
          geo.lng,
          bedrooms,
          aiSuggestedPrice,
          pricing.amount,
          seasonType
        );
      }

      return {
        success: true,
        taskId: taskRef.id,
        marketAverage,
        priceRating,
      };
    } catch (error) {
      console.error('[publishTask] Error:', error);
      throw new HttpsError('internal', 'Failed to publish task');
    }
  }
);

// ============================================
// Task Matching (ステータス変更のみ、決済は清掃開始時)
// ============================================

export const matchTask = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ taskId: string; crewId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, crewId } = request.data;

    try {
      const taskRef = db.collection('tasks').doc(taskId);
      const crewRef = db.collection('users').doc(crewId);

      const [taskDoc, crewDoc] = await Promise.all([
        taskRef.get(),
        crewRef.get(),
      ]);

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }
      if (!crewDoc.exists) {
        throw new HttpsError('not-found', 'Crew not found');
      }

      const task = taskDoc.data()!;
      const crew = crewDoc.data()!;

      if (task.status !== 'open') {
        throw new HttpsError('failed-precondition', 'Task is not available');
      }

      // クルーのStripeアカウント確認（報酬受取用）
      if (!crew.stripeAccountId) {
        throw new HttpsError('failed-precondition', 'Crew must complete Stripe onboarding');
      }

      const now = Timestamp.now();

      // タスク更新（マッチングのみ、決済は清掃開始時）
      await taskRef.update({
        status: 'matched',
        assignedCrewId: crewId,
        matchedAt: now,
        updatedAt: now,
      });

      // DB通知
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'task_matched',
        title: '清掃員がマッチングしました',
        body: `${crew.profile?.displayName || 'クルー'}さんが案件を受諾しました`,
        data: { taskId: taskId, crewId: crewId },
        read: false,
        createdAt: now,
      });

      // Push通知
      await sendPushNotification(task.hostId, {
        title: '🎉 マッチングしました！',
        body: `${crew.profile?.displayName || 'クルー'}さんが清掃を担当します`,
        data: { taskId, crewId, type: 'task_matched' },
      });

      // チャットスレッド作成
      const propertyDoc = await db.collection('properties').doc(task.propertyId).get();
      const property = propertyDoc.data();

      await db.collection('chatThreads').doc(taskId).set({
        id: taskId,
        taskId: taskId,
        propertyId: task.propertyId,
        propertyName: property?.name || '物件名不明',
        hostId: task.hostId,
        crewId: crewId,
        crewName: crew.profile?.displayName || 'クルー',
        crewAvatar: crew.profile?.avatarUrl || null,
        taskDate: task.scheduledDate,
        taskStatus: 'matched',
        lastMessage: null,
        lastMessageAt: null,
        lastMessageSenderId: null,
        unreadCountHost: 0,
        unreadCountCrew: 0,
        createdAt: now,
        updatedAt: now,
      });

      console.log(`[matchTask] Chat thread created for task ${taskId}`);
      console.log(`[matchTask] Task ${taskId} matched with crew ${crewId}`);

      return {
        success: true,
        crewStripeAccountId: crew.stripeAccountId,
      };
    } catch (error) {
      console.error('[matchTask] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to match task');
    }
  }
);

// ============================================
// Chat Thread Status Sync (タスクステータス変更時にチャットスレッドも更新)
// ============================================

export const onTaskStatusChanged = onDocumentUpdated(
  { document: 'tasks/{taskId}', region: 'asia-northeast1' },
  async (event) => {
    const beforeData = event.data?.before.data();
    const afterData = event.data?.after.data();

    if (!beforeData || !afterData) return;

    // ステータスが変更された場合のみ処理
    if (beforeData.status === afterData.status) return;

    const taskId = event.params.taskId;
    const newStatus = afterData.status;
    const oldStatus = beforeData.status;

    // チャットスレッドのステータスを更新
    const chatThreadRef = db.collection('chatThreads').doc(taskId);
    const chatThreadDoc = await chatThreadRef.get();

    if (chatThreadDoc.exists) {
      await chatThreadRef.update({
        taskStatus: newStatus,
        updatedAt: Timestamp.now(),
      });
      console.log(`[onTaskStatusChanged] Chat thread ${taskId} status updated to ${newStatus}`);
    }

    // マッチング成功時: 市場価格の自動調整データを更新
    if (oldStatus === 'open' && newStatus === 'matched') {
      const matchedAt = afterData.matchedAt?.toDate() || new Date();
      const createdAt = afterData.createdAt?.toDate() || new Date();
      const matchTimeMinutes = Math.round((matchedAt.getTime() - createdAt.getTime()) / (1000 * 60));

      console.log(`[onTaskStatusChanged] Task ${taskId} matched in ${matchTimeMinutes} minutes`);

      // 市場価格データを更新（DEX風の自動調整）
      try {
        await updateMarketPricingOnMatch(taskId, matchTimeMinutes);
      } catch (err) {
        console.error('[onTaskStatusChanged] Failed to update market pricing:', err);
      }
    }
  }
);

// ============================================
// Vertex AI - Cleaning Quality Check
// ============================================

const CLEANING_ANALYSIS_PROMPT = `
あなたは民泊清掃の品質管理AIです。以下の清掃完了写真を分析してください。

## 評価基準
1. **清潔さ (cleanliness)**: ゴミ、汚れ、ホコリがないか
2. **完全性 (completeness)**: ベッドメイキング、タオル配置、アメニティ補充
3. **細部への配慮 (attention_to_detail)**: 角や隙間の清掃、整頓状態

## 回答フォーマット（JSON）
{
  "approved": true/false,
  "scores": {
    "cleanliness": 1-5,
    "completeness": 1-5,
    "attention_to_detail": 1-5
  },
  "issues": ["問題点があれば記載"],
  "feedback": "総合コメント"
}

## 判定基準
- 平均スコア4.0以上: approved = true
- 平均スコア4.0未満 または 重大な問題: approved = false

写真を分析し、上記のJSON形式で回答してください。
`;

export const analyzeCleaningReport = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ taskId: string; imageUrls: string[]; notes?: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, imageUrls } = request.data;

    if (!taskId || !imageUrls || !Array.isArray(imageUrls)) {
      throw new HttpsError('invalid-argument', 'taskId and imageUrls are required');
    }

    console.log(`[analyzeCleaningReport] Analyzing task: ${taskId} with ${imageUrls.length} images`);

    try {
      // タスク情報を取得
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // ステータスを 'reviewing' に更新し、ホストに通知
      await taskRef.update({
        status: 'reviewing',
        reviewStartedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      // ホストに写真提出の通知
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'photos_submitted',
        title: '📸 清掃写真が提出されました',
        body: 'クルーが清掃完了写真を提出しました。AI品質チェック中...',
        data: { taskId, photoCount: String(imageUrls.length) },
        read: false,
        createdAt: Timestamp.now(),
      });

      await sendPushNotification(task.hostId, {
        title: '📸 清掃写真提出',
        body: `${imageUrls.length}枚の写真が提出されました。品質チェック中...`,
        data: { taskId, type: 'photos_submitted' },
      });

      // Vertex AI Gemini モデル
      const model = getVertexAI().getGenerativeModel({
        model: 'gemini-2.5-flash-lite',
      });

      // 画像をパーツに変換
      const imageParts = await Promise.all(
        imageUrls.map(async (url: string) => {
          try {
            const response = await fetch(url);
            const buffer = await response.arrayBuffer();
            const base64 = Buffer.from(buffer).toString('base64');
            const mimeType = response.headers.get('content-type') || 'image/jpeg';
            return {
              inlineData: {
                mimeType,
                data: base64,
              },
            };
          } catch (e) {
            console.warn(`[analyzeCleaningReport] Failed to fetch image: ${url}`, e);
            return null;
          }
        })
      );

      const validImageParts = imageParts.filter((p) => p !== null);

      if (validImageParts.length === 0) {
        throw new HttpsError('invalid-argument', 'No valid images provided');
      }

      // Gemini API呼び出し
      const result = await model.generateContent({
        contents: [
          {
            role: 'user',
            parts: [
              { text: CLEANING_ANALYSIS_PROMPT },
              ...validImageParts,
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024,
        },
      });

      const responseText = result.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
      console.log(`[analyzeCleaningReport] Raw response: ${responseText}`);

      // JSONを抽出してパース
      let analysisData;
      try {
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          analysisData = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error('No JSON found in response');
        }
      } catch (parseError) {
        console.warn('[analyzeCleaningReport] Failed to parse AI response, using default');
        analysisData = {
          approved: true,
          scores: { cleanliness: 4, completeness: 4, attention_to_detail: 4 },
          issues: [],
          feedback: '分析完了',
        };
      }

      const avgScore =
        (analysisData.scores.cleanliness +
          analysisData.scores.completeness +
          analysisData.scores.attention_to_detail) / 3;

      const analysisResult = {
        taskId,
        status: analysisData.approved ? 'approved' : 'rejected',
        quality: {
          overall: Math.round(avgScore * 10) / 10,
          cleanliness: analysisData.scores.cleanliness,
          completeness: analysisData.scores.completeness,
          attention_to_detail: analysisData.scores.attention_to_detail,
        },
        issues: analysisData.issues || [],
        feedback: analysisData.feedback,
        analyzedAt: Timestamp.now(),
      };

      // タスク更新 (taskRef と task は既に取得済み)
      if (analysisResult.status === 'approved') {
        // Payment Capture
        if (task.payment?.stripePaymentIntentId) {
          try {
            await getStripe().paymentIntents.capture(task.payment.stripePaymentIntentId);
          } catch (e) {
            console.warn('[analyzeCleaningReport] Failed to capture payment:', e);
          }
        }

        await taskRef.update({
          status: 'completed',
          'payment.capturedAt': Timestamp.now(),
          analysis: analysisResult,
          updatedAt: Timestamp.now(),
        });

        // Crew統計更新
        if (task.assignedCrewId) {
          await db.collection('users').doc(task.assignedCrewId).update({
            'stats.jobs_completed': FieldValue.increment(1),
            updatedAt: Timestamp.now(),
          });

          // 紹介ボーナス付与（初回仕事完了時）
          await awardReferralBonusIfEligible(task.assignedCrewId, taskId);
        }

        // 通知 (Host)
        await db.collection('notifications').add({
          userId: task.hostId,
          type: 'task_completed',
          title: '清掃が完了しました',
          body: 'AI品質チェックを通過し、清掃が完了しました。',
          data: { taskId },
          read: false,
          createdAt: Timestamp.now(),
        });

        await sendPushNotification(task.hostId, {
          title: '✅ 清掃完了',
          body: 'AI品質チェックを通過しました',
          data: { taskId, type: 'task_completed' },
        });

        // 通知 (Crew)
        if (task.assignedCrewId) {
          const payout = task.payment?.crewPayout || task.pricing.amount;
          await db.collection('notifications').add({
            userId: task.assignedCrewId,
            type: 'payment_received',
            title: '報酬が確定しました',
            body: `¥${payout.toLocaleString()}の報酬が確定しました。`,
            data: { taskId, amount: String(payout) },
            read: false,
            createdAt: Timestamp.now(),
          });

          await sendPushNotification(task.assignedCrewId, {
            title: '💰 報酬確定！',
            body: `¥${payout.toLocaleString()}の報酬が確定しました`,
            data: { taskId, amount: String(payout), type: 'payment_received' },
          });
        }
      } else {
        // 却下 - 再提出が必要
        await taskRef.update({
          status: 'in_progress',
          analysis: analysisResult,
          updatedAt: Timestamp.now(),
        });

        if (task.assignedCrewId) {
          await db.collection('notifications').add({
            userId: task.assignedCrewId,
            type: 'review_received',
            title: '再提出が必要です',
            body: `問題点: ${analysisResult.issues.join(', ') || '品質基準未達'}`,
            data: { taskId },
            read: false,
            createdAt: Timestamp.now(),
          });

          await sendPushNotification(task.assignedCrewId, {
            title: '⚠️ 再提出が必要',
            body: '清掃レポートを再提出してください',
            data: { taskId, type: 'review_required' },
          });
        }
      }

      console.log(`[analyzeCleaningReport] Analysis completed for task: ${taskId}, status: ${analysisResult.status}`);
      return analysisResult;
    } catch (error) {
      console.error('[analyzeCleaningReport] Error:', error);
      throw new HttpsError('internal', 'Failed to analyze cleaning report');
    }
  }
);

// ============================================
// Emergency Task Notification (Geo-based)
// ============================================

export const notifyNearbyCrews = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ taskId: string; lat: number; lng: number; radiusKm?: number }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, lat: _lat, lng: _lng, radiusKm: _radiusKm = 10 } = request.data;

    try {
      const taskDoc = await db.collection('tasks').doc(taskId).get();
      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // 全Crewを取得（実際はGeohashなどで最適化が必要）
      const crewsSnapshot = await db
        .collection('users')
        .where('role', '==', 'crew')
        .where('stripeAccountId', '!=', null)
        .get();

      let notifiedCount = 0;

      for (const crewDoc of crewsSnapshot.docs) {
        const crew = crewDoc.data();
        if (!crew.fcmTokens || crew.fcmTokens.length === 0) continue;

        // 緊急対応可能かチェック
        if (task.is_emergency && !crew.crew_capabilities?.can_emergency_response) {
          continue;
        }

        await sendPushNotification(crewDoc.id, {
          title: task.is_emergency ? '🚨 緊急案件！' : '📍 新着案件',
          body: `¥${task.pricing.amount.toLocaleString()}の清掃案件があります`,
          data: {
            taskId,
            type: task.is_emergency ? 'emergency_task' : 'new_task',
            amount: String(task.pricing.amount),
          },
        });
        notifiedCount++;
      }

      console.log(`[notifyNearbyCrews] Notified ${notifiedCount} crews for task ${taskId}`);
      return { success: true, notifiedCount };
    } catch (error) {
      console.error('[notifyNearbyCrews] Error:', error);
      throw new HttpsError('internal', 'Failed to notify crews');
    }
  }
);

// ============================================
// Photo Cleanup (次の予約開始後に削除)
// ============================================

const IMAGE_API_URL = 'https://images.mapika.jp';
const IMAGE_API_KEY = '38d4b22bb540b650ebedda062b7e70f27d9d67180d6d129ab264cd227b54d385';

/**
 * Xserver画像削除APIを呼び出し
 */
async function deletePhotosFromXserver(photoUrls: string[]): Promise<{ deleted: number; failed: number }> {
  let deleted = 0;
  let failed = 0;

  for (const url of photoUrls) {
    try {
      // URLからパスを抽出
      // https://images.mapika.jp/uploads/tasks/{taskId}/{category}/{filename}
      const match = url.match(/\/uploads\/(.+)$/);
      if (!match) {
        console.warn(`[deletePhotosFromXserver] Invalid URL format: ${url}`);
        failed++;
        continue;
      }

      const path = match[1];
      const response = await fetch(`${IMAGE_API_URL}/delete.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${IMAGE_API_KEY}`,
        },
        body: JSON.stringify({ path }),
      });

      if (response.ok) {
        deleted++;
      } else {
        console.warn(`[deletePhotosFromXserver] Failed to delete: ${url}`, await response.text());
        failed++;
      }
    } catch (error) {
      console.error(`[deletePhotosFromXserver] Error deleting: ${url}`, error);
      failed++;
    }
  }

  return { deleted, failed };
}

/**
 * 清掃写真クリーンアップ（毎日朝6時実行）
 * - オーナー確認済み（status: completed）
 * - 次のチェックインが発生した物件
 * - または完了から7日以上経過
 */
export const cleanupCleaningPhotos = onSchedule(
  {
    schedule: '0 6 * * *',
    timeZone: 'Asia/Tokyo',
    region: 'asia-northeast1',
  },
  async () => {
    console.log('[cleanupCleaningPhotos] Starting photo cleanup...');

    try {
      const now = new Date();
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      // 完了済みタスクで写真が残っているものを取得
      const tasksSnapshot = await db
        .collection('tasks')
        .where('status', '==', 'completed')
        .where('cleaningPhotos', '!=', null)
        .get();

      if (tasksSnapshot.empty) {
        console.log('[cleanupCleaningPhotos] No tasks with photos to clean up');
        return;
      }

      let cleanedCount = 0;
      let totalPhotosDeleted = 0;

      for (const taskDoc of tasksSnapshot.docs) {
        const task = taskDoc.data();
        const taskId = taskDoc.id;

        // 削除条件をチェック
        const completedAt = task.completedAt?.toDate() || task.updatedAt?.toDate();
        const isOldEnough = completedAt && completedAt < sevenDaysAgo;

        // 物件の次のチェックインをチェック
        let nextCheckInStarted = false;
        if (task.propertyId) {
          const propertyDoc = await db.collection('properties').doc(task.propertyId).get();
          if (propertyDoc.exists) {
            const property = propertyDoc.data()!;
            const nextCheckInDate = property.nextGuest?.checkInDate?.toDate();
            if (nextCheckInDate && nextCheckInDate < now) {
              nextCheckInStarted = true;
            }
          }
        }

        // 条件を満たす場合のみ削除
        if (isOldEnough || nextCheckInStarted) {
          const photos = task.cleaningPhotos || [];
          const photoUrls = photos.map((p: { url: string }) => p.url).filter(Boolean);

          if (photoUrls.length > 0) {
            console.log(`[cleanupCleaningPhotos] Cleaning up ${photoUrls.length} photos for task ${taskId}`);

            // Xserverから削除
            const result = await deletePhotosFromXserver(photoUrls);
            totalPhotosDeleted += result.deleted;

            // Firestoreから写真データを削除
            await taskDoc.ref.update({
              cleaningPhotos: FieldValue.delete(),
              photosCleanedAt: Timestamp.now(),
              updatedAt: Timestamp.now(),
            });

            cleanedCount++;
            console.log(`[cleanupCleaningPhotos] Cleaned task ${taskId}: ${result.deleted} deleted, ${result.failed} failed`);
          }
        }
      }

      console.log(`[cleanupCleaningPhotos] Cleanup completed. ${cleanedCount} tasks, ${totalPhotosDeleted} photos deleted`);
    } catch (error) {
      console.error('[cleanupCleaningPhotos] Fatal error:', error);
      throw error;
    }
  }
);

/**
 * 手動で写真クリーンアップを実行（管理者用）
 */
export const manualPhotoCleanup = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ taskId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId } = request.data;

    try {
      const taskDoc = await db.collection('tasks').doc(taskId).get();
      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // ホストのみ実行可能
      if (task.hostId !== request.auth.uid) {
        throw new HttpsError('permission-denied', 'Only host can cleanup photos');
      }

      const photos = task.cleaningPhotos || [];
      const photoUrls = photos.map((p: { url: string }) => p.url).filter(Boolean);

      if (photoUrls.length === 0) {
        return { success: true, message: 'No photos to delete', deleted: 0 };
      }

      // Xserverから削除
      const result = await deletePhotosFromXserver(photoUrls);

      // Firestoreから写真データを削除
      await taskDoc.ref.update({
        cleaningPhotos: FieldValue.delete(),
        photosCleanedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      console.log(`[manualPhotoCleanup] Cleaned task ${taskId}: ${result.deleted} deleted, ${result.failed} failed`);

      return {
        success: true,
        deleted: result.deleted,
        failed: result.failed,
      };
    } catch (error) {
      console.error('[manualPhotoCleanup] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to cleanup photos');
    }
  }
);

// ============================================
// Airbnb物件分析 & 清掃相場判定
// ============================================

const PRICE_ANALYSIS_PROMPT = `
あなたは日本全国の民泊清掃の相場エキスパートです。
以下の物件情報を分析し、その地域に適した清掃報酬を提案してください。

## 基準清掃相場（標準エリア）
- 1LDK（〜50㎡）: ¥4,000〜¥5,500
- 2LDK（〜70㎡）: ¥5,500〜¥7,000
- 3LDK（〜100㎡）: ¥7,000〜¥9,000
- 4LDK以上/ヴィラ: ¥9,000〜¥15,000

## 地域係数
- 沖縄（リゾート地域）: 基準価格
- 東京・大阪（都市部）: +10〜15%
- 北海道（ニセコ等）: +15〜25%
- 軽井沢・箱根等のリゾート: +10〜20%
- 地方都市: -5〜10%

## 加算要素
- バスルーム追加（2つ目以降）: +¥500〜¥1,000/個
- プール/ジャグジー: +¥1,500〜¥3,000
- 大人数対応（8人以上）: +¥1,000〜¥2,000
- 繁忙期（7-9月、年末年始、GW）: +20〜30%
- 緊急対応（当日）: +¥1,500〜¥2,500

## 回答フォーマット（JSON）
{
  "propertyType": "マンション/一軒家/ヴィラ/etc",
  "estimatedSize": "〜50㎡/〜70㎡/〜100㎡/100㎡以上",
  "estimatedCleaningTime": "1.5〜2時間",
  "pricing": {
    "normal": { "min": 5000, "max": 6500 },
    "peak": { "min": 6500, "max": 8500 },
    "emergency": { "surcharge": 2000 }
  },
  "factors": ["プラス要因やマイナス要因のリスト"],
  "recommendation": "この物件におすすめの価格設定についてのコメント"
}

物件の所在地を考慮して地域係数を適用し、上記のJSON形式で回答してください。
`;

interface AirbnbPropertyInfo {
  url: string;
  title?: string;
  bedrooms?: number;
  bathrooms?: number;
  maxGuests?: number;
  propertyType?: string;
  amenities?: string[];
  photos?: string[];
  location?: string;
}

/**
 * AirbnbのURLから物件情報を抽出（簡易版）
 */
async function fetchAirbnbInfo(url: string): Promise<AirbnbPropertyInfo> {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MapikaBot/1.0)',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'ja,en;q=0.9',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch: ${response.status}`);
    }

    const html = await response.text();

    // HTML解析（簡易版 - メタタグとJSON-LDから抽出）
    const info: AirbnbPropertyInfo = { url };

    // タイトル
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch) {
      info.title = titleMatch[1].replace(/ - Airbnb.*$/, '').trim();
    }

    // OGP画像
    const ogImageMatches = html.matchAll(/property="og:image"\s+content="([^"]+)"/gi);
    info.photos = [];
    for (const match of ogImageMatches) {
      if (info.photos.length < 5) {
        info.photos.push(match[1]);
      }
    }

    // JSON-LDデータを探す
    const jsonLdMatch = html.match(/<script type="application\/ld\+json"[^>]*>([^<]+)<\/script>/i);
    if (jsonLdMatch) {
      try {
        const jsonLd = JSON.parse(jsonLdMatch[1]);
        if (jsonLd.name) info.title = jsonLd.name;
        if (jsonLd.address?.addressLocality) info.location = jsonLd.address.addressLocality;
      } catch {
        // JSON parse error, continue
      }
    }

    // ベッドルーム数などを本文から抽出
    const bedroomMatch = html.match(/(\d+)\s*(?:bedroom|ベッドルーム|寝室)/i);
    if (bedroomMatch) info.bedrooms = parseInt(bedroomMatch[1]);

    const bathroomMatch = html.match(/(\d+)\s*(?:bathroom|バスルーム|浴室)/i);
    if (bathroomMatch) info.bathrooms = parseInt(bathroomMatch[1]);

    const guestMatch = html.match(/(\d+)\s*(?:guest|ゲスト|名)/i);
    if (guestMatch) info.maxGuests = parseInt(guestMatch[1]);

    return info;
  } catch (error) {
    console.error('[fetchAirbnbInfo] Error:', error);
    return { url };
  }
}

/**
 * Airbnb物件を分析して清掃相場を判定
 */
export const analyzeAirbnbProperty = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ airbnbUrl: string; hostId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { airbnbUrl, hostId } = request.data;

    if (!airbnbUrl || !airbnbUrl.includes('airbnb')) {
      throw new HttpsError('invalid-argument', 'Valid Airbnb URL is required');
    }

    console.log(`[analyzeAirbnbProperty] Analyzing: ${airbnbUrl}`);

    try {
      // 1. Airbnbから物件情報を取得
      const propertyInfo = await fetchAirbnbInfo(airbnbUrl);
      console.log(`[analyzeAirbnbProperty] Fetched info:`, propertyInfo);

      // 2. Vertex AIで分析
      const model = getVertexAI().getGenerativeModel({
        model: 'gemini-2.5-flash-lite',
      });

      // 物件情報をテキスト化
      const propertyDescription = `
物件名: ${propertyInfo.title || '不明'}
ベッドルーム: ${propertyInfo.bedrooms || '不明'}室
バスルーム: ${propertyInfo.bathrooms || '不明'}室
最大ゲスト数: ${propertyInfo.maxGuests || '不明'}名
所在地: ${propertyInfo.location || '沖縄県'}
URL: ${propertyInfo.url}
      `.trim();

      // 画像がある場合は画像も分析
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: PRICE_ANALYSIS_PROMPT },
        { text: `\n\n## 分析対象物件\n${propertyDescription}` },
      ];

      // 写真があれば追加（最大3枚）
      if (propertyInfo.photos && propertyInfo.photos.length > 0) {
        for (const photoUrl of propertyInfo.photos.slice(0, 3)) {
          try {
            const imgResponse = await fetch(photoUrl);
            if (imgResponse.ok) {
              const buffer = await imgResponse.arrayBuffer();
              const base64 = Buffer.from(buffer).toString('base64');
              const mimeType = imgResponse.headers.get('content-type') || 'image/jpeg';
              parts.push({
                inlineData: { mimeType, data: base64 },
              });
            }
          } catch {
            // 画像取得失敗は無視
          }
        }
      }

      const result = await model.generateContent({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 1024,
        },
      });

      const responseText = result.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
      console.log(`[analyzeAirbnbProperty] AI response:`, responseText);

      // JSONを抽出
      let analysis;
      try {
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          analysis = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error('No JSON in response');
        }
      } catch {
        // デフォルト値
        analysis = {
          propertyType: '不明',
          estimatedSize: '〜70㎡',
          estimatedCleaningTime: '2〜2.5時間',
          pricing: {
            normal: { min: 5500, max: 7000 },
            peak: { min: 7000, max: 9000 },
            emergency: { surcharge: 2000 },
          },
          factors: [],
          recommendation: '詳細情報が取得できなかったため、標準的な2LDK相場を提示しています。',
        };
      }

      // 3. ホストの既存物件から位置情報を取得（市場価格計算用）
      let marketPriceData: MarketPriceResult | null = null;
      let areaStats = { avg: 0, min: 0, max: 0, count: 0 };

      const hostPropertiesSnapshot = await db
        .collection('properties')
        .where('hostId', '==', hostId)
        .limit(1)
        .get();

      if (!hostPropertiesSnapshot.empty) {
        // ホストの既存物件から位置情報を使用
        const existingProperty = hostPropertiesSnapshot.docs[0].data();
        const lat = existingProperty.location?._latitude || existingProperty.location?.latitude;
        const lng = existingProperty.location?._longitude || existingProperty.location?.longitude;

        if (lat && lng) {
          const bedrooms = propertyInfo.bedrooms || 2;
          marketPriceData = await calculateMarketPrice(lat, lng, bedrooms);

          areaStats = {
            avg: marketPriceData.adjustedPrice,
            min: marketPriceData.priceRange.min,
            max: marketPriceData.priceRange.max,
            count: marketPriceData.sampleCount,
          };
        }
      }

      // フォールバック: 位置情報がない場合は従来のロジック（ただし物件サイズでフィルタ）
      if (!marketPriceData) {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const bedrooms = propertyInfo.bedrooms || 2;
        const bedroomCluster = getBedroomCluster(bedrooms);

        const recentTasksSnapshot = await db
          .collection('tasks')
          .where('status', '==', 'completed')
          .where('createdAt', '>=', Timestamp.fromDate(thirtyDaysAgo))
          .limit(100)
          .get();

        // 同じ部屋数クラスターでフィルタ
        const filteredTasks = recentTasksSnapshot.docs.filter(doc => {
          const taskBedrooms = doc.data().bedrooms || 2;
          return getBedroomCluster(taskBedrooms) === bedroomCluster;
        });

        if (filteredTasks.length > 0) {
          const prices = filteredTasks.map(doc => doc.data().pricing?.amount || 0).filter(p => p > 0);
          if (prices.length > 0) {
            areaStats = {
              avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
              min: Math.min(...prices),
              max: Math.max(...prices),
              count: prices.length,
            };
          }
        }
      }

      // 4. Firestoreに保存（次回以降の参照用）
      const propertyDocRef = db.collection('analyzedProperties').doc();
      const savedProperty = {
        id: propertyDocRef.id,
        hostId,
        airbnbUrl,
        title: propertyInfo.title || '',
        bedrooms: propertyInfo.bedrooms || null,
        bathrooms: propertyInfo.bathrooms || null,
        maxGuests: propertyInfo.maxGuests || null,
        location: propertyInfo.location || '',
        photos: propertyInfo.photos || [],
        analysis,
        areaStats,
        analyzedAt: Timestamp.now(),
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      };

      await propertyDocRef.set(savedProperty);
      console.log(`[analyzeAirbnbProperty] Saved property: ${propertyDocRef.id}`);

      return {
        success: true,
        property: savedProperty,
      };
    } catch (error) {
      console.error('[analyzeAirbnbProperty] Error:', error);
      throw new HttpsError('internal', 'Failed to analyze property');
    }
  }
);

/**
 * 保存済み物件の相場を再取得
 */
export const refreshPropertyPricing = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ propertyId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { propertyId } = request.data;

    try {
      const propertyDoc = await db.collection('analyzedProperties').doc(propertyId).get();
      if (!propertyDoc.exists) {
        throw new HttpsError('not-found', 'Property not found');
      }

      const property = propertyDoc.data()!;

      // ホストのみ実行可能
      if (property.hostId !== request.auth.uid) {
        throw new HttpsError('permission-denied', 'Not authorized');
      }

      // エリア相場を再取得（地域・物件サイズ・季節考慮）
      let areaStats = { avg: 0, min: 0, max: 0, count: 0 };
      let marketPriceData: MarketPriceResult | null = null;

      // ホストの既存物件から位置情報を取得
      const hostPropertiesSnapshot = await db
        .collection('properties')
        .where('hostId', '==', request.auth.uid)
        .limit(1)
        .get();

      if (!hostPropertiesSnapshot.empty) {
        const existingProperty = hostPropertiesSnapshot.docs[0].data();
        const lat = existingProperty.location?._latitude || existingProperty.location?.latitude;
        const lng = existingProperty.location?._longitude || existingProperty.location?.longitude;

        if (lat && lng) {
          const bedrooms = property.bedrooms || 2;
          marketPriceData = await calculateMarketPrice(lat, lng, bedrooms);

          areaStats = {
            avg: marketPriceData.adjustedPrice,
            min: marketPriceData.priceRange.min,
            max: marketPriceData.priceRange.max,
            count: marketPriceData.sampleCount,
          };
        }
      }

      // フォールバック
      if (!marketPriceData) {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const bedrooms = property.bedrooms || 2;
        const bedroomCluster = getBedroomCluster(bedrooms);

        const recentTasksSnapshot = await db
          .collection('tasks')
          .where('status', '==', 'completed')
          .where('createdAt', '>=', Timestamp.fromDate(thirtyDaysAgo))
          .limit(100)
          .get();

        const filteredTasks = recentTasksSnapshot.docs.filter(doc => {
          const taskBedrooms = doc.data().bedrooms || 2;
          return getBedroomCluster(taskBedrooms) === bedroomCluster;
        });

        if (filteredTasks.length > 0) {
          const prices = filteredTasks.map(doc => doc.data().pricing?.amount || 0).filter(p => p > 0);
          if (prices.length > 0) {
            areaStats = {
              avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
              min: Math.min(...prices),
              max: Math.max(...prices),
              count: prices.length,
            };
          }
        }
      }

      // 繁忙期チェック
      const now = new Date();
      const month = now.getMonth() + 1;
      const isPeakSeason = [7, 8, 9, 12, 1].includes(month) ||
        (month === 4 && now.getDate() >= 25) || // GW
        (month === 5 && now.getDate() <= 10);   // GW

      await propertyDoc.ref.update({
        areaStats,
        isPeakSeason,
        updatedAt: Timestamp.now(),
      });

      return {
        success: true,
        areaStats,
        isPeakSeason,
        analysis: property.analysis,
      };
    } catch (error) {
      console.error('[refreshPropertyPricing] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to refresh pricing');
    }
  }
);

/**
 * ホストの保存済み物件一覧を取得
 */
export const getAnalyzedProperties = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ hostId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { hostId } = request.data;

    // 本人のみ取得可能
    if (hostId !== request.auth.uid) {
      throw new HttpsError('permission-denied', 'Not authorized');
    }

    try {
      const snapshot = await db
        .collection('analyzedProperties')
        .where('hostId', '==', hostId)
        .orderBy('createdAt', 'desc')
        .get();

      const properties = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

      return { success: true, properties };
    } catch (error) {
      console.error('[getAnalyzedProperties] Error:', error);
      throw new HttpsError('internal', 'Failed to get properties');
    }
  }
);

// ============================================
// 清掃開始通知 & 問題箇所AI分析
// ============================================

/**
 * 清掃開始（クルーが到着して作業開始）
 * ここでStripe PaymentIntentを作成し、決済を一時保留（オーソリゼーション）する
 */
export const startCleaning = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ taskId: string; crewId: string; location?: { lat: number; lng: number }; entrancePhotoUrl?: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, crewId, location, entrancePhotoUrl } = request.data;

    try {
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // 担当クルーのみ実行可能
      if (task.assignedCrewId !== crewId) {
        throw new HttpsError('permission-denied', 'Not assigned to this task');
      }

      // ステータスチェック（matched状態でのみ開始可能）
      if (task.status !== 'matched') {
        throw new HttpsError('failed-precondition', 'Task must be in matched status to start');
      }

      // クルー情報を取得
      const crewDoc = await db.collection('users').doc(crewId).get();
      const crew = crewDoc.data();
      if (!crew) {
        throw new HttpsError('not-found', 'Crew not found');
      }
      const crewName = crew.profile?.displayName || '清掃員';

      // ホストの情報を取得
      const hostDoc = await db.collection('users').doc(task.hostId).get();
      if (!hostDoc.exists) {
        throw new HttpsError('not-found', 'Host not found');
      }
      const host = hostDoc.data()!;

      // ホストのStripe Customer確認
      if (!host.stripeCustomerId) {
        throw new HttpsError('failed-precondition', 'Host must complete Stripe payment setup');
      }

      // ホストの保存済み支払い方法を取得
      const paymentMethods = await getStripe().paymentMethods.list({
        customer: host.stripeCustomerId,
        type: 'card',
        limit: 1,
      });

      if (paymentMethods.data.length === 0) {
        throw new HttpsError('failed-precondition', 'Host must add a payment method');
      }

      // クルーのStripeアカウント確認
      if (!crew.stripeAccountId) {
        throw new HttpsError('failed-precondition', 'Crew must complete Stripe onboarding');
      }

      const paymentMethodId = paymentMethods.data[0].id;
      const amount = task.pricing?.amount || 5000;
      const platformFee = Math.round(amount * PLATFORM_FEE_RATE);

      // PaymentIntent作成（オーソリゼーション - 一時保留）
      // クルーが清掃を開始したタイミングで決済を保留
      const paymentIntent = await getStripe().paymentIntents.create({
        amount: amount,
        currency: 'jpy',
        customer: host.stripeCustomerId,
        payment_method: paymentMethodId,
        capture_method: 'manual', // 手動キャプチャ = 一時保留
        confirm: true, // 即座にオーソリ実行
        off_session: true, // ホストが直接操作せずに課金
        transfer_data: {
          destination: crew.stripeAccountId,
        },
        application_fee_amount: platformFee,
        metadata: {
          taskId: taskId,
          hostId: task.hostId,
          crewId: crewId,
          platform: 'mapika',
        },
      });

      console.log(`[startCleaning] PaymentIntent ${paymentIntent.id} created with status ${paymentIntent.status}`);

      const now = Timestamp.now();

      // タスク状態を更新（決済情報を含む）
      await taskRef.update({
        status: 'in_progress',
        startedAt: now,
        startLocation: location ? { lat: location.lat, lng: location.lng } : null,
        entrancePhotoUrl: entrancePhotoUrl || null,
        updatedAt: now,
        'payment.stripePaymentIntentId': paymentIntent.id,
        'payment.platformFee': platformFee,
        'payment.crewPayout': amount - platformFee,
        'payment.authorizedAt': now,
      });

      // 玄関写真をcleaningPhotosコレクションにも保存
      if (entrancePhotoUrl) {
        await db.collection('cleaningPhotos').add({
          taskId: taskId,
          propertyId: task.propertyId,
          uploadedBy: crewId,
          url: entrancePhotoUrl,
          area: 'entrance',
          photoType: 'arrival', // 到着時の写真
          createdAt: now,
          updatedAt: now,
        });
        console.log(`[startCleaning] Entrance photo saved for task ${taskId}`);
      }

      // 物件情報を取得
      const propertyDoc = await db.collection('properties').doc(task.propertyId).get();
      const propertyName = propertyDoc.data()?.name || '物件';

      // オーナーに通知（写真URLも含める）
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'cleaning_started',
        title: '🧹 清掃が開始されました',
        body: `${crewName}さんが${propertyName}の清掃を開始しました`,
        data: { taskId, crewId, entrancePhotoUrl },
        read: false,
        createdAt: now,
      });

      // プッシュ通知
      await sendPushNotification(task.hostId, {
        title: '🧹 清掃開始',
        body: `${crewName}さんが到着し、清掃を開始しました`,
        data: { taskId, crewId, type: 'cleaning_started' },
      });

      console.log(`[startCleaning] Task ${taskId} started by crew ${crewId}, payment authorized`);

      return {
        success: true,
        startedAt: now.toDate().toISOString(),
        paymentIntentId: paymentIntent.id,
        paymentStatus: paymentIntent.status,
      };
    } catch (error) {
      console.error('[startCleaning] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to start cleaning');
    }
  }
);

// 問題箇所AI分析プロンプト
const ISSUE_ANALYSIS_PROMPT = `
あなたは民泊物件のメンテナンス専門家です。
清掃員が発見した問題箇所の写真を分析し、報告レポートを生成してください。

## 分類カテゴリ
1. **water_leak** - 水漏れ、水回りの問題
2. **wall_damage** - 壁の傷、穴、汚れ
3. **furniture_damage** - 家具の破損、傷
4. **appliance_issue** - 家電の故障、不具合
5. **floor_damage** - 床の傷、汚れ、破損
6. **cleaning_required** - 特別清掃が必要な汚れ
7. **missing_item** - 備品の紛失、不足
8. **safety_hazard** - 安全上の問題
9. **pest** - 害虫関連
10. **other** - その他

## 回答フォーマット（JSON）
{
  "category": "カテゴリID",
  "severity": "low/medium/high/critical",
  "title": "問題の簡潔なタイトル（10文字以内）",
  "description": "オーナーへの報告文（50-100文字）",
  "suggestedAction": "推奨される対応（30-50文字）",
  "requiresImmediateAttention": true/false
}

## 重要度基準
- **critical**: 安全上の問題、大きな水漏れなど緊急対応必要
- **high**: 次のゲストに影響、早急な修理必要
- **medium**: 修理推奨だが緊急ではない
- **low**: 軽微な問題、記録目的

写真を分析し、上記のJSON形式で回答してください。
`;

interface IssuePhoto {
  url: string;
  category?: string;
}

/**
 * 問題箇所をAI分析してオーナーに報告
 */
export const reportIssue = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{
    taskId: string;
    crewId: string;
    photos: IssuePhoto[];
    manualNote?: string;
  }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, crewId, photos, manualNote } = request.data;

    if (!photos || photos.length === 0) {
      throw new HttpsError('invalid-argument', 'At least one photo is required');
    }

    console.log(`[reportIssue] Analyzing ${photos.length} photos for task ${taskId}`);

    try {
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // 担当クルーのみ実行可能
      if (task.assignedCrewId !== crewId) {
        throw new HttpsError('permission-denied', 'Not assigned to this task');
      }

      // クルー情報を取得
      const crewDoc = await db.collection('users').doc(crewId).get();
      const crew = crewDoc.data();
      const crewName = crew?.profile?.displayName || '清掃員';

      // Vertex AIで分析
      const model = getVertexAI().getGenerativeModel({
        model: 'gemini-2.5-flash-lite',
      });

      const analysisResults = [];

      for (const photo of photos) {
        try {
          // 画像を取得
          const imgResponse = await fetch(photo.url);
          if (!imgResponse.ok) continue;

          const buffer = await imgResponse.arrayBuffer();
          const base64 = Buffer.from(buffer).toString('base64');
          const mimeType = imgResponse.headers.get('content-type') || 'image/jpeg';

          // AI分析
          const result = await model.generateContent({
            contents: [{
              role: 'user',
              parts: [
                { text: ISSUE_ANALYSIS_PROMPT },
                { inlineData: { mimeType, data: base64 } },
              ],
            }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 512,
            },
          });

          const responseText = result.response.candidates?.[0]?.content?.parts?.[0]?.text || '';

          // JSONを抽出
          let analysis;
          try {
            const jsonMatch = responseText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              analysis = JSON.parse(jsonMatch[0]);
            }
          } catch {
            analysis = {
              category: 'other',
              severity: 'medium',
              title: '問題箇所',
              description: '問題が検出されました。詳細は写真をご確認ください。',
              suggestedAction: 'オーナー様での確認をお願いします。',
              requiresImmediateAttention: false,
            };
          }

          analysisResults.push({
            photoUrl: photo.url,
            analysis,
          });
        } catch (e) {
          console.warn(`[reportIssue] Failed to analyze photo: ${photo.url}`, e);
        }
      }

      const now = Timestamp.now();

      // 問題レポートをFirestoreに保存
      const reportRef = db.collection('issueReports').doc();
      const report = {
        id: reportRef.id,
        taskId,
        propertyId: task.propertyId,
        hostId: task.hostId,
        crewId,
        crewName,
        photos: analysisResults.map((r) => ({
          url: r.photoUrl,
          ...r.analysis,
        })),
        manualNote: manualNote || '',
        hasCritical: analysisResults.some((r) => r.analysis?.severity === 'critical'),
        hasHigh: analysisResults.some((r) => r.analysis?.severity === 'high'),
        status: 'pending', // pending, acknowledged, resolved
        reportedAt: now,
        createdAt: now,
        updatedAt: now,
      };

      await reportRef.set(report);

      // タスクに問題レポートを紐付け
      await taskRef.update({
        issueReports: FieldValue.arrayUnion(reportRef.id),
        updatedAt: now,
      });

      // 物件情報を取得
      const propertyDoc = await db.collection('properties').doc(task.propertyId).get();
      const propertyName = propertyDoc.data()?.name || '物件';

      // 緊急度に応じた通知
      const isCritical = report.hasCritical;
      const isHigh = report.hasHigh;

      // 通知タイトルと本文を生成
      let notificationTitle = '📋 問題箇所の報告';
      let notificationBody = `${crewName}さんが${propertyName}で問題を発見しました`;

      if (isCritical) {
        notificationTitle = '🚨 緊急: 問題箇所の報告';
        notificationBody = `${propertyName}で緊急対応が必要な問題が見つかりました`;
      } else if (isHigh) {
        notificationTitle = '⚠️ 要確認: 問題箇所の報告';
        notificationBody = `${propertyName}で早急な対応が推奨される問題があります`;
      }

      // サマリーテキストを生成
      const issueCategories: Record<string, string> = {
        water_leak: '水漏れ',
        wall_damage: '壁の損傷',
        furniture_damage: '家具の破損',
        appliance_issue: '家電の不具合',
        floor_damage: '床の損傷',
        cleaning_required: '特別清掃必要',
        missing_item: '備品不足',
        safety_hazard: '安全上の問題',
        pest: '害虫',
        other: 'その他',
      };

      const issueSummary = analysisResults
        .map((r) => issueCategories[r.analysis?.category] || 'その他')
        .filter((v, i, a) => a.indexOf(v) === i) // unique
        .join('、');

      // DB通知
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'issue_reported',
        title: notificationTitle,
        body: `${notificationBody}\n問題: ${issueSummary}`,
        data: {
          taskId,
          reportId: reportRef.id,
          severity: isCritical ? 'critical' : isHigh ? 'high' : 'medium',
        },
        read: false,
        createdAt: now,
      });

      // プッシュ通知
      await sendPushNotification(task.hostId, {
        title: notificationTitle,
        body: `${issueSummary}が報告されました`,
        data: {
          taskId,
          reportId: reportRef.id,
          type: 'issue_reported',
        },
      });

      console.log(`[reportIssue] Report ${reportRef.id} created with ${analysisResults.length} issues`);

      return {
        success: true,
        reportId: reportRef.id,
        issues: analysisResults.map((r) => r.analysis),
      };
    } catch (error) {
      console.error('[reportIssue] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to report issue');
    }
  }
);

/**
 * 問題レポートの確認（オーナー用）
 */
export const acknowledgeIssueReport = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ reportId: string; comment?: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { reportId, comment } = request.data;

    try {
      const reportRef = db.collection('issueReports').doc(reportId);
      const reportDoc = await reportRef.get();

      if (!reportDoc.exists) {
        throw new HttpsError('not-found', 'Report not found');
      }

      const report = reportDoc.data()!;

      // オーナーのみ実行可能
      if (report.hostId !== request.auth.uid) {
        throw new HttpsError('permission-denied', 'Not authorized');
      }

      await reportRef.update({
        status: 'acknowledged',
        hostComment: comment || '',
        acknowledgedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      // クルーに通知
      await db.collection('notifications').add({
        userId: report.crewId,
        type: 'issue_acknowledged',
        title: '✅ レポート確認済み',
        body: 'オーナーが問題レポートを確認しました',
        data: { reportId },
        read: false,
        createdAt: Timestamp.now(),
      });

      return { success: true };
    } catch (error) {
      console.error('[acknowledgeIssueReport] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to acknowledge report');
    }
  }
);

// ============================================
// 物件の時刻変更を既存タスクに反映
// ============================================

/**
 * 物件のチェックアウト時刻・清掃開始時刻が変更されたら、
 * その物件の未来のタスク（open または matched）を自動更新
 */
export const syncPropertyTimesToTasks = onDocumentUpdated(
  {
    document: 'registeredProperties/{propertyId}',
    region: 'asia-northeast1',
  },
  async (event) => {
    const beforeData = event.data?.before.data();
    const afterData = event.data?.after.data();
    const propertyId = event.params.propertyId;

    if (!beforeData || !afterData) {
      console.log('[syncPropertyTimesToTasks] No data available');
      return;
    }

    // checkoutTime または cleaningStartTime が変更されたかチェック
    const checkoutTimeChanged = beforeData.checkoutTime !== afterData.checkoutTime;
    const cleaningStartTimeChanged = beforeData.cleaningStartTime !== afterData.cleaningStartTime;

    if (!checkoutTimeChanged && !cleaningStartTimeChanged) {
      console.log('[syncPropertyTimesToTasks] No time changes detected');
      return;
    }

    console.log(`[syncPropertyTimesToTasks] Property ${propertyId} times changed:`, {
      checkoutTime: { before: beforeData.checkoutTime, after: afterData.checkoutTime },
      cleaningStartTime: { before: beforeData.cleaningStartTime, after: afterData.cleaningStartTime },
    });

    try {
      // この物件の未来のタスク（open または matched）を取得
      const tasksSnapshot = await db
        .collection('tasks')
        .where('propertyId', '==', propertyId)
        .where('status', 'in', ['open', 'matched'])
        .get();

      if (tasksSnapshot.empty) {
        console.log('[syncPropertyTimesToTasks] No open/matched tasks found for this property');
        return;
      }

      const now = Timestamp.now();
      const updates: Record<string, unknown> = {
        updatedAt: now,
      };

      if (checkoutTimeChanged && afterData.checkoutTime) {
        updates.checkoutTime = afterData.checkoutTime;
      }

      if (cleaningStartTimeChanged && afterData.cleaningStartTime) {
        updates.cleaningStartTime = afterData.cleaningStartTime;
      }

      // 各タスクを更新
      const batch = db.batch();
      let updatedCount = 0;

      for (const taskDoc of tasksSnapshot.docs) {
        batch.update(taskDoc.ref, updates);
        updatedCount++;
      }

      await batch.commit();

      console.log(`[syncPropertyTimesToTasks] Updated ${updatedCount} tasks for property ${propertyId}`);
    } catch (error) {
      console.error('[syncPropertyTimesToTasks] Error:', error);
    }
  }
);

// ============================================
// iCal Integration
// ============================================

/**
 * iCalフィードから予約を同期（6時間ごと自動実行）
 */
// iCalソースからプラットフォームを判定
function detectIcalSource(url: string): 'airbnb' | 'booking' | 'vrbo' | 'other' {
  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes('airbnb')) return 'airbnb';
  if (lowerUrl.includes('booking.com')) return 'booking';
  if (lowerUrl.includes('vrbo') || lowerUrl.includes('homeaway')) return 'vrbo';
  return 'other';
}

// 単一のiCalソースを同期するヘルパー関数
async function syncSingleIcalSource(
  propertyDoc: FirebaseFirestore.DocumentSnapshot,
  icalUrl: string,
  source: 'airbnb' | 'booking' | 'vrbo' | 'other',
  property: any
): Promise<{ success: boolean; syncedCount: number; error?: string }> {
  try {
    console.log(`[syncIcal] Syncing ${source} for property ${propertyDoc.id}`);

    // iCalフィードを取得
    const response = await fetch(icalUrl);
    if (!response.ok) {
      const errorMsg = `Failed to fetch iCal: ${response.status}`;
      console.error(`[syncIcal] ${errorMsg}`);
      return { success: false, syncedCount: 0, error: errorMsg };
    }

    const icalData = await response.text();

    // iCalデータをパース
    const ICAL = (await import('ical.js')).default;
    const jcalData = ICAL.parse(icalData);
    const comp = new ICAL.Component(jcalData);
    const vevents = comp.getAllSubcomponents('vevent');

    console.log(`[syncIcal] Found ${vevents.length} events from ${source}`);

    let syncedCount = 0;

    // 各イベントを処理
    for (const vevent of vevents) {
      const event = new ICAL.Event(vevent);

      // イベントの詳細を取得
      const summary = event.summary || 'Reserved';
      const uid = event.uid;
      const startDate = event.startDate.toJSDate();
      const endDate = event.endDate.toJSDate();

      // 予約をFirestoreに保存（ソース別にユニークIDを生成）
      const reservationRef = db.collection('reservations').doc(`${propertyDoc.id}_${source}_${uid}`);
      await reservationRef.set({
        propertyId: propertyDoc.id,
        guestName: summary !== 'Reserved' && summary !== 'Blocked' ? summary : undefined,
        checkIn: Timestamp.fromDate(startDate),
        checkOut: Timestamp.fromDate(endDate),
        source: source,
        icalEventId: uid,
        updatedAt: Timestamp.now(),
      }, { merge: true });

      syncedCount++;

      // チェックアウト日に清掃タスクを自動提案（設定がONの場合）
      if (property.settings?.autoCreateTasks) {
        await createDraftCleaningTask(propertyDoc.id, property, endDate);
      }
    }

    return { success: true, syncedCount };
  } catch (error: any) {
    console.error(`[syncIcal] Error syncing ${source}:`, error);
    return { success: false, syncedCount: 0, error: error.message };
  }
}

export const syncAirbnbCalendar = onSchedule(
  { schedule: 'every 6 hours', region: 'asia-northeast1' },
  async () => {
    console.log('[syncAirbnbCalendar] Starting sync...');

    try {
      // 全物件を取得（iCalURLまたはiCalSourcesがある物件）
      const propertiesSnapshot = await db
        .collection('registeredProperties')
        .get();

      // iCalが設定されている物件のみフィルタ
      const propertiesWithIcal = propertiesSnapshot.docs.filter(doc => {
        const data = doc.data();
        return data.icalUrl || (data.icalSources && data.icalSources.length > 0);
      });

      console.log(`[syncAirbnbCalendar] Found ${propertiesWithIcal.length} properties with iCal URLs`);

      for (const propertyDoc of propertiesWithIcal) {
        const property = propertyDoc.data();
        const icalSources: Array<{ url: string; source: string }> = [];

        // 複数ソース対応: icalSourcesがあれば使用、なければicalUrlを使用
        if (property.icalSources && property.icalSources.length > 0) {
          for (const src of property.icalSources) {
            if (src.url) {
              icalSources.push({ url: src.url, source: src.source || detectIcalSource(src.url) });
            }
          }
        } else if (property.icalUrl) {
          // 後方互換性: 単一URLの場合
          icalSources.push({ url: property.icalUrl, source: detectIcalSource(property.icalUrl) });
        }

        if (icalSources.length === 0) continue;

        console.log(`[syncAirbnbCalendar] Syncing property ${propertyDoc.id}: ${property.name} (${icalSources.length} sources)`);

        let totalSynced = 0;
        const sourceResults: Array<{ source: string; synced: number; error?: string }> = [];

        // 各iCalソースを同期
        for (const icalSource of icalSources) {
          const result = await syncSingleIcalSource(
            propertyDoc,
            icalSource.url,
            icalSource.source as 'airbnb' | 'booking' | 'vrbo' | 'other',
            property
          );
          totalSynced += result.syncedCount;
          sourceResults.push({
            source: icalSource.source,
            synced: result.syncedCount,
            error: result.error,
          });
        }

        // 最終同期日時と結果を更新
        await propertyDoc.ref.update({
          icalLastSynced: Timestamp.now(),
          icalSyncResults: sourceResults,
        });

        console.log(`[syncAirbnbCalendar] Successfully synced ${propertyDoc.id}: ${totalSynced} total reservations`);
      }

      console.log('[syncAirbnbCalendar] Sync completed');
    } catch (error) {
      console.error('[syncAirbnbCalendar] Error:', error);
    }
  }
);

/**
 * 手動でiCalを同期（複数ソース対応）
 */
export const manualSyncIcal = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ propertyId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { propertyId } = request.data;

    try {
      const propertyDoc = await db.collection('registeredProperties').doc(propertyId).get();

      if (!propertyDoc.exists) {
        throw new HttpsError('not-found', 'Property not found');
      }

      const property = propertyDoc.data()!;

      // iCalソースを収集
      const icalSources: Array<{ url: string; source: 'airbnb' | 'booking' | 'vrbo' | 'other' }> = [];

      if (property.icalSources && property.icalSources.length > 0) {
        for (const src of property.icalSources) {
          if (src.url) {
            icalSources.push({
              url: src.url,
              source: src.source || detectIcalSource(src.url),
            });
          }
        }
      } else if (property.icalUrl) {
        // 後方互換性: 単一URLの場合
        icalSources.push({
          url: property.icalUrl,
          source: detectIcalSource(property.icalUrl),
        });
      }

      if (icalSources.length === 0) {
        throw new HttpsError('failed-precondition', 'Property does not have any iCal URLs');
      }

      console.log(`[manualSyncIcal] Syncing property ${propertyId} (${icalSources.length} sources)`);

      let totalSynced = 0;
      const results: Array<{ source: string; synced: number; success: boolean; error?: string }> = [];

      // 各ソースを同期
      for (const icalSource of icalSources) {
        const result = await syncSingleIcalSource(
          propertyDoc,
          icalSource.url,
          icalSource.source,
          property
        );

        totalSynced += result.syncedCount;
        results.push({
          source: icalSource.source,
          synced: result.syncedCount,
          success: result.success,
          error: result.error,
        });
      }

      // 最終同期日時と結果を更新
      await propertyDoc.ref.update({
        icalLastSynced: Timestamp.now(),
        icalSyncResults: results,
      });

      console.log(`[manualSyncIcal] Synced ${totalSynced} reservations for ${propertyId}`);

      return {
        success: true,
        syncedCount: totalSynced,
        lastSynced: Timestamp.now().toDate().toISOString(),
        results: results,
      };
    } catch (error: any) {
      console.error('[manualSyncIcal] Error:', error);
      throw new HttpsError('internal', error.message || 'Failed to sync iCal');
    }
  }
);

/**
 * チェックアウト日に下書き清掃タスクを作成
 */
async function createDraftCleaningTask(
  propertyId: string,
  property: any,
  checkoutDate: Date
): Promise<void> {
  // チェックアウト日に既にタスクがあるかチェック
  const checkoutTimestamp = Timestamp.fromDate(checkoutDate);
  const startOfDay = new Date(checkoutDate);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(checkoutDate);
  endOfDay.setHours(23, 59, 59, 999);

  const existingTasks = await db
    .collection('tasks')
    .where('propertyId', '==', propertyId)
    .where('scheduledDate', '>=', Timestamp.fromDate(startOfDay))
    .where('scheduledDate', '<=', Timestamp.fromDate(endOfDay))
    .get();

  if (!existingTasks.empty) {
    console.log(`[createDraftCleaningTask] Task already exists for ${propertyId} on ${checkoutDate.toISOString()}`);
    return;
  }

  // 下書きタスクを作成
  const settings = property.settings || {};
  const now = Timestamp.now();
  const defaultFee = settings.defaultCleaningFee || property.cleaningFee || 5000;

  // 清掃開始時間を計算
  let cleaningStartTime: string;
  const checkoutTime = settings.defaultCheckoutTime || '10:00';

  if (settings.useOffsetForCleaningStart && settings.cleaningStartOffset) {
    // オフセット方式: チェックアウトからX時間Y分後
    const [checkoutH, checkoutM] = checkoutTime.split(':').map(Number);
    const offsetHours = settings.cleaningStartOffset.hours || 0;
    const offsetMinutes = settings.cleaningStartOffset.minutes || 0;
    const totalMinutes = checkoutH * 60 + checkoutM + offsetHours * 60 + offsetMinutes;
    const newH = Math.floor(totalMinutes / 60);
    const newM = totalMinutes % 60;
    cleaningStartTime = `${newH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')}`;
  } else if (settings.cleaningStartTime) {
    // 固定時刻方式
    cleaningStartTime = settings.cleaningStartTime;
  } else {
    // デフォルト: チェックアウトの1時間後
    const checkoutHour = parseInt(checkoutTime.split(':')[0], 10);
    cleaningStartTime = `${Math.min(checkoutHour + 1, 18).toString().padStart(2, '0')}:00`;
  }

  // 完全自動化モードかどうか
  const isAutoPublish = settings.autoPublishTasks === true;
  const taskStatus = isAutoPublish ? 'open' : 'draft';

  // 市場価格を計算（位置情報、部屋数、季節を考慮）
  let marketAverage = defaultFee;
  let aiSuggestedPrice = defaultFee;
  let priceRating = 3;
  const bedrooms = property.bedrooms || 2;

  const lat = property.location?._latitude || property.location?.latitude;
  const lng = property.location?._longitude || property.location?.longitude;

  if (lat && lng) {
    try {
      const marketPrice = await calculateMarketPrice(lat, lng, bedrooms, checkoutDate);
      marketAverage = marketPrice.adjustedPrice;
      aiSuggestedPrice = marketPrice.basePrice;

      // 価格評価を計算（設定価格 vs 市場価格）
      const ratio = defaultFee / marketAverage;
      if (ratio >= 1.3) priceRating = 5;      // 30%以上高い = クルーにとって魅力的
      else if (ratio >= 1.1) priceRating = 4; // 10-30%高い
      else if (ratio >= 0.9) priceRating = 3; // ±10%（相場通り）
      else if (ratio >= 0.7) priceRating = 2; // 10-30%低い
      else priceRating = 1;                    // 30%以上低い

      console.log(`[createDraftCleaningTask] Market price calculated: AI=${aiSuggestedPrice}, Market=${marketAverage}, Default=${defaultFee}, Rating=${priceRating}`);
    } catch (err) {
      console.error('[createDraftCleaningTask] Failed to calculate market price:', err);
      // フォールバック: 従来のロジック
      marketAverage = Math.round(defaultFee * 0.9);
    }
  }

  const taskRef = await db.collection('tasks').add({
    propertyId,
    hostId: property.hostId,
    propertyName: property.name,
    address: property.address || '',
    geo: property.location || { latitude: 0, longitude: 0 },
    bedrooms,  // 部屋数を保存（市場価格計算用）
    scheduledDate: checkoutTimestamp,
    checkoutTime: checkoutTime,
    cleaningStartTime: cleaningStartTime,
    pricing: {
      model: 'fixed',
      amount: defaultFee,
      currency: 'jpy',
      estimated_hours: 2,
    },
    marketAverage,
    aiSuggestedPrice,  // AI基準価格も保存（分析用）
    priceRating,
    is_emergency: false,
    requires_photo_report: settings.requires_photo_report || false,
    notes: isAutoPublish ? '予約連動で自動作成・自動公開' : '予約連動で自動作成',
    status: taskStatus,
    autoGenerated: true,
    autoPublished: isAutoPublish,
    assignedCrewId: null,
    matchedAt: null,
    cleaningChecklist: settings.cleaningChecklist || null,  // 物件のチェックリストを継承
    completedChecklistItems: [],  // 空の完了リストで初期化
    createdAt: now,
    updatedAt: now,
  });

  // 価格データポイントを記録（市場価格の自動調整用）
  if (lat && lng && isAutoPublish) {
    const seasonType = getSeasonType(checkoutDate);
    await recordPriceDataPoint(
      taskRef.id,
      lat,
      lng,
      bedrooms,
      aiSuggestedPrice,
      defaultFee,
      seasonType
    );
  }

  console.log(`[createDraftCleaningTask] Created ${taskStatus} task for ${propertyId} on ${checkoutDate.toISOString()} (cleaningStart: ${cleaningStartTime})`);

  // 完全自動化の場合、ホストに通知
  if (isAutoPublish) {
    await db.collection('notifications').add({
      userId: property.hostId,
      type: 'task_auto_published',
      title: '🤖 清掃タスクが自動公開されました',
      body: `${property.name}の清掃タスク（${checkoutDate.toLocaleDateString('ja-JP')}）を自動で募集開始しました。`,
      data: { propertyId },
      read: false,
      createdAt: Timestamp.now(),
    });

    await sendPushNotification(property.hostId, {
      title: '🤖 自動公開完了',
      body: `${property.name}のクルー募集を開始しました`,
      data: { propertyId, type: 'task_auto_published' },
    });
  }
}

// ============================================
// Stripe Webhook Handler (送金通知用)
// ============================================

/**
 * Stripe Webhookエンドポイント
 *
 * Payment系:
 * - checkout.session.completed: オーナーの仮払い完了
 * - payment_intent.succeeded: エスクロー決済の最終確定
 *
 * Transfer/Payout系:
 * - transfer.created: Connectアカウントへの送金開始
 * - payout.paid: クルーへの銀行口座送金完了
 *
 * Connect Account系:
 * - account.updated: クルーの本人確認完了
 * - capability.updated: 支払い能力の有効化
 */
export const stripeWebhook = onRequest(
  {
    region: 'asia-northeast1',
    secrets: [stripeSecretKey, stripeWebhookSecret],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    const sig = req.headers['stripe-signature'];
    if (!sig) {
      res.status(400).send('Missing stripe-signature header');
      return;
    }

    let event: Stripe.Event;

    try {
      event = getStripe().webhooks.constructEvent(
        req.rawBody,
        sig,
        stripeWebhookSecret.value().trim()
      );
    } catch (err: any) {
      console.error('[stripeWebhook] Signature verification failed:', err.message);
      res.status(400).send(`Webhook Error: ${err.message}`);
      return;
    }

    console.log(`[stripeWebhook] Received event: ${event.type}`);

    try {
      switch (event.type) {
        case 'transfer.created': {
          // Connectアカウントへの送金開始
          const transfer = event.data.object as Stripe.Transfer;
          const taskId = transfer.metadata?.taskId;
          const crewId = transfer.metadata?.crewId;

          if (crewId && taskId) {
            await db.collection('notifications').add({
              userId: crewId,
              type: 'payout_initiated',
              title: '🏦 送金処理を開始しました',
              body: `¥${(transfer.amount).toLocaleString()}の送金処理を開始しました。`,
              data: { taskId, amount: String(transfer.amount) },
              read: false,
              createdAt: Timestamp.now(),
            });

            await sendPushNotification(crewId, {
              title: '🏦 送金開始',
              body: `¥${(transfer.amount).toLocaleString()}の送金処理を開始しました`,
              data: { taskId, type: 'payout_initiated' },
            });

            console.log(`[stripeWebhook] Notified crew ${crewId} of transfer initiation`);
          }
          break;
        }

        case 'payout.paid': {
          // 銀行口座への着金完了
          const payout = event.data.object as Stripe.Payout;
          const connectedAccountId = (event.account as string) || '';

          if (connectedAccountId) {
            // Connectアカウントからユーザーを特定
            const usersSnapshot = await db
              .collection('users')
              .where('stripeAccountId', '==', connectedAccountId)
              .limit(1)
              .get();

            if (!usersSnapshot.empty) {
              const userId = usersSnapshot.docs[0].id;

              await db.collection('notifications').add({
                userId: userId,
                type: 'payout_completed',
                title: '💵 入金が完了しました',
                body: `¥${(payout.amount).toLocaleString()}が銀行口座に入金されました。`,
                data: { amount: String(payout.amount) },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(userId, {
                title: '💵 入金完了！',
                body: `¥${(payout.amount).toLocaleString()}が口座に入金されました`,
                data: { type: 'payout_completed', amount: String(payout.amount) },
              });

              console.log(`[stripeWebhook] Notified user ${userId} of payout completion`);
            }
          }
          break;
        }

        case 'checkout.session.completed': {
          // オーナーの仮払い完了
          const session = event.data.object as Stripe.Checkout.Session;
          const taskId = session.metadata?.taskId;
          const hostId = session.metadata?.hostId;

          if (hostId && taskId) {
            // タスク情報を取得
            const taskDoc = await db.collection('tasks').doc(taskId).get();
            const taskData = taskDoc.data();
            const propertyName = taskData?.propertyName || '物件';

            await db.collection('notifications').add({
              userId: hostId,
              type: 'payment_authorized',
              title: '✅ 仮払いが完了しました',
              body: `${propertyName}の清掃代金の仮払いが完了しました。クルーのマッチングを開始します。`,
              data: { taskId },
              read: false,
              createdAt: Timestamp.now(),
            });

            await sendPushNotification(hostId, {
              title: '✅ 仮払い完了',
              body: `${propertyName}の清掃代金の仮払いが完了しました`,
              data: { taskId, type: 'payment_authorized' },
            });

            console.log(`[stripeWebhook] Notified host ${hostId} of checkout completion`);
          }
          break;
        }

        case 'payment_intent.succeeded': {
          // エスクロー決済の最終確定（キャプチャ完了）
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          const taskId = paymentIntent.metadata?.taskId;
          const hostId = paymentIntent.metadata?.hostId;
          const crewId = paymentIntent.metadata?.crewId;

          if (taskId) {
            // タスク情報を取得
            const taskDoc = await db.collection('tasks').doc(taskId).get();
            const taskData = taskDoc.data();
            const propertyName = taskData?.propertyName || '物件';
            const amount = paymentIntent.amount;

            // オーナーに決済確定通知
            if (hostId) {
              await db.collection('notifications').add({
                userId: hostId,
                type: 'payment_captured',
                title: '💳 決済が確定しました',
                body: `${propertyName}の清掃代金¥${amount.toLocaleString()}の決済が確定しました。`,
                data: { taskId, amount: String(amount) },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(hostId, {
                title: '💳 決済確定',
                body: `${propertyName}の決済が確定しました`,
                data: { taskId, type: 'payment_captured' },
              });

              console.log(`[stripeWebhook] Notified host ${hostId} of payment capture`);
            }

            // クルーにも決済確定を通知（報酬確定の意味で）
            if (crewId) {
              await db.collection('notifications').add({
                userId: crewId,
                type: 'earnings_confirmed',
                title: '🎉 報酬が確定しました',
                body: `${propertyName}の清掃報酬が確定しました。まもなく送金されます。`,
                data: { taskId },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(crewId, {
                title: '🎉 報酬確定！',
                body: `${propertyName}の報酬が確定しました`,
                data: { taskId, type: 'earnings_confirmed' },
              });

              console.log(`[stripeWebhook] Notified crew ${crewId} of earnings confirmation`);
            }
          }
          break;
        }

        case 'payment_intent.amount_capturable_updated': {
          // 仮押さえ（オーソリ）が完了してキャプチャ可能になった
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          const taskId = paymentIntent.metadata?.taskId;
          const hostId = paymentIntent.metadata?.hostId;
          const crewId = paymentIntent.metadata?.crewId;

          if (taskId && paymentIntent.amount_capturable > 0) {
            // タスク情報を取得
            const taskDoc = await db.collection('tasks').doc(taskId).get();
            const taskData = taskDoc.data();
            const propertyName = taskData?.propertyName || '物件';
            const amount = paymentIntent.amount_capturable;

            // オーナーに通知
            if (hostId) {
              await db.collection('notifications').add({
                userId: hostId,
                type: 'payment_hold_confirmed',
                title: '💳 支払いの仮押さえが完了しました',
                body: `${propertyName}の清掃代金¥${amount.toLocaleString()}が仮押さえされました。清掃完了後に確定されます。`,
                data: { taskId, amount: String(amount) },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(hostId, {
                title: '💳 仮押さえ完了',
                body: `${propertyName}の代金が仮押さえされました`,
                data: { taskId, type: 'payment_hold_confirmed' },
              });

              console.log(`[stripeWebhook] Notified host ${hostId} of payment hold`);
            }

            // クルーにも通知（報酬が確保されたことを知らせる）
            if (crewId) {
              await db.collection('notifications').add({
                userId: crewId,
                type: 'payment_secured',
                title: '🔒 報酬が確保されました',
                body: `${propertyName}の報酬¥${amount.toLocaleString()}がエスクローで確保されました。清掃完了後に支払われます。`,
                data: { taskId, amount: String(amount) },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(crewId, {
                title: '🔒 報酬確保',
                body: `${propertyName}の報酬がエスクローで確保されました`,
                data: { taskId, type: 'payment_secured' },
              });

              console.log(`[stripeWebhook] Notified crew ${crewId} of payment secured`);
            }
          }
          break;
        }

        case 'account.updated': {
          // クルーの本人確認完了
          const account = event.data.object as Stripe.Account;
          const connectedAccountId = account.id;

          // Connectアカウントからユーザーを特定
          const usersSnapshot = await db
            .collection('users')
            .where('stripeAccountId', '==', connectedAccountId)
            .limit(1)
            .get();

          if (!usersSnapshot.empty) {
            const userDoc = usersSnapshot.docs[0];
            const userId = userDoc.id;
            const userData = userDoc.data();
            const previousStatus = userData.stripeVerificationStatus;

            // 本人確認が完了して、報酬を受け取れる状態になったかチェック
            const isVerified = account.details_submitted && account.payouts_enabled;
            const wasNotVerified = previousStatus !== 'verified';

            if (isVerified && wasNotVerified) {
              // ステータスを更新
              await db.collection('users').doc(userId).update({
                stripeVerificationStatus: 'verified',
                stripeVerifiedAt: Timestamp.now(),
              });

              await db.collection('notifications').add({
                userId: userId,
                type: 'account_verified',
                title: '🎊 本人確認が完了しました！',
                body: 'おめでとうございます！これで清掃の報酬を受け取れるようになりました。さっそく仕事を探しましょう！',
                data: {},
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(userId, {
                title: '🎊 本人確認完了！',
                body: '報酬を受け取れるようになりました。仕事を探しましょう！',
                data: { type: 'account_verified' },
              });

              console.log(`[stripeWebhook] Notified user ${userId} of account verification`);
            } else if (!isVerified && account.requirements?.currently_due?.length) {
              // 追加情報が必要な場合
              const pendingItems = account.requirements.currently_due.length;

              await db.collection('users').doc(userId).update({
                stripeVerificationStatus: 'pending',
                stripeVerificationPendingItems: account.requirements.currently_due,
              });

              await db.collection('notifications').add({
                userId: userId,
                type: 'account_action_required',
                title: '⚠️ 追加情報が必要です',
                body: `本人確認を完了するには、あと${pendingItems}項目の情報が必要です。`,
                data: { pendingItems: String(pendingItems) },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(userId, {
                title: '⚠️ 追加情報が必要',
                body: '本人確認を完了するための情報が必要です',
                data: { type: 'account_action_required' },
              });

              console.log(`[stripeWebhook] Notified user ${userId} of pending verification`);
            }
          }
          break;
        }

        case 'capability.updated': {
          // 支払い能力が有効になった時
          const capability = event.data.object as Stripe.Capability;
          const connectedAccountId = capability.account as string;

          // transfers能力が有効になった場合のみ通知
          if (capability.id === 'transfers' && capability.status === 'active') {
            const usersSnapshot = await db
              .collection('users')
              .where('stripeAccountId', '==', connectedAccountId)
              .limit(1)
              .get();

            if (!usersSnapshot.empty) {
              const userId = usersSnapshot.docs[0].id;

              await db.collection('notifications').add({
                userId: userId,
                type: 'transfers_enabled',
                title: '💰 報酬受取が有効になりました',
                body: '銀行口座への送金が可能になりました。清掃完了後、自動的に報酬が振り込まれます。',
                data: {},
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(userId, {
                title: '💰 報酬受取有効',
                body: '清掃完了後、報酬が自動的に振り込まれます',
                data: { type: 'transfers_enabled' },
              });

              console.log(`[stripeWebhook] Notified user ${userId} of transfers capability enabled`);
            }
          }
          break;
        }

        default:
          console.log(`[stripeWebhook] Unhandled event type: ${event.type}`);
      }

      res.status(200).json({ received: true });
    } catch (error) {
      console.error('[stripeWebhook] Error processing event:', error);
      res.status(500).send('Internal Server Error');
    }
  }
);
