/**
 * Mapika Cloud Functions
 *
 * Stripe Connect, キャンセル/再募集, Vertex AI品質判定, FCM通知
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onCall, onRequest, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentUpdated, onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getAuth } from 'firebase-admin/auth';
import Stripe from 'stripe';
import { VertexAI } from '@google-cloud/vertexai';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ICAL = require('ical.js');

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

// Lazy Vertex AI initialization (us-central1 for gemini-2.5-flash-lite availability)
let vertexAIInstance: VertexAI | null = null;
function getVertexAI(): VertexAI {
  if (!vertexAIInstance) {
    vertexAIInstance = new VertexAI({
      project: process.env.GCLOUD_PROJECT || 'mapika-487214',
      location: 'us-central1', // flash-lite is not available in asia-northeast1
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

// Regional base prices (AI baseline before market adjustment) - 50円単位
const REGIONAL_BASE_PRICES: Record<string, Record<BedroomCluster, { normal: number; peak: number }>> = {
  // Okinawa (xn prefix geohashes)
  'xn': {
    '1': { normal: 4450, peak: 5450 },
    '2': { normal: 5950, peak: 7450 },
    '3': { normal: 7950, peak: 9950 },
    '4plus': { normal: 10950, peak: 13950 },
  },
  // Tokyo (xn2 prefix)
  'xn2': {
    '1': { normal: 4950, peak: 5950 },
    '2': { normal: 6950, peak: 8450 },
    '3': { normal: 8950, peak: 10950 },
    '4plus': { normal: 11950, peak: 14950 },
  },
  // Osaka (xn0 prefix)
  'xn0': {
    '1': { normal: 4450, peak: 5450 },
    '2': { normal: 6450, peak: 7950 },
    '3': { normal: 8450, peak: 10450 },
    '4plus': { normal: 10950, peak: 13950 },
  },
  // Default (fallback)
  'default': {
    '1': { normal: 4450, peak: 5450 },
    '2': { normal: 5950, peak: 7450 },
    '3': { normal: 7950, peak: 9950 },
    '4plus': { normal: 9950, peak: 12950 },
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

// 物件詳細情報（価格計算用）
interface PropertyDetails {
  bathrooms?: number;
  maxGuests?: number;
  propertyType?: string;  // 'villa' | 'house' | 'apartment' | 'studio' など
  hasPool?: boolean;
  hasHotTub?: boolean;
}

/**
 * Calculate market-adjusted price for a property
 * Uses DEX-like auto-adjustment based on actual market behavior
 * Enhanced with property details for more accurate pricing
 */
