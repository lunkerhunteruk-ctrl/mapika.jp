/**
 * ダミーデータ投入スクリプト
 * 恩納村周辺に15件のテスト物件・タスクを作成
 *
 * 実行: npx ts-node scripts/seed-dummy-data.ts
 * 削除: npx ts-node scripts/delete-dummy-data.ts
 */

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp, GeoPoint } from 'firebase-admin/firestore';

// Firebase Admin初期化
initializeApp({
  projectId: 'mapika-487214',
});

const db = getFirestore();

// ダミーデータ識別用プレフィックス
const DUMMY_PREFIX = 'DUMMY_TEST_';

// 恩納村周辺の座標（緯度、経度）
const ONNA_LOCATIONS = [
  { name: '万座ビーチ近く', lat: 26.5033, lng: 127.8547 },
  { name: 'ムーンビーチ近く', lat: 26.4842, lng: 127.8319 },
  { name: 'タイガービーチ近く', lat: 26.4756, lng: 127.8234 },
  { name: '真栄田岬近く', lat: 26.4394, lng: 127.7672 },
  { name: 'ANAインターコンチ近く', lat: 26.5102, lng: 127.8612 },
  { name: 'ルネッサンス近く', lat: 26.4678, lng: 127.8156 },
  { name: '恩納村役場近く', lat: 26.4977, lng: 127.8536 },
  { name: 'かりゆしビーチ近く', lat: 26.5234, lng: 127.8701 },
  { name: 'ナビービーチ近く', lat: 26.4521, lng: 127.7989 },
  { name: '冨着ビーチ近く', lat: 26.4612, lng: 127.8067 },
  { name: 'サンマリーナ近く', lat: 26.4789, lng: 127.8289 },
  { name: 'シェラトン近く', lat: 26.5156, lng: 127.8645 },
  { name: 'ハレクラニ近く', lat: 26.5078, lng: 127.8589 },
  { name: 'ブセナテラス近く', lat: 26.5312, lng: 127.8756 },
  { name: '谷茶ベイ近く', lat: 26.4923, lng: 127.8478 },
];

// 物件タイプ
const PROPERTY_TYPES = [
  { type: '1LDK', rooms: 1, basePrice: 4000 },
  { type: '2LDK', rooms: 2, basePrice: 5500 },
  { type: '3LDK', rooms: 3, basePrice: 7000 },
  { type: 'ヴィラ', rooms: 4, basePrice: 10000 },
  { type: 'コンドミニアム', rooms: 2, basePrice: 6000 },
];

// タスクステータス
const TASK_STATUSES = ['open', 'open', 'open', 'matched', 'in_progress'] as const;

async function seedDummyData() {
  console.log('🌴 恩納村ダミーデータ投入開始...\n');

  const batch = db.batch();
  const hostId = DUMMY_PREFIX + 'host_001';

  // ダミーホストユーザー作成
  const hostRef = db.collection('users').doc(hostId);
  batch.set(hostRef, {
    uid: hostId,
    role: 'host',
    stripeAccountId: null,
    profile: {
      displayName: 'テストオーナー（ダミー）',
      lineId: 'dummy_line_id',
      avatarUrl: '',
      address_area: '沖縄県恩納村',
    },
    stats: {
      rating_avg: 4.8,
      review_count: 12,
      jobs_completed: 45,
      cancel_count: 1,
    },
    isDummy: true,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });

  // ダミークルーユーザー作成
  const crewId = DUMMY_PREFIX + 'crew_001';
  const crewRef = db.collection('users').doc(crewId);
  batch.set(crewRef, {
    uid: crewId,
    role: 'crew',
    stripeAccountId: 'acct_dummy_test',
    profile: {
      displayName: 'テストクルー（ダミー）',
      lineId: 'dummy_crew_line',
      avatarUrl: '',
      address_area: '沖縄県恩納村',
    },
    crew_capabilities: {
      can_emergency_response: true,
      can_restock_supplies: true,
      transportation: 'car',
    },
    stats: {
      rating_avg: 4.9,
      review_count: 28,
      jobs_completed: 67,
      cancel_count: 0,
    },
    isDummy: true,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });

  await batch.commit();
  console.log('✅ ユーザー作成完了\n');

  // 物件とタスクを作成
  for (let i = 0; i < 15; i++) {
    const location = ONNA_LOCATIONS[i];
    const propertyType = PROPERTY_TYPES[i % PROPERTY_TYPES.length];
    const propertyId = DUMMY_PREFIX + `property_${String(i + 1).padStart(3, '0')}`;
    const taskId = DUMMY_PREFIX + `task_${String(i + 1).padStart(3, '0')}`;

    // 座標に少しランダム性を追加
    const lat = location.lat + (Math.random() - 0.5) * 0.01;
    const lng = location.lng + (Math.random() - 0.5) * 0.01;

    // 物件作成
    const propertyRef = db.collection('properties').doc(propertyId);
    await propertyRef.set({
      hostId: hostId,
      name: `${location.name} ${propertyType.type}`,
      address: `沖縄県国頭郡恩納村${location.name}`,
      location: new GeoPoint(lat, lng),
      rooms: propertyType.rooms,
      settings: {
        defaultCheckoutTime: ['10:00', '11:00', '12:00'][i % 3],
        requiresSupplies: i % 3 === 0,
        specialInstructions: i % 4 === 0 ? 'ペット可物件のため、毛の清掃を入念に' : '',
      },
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // タスク作成
    const status = TASK_STATUSES[i % TASK_STATUSES.length];
    const isEmergency = i % 5 === 0; // 5件に1件は緊急
    const scheduledDate = new Date();
    scheduledDate.setDate(scheduledDate.getDate() + (i % 7)); // 0〜6日後

    const taskRef = db.collection('tasks').doc(taskId);
    await taskRef.set({
      propertyId: propertyId,
      hostId: hostId,
      status: status,
      pricing: {
        model: 'fixed',
        amount: propertyType.basePrice + (isEmergency ? 2000 : 0),
        currency: 'jpy',
        estimated_hours: propertyType.rooms * 0.75,
      },
      is_emergency: isEmergency,
      geo: new GeoPoint(lat, lng),
      assignedCrewId: status !== 'open' ? crewId : null,
      matchedAt: status !== 'open' ? Timestamp.now() : null,
      scheduledDate: Timestamp.fromDate(scheduledDate),
      checkoutTime: ['10:00', '11:00', '12:00'][i % 3],
      notes: isEmergency ? '急なキャンセルのため緊急募集中！' : '',
      repostedCount: 0,
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const emoji = isEmergency ? '🚨' : '📍';
    console.log(`${emoji} ${location.name} - ¥${propertyType.basePrice + (isEmergency ? 2000 : 0)} (${status})`);
  }

  console.log('\n✅ 全15件のダミーデータ投入完了！');
  console.log('\n削除する時: npx ts-node scripts/delete-dummy-data.ts');
}

seedDummyData().catch(console.error);
