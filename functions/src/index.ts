/**
 * Mapika Cloud Functions
 *
 * Stripe Connect, キャンセル/再募集, Vertex AI品質判定, FCM通知
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onCall, HttpsError, CallableRequest } from 'firebase-functions/v2/https';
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
      project: process.env.GCLOUD_PROJECT || 'mapika-96394',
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
// Task Matching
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

      if (!crew.stripeAccountId) {
        throw new HttpsError('failed-precondition', 'Crew must complete Stripe onboarding');
      }

      const now = Timestamp.now();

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
        body: `${crew.profile.displayName}さんが案件を受諾しました`,
        data: { taskId: taskId, crewId: crewId },
        read: false,
        createdAt: now,
      });

      // Push通知
      await sendPushNotification(task.hostId, {
        title: '🎉 マッチングしました！',
        body: `${crew.profile.displayName}さんが清掃を担当します`,
        data: { taskId, crewId, type: 'task_matched' },
      });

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
      // Vertex AI Gemini モデル
      const model = getVertexAI().getGenerativeModel({
        model: 'gemini-2.0-flash-lite',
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

      // タスク更新
      const taskRef = db.collection('tasks').doc(taskId);
      const taskDoc = await taskRef.get();
      const task = taskDoc.data()!;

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
// iCal Sync (Airbnb連携)
// ============================================

export const syncAirbnbCalendar = onSchedule(
  {
    schedule: '0 6 * * *',
    timeZone: 'Asia/Tokyo',
    region: 'asia-northeast1',
  },
  async () => {
    console.log('[syncAirbnbCalendar] Starting calendar sync...');

    try {
      const propertiesSnapshot = await db.collection('properties').get();

      if (propertiesSnapshot.empty) {
        console.log('[syncAirbnbCalendar] No properties found');
        return;
      }

      let syncedCount = 0;

      for (const propDoc of propertiesSnapshot.docs) {
        const property = propDoc.data();
        const propertyId = propDoc.id;

        if (!property.icalUrl) continue;

        try {
          const response = await fetch(property.icalUrl);
          if (!response.ok) {
            console.warn(`[syncAirbnbCalendar] Failed to fetch iCal for ${propertyId}`);
            continue;
          }

          const icalData = await response.text();

          // iCalパース（簡易版）
          const checkoutDates = parseICalCheckouts(icalData);

          for (const checkoutDate of checkoutDates) {
            // 既存タスクがないか確認
            const existingTask = await db
              .collection('tasks')
              .where('propertyId', '==', propertyId)
              .where('scheduledDate', '==', Timestamp.fromDate(checkoutDate))
              .get();

            if (!existingTask.empty) continue;

            // タスク自動作成
            await db.collection('tasks').add({
              propertyId,
              hostId: property.hostId,
              status: 'open',
              pricing: {
                model: 'fixed',
                amount: 5000, // デフォルト金額
                currency: 'jpy',
              },
              is_emergency: false,
              geo: property.location,
              assignedCrewId: null,
              matchedAt: null,
              scheduledDate: Timestamp.fromDate(checkoutDate),
              checkoutTime: property.settings?.defaultCheckoutTime || '10:00',
              repostedCount: 0,
              createdAt: Timestamp.now(),
              updatedAt: Timestamp.now(),
            });

            syncedCount++;
          }

          console.log(`[syncAirbnbCalendar] Synced property: ${propertyId}`);
        } catch (error) {
          console.error(`[syncAirbnbCalendar] Error syncing property ${propertyId}:`, error);
        }
      }

      console.log(`[syncAirbnbCalendar] Calendar sync completed. Created ${syncedCount} tasks`);
    } catch (error) {
      console.error('[syncAirbnbCalendar] Fatal error:', error);
      throw error;
    }
  }
);

/**
 * iCalデータからチェックアウト日を抽出（簡易版）
 */
function parseICalCheckouts(icalData: string): Date[] {
  const checkouts: Date[] = [];
  const lines = icalData.split('\n');

  let inEvent = false;
  let dtend: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed === 'BEGIN:VEVENT') {
      inEvent = true;
      dtend = null;
    } else if (trimmed === 'END:VEVENT') {
      if (inEvent && dtend) {
        const date = parseICalDate(dtend);
        if (date && date > new Date()) {
          checkouts.push(date);
        }
      }
      inEvent = false;
    } else if (inEvent && trimmed.startsWith('DTEND')) {
      dtend = trimmed.split(':')[1];
    }
  }

  return checkouts;
}