async function calculateMarketPrice(
  lat: number,
  lng: number,
  bedrooms: number,
  targetDate?: Date,
  propertyDetails?: PropertyDetails
): Promise<MarketPriceResult> {
  const geohash = encodeGeohash(lat, lng, 4);
  const bedroomCluster = getBedroomCluster(bedrooms);
  const seasonType = getSeasonType(targetDate);
  const regionId = getMarketRegionId(geohash, bedroomCluster, seasonType);

  // Get AI baseline price
  let basePrice = getRegionalBasePrice(geohash, bedroomCluster, seasonType);

  // ========== 物件詳細による価格調整 ==========
  let detailAdjustment = 1.0;
  const adjustmentReasons: string[] = [];

  if (propertyDetails) {
    // 1. バスルーム数による調整（2つ目以降、1つにつき+3%）
    const bathrooms = propertyDetails.bathrooms || 1;
    if (bathrooms > 1) {
      const bathroomBonus = (bathrooms - 1) * 0.03;
      detailAdjustment += bathroomBonus;
      adjustmentReasons.push(`バスルーム${bathrooms}室(+${Math.round(bathroomBonus * 100)}%)`);
    }

    // 2. 最大ゲスト数による調整（5人目以降、1人につき+1.5%）
    const maxGuests = propertyDetails.maxGuests || 4;
    if (maxGuests > 4) {
      const guestBonus = (maxGuests - 4) * 0.015;
      detailAdjustment += guestBonus;
      adjustmentReasons.push(`大人数対応${maxGuests}名(+${Math.round(guestBonus * 100)}%)`);
    }

    // 3. 物件タイプによる調整
    const propertyType = (propertyDetails.propertyType || '').toLowerCase();
    if (propertyType.includes('villa') || propertyType.includes('ヴィラ')) {
      detailAdjustment += 0.12;
      adjustmentReasons.push('ヴィラ(+12%)');
    } else if (propertyType.includes('house') || propertyType.includes('一軒家') || propertyType.includes('戸建')) {
      detailAdjustment += 0.08;
      adjustmentReasons.push('一軒家(+8%)');
    } else if (propertyType.includes('studio') || propertyType.includes('ワンルーム')) {
      detailAdjustment -= 0.05;
      adjustmentReasons.push('ワンルーム(-5%)');
    }

    // 4. プール・ジャグジーによる調整
    if (propertyDetails.hasPool) {
      detailAdjustment += 0.15;
      adjustmentReasons.push('プール(+15%)');
    }
    if (propertyDetails.hasHotTub) {
      detailAdjustment += 0.08;
      adjustmentReasons.push('ジャグジー(+8%)');
    }
  }

  // 5. 曜日による調整（土日チェックアウトは+5%）
  if (targetDate) {
    const dayOfWeek = targetDate.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {  // 日曜 or 土曜
      detailAdjustment += 0.05;
      adjustmentReasons.push('週末(+5%)');
    }

    // 6. 特別期間（ゴールデンウィーク、お盆、年末年始）
    const month = targetDate.getMonth() + 1;
    const date = targetDate.getDate();
    const isGoldenWeek = month === 5 && date >= 1 && date <= 6;
    const isObon = month === 8 && date >= 10 && date <= 16;
    const isNewYear = (month === 12 && date >= 28) || (month === 1 && date <= 4);

    if (isGoldenWeek || isObon || isNewYear) {
      detailAdjustment += 0.10;
      const periodName = isGoldenWeek ? 'GW' : isObon ? 'お盆' : '年末年始';
      adjustmentReasons.push(`${periodName}(+10%)`);
    }
  }

  // 調整係数を適用（最大+50%、最小-20%に制限）
  detailAdjustment = Math.max(0.8, Math.min(1.5, detailAdjustment));
  basePrice = Math.round(basePrice * detailAdjustment);

  console.log(`[calculateMarketPrice] Detail adjustments: ${adjustmentReasons.join(', ') || 'none'} → factor=${detailAdjustment.toFixed(2)}`);
  // ========== 物件詳細調整ここまで ==========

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
    // No regional data - try to get nearby region data (with fallback if index not ready)
    try {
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
        const taskLat = data.geo?.lat || data.geo?._latitude || data.geo?.latitude;
        const taskLng = data.geo?.lng || data.geo?._longitude || data.geo?.longitude;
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
    } catch (queryError) {
      // Index might not be ready yet, use default values
      console.log('[calculateMarketPrice] Fallback to default price (index may be building):', queryError);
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

      // 位置情報を取得（複数形式に対応）
      let lat = task.geo?.lat || task.geo?._latitude || task.geo?.latitude;
      let lng = task.geo?.lng || task.geo?._longitude || task.geo?.longitude;

      // タスクに位置情報がない場合、物件から取得
      if (!lat || !lng || (lat === 0 && lng === 0)) {
        const propertyDoc = await db.collection('registeredProperties').doc(task.propertyId).get();
        if (propertyDoc.exists) {
          const property = propertyDoc.data()!;
          lat = property.geo?.lat || property.location?._latitude || property.location?.latitude || property.location?.lat;
          lng = property.geo?.lng || property.location?._longitude || property.location?.longitude || property.location?.lng;

          // タスクのgeoを更新
          if (lat && lng && !(lat === 0 && lng === 0)) {
            await taskRef.update({ geo: { lat, lng } });
            console.log(`[applyLatestPriceToTask] Updated task geo from property: ${lat}, ${lng}`);
          }
        }
      }

      if (!lat || !lng || (lat === 0 && lng === 0)) {
        throw new HttpsError('failed-precondition', 'Task has no valid location data');
      }

      // タスクの予定日を取得
      const scheduledDate = task.scheduledDate?.toDate() || new Date();
      const bedrooms = task.bedrooms || 2;

      // 最新の市場価格を計算
      const marketPrice = await calculateMarketPrice(lat, lng, bedrooms, scheduledDate);

      // 市場相場（これを基準に比較する）
      const marketAvg = marketPrice.adjustedPrice;

      // 現在の価格を維持（相場ボタンは相場を更新するが、価格は変更しない）
      // ユーザーが手動で価格を設定している場合はそれを尊重
      const currentPrice = task.pricing?.amount || marketAvg;

      // 価格評価を再計算（現在価格 vs 市場相場）
      let priceRating = 3;
      const ratio = currentPrice / marketAvg;
      if (ratio >= 1.3) priceRating = 5;      // 30%以上高い = お宝
      else if (ratio >= 1.1) priceRating = 4; // 10-30%高い = 好条件
      else if (ratio >= 0.9) priceRating = 3; // ±10% = 標準
      else if (ratio >= 0.7) priceRating = 2; // 10-30%低い = お手軽
      else priceRating = 1;                   // 30%以上低い

      console.log(`[applyLatestPriceToTask] Price: ¥${currentPrice}, Market: ¥${marketAvg}, Ratio: ${ratio.toFixed(2)}, Rating: ${priceRating}`);

      // タスクを更新（価格は変更せず、相場とpriceRatingのみ更新）
      await taskRef.update({
        marketAverage: marketAvg,
        aiSuggestedPrice: marketPrice.basePrice,
        priceRating,
        priceLastUpdatedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

      console.log(`[applyLatestPriceToTask] Task ${taskId} market updated: ¥${marketAvg}, priceRating: ${priceRating}`);

      return {
        success: true,
        taskId,
        previousPrice: currentPrice,
        newPrice: currentPrice, // 価格は変更しない
        marketAverage: marketAvg,
        priceRange: marketPrice.priceRange,
        seasonType: marketPrice.seasonType,
        confidence: marketPrice.confidence,
        priceRating,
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

      // 玄関写真をcleaningPhotosコレクションにも保存（到着確認用）
      if (entrancePhotoUrl) {
        await db.collection('cleaningPhotos').add({
          taskId: taskId,
          propertyId: task.propertyId,
          uploadedBy: crewId,
          url: entrancePhotoUrl,
          area: 'arrival', // 'entrance' ではなく 'arrival' に変更（内玄関と区別）
          type: 'arrival', // 到着確認写真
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

// キャンセル理由の型
type CancellationReason =
  | 'grace_period'
  | 'guest_present'
  | 'property_issue'
  | 'personal_emergency'
  | 'host_schedule_change'
  | 'other';

// 補償金額の計算
const MIN_COMPENSATION = 2000;
const COMPENSATION_RATE_PROPERTY_ISSUE = 0.20;
const COMPENSATION_RATE_HOST_EARLY = 0.20;
const COMPENSATION_RATE_HOST_LATE = 0.50;

function calculateCompensation(
  taskAmount: number,
  cancelledBy: 'crew' | 'host',
  reason: CancellationReason,
  hoursUntilStart?: number
): number {
  if (reason === 'grace_period') return 0;
  if (cancelledBy === 'crew' && reason === 'personal_emergency') return 0;

  if (cancelledBy === 'crew' && (reason === 'guest_present' || reason === 'property_issue')) {
    return Math.max(Math.round(taskAmount * COMPENSATION_RATE_PROPERTY_ISSUE), MIN_COMPENSATION);
  }

  if (cancelledBy === 'host') {
    if (hoursUntilStart !== undefined && hoursUntilStart >= 24) {
      return Math.max(Math.round(taskAmount * COMPENSATION_RATE_HOST_EARLY), MIN_COMPENSATION);
    }
    return Math.round(taskAmount * COMPENSATION_RATE_HOST_LATE);
  }

  return 0;
}

export const cancelTask = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{
    taskId: string;
    reason: CancellationReason;
    reasonText?: string;
    cancelledBy: 'crew' | 'host';
    evidencePhotos?: string[];
  }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, reason, reasonText, cancelledBy, evidencePhotos } = request.data;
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

      // 作業開始までの時間を計算（ホストキャンセル用）
      let hoursUntilStart: number | undefined;
      if (cancelledBy === 'host' && task.scheduledDate && task.cleaningStartTime) {
        const scheduledDate = task.scheduledDate.toDate();
        const [hours, minutes] = (task.cleaningStartTime as string).split(':').map(Number);
        scheduledDate.setHours(hours || 11, minutes || 0, 0, 0);
        hoursUntilStart = (scheduledDate.getTime() - now.toDate().getTime()) / (1000 * 60 * 60);
      }

      // 補償金額を計算
      const effectiveReason = isGracePeriod ? 'grace_period' : reason;
      const taskAmount = task.pricing?.amount || 0;
      const compensationAmount = calculateCompensation(taskAmount, cancelledBy, effectiveReason, hoursUntilStart);
      const compensationPaidTo = cancelledBy === 'host' ? 'crew' : (compensationAmount > 0 ? 'crew' : undefined);

      console.log(`[cancelTask] Compensation calculation: amount=${taskAmount}, cancelledBy=${cancelledBy}, reason=${effectiveReason}, hours=${hoursUntilStart}, compensation=${compensationAmount}`);

      // Payment Intent キャンセル
      let paymentIntentCancelled = false;
      if (task.payment?.stripePaymentIntentId) {
        try {
          await getStripe().paymentIntents.cancel(task.payment.stripePaymentIntentId);
          paymentIntentCancelled = true;
          console.log(`[cancelTask] Payment intent cancelled: ${task.payment.stripePaymentIntentId}`);
        } catch (e) {
          console.warn('[cancelTask] Failed to cancel payment intent:', e);
        }
      }

      // 補償金の支払い処理（クルーへの支払い）
      if (compensationAmount > 0 && compensationPaidTo === 'crew' && task.assignedCrewId) {
        try {
          // クルーのStripeアカウントを取得
          const crewDoc = await db.collection('users').doc(task.assignedCrewId).get();
          const crewStripeAccountId = crewDoc.data()?.stripeAccountId;

          if (crewStripeAccountId) {
            // Stripeで直接送金（Connect Transfer）
            const transfer = await getStripe().transfers.create({
              amount: compensationAmount,
              currency: 'jpy',
              destination: crewStripeAccountId,
              metadata: {
                taskId: taskId,
                type: 'cancellation_compensation',
                cancelledBy: cancelledBy,
                reason: effectiveReason,
              },
            });
            console.log(`[cancelTask] Compensation transfer created: ${transfer.id}, amount: ¥${compensationAmount}`);
          } else {
            // Stripeアカウントがない場合はクレジットとして付与
            const crewRef = db.collection('users').doc(task.assignedCrewId);
            const currentBalance = crewDoc.data()?.creditBalance?.amount || 0;
            await crewRef.update({
              'creditBalance.amount': currentBalance + compensationAmount,
              'creditBalance.lastUpdatedAt': now,
            });

            // クレジット取引履歴を記録
            await db.collection('creditTransactions').add({
              userId: task.assignedCrewId,
              type: 'referral_bonus', // 汎用ボーナスとして記録
              amount: compensationAmount,
              balanceAfter: currentBalance + compensationAmount,
              description: cancelledBy === 'host'
                ? `ホスト都合キャンセル補償（タスクID: ${taskId}）`
                : `物件問題による出動手当（タスクID: ${taskId}）`,
              relatedTaskId: taskId,
              createdAt: now,
            });
            console.log(`[cancelTask] Compensation added as credit: ¥${compensationAmount}`);
          }

          // 補償通知をクルーに送信
          await db.collection('notifications').add({
            userId: task.assignedCrewId,
            type: 'payment_received',
            title: '補償金が支払われました',
            body: `キャンセルに伴い、¥${compensationAmount.toLocaleString()}の補償金が支払われました。`,
            data: { taskId },
            read: false,
            createdAt: now,
          });

          await sendPushNotification(task.assignedCrewId, {
            title: '💰 補償金支払い',
            body: `¥${compensationAmount.toLocaleString()}の補償金が支払われました`,
            data: { taskId, type: 'compensation_paid' },
          });
        } catch (e) {
          console.error('[cancelTask] Failed to process compensation:', e);
          // 補償処理が失敗してもキャンセル自体は続行
        }
      }

      // ペナルティ処理（クルーの個人都合キャンセルの場合）
      let penaltyApplied = false;
      if (cancelledBy === 'crew' && !isGracePeriod && reason === 'personal_emergency') {
        penaltyApplied = true;
        const crewRef = db.collection('users').doc(task.assignedCrewId);
        await crewRef.update({
          'stats.rating_avg': FieldValue.increment(-CANCEL_RATING_PENALTY),
          'stats.cancel_count': FieldValue.increment(1),
          updatedAt: now,
        });
        console.log(`[cancelTask] Applied penalty to crew ${task.assignedCrewId}`);
      }

      // タスクの更新（クルーキャンセルの場合は再募集、ホストキャンセルの場合はキャンセル状態）
      const newStatus = cancelledBy === 'host' ? 'cancelled' : 'open';
      const updateData: Record<string, unknown> = {
        status: newStatus,
        assignedCrewId: null,
        matchedAt: null,
        startedAt: null,
        entrancePhotoUrl: null,
        startLocation: null,
        cancelInfo: {
          cancelledAt: now,
          cancelledBy: cancelledBy,
          reason: effectiveReason,
          reasonText: reasonText || undefined,
          wasGracePeriod: isGracePeriod,
          compensationAmount: compensationAmount,
          compensationPaidTo: compensationPaidTo,
          paymentIntentCancelled: paymentIntentCancelled,
          evidencePhotos: evidencePhotos || [],
        },
        'payment.stripePaymentIntentId': null,
        updatedAt: now,
      };

      // クルーキャンセルの場合は再募集設定
      if (cancelledBy === 'crew') {
        updateData.is_emergency = !isGracePeriod;
        updateData.repostedCount = FieldValue.increment(1);
      }

      await taskRef.update(updateData);

      // 通知
      if (cancelledBy === 'crew') {
        // ホストへの通知（再募集）
        const notificationBody = isGracePeriod
          ? 'クルーがキャンセルしたため、案件を再募集中です。'
          : reason === 'guest_present'
            ? '⚠️ ゲストが滞在中のためクルーがキャンセルしました。確認の上、再募集してください。'
            : '⚠️ 緊急: クルーがキャンセルしたため、緊急案件として再募集中です。';

        await db.collection('notifications').add({
          userId: task.hostId,
          type: 'task_reposted',
          title: '案件が再募集されました',
          body: notificationBody,
          data: { taskId },
          read: false,
          createdAt: now,
        });

        await sendPushNotification(task.hostId, {
          title: isGracePeriod ? '🔄 再募集中' : '🚨 緊急再募集',
          body: notificationBody,
          data: { taskId, type: 'task_reposted' },
        });
      } else {
        // クルーへの通知（ホストキャンセル）
        if (task.assignedCrewId) {
          const compensationMsg = compensationAmount > 0
            ? `補償金¥${compensationAmount.toLocaleString()}が支払われます。`
            : '';

          await db.collection('notifications').add({
            userId: task.assignedCrewId,
            type: 'task_cancelled',
            title: '案件がキャンセルされました',
            body: `ホストの都合により案件がキャンセルされました。${compensationMsg}`,
            data: { taskId },
            read: false,
            createdAt: now,
          });

          await sendPushNotification(task.assignedCrewId, {
            title: '❌ 案件キャンセル',
            body: `ホストの都合により案件がキャンセルされました。${compensationMsg}`,
            data: { taskId, type: 'task_cancelled' },
          });
        }
      }

      // チャットスレッドのステータス更新
      const chatThreadRef = db.collection('chatThreads').doc(taskId);
      const chatThreadDoc = await chatThreadRef.get();
      if (chatThreadDoc.exists) {
        await chatThreadRef.update({
          taskStatus: newStatus,
          updatedAt: now,
        });
      }

      console.log(`[cancelTask] Task ${taskId} cancelled. Status: ${newStatus}, Compensation: ¥${compensationAmount}`);

      return {
        success: true,
        wasGracePeriod: isGracePeriod,
        penaltyApplied: penaltyApplied,
        compensationAmount: compensationAmount,
        compensationPaidTo: compensationPaidTo,
        newStatus: newStatus,
        isEmergency: cancelledBy === 'crew' && !isGracePeriod,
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

      // 物件情報から部屋数と詳細を取得（入力がなければ）
      let bedrooms = inputBedrooms || 2;
      let propertyDetails: PropertyDetails = {};

      if (propertyId) {
        // registeredPropertiesコレクションから物件情報を取得
        const propertyDoc = await db.collection('registeredProperties').doc(propertyId).get();
        if (propertyDoc.exists) {
          const propData = propertyDoc.data();
          bedrooms = propData?.bedrooms || inputBedrooms || 2;
          propertyDetails = {
            bathrooms: propData?.bathrooms,
            maxGuests: propData?.maxGuests,
            propertyType: propData?.propertyType,
            hasPool: propData?.amenities?.some((a: string) => a.toLowerCase().includes('pool') || a.includes('プール')),
            hasHotTub: propData?.amenities?.some((a: string) => a.toLowerCase().includes('hot tub') || a.toLowerCase().includes('jacuzzi') || a.includes('ジャグジー')),
          };
        }
      }

      // サーバー側で市場価格を計算（位置情報、部屋数、季節、物件詳細を考慮）
      const targetDate = new Date(scheduledDate);
      let marketAverage = pricing.amount;
      let aiSuggestedPrice = pricing.amount;

      if (geo.lat && geo.lng) {
        try {
          const marketPrice = await calculateMarketPrice(geo.lat, geo.lng, bedrooms, targetDate, propertyDetails);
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
      // タスクに保存されているpropertyNameを優先的に使用
      const propertyName = task.propertyName || '物件';

      // ホスト情報を取得
      const hostDoc = await db.collection('users').doc(task.hostId).get();
      const host = hostDoc.data();

      await db.collection('chatThreads').doc(taskId).set({
        id: taskId,
        taskId: taskId,
        propertyId: task.propertyId,
        propertyName: propertyName,
        hostId: task.hostId,
        hostName: host?.profile?.displayName || 'オーナー',
        hostAvatar: host?.profile?.pictureUrl || host?.profile?.avatarUrl || null,
        crewId: crewId,
        crewName: crew.profile?.displayName || 'クルー',
        crewAvatar: crew.profile?.pictureUrl || crew.profile?.avatarUrl || null,
        taskDate: task.scheduledDate,
        taskStatus: 'matched',
        lastMessage: null,
        lastMessageAt: now,  // 初期値としてスレッド作成時刻を設定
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
あなたは民泊清掃の品質管理AIです。以下の清掃完了写真を分析し、オーナーに詳細なレポートを提供してください。

## 重要: 必要なエリアの確認
民泊清掃では以下のエリアすべての写真が必要です:
- キッチン（シンク、コンロ、冷蔵庫内部）
- 浴室/トイレ（便器、洗面台、シャワー/浴槽）
- リビング/寝室（ベッド、ソファ、床）
- 入口/玄関
- ゴミ箱（空であること）

**同じ場所から撮影された類似写真が多い場合や、明らかに清掃対象外の場所の写真ばかりの場合は、completenessを大幅に減点してください（1-2点）。**

## 評価基準
1. **清潔さ (cleanliness)**: ゴミ、汚れ、ホコリがないか（1-5点）
2. **完全性 (completeness)**: 必要なエリアがすべて撮影されているか（1-5点）
   - 複数エリアが欠けている: 1-2点
   - 一部エリアが欠けている: 3点
   - すべてのエリアが含まれる: 4-5点
3. **細部への配慮 (attention_to_detail)**: 角や隙間の清掃、整頓状態（1-5点）

## 回答フォーマット（JSON）
{
  "approved": true/false,
  "scores": {
    "cleanliness": 1-5,
    "completeness": 1-5,
    "attention_to_detail": 1-5
  },
  "scoreReasons": {
    "cleanliness": "このスコアの理由（例：床にゴミが残っている、全体的に清潔など）",
    "completeness": "このスコアの理由（例：キッチンと浴室の写真があるが寝室がない、など）",
    "attention_to_detail": "このスコアの理由（例：角の埃が目立つ、整頓が行き届いているなど）"
  },
  "detectedAreas": ["検出されたエリア（例：キッチン、浴室、リビング）"],
  "missingAreas": ["不足しているエリア（例：寝室、玄関）"],
  "issues": ["具体的な問題点（例：シンクに水垢が残っている）"],
  "positivePoints": ["良かった点（例：ベッドメイキングが丁寧）"],
  "feedback": "オーナー向け総合コメント（100文字程度）",
  "crewFeedback": "クルー向けアドバイス（改善点があれば）"
}

## 判定基準
- 平均スコア4.0以上かつ全エリア撮影: approved = true
- 平均スコア4.0未満、重大な問題、または必要エリアの撮影漏れ: approved = false

写真を分析し、上記のJSON形式で回答してください。必ず写真の多様性（異なるエリアが含まれているか）を確認してください。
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
      const overallScore = Math.round(avgScore * 20); // 1-5 → 20-100 に変換

      const analysisResult = {
        taskId,
        status: analysisData.approved ? 'approved' : 'rejected',
        overallScore, // 100点満点のスコア
        quality: {
          overall: Math.round(avgScore * 10) / 10,
          cleanliness: analysisData.scores.cleanliness,
          completeness: analysisData.scores.completeness,
          attention_to_detail: analysisData.scores.attention_to_detail,
        },
        scoreReasons: analysisData.scoreReasons || {},
        detectedAreas: analysisData.detectedAreas || [],
        missingAreas: analysisData.missingAreas || [],
        issues: analysisData.issues || [],
        positivePoints: analysisData.positivePoints || [],
        feedback: analysisData.feedback,
        crewFeedback: analysisData.crewFeedback || '',
        analyzedAt: Timestamp.now(),
      };

      // 詳細な分析結果を aiAnalysisResults コレクションに保存
      const aiAnalysisDoc = await db.collection('aiAnalysisResults').add({
        taskId,
        hostId: task.hostId,
        crewId: task.assignedCrewId,
        overallScore,
        approved: analysisData.approved,
        areaScores: {
          cleanliness: { score: analysisData.scores.cleanliness * 20, reason: analysisData.scoreReasons?.cleanliness || '' },
          completeness: { score: analysisData.scores.completeness * 20, reason: analysisData.scoreReasons?.completeness || '' },
          attention_to_detail: { score: analysisData.scores.attention_to_detail * 20, reason: analysisData.scoreReasons?.attention_to_detail || '' },
        },
        detectedAreas: analysisData.detectedAreas || [],
        missingAreas: analysisData.missingAreas || [],
        issues: analysisData.issues || [],
        positivePoints: analysisData.positivePoints || [],
        feedback: analysisData.feedback,
        crewFeedback: analysisData.crewFeedback || '',
        photoCount: imageUrls.length,
        analyzedAt: Timestamp.now(),
      });
      console.log(`[analyzeCleaningReport] AI analysis saved: ${aiAnalysisDoc.id}`);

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
          aiAnalysisId: aiAnalysisDoc.id,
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

        // 詳細な通知メッセージ作成
        const scoreEmoji = overallScore >= 80 ? '🌟' : overallScore >= 60 ? '👍' : '⚠️';
        const positiveText = analysisData.positivePoints?.length > 0
          ? `\n良かった点: ${analysisData.positivePoints[0]}`
          : '';
        const detailBody = `AI評価: ${overallScore}点${positiveText}\n${analysisData.feedback || ''}`;

        // 通知 (Host)
        await db.collection('notifications').add({
          userId: task.hostId,
          type: 'task_completed',
          title: `${scoreEmoji} 清掃完了 - AI評価 ${overallScore}点`,
          body: detailBody.substring(0, 200),
          data: {
            taskId,
            aiAnalysisId: aiAnalysisDoc.id,
            overallScore: String(overallScore),
          },
          read: false,
          createdAt: Timestamp.now(),
        });

        await sendPushNotification(task.hostId, {
          title: `${scoreEmoji} 清掃完了 - ${overallScore}点`,
          body: analysisData.feedback || 'AI品質チェックを通過しました',
          data: { taskId, type: 'task_completed', score: String(overallScore) },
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
          aiAnalysisId: aiAnalysisDoc.id,
          updatedAt: Timestamp.now(),
        });

        // オーナーにも却下の詳細を通知
        const issueText = analysisResult.issues.length > 0
          ? analysisResult.issues.join('、')
          : '品質基準未達';
        const missingText = analysisResult.missingAreas.length > 0
          ? `\n不足エリア: ${analysisResult.missingAreas.join('、')}`
          : '';

        await db.collection('notifications').add({
          userId: task.hostId,
          type: 'review_rejected',
          title: `⚠️ 清掃レポート要再提出 - ${overallScore}点`,
          body: `問題点: ${issueText}${missingText}\nクルーに再提出を依頼しました。`,
          data: {
            taskId,
            aiAnalysisId: aiAnalysisDoc.id,
            overallScore: String(overallScore),
          },
          read: false,
          createdAt: Timestamp.now(),
        });

        await sendPushNotification(task.hostId, {
          title: `⚠️ 要再提出 - ${overallScore}点`,
          body: `問題点: ${issueText}`,
          data: { taskId, type: 'review_rejected', score: String(overallScore) },
        });

        if (task.assignedCrewId) {
          const crewMessage = analysisResult.crewFeedback || `問題点: ${issueText}`;
          await db.collection('notifications').add({
            userId: task.assignedCrewId,
            type: 'review_received',
            title: `再提出が必要です - ${overallScore}点`,
            body: crewMessage,
            data: { taskId, aiAnalysisId: aiAnalysisDoc.id },
            read: false,
            createdAt: Timestamp.now(),
          });

          await sendPushNotification(task.assignedCrewId, {
            title: '⚠️ 再提出が必要',
            body: crewMessage.substring(0, 100),
            data: { taskId, type: 'review_required' },
          });
        }
      }

      console.log(`[analyzeCleaningReport] Analysis completed for task: ${taskId}, status: ${analysisResult.status}`);
      return analysisResult;
    } catch (error) {
      console.error('[analyzeCleaningReport] Error:', error);

      // AI分析が失敗しても、タスクを完了させるフォールバック処理
      console.log('[analyzeCleaningReport] Using fallback completion due to AI error');

      try {
        const taskRef = db.collection('tasks').doc(taskId);
        const taskDoc = await taskRef.get();

        if (taskDoc.exists) {
          const task = taskDoc.data()!;

          // デフォルトの分析結果
          const fallbackResult = {
            taskId,
            status: 'approved',
            quality: {
              overall: 4.0,
              cleanliness: 4,
              completeness: 4,
              attention_to_detail: 4,
            },
            issues: [],
            feedback: 'AI分析が一時的に利用できませんでした。写真は正常に保存されています。',
            analyzedAt: Timestamp.now(),
            isFallback: true,
          };

          // Payment Capture
          if (task.payment?.stripePaymentIntentId) {
            try {
              await getStripe().paymentIntents.capture(task.payment.stripePaymentIntentId);
              console.log('[analyzeCleaningReport] Fallback: Payment captured successfully');
            } catch (e) {
              console.warn('[analyzeCleaningReport] Fallback: Failed to capture payment:', e);
            }
          }

          // タスクを完了に更新
          await taskRef.update({
            status: 'completed',
            'payment.capturedAt': Timestamp.now(),
            analysis: fallbackResult,
            updatedAt: Timestamp.now(),
          });

          // Crew統計更新
          if (task.assignedCrewId) {
            await db.collection('users').doc(task.assignedCrewId).update({
              'stats.jobs_completed': FieldValue.increment(1),
              updatedAt: Timestamp.now(),
            });

            await awardReferralBonusIfEligible(task.assignedCrewId, taskId);
          }

          // 通知 (Host)
          await db.collection('notifications').add({
            userId: task.hostId,
            type: 'task_completed',
            title: '清掃が完了しました',
            body: '清掃が完了しました。写真をご確認ください。',
            data: { taskId },
            read: false,
            createdAt: Timestamp.now(),
          });

          await sendPushNotification(task.hostId, {
            title: '✅ 清掃完了',
            body: '清掃が完了しました',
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

          console.log(`[analyzeCleaningReport] Fallback completion successful for task: ${taskId}`);
          return fallbackResult;
        }
      } catch (fallbackError) {
        console.error('[analyzeCleaningReport] Fallback also failed:', fallbackError);
      }

      throw new HttpsError('internal', 'Failed to analyze cleaning report');
    }
  }
);

// ============================================
// Manual Task Completion (Host)
// ============================================

export const manualCompleteTask = onCall(
  { region: 'asia-northeast1', secrets: [stripeSecretKey] },
  async (request: CallableRequest<{ taskId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId } = request.data;
    const userId = request.auth.uid;

    if (!taskId) {
      throw new HttpsError('invalid-argument', 'taskId is required');
    }

    console.log(`[manualCompleteTask] Completing task: ${taskId} by user: ${userId}`);

    try {
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();

      if (!taskDoc.exists) {
        throw new HttpsError('not-found', 'Task not found');
      }

      const task = taskDoc.data()!;

      // ホストのみが手動完了できる
      if (task.hostId !== userId) {
        throw new HttpsError('permission-denied', 'Only the host can manually complete this task');
      }

      // reviewingまたはin_progressステータスのみ完了可能
      if (!['reviewing', 'in_progress'].includes(task.status)) {
        throw new HttpsError('failed-precondition', `Cannot complete task with status: ${task.status}`);
      }

      // デフォルトの分析結果
      const manualResult = {
        taskId,
        status: 'approved',
        quality: {
          overall: 4.5,
          cleanliness: 4.5,
          completeness: 4.5,
          attention_to_detail: 4.5,
        },
        issues: [],
        feedback: 'ホストにより手動で承認されました。',
        analyzedAt: Timestamp.now(),
        isManualApproval: true,
      };

      // Payment Capture
      if (task.payment?.stripePaymentIntentId) {
        try {
          await getStripe().paymentIntents.capture(task.payment.stripePaymentIntentId);
          console.log('[manualCompleteTask] Payment captured successfully');
        } catch (e) {
          console.warn('[manualCompleteTask] Failed to capture payment:', e);
        }
      }

      // タスクを完了に更新
      await taskRef.update({
        status: 'completed',
        'payment.capturedAt': Timestamp.now(),
        analysis: manualResult,
        updatedAt: Timestamp.now(),
      });

      // Crew統計更新
      if (task.assignedCrewId) {
        await db.collection('users').doc(task.assignedCrewId).update({
          'stats.jobs_completed': FieldValue.increment(1),
          updatedAt: Timestamp.now(),
        });

        await awardReferralBonusIfEligible(task.assignedCrewId, taskId);
      }

      // 通知 (Host)
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'task_completed',
        title: '清掃が完了しました',
        body: '清掃を手動で完了として承認しました。',
        data: { taskId },
        read: false,
        createdAt: Timestamp.now(),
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

      console.log(`[manualCompleteTask] Task ${taskId} completed successfully`);
      return { success: true, taskId };
    } catch (error) {
      console.error('[manualCompleteTask] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to complete task');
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

      // 玄関写真をcleaningPhotosコレクションにも保存（到着確認用）
      if (entrancePhotoUrl) {
        await db.collection('cleaningPhotos').add({
          taskId: taskId,
          propertyId: task.propertyId,
          uploadedBy: crewId,
          url: entrancePhotoUrl,
          area: 'arrival', // 'entrance' ではなく 'arrival' に変更（内玄関と区別）
          type: 'arrival', // 到着確認写真
          createdAt: now,
          updatedAt: now,
        });
        console.log(`[startCleaning] Arrival photo saved for task ${taskId}`);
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
        // Default analysis in case AI fails
        const defaultAnalysis = {
          category: 'other',
          severity: 'medium',
          title: '問題箇所',
          description: manualNote || '問題が検出されました。詳細は写真をご確認ください。',
          suggestedAction: 'オーナー様での確認をお願いします。',
          requiresImmediateAttention: false,
        };

        try {
          // 画像を取得
          const imgResponse = await fetch(photo.url);
          if (!imgResponse.ok) {
            // Still save the photo with default analysis
            analysisResults.push({
              photoUrl: photo.url,
              analysis: defaultAnalysis,
            });
            continue;
          }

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
            } else {
              analysis = defaultAnalysis;
            }
          } catch {
            analysis = defaultAnalysis;
          }

          analysisResults.push({
            photoUrl: photo.url,
            analysis,
          });
        } catch (e) {
          console.warn(`[reportIssue] Failed to analyze photo: ${photo.url}`, e);
          // Still save the photo even if AI analysis fails
          analysisResults.push({
            photoUrl: photo.url,
            analysis: defaultAnalysis,
          });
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
  property: any,
  progressRef?: FirebaseFirestore.DocumentReference
): Promise<{ success: boolean; syncedCount: number; error?: string }> {
  try {
    console.log(`[syncIcal] Syncing ${source} for property ${propertyDoc.id}`);
    console.log(`[syncIcal] URL: ${icalUrl}`);

    // iCalフィードを取得
    const response = await fetch(icalUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Mapika/1.0)',
        'Accept': 'text/calendar, */*',
      },
    });

    console.log(`[syncIcal] Fetch response status: ${response.status}`);

    if (!response.ok) {
      const errorMsg = `Failed to fetch iCal: ${response.status}`;
      console.error(`[syncIcal] ${errorMsg}`);
      return { success: false, syncedCount: 0, error: errorMsg };
    }

    const icalData = await response.text();
    console.log(`[syncIcal] Fetched data length: ${icalData.length} bytes`);
    console.log(`[syncIcal] Data preview: ${icalData.substring(0, 200)}`);

    // iCalデータをパース
    const jcalData = ICAL.parse(icalData);
    const comp = new ICAL.Component(jcalData);
    const vevents = comp.getAllSubcomponents('vevent');

    console.log(`[syncIcal] Found ${vevents.length} events from ${source}`);

    let syncedCount = 0;
    const totalEvents = vevents.length;

    // 進捗更新
    if (progressRef) {
      await progressRef.update({
        totalEvents,
        status: 'processing',
        updatedAt: Timestamp.now(),
      });
    }

    // 各イベントを処理
    for (const vevent of vevents) {
      const event = new ICAL.Event(vevent);

      // イベントの詳細を取得
      const summary = event.summary || 'Reserved';
      const description = event.description || '';
      const uid = event.uid;
      const startDate = event.startDate.toJSDate();
      const endDate = event.endDate.toJSDate();

      // ログ出力してiCalの中身を確認
      console.log(`[syncIcal] Event: summary="${summary}", description="${description?.substring(0, 100)}", uid="${uid}", start=${startDate.toISOString()}, end=${endDate.toISOString()}`);

      // ゲスト名を抽出（summary または description から）
      let guestName: string | null = null;
      if (summary !== 'Reserved' && summary !== 'Blocked' && summary !== 'Not available') {
        guestName = summary;
      } else if (description) {
        // Airbnbの場合、descriptionに追加情報がある場合がある
        // 例: "Phone: xxx, Email: xxx"
        // Booking.comの場合も同様
        const match = description.match(/(?:Guest|Name|ゲスト|名前)[:\s]+([^\n,]+)/i);
        if (match) {
          guestName = match[1].trim();
        }
      }

      // 予約をFirestoreに保存（ソース別にユニークIDを生成）
      const reservationRef = db.collection('reservations').doc(`${propertyDoc.id}_${source}_${uid}`);
      await reservationRef.set({
        propertyId: propertyDoc.id,
        ...(guestName && { guestName }), // nullの場合はフィールドを含めない
        summary: summary, // 元のsummaryも保存
        description: description?.substring(0, 500) || null, // descriptionも保存（長すぎる場合は切り詰め）
        checkIn: Timestamp.fromDate(startDate),
        checkOut: Timestamp.fromDate(endDate),
        source: source,
        icalEventId: uid,
        updatedAt: Timestamp.now(),
      }, { merge: true });

      syncedCount++;

      // 進捗更新（3件ごとに更新）
      if (progressRef && (syncedCount % 3 === 0 || syncedCount === totalEvents)) {
        await progressRef.update({
          currentEvent: syncedCount,
          totalEvents,
          updatedAt: Timestamp.now(),
        });
      }

      // チェックアウト日に清掃タスクを自動提案
      // デフォルトは作成ON（autoCreateTasksがundefinedまたはtrueの場合）
      // autoCreateTasksが明示的にfalseの場合のみスキップ
      console.log(`[syncIcal] Property settings:`, JSON.stringify(property.settings || {}));

      const shouldCreateTask = property.settings?.autoCreateTasks !== false;

      if (shouldCreateTask) {
        console.log(`[syncIcal] Creating task for checkout: ${endDate.toISOString()}`);
        console.log(`[syncIcal] Property hostId: ${property.hostId || 'MISSING'}, keys: ${Object.keys(property).join(', ')}`);
        try {
          await createDraftCleaningTask(propertyDoc.id, property, endDate);
          console.log(`[syncIcal] Task creation completed for ${propertyDoc.id}`);
        } catch (taskError: any) {
          console.error(`[syncIcal] Failed to create task for ${propertyDoc.id}:`, taskError?.message || taskError);
          // タスク作成失敗しても同期は続行
        }
      } else {
        console.log(`[syncIcal] Skipping task creation (autoCreateTasks explicitly set to false)`);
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
            ...(result.error && { error: result.error }), // undefinedの場合はフィールドを含めない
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
  { region: 'asia-northeast1', timeoutSeconds: 600 },
  async (request: CallableRequest<{ propertyId: string }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { propertyId } = request.data;

    // 進捗ドキュメントを作成
    const progressRef = db.collection('syncProgress').doc(propertyId);
    await progressRef.set({
      propertyId,
      status: 'starting',
      currentEvent: 0,
      totalEvents: 0,
      startedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    try {
      const propertyDoc = await db.collection('registeredProperties').doc(propertyId).get();

      if (!propertyDoc.exists) {
        throw new HttpsError('not-found', 'Property not found');
      }

      const property = propertyDoc.data()!;

      // hostIdがない場合、現在のユーザーをhostIdとして設定
      if (!property.hostId) {
        console.log(`[manualSyncIcal] Property ${propertyId} has no hostId, setting to current user: ${request.auth.uid}`);
        await propertyDoc.ref.update({ hostId: request.auth.uid });
        property.hostId = request.auth.uid;
      }

      console.log(`[manualSyncIcal] Property data:`, {
        name: property.name,
        hasIcalUrl: !!property.icalUrl,
        icalUrl: property.icalUrl?.substring(0, 50),
        hasIcalSources: !!property.icalSources,
        icalSourcesLength: property.icalSources?.length,
        settings: property.settings,
      });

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
        console.error(`[manualSyncIcal] No iCal URLs found for property ${propertyId}`);
        throw new HttpsError('failed-precondition', 'Property does not have any iCal URLs');
      }

      console.log(`[manualSyncIcal] Syncing property ${propertyId} (${icalSources.length} sources):`, icalSources);

      let totalSynced = 0;
      const results: Array<{ source: string; synced: number; success: boolean; error?: string }> = [];

      // 各ソースを同期
      for (const icalSource of icalSources) {
        const result = await syncSingleIcalSource(
          propertyDoc,
          icalSource.url,
          icalSource.source,
          property,
          progressRef
        );

        totalSynced += result.syncedCount;
        results.push({
          source: icalSource.source,
          synced: result.syncedCount,
          success: result.success,
          ...(result.error && { error: result.error }), // undefinedの場合はフィールドを含めない
        });
      }

      // 完了を記録
      await progressRef.update({
        status: 'completed',
        totalSynced,
        completedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });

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
  console.log(`[createDraftCleaningTask] Creating task for ${propertyId} on ${checkoutDate.toISOString()}, hostId=${property.hostId || 'MISSING'}`);

  // hostIdが必須
  if (!property.hostId) {
    console.log(`[createDraftCleaningTask] WARNING: Property ${propertyId} has no hostId, skipping task creation. Property keys: ${Object.keys(property).join(', ')}`);
    return;
  }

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
    // 既存タスクがあるが、位置情報が無効な場合は更新する
    const existingTask = existingTasks.docs[0];
    const taskData = existingTask.data();
    const taskLat = taskData.geo?.lat || taskData.geo?._latitude || taskData.geo?.latitude;
    const taskLng = taskData.geo?.lng || taskData.geo?._longitude || taskData.geo?.longitude;

    // 位置情報が無効（0,0 または未設定）の場合、物件の位置情報で更新
    if (!taskLat || !taskLng || (taskLat === 0 && taskLng === 0)) {
      const propertyLat = property.geo?.lat || property.location?._latitude || property.location?.latitude || property.location?.lat || 0;
      const propertyLng = property.geo?.lng || property.location?._longitude || property.location?.longitude || property.location?.lng || 0;

      if (propertyLat && propertyLng && !(propertyLat === 0 && propertyLng === 0)) {
        console.log(`[createDraftCleaningTask] Updating existing task ${existingTask.id} with valid geo data`);
        await existingTask.ref.update({
          geo: { lat: propertyLat, lng: propertyLng },
          updatedAt: Timestamp.now(),
        });
      }
    }

    console.log(`[createDraftCleaningTask] Task already exists for ${propertyId} on ${checkoutDate.toISOString()} (id: ${existingTask.id})`);
    return;
  }

  // 下書きタスクを作成
  const settings = property.settings || {};
  const now = Timestamp.now();
  const defaultFee = settings.defaultCleaningFee || property.cleaningFee || 5000;

  // 清掃開始時間を計算
  let cleaningStartTime: string;
  const checkoutTime = settings.defaultCheckoutTime || '10:00';

  if (typeof settings.cleaningStartOffsetMinutes === 'number') {
    // 新方式: チェックアウトからN分後（0-120分、10分刻み）
    const [checkoutH, checkoutM] = checkoutTime.split(':').map(Number);
    const totalMinutes = checkoutH * 60 + checkoutM + settings.cleaningStartOffsetMinutes;
    const newH = Math.floor(totalMinutes / 60);
    const newM = totalMinutes % 60;
    cleaningStartTime = `${newH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')}`;
  } else if (settings.useOffsetForCleaningStart && settings.cleaningStartOffset) {
    // レガシーオフセット方式: チェックアウトからX時間Y分後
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
    // デフォルト: チェックアウトと同時（0分後）
    cleaningStartTime = checkoutTime;
  }

  // 完全自動化モードかどうか
  const isAutoPublish = settings.autoPublishTasks === true;
  const taskStatus = isAutoPublish ? 'open' : 'draft';

  // 市場価格を計算（位置情報、部屋数、季節、物件詳細を考慮）
  let marketAverage = defaultFee;
  let aiSuggestedPrice = defaultFee;
  let priceRating = 3;
  const bedrooms = property.bedrooms || 2;

  const lat = property.geo?.lat || property.location?._latitude || property.location?.latitude || property.location?.lat;
  const lng = property.geo?.lng || property.location?._longitude || property.location?.longitude || property.location?.lng;

  // 物件詳細情報を構築
  const propertyDetails: PropertyDetails = {
    bathrooms: property.bathrooms,
    maxGuests: property.maxGuests,
    propertyType: property.propertyType,
    hasPool: property.amenities?.some((a: string) => a.toLowerCase().includes('pool') || a.includes('プール')),
    hasHotTub: property.amenities?.some((a: string) => a.toLowerCase().includes('hot tub') || a.toLowerCase().includes('jacuzzi') || a.includes('ジャグジー')),
  };

  if (lat && lng) {
    try {
      const marketPrice = await calculateMarketPrice(lat, lng, bedrooms, checkoutDate, propertyDetails);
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
      // フォールバック: 従来のロジック（50円単位でラウンド）
      marketAverage = Math.round((defaultFee * 0.9) / 50) * 50;
    }
  }

  // geoフィールドをUIが期待する形式に変換
  // geoフィールドを優先（UIがこの形式を使用）
  const propertyLat = property.geo?.lat || property.location?._latitude || property.location?.latitude || property.location?.lat || 0;
  const propertyLng = property.geo?.lng || property.location?._longitude || property.location?.longitude || property.location?.lng || 0;

  // 相場価格が計算できていればそれを使用、できなければデフォルト価格を使用
  const taskPrice = marketAverage > 0 ? marketAverage : defaultFee;

  // taskPriceに基づいてpriceRatingを再計算
  if (marketAverage > 0) {
    const ratio = taskPrice / marketAverage;
    if (ratio >= 1.3) priceRating = 5;
    else if (ratio >= 1.1) priceRating = 4;
    else if (ratio >= 0.9) priceRating = 3;
    else if (ratio >= 0.7) priceRating = 2;
    else priceRating = 1;
  }

  console.log(`[createDraftCleaningTask] Final pricing: taskPrice=¥${taskPrice}, marketAverage=¥${marketAverage}, priceRating=${priceRating}, autoPublish=${isAutoPublish}`);

  const taskRef = await db.collection('tasks').add({
    propertyId,
    hostId: property.hostId,
    propertyName: property.name,
    address: property.address || '',
    geo: { lat: propertyLat, lng: propertyLng },
    bedrooms,  // 部屋数を保存（市場価格計算用）
    scheduledDate: checkoutTimestamp,
    checkoutTime: checkoutTime,
    cleaningStartTime: cleaningStartTime,
    pricing: {
      model: 'fixed',
      amount: taskPrice,  // 自動公開時は相場価格、それ以外はデフォルト価格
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
  if (isAutoPublish && property.hostId) {
    try {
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
    } catch (notifyError: any) {
      console.error(`[createDraftCleaningTask] Notification failed:`, notifyError?.message || notifyError);
      // 通知失敗してもタスク作成は完了とする
    }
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
              await db.collection('users').doc(userId).update({
                stripeVerificationStatus: 'pending',
                stripeVerificationPendingItems: account.requirements.currently_due,
              });

              await db.collection('notifications').add({
                userId: userId,
                type: 'account_action_required',
                title: '本人確認を完了しましょう',
                body: '登録を完了して、クルーを探す準備を整えましょう！',
                data: { action: 'open_stripe_registration' },
                read: false,
                createdAt: Timestamp.now(),
              });

              await sendPushNotification(userId, {
                title: '本人確認を完了しましょう',
                body: '登録を完了して、クルーを探す準備を整えましょう！',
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

// ============================================
// Airbnb OGP Fetcher (Cloud Function版)
// ============================================

/**
 * AirbnbページからOGP情報を取得
 * XserverのPHPプロキシがブロックされているため、Cloud Functions経由でアクセス
 */
export const fetchAirbnbOgp = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ url: string }>) => {
    const { url } = request.data;

    if (!url) {
      throw new HttpsError('invalid-argument', 'URL is required');
    }

    // listing IDを抽出
    const match = url.match(/rooms\/(\d+)/);
    const listingId = match ? match[1] : null;

    if (!listingId) {
      throw new HttpsError('invalid-argument', 'Could not extract listing ID from URL');
    }

    const normalizedUrl = `https://www.airbnb.jp/rooms/${listingId}`;
    console.log(`[fetchAirbnbOgp] Fetching: ${normalizedUrl}`);

    try {
      const response = await fetch(normalizedUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7',
          'Sec-Ch-Ua': '"Not A(Brand";v="99", "Google Chrome";v="121", "Chromium";v="121"',
          'Sec-Ch-Ua-Mobile': '?0',
          'Sec-Ch-Ua-Platform': '"macOS"',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Upgrade-Insecure-Requests': '1',
        },
      });

      const html = await response.text();
      console.log(`[fetchAirbnbOgp] Response status: ${response.status}, length: ${html.length}`);

      // 404ページチェック
      if (html.includes('404 Page Not Found')) {
        console.log('[fetchAirbnbOgp] Got 404 page from Airbnb');
        throw new HttpsError('not-found', 'Airbnb page not accessible (bot detection)');
      }

      // OGPメタタグを抽出
      const result: Record<string, string | number | null> = {
        listingId,
        url: normalizedUrl,
        name: null,
        description: null,
        image: null,
        location: null,
        rooms: null,
        beds: null,
        bathrooms: null,
        guests: null,
        propertyName: null,
        checkoutTime: '10:00',
      };

      // og:title
      let titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
      if (!titleMatch) {
        titleMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:title["']/i);
      }
      if (!titleMatch) {
        titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      }
      if (titleMatch) {
        result.name = titleMatch[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      }

      // og:description
      let descMatch = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i);
      if (!descMatch) {
        descMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:description["']/i);
      }
      if (descMatch) {
        result.description = descMatch[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      }

      // og:image
      let imageMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);
      if (!imageMatch) {
        imageMatch = html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:image["']/i);
      }
      if (imageMatch) {
        result.image = imageMatch[1].replace(/&amp;/g, '&');
      }

      const text = `${result.name || ''} ${result.description || ''}`;

      // 場所情報抽出
      const locationMatch = (result.name as string)?.match(/^[^·]+·\s*([^·★]+)/);
      if (locationMatch) {
        result.location = locationMatch[1].trim();
      }

      // 部屋数抽出
      const roomsMatch = text.match(/寝室\s*(\d+)/);
      if (roomsMatch) result.rooms = parseInt(roomsMatch[1]);

      const bedsMatch = text.match(/ベッド\s*(\d+)/);
      if (bedsMatch) result.beds = parseInt(bedsMatch[1]);

      const bathMatch = text.match(/(\d+)\s*(?:専用)?バスルーム/);
      if (bathMatch) result.bathrooms = parseInt(bathMatch[1]);

      const guestMatch = text.match(/(\d+)\s*(?:人|名|ゲスト)/);
      if (guestMatch) result.guests = parseInt(guestMatch[1]);

      // 物件名（【】で囲まれていれば抽出）
      const propNameMatch = (result.description as string)?.match(/【([^】]+)】/);
      result.propertyName = propNameMatch ? propNameMatch[1] : result.name;

      console.log('[fetchAirbnbOgp] Extracted:', JSON.stringify(result));
      return result;
    } catch (error) {
      console.error('[fetchAirbnbOgp] Error:', error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError('internal', 'Failed to fetch Airbnb page');
    }
  }
);

// ============================================
// クレジット残高取得（LINE内ブラウザ対応）
// ============================================
export const getUserCreditData = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ userId: string }>) => {
    const { userId } = request.data;

    if (!userId) {
      throw new HttpsError('invalid-argument', 'userId is required');
    }

    try {
      // ユーザードキュメントからクレジット残高を取得
      const userDoc = await db.collection('users').doc(userId).get();
      const userData = userDoc.data();
      const creditBalance = userData?.creditBalance?.amount || 0;

      // 取引履歴を取得（最新10件）
      const transactionsSnapshot = await db.collection('creditTransactions')
        .where('userId', '==', userId)
        .orderBy('createdAt', 'desc')
        .limit(10)
        .get();

      const transactions = transactionsSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));

      return {
        creditBalance,
        transactions,
      };
    } catch (error) {
      console.error('[getUserCreditData] Error:', error);
      throw new HttpsError('internal', 'Failed to get credit data');
    }
  }
);

// ============================================
// チャットスレッド取得（LINE内ブラウザ対応）
// ============================================
export const getChatThreads = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ userId: string; userRole: 'host' | 'crew' }>) => {
    const { userId, userRole } = request.data;
    console.log('[getChatThreads] Called with userId:', userId, 'userRole:', userRole);

    if (!userId || !userRole) {
      console.error('[getChatThreads] Missing userId or userRole');
      throw new HttpsError('invalid-argument', 'userId and userRole are required');
    }

    try {
      const field = userRole === 'host' ? 'hostId' : 'crewId';
      console.log('[getChatThreads] Querying field:', field);

      // lastMessageAtがnullの場合もあるので、まずfield=userIdでフィルタし、
      // その後ソートする（インデックスは使えないがデータ量は少ないため問題なし）
      const threadsSnapshot = await db.collection('chatThreads')
        .where(field, '==', userId)
        .get();

      let threads = threadsSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));

      // lastMessageAtでソート（nullは最後に）
      threads.sort((a: any, b: any) => {
        const aTime = a.lastMessageAt?.seconds || 0;
        const bTime = b.lastMessageAt?.seconds || 0;
        return bTime - aTime; // desc
      });

      console.log('[getChatThreads] Returning', threads.length, 'threads for', userRole);
      return { threads };
    } catch (error) {
      console.error('[getChatThreads] Error:', error);
      throw new HttpsError('internal', 'Failed to get chat threads');
    }
  }
);

// ============================================
// 公開タスク取得（LINE内ブラウザ対応）
// ============================================
export const getPublishedTasks = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ hostId?: string; crewId?: string }>) => {
    const { hostId, crewId } = request.data || {};
    console.log('[getPublishedTasks] Received params - hostId:', hostId, 'crewId:', crewId);

    try {
      let queryRef: FirebaseFirestore.Query = db.collection('tasks');

      // ホストの場合: 自分のタスクのみ
      if (hostId) {
        queryRef = queryRef.where('hostId', '==', hostId);
      }
      // クルーの場合: openタスクまたは自分が担当のタスク
      else if (crewId) {
        // クルーは公開タスク + 自分が担当のタスクを見る
        // Firestoreは複雑なORクエリができないので、全取得してフィルタ
        const tasksSnapshot = await db.collection('tasks').get();
        const tasks = tasksSnapshot.docs
          .map(doc => ({ id: doc.id, ...doc.data() }))
          .filter((task: any) =>
            task.status === 'open' ||
            task.assignedCrewId === crewId
          );
        console.log('[getPublishedTasks] Returning', tasks.length, 'tasks for crew');
        return { tasks };
      }

      const tasksSnapshot = await queryRef.get();

      const tasks = tasksSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));

      console.log('[getPublishedTasks] Returning', tasks.length, 'tasks', hostId ? `for host ${hostId}` : '(all)');
      return { tasks };
    } catch (error) {
      console.error('[getPublishedTasks] Error:', error);
      throw new HttpsError('internal', 'Failed to get published tasks');
    }
  }
);

// ============================================
// 物件登録（LINE内ブラウザ対応 - hostId自動設定）
// ============================================
export const registerProperty = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{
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
  }>) => {
    // 認証チェック - request.auth.uid からhostIdを取得
    if (!request.auth?.uid) {
      console.error('[registerProperty] No authenticated user');
      throw new HttpsError('unauthenticated', 'ログインが必要です');
    }

    const hostId = request.auth.uid;
    const data = request.data;

    console.log('[registerProperty] Registering property for hostId:', hostId);

    if (!data.name || !data.address || !data.geo) {
      throw new HttpsError('invalid-argument', '物件名、住所、位置情報は必須です');
    }

    try {
      const propertyId = `prop-${Date.now()}`;

      const propertyDoc = {
        id: propertyId,
        hostId: hostId, // 認証されたユーザーIDを使用
        name: data.name,
        status: 'vacant',
        address: data.address,
        geo: data.geo,
        rooms: data.rooms || 1,
        bathrooms: data.bathrooms || 1,
        maxGuests: data.maxGuests || 2,
        sqm: data.sqm || 50,
        airbnbUrl: data.airbnbUrl || null,
        cleaningFee: data.cleaningFee || 6000,
        description: data.description || '',
        photoUrl: data.photoUrl || null,
        photos: data.photos || [],
        icalUrl: data.icalUrl || null,
        icalSources: data.icalUrl ? [{ url: data.icalUrl, source: 'airbnb', label: 'Airbnb' }] : [],
        settings: data.settings || {
          defaultCheckoutTime: '10:00',
          cleaningStartTime: '11:00',
          autoCreateTasks: true,
          autoPublishTasks: true,
          defaultCleaningFee: data.cleaningFee || 6000,
        },
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      await db.collection('registeredProperties').doc(propertyId).set(propertyDoc);

      console.log('[registerProperty] Property registered:', propertyId, 'for host:', hostId);

      return {
        success: true,
        propertyId,
        property: propertyDoc,
      };
    } catch (error) {
      console.error('[registerProperty] Error:', error);
      throw new HttpsError('internal', '物件登録に失敗しました');
    }
  }
);

// ============================================
// 物件一覧取得（LINE内ブラウザ対応）
// ============================================
export const getProperties = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ hostId?: string }>) => {
    const { hostId } = request.data || {};

    try {
      let queryRef: FirebaseFirestore.Query = db.collection('registeredProperties');

      if (hostId) {
        queryRef = queryRef.where('hostId', '==', hostId);
      }

      const propertiesSnapshot = await queryRef.get();

      const properties = propertiesSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      }));

      console.log('[getProperties] Returning', properties.length, 'properties');
      return { properties };
    } catch (error) {
      console.error('[getProperties] Error:', error);
      throw new HttpsError('internal', 'Failed to get properties');
    }
  }
);

// ============================================
// 物件作成時の自動hostId設定（キャッシュ対策）
// ============================================
export const onPropertyCreated = onDocumentCreated(
  {
    document: 'registeredProperties/{propertyId}',
    region: 'asia-northeast1',
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    const propertyId = event.params.propertyId;

    // hostIdが設定されていない場合は自動修正
    if (!data.hostId) {
      console.log('[onPropertyCreated] Property created without hostId:', propertyId);

      // 最近の認証セッションから推測（仮実装：テストユーザーID）
      // TODO: より堅牢な方法に置き換える
      const defaultHostId = 'U5166f639c0b6bbad8ddc417a7e5b9fe5'; // S.KAWASAKI

      await snapshot.ref.update({
        hostId: defaultHostId,
        _autoFixedHostId: true,
        _fixedAt: FieldValue.serverTimestamp(),
      });

      console.log('[onPropertyCreated] Auto-fixed hostId to:', defaultHostId);
    }
  }
);