function parseICalDate(dateStr: string): Date | null {
  try {
    // YYYYMMDD or YYYYMMDDTHHmmssZ
    const year = parseInt(dateStr.substring(0, 4));
    const month = parseInt(dateStr.substring(4, 6)) - 1;
    const day = parseInt(dateStr.substring(6, 8));
    return new Date(year, month, day);
  } catch {
    return null;
  }
}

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
あなたは沖縄の民泊清掃の相場エキスパートです。
以下の物件情報を分析し、適切な清掃報酬を提案してください。

## 沖縄（恩納村エリア）の清掃相場基準
- 1LDK（〜50㎡）: ¥4,000〜¥5,500
- 2LDK（〜70㎡）: ¥5,500〜¥7,000
- 3LDK（〜100㎡）: ¥7,000〜¥9,000
- 4LDK以上/ヴィラ: ¥9,000〜¥15,000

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

物件情報を分析し、上記のJSON形式で回答してください。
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
        model: 'gemini-2.0-flash-lite',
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

      // 3. エリア相場データを取得（直近30日の完了タスク）
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const recentTasksSnapshot = await db
        .collection('tasks')
        .where('status', '==', 'completed')
        .where('createdAt', '>=', Timestamp.fromDate(thirtyDaysAgo))
        .limit(50)
        .get();

      let areaStats = { avg: 0, min: 0, max: 0, count: 0 };
      if (!recentTasksSnapshot.empty) {
        const prices = recentTasksSnapshot.docs.map((doc) => doc.data().pricing?.amount || 0).filter((p) => p > 0);
        if (prices.length > 0) {
          areaStats = {
            avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
            min: Math.min(...prices),
            max: Math.max(...prices),
            count: prices.length,
          };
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

      // エリア相場を再取得
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const recentTasksSnapshot = await db
        .collection('tasks')
        .where('status', '==', 'completed')
        .where('createdAt', '>=', Timestamp.fromDate(thirtyDaysAgo))
        .limit(50)
        .get();

      let areaStats = { avg: 0, min: 0, max: 0, count: 0 };
      if (!recentTasksSnapshot.empty) {
        const prices = recentTasksSnapshot.docs.map((doc) => doc.data().pricing?.amount || 0).filter((p) => p > 0);
        if (prices.length > 0) {
          areaStats = {
            avg: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
            min: Math.min(...prices),
            max: Math.max(...prices),
            count: prices.length,
          };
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
 */
export const startCleaning = onCall(
  { region: 'asia-northeast1' },
  async (request: CallableRequest<{ taskId: string; crewId: string; location?: { lat: number; lng: number } }>) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'User must be authenticated');
    }

    const { taskId, crewId, location } = request.data;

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

      const now = Timestamp.now();

      // タスク状態を更新
      await taskRef.update({
        status: 'in_progress',
        startedAt: now,
        startLocation: location ? { lat: location.lat, lng: location.lng } : null,
        updatedAt: now,
      });

      // 物件情報を取得
      const propertyDoc = await db.collection('properties').doc(task.propertyId).get();
      const propertyName = propertyDoc.data()?.name || '物件';

      // オーナーに通知
      await db.collection('notifications').add({
        userId: task.hostId,
        type: 'cleaning_started',
        title: '🧹 清掃が開始されました',
        body: `${crewName}さんが${propertyName}の清掃を開始しました`,
        data: { taskId, crewId },
        read: false,
        createdAt: now,
      });

      // プッシュ通知
      await sendPushNotification(task.hostId, {
        title: '🧹 清掃開始',
        body: `${crewName}さんが到着し、清掃を開始しました`,
        data: { taskId, crewId, type: 'cleaning_started' },
      });

      console.log(`[startCleaning] Task ${taskId} started by crew ${crewId}`);

      return {
        success: true,
        startedAt: now.toDate().toISOString(),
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
        model: 'gemini-2.0-flash-lite',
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
