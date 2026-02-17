/**
 * 実践的なダミーデータ更新
 * - チェックイン予定時間
 * - 退出予定のゲスト
 * - 清掃予定あり/なしのパターン
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, GeoPoint } from 'firebase-admin/firestore';

initializeApp({ projectId: 'mapika-487214' });
const db = getFirestore();

const DUMMY_PREFIX = 'DUMMY_TEST_';
const hostId = DUMMY_PREFIX + 'host_001';

// 恩納村の追加ロケーション
const EXTRA_LOCATIONS = [
  { name: 'ホテルモントレ近く', lat: 26.5089, lng: 127.8601 },
  { name: 'リザンシーパーク近く', lat: 26.4834, lng: 127.8298 },
  { name: '青の洞窟近く', lat: 26.4401, lng: 127.7678 },
  { name: 'ザ・ブセナテラス近く', lat: 26.5298, lng: 127.8734 },
  { name: 'カフーリゾート近く', lat: 26.5123, lng: 127.8623 },
];

async function createRealisticData() {
  console.log('🏠 実践的なデータ作成開始...\n');

  const now = new Date();

  // ============================================
  // パターン1: クルー募集中 + 次回チェックイン予定あり（3件）
  // ステータス: 🔴 緊急度高（チェックインまで時間がない）
  // ============================================
  console.log('📅 パターン1: 募集中 + チェックイン予定あり\n');

  const urgentTasks = [
    {
      name: 'ホテルモントレ近く 2LDK',
      checkoutTime: '10:00',
      nextCheckIn: '15:00', // 今日の15時
      hoursUntilCheckIn: 5,
      price: 6500,
    },
    {
      name: 'リザンシーパーク近く 1LDK',
      checkoutTime: '11:00',
      nextCheckIn: '16:00', // 今日の16時
      hoursUntilCheckIn: 6,
      price: 5000,
    },
    {
      name: '青の洞窟近く ヴィラ',
      checkoutTime: '10:00',
      nextCheckIn: '14:00', // 今日の14時（超緊急！）
      hoursUntilCheckIn: 4,
      price: 12000,
    },
  ];

  for (let i = 0; i < urgentTasks.length; i++) {
    const task = urgentTasks[i];
    const location = EXTRA_LOCATIONS[i];
    const propertyId = DUMMY_PREFIX + `property_urgent_${i + 1}`;
    const taskId = DUMMY_PREFIX + `task_urgent_${i + 1}`;

    const scheduledDate = new Date(now);
    const nextCheckInDate = new Date(now);
    const [hours] = task.nextCheckIn.split(':').map(Number);
    nextCheckInDate.setHours(hours, 0, 0, 0);

    // 物件作成
    await db.collection('properties').doc(propertyId).set({
      hostId,
      name: task.name,
      address: `沖縄県国頭郡恩納村${location.name}`,
      location: new GeoPoint(location.lat, location.lng),
      rooms: i + 1,
      settings: {
        defaultCheckoutTime: task.checkoutTime,
        requiresSupplies: true,
      },
      // 現在のゲスト情報
      currentGuest: {
        checkInDate: Timestamp.fromDate(new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)),
        checkOutDate: Timestamp.fromDate(scheduledDate),
        guestCount: 2 + i,
      },
      // 次のゲスト情報
      nextGuest: {
        checkInTime: task.nextCheckIn,
        checkInDate: Timestamp.fromDate(scheduledDate),
        guestCount: 2 + i,
      },
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // タスク作成（募集中 + チェックイン予定あり）
    await db.collection('tasks').doc(taskId).set({
      propertyId,
      hostId,
      status: 'open',
      statusColor: 'red', // 🔴 緊急
      urgencyLevel: 'high',
      pricing: {
        model: 'fixed',
        amount: task.price,
        currency: 'jpy',
      },
      is_emergency: task.hoursUntilCheckIn <= 4,
      geo: new GeoPoint(location.lat, location.lng),
      assignedCrewId: null,
      matchedAt: null,
      scheduledDate: Timestamp.fromDate(scheduledDate),
      checkoutTime: task.checkoutTime,
      nextCheckIn: task.nextCheckIn,
      nextCheckInDate: Timestamp.fromDate(nextCheckInDate),
      hoursUntilCheckIn: task.hoursUntilCheckIn,
      notes: `⚠️ 本日 ${task.nextCheckIn} チェックイン予定あり！`,
      repostedCount: 0,
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const emoji = task.hoursUntilCheckIn <= 4 ? '🔴' : '🟠';
    console.log(`${emoji} ${task.name} - ¥${task.price} (次回チェックイン: ${task.nextCheckIn})`);
  }

  // ============================================
  // パターン2: ゲスト退出予定 + 清掃予定あり（2件）
  // ステータス: 🟢 準備OK
  // ============================================
  console.log('\n✅ パターン2: 退出予定 + 清掃予定あり\n');

  const scheduledCleanings = [
    {
      name: 'ザ・ブセナテラス近く 3LDK',
      checkoutTime: '11:00',
      nextCheckIn: '15:00',
      price: 8000,
      crewName: '山田 太郎',
      crewId: DUMMY_PREFIX + 'crew_001',
    },
    {
      name: 'カフーリゾート近く 2LDK',
      checkoutTime: '10:00',
      nextCheckIn: '16:00',
      price: 6000,
      crewName: '佐藤 花子',
      crewId: DUMMY_PREFIX + 'crew_002',
    },
  ];

  for (let i = 0; i < scheduledCleanings.length; i++) {
    const task = scheduledCleanings[i];
    const location = EXTRA_LOCATIONS[i + 3];
    const propertyId = DUMMY_PREFIX + `property_scheduled_${i + 1}`;
    const taskId = DUMMY_PREFIX + `task_scheduled_${i + 1}`;

    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // 物件作成
    await db.collection('properties').doc(propertyId).set({
      hostId,
      name: task.name,
      address: `沖縄県国頭郡恩納村${location.name}`,
      location: new GeoPoint(location.lat, location.lng),
      rooms: 2 + i,
      settings: {
        defaultCheckoutTime: task.checkoutTime,
        requiresSupplies: true,
      },
      currentGuest: {
        checkInDate: Timestamp.fromDate(new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)),
        checkOutDate: Timestamp.fromDate(tomorrow),
        guestCount: 4,
      },
      nextGuest: {
        checkInTime: task.nextCheckIn,
        checkInDate: Timestamp.fromDate(tomorrow),
        guestCount: 3,
      },
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // タスク作成（マッチング済み）
    await db.collection('tasks').doc(taskId).set({
      propertyId,
      hostId,
      status: 'matched',
      statusColor: 'green', // 🟢 準備OK
      urgencyLevel: 'normal',
      pricing: {
        model: 'fixed',
        amount: task.price,
        currency: 'jpy',
      },
      is_emergency: false,
      geo: new GeoPoint(location.lat, location.lng),
      assignedCrewId: task.crewId,
      matchedAt: Timestamp.now(),
      scheduledDate: Timestamp.fromDate(tomorrow),
      checkoutTime: task.checkoutTime,
      nextCheckIn: task.nextCheckIn,
      notes: `清掃担当: ${task.crewName}`,
      repostedCount: 0,
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    console.log(`🟢 ${task.name} - ¥${task.price} (担当: ${task.crewName})`);
  }

  // ============================================
  // パターン3: ゲスト退出予定 + 清掃未手配（2件）
  // ステータス: 🟡 要対応
  // ============================================
  console.log('\n⚠️ パターン3: 退出予定 + 清掃未手配\n');

  const unscheduledProperties = [
    {
      name: '万座毛近く コンドミニアム',
      checkoutTime: '10:00',
      nextCheckIn: '15:00',
      lat: 26.5045,
      lng: 127.8523,
    },
    {
      name: 'おんなの駅近く 1LDK',
      checkoutTime: '11:00',
      nextCheckIn: '14:00',
      lat: 26.4912,
      lng: 127.8445,
    },
  ];

  for (let i = 0; i < unscheduledProperties.length; i++) {
    const prop = unscheduledProperties[i];
    const propertyId = DUMMY_PREFIX + `property_unscheduled_${i + 1}`;

    const dayAfterTomorrow = new Date(now);
    dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);

    // 物件のみ作成（タスクなし = 清掃未手配）
    await db.collection('properties').doc(propertyId).set({
      hostId,
      name: prop.name,
      address: `沖縄県国頭郡恩納村`,
      location: new GeoPoint(prop.lat, prop.lng),
      rooms: 1 + i,
      settings: {
        defaultCheckoutTime: prop.checkoutTime,
        requiresSupplies: false,
      },
      currentGuest: {
        checkInDate: Timestamp.fromDate(new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000)),
        checkOutDate: Timestamp.fromDate(dayAfterTomorrow),
        guestCount: 2,
      },
      nextGuest: {
        checkInTime: prop.nextCheckIn,
        checkInDate: Timestamp.fromDate(dayAfterTomorrow),
        guestCount: 2,
      },
      cleaningScheduled: false, // 清掃未手配フラグ
      statusColor: 'yellow', // 🟡 要対応
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    console.log(`🟡 ${prop.name} - 清掃未手配！(退出: 明後日 ${prop.checkoutTime})`);
  }

  // ============================================
  // パターン4: 現在ゲスト滞在中（清掃予定なし）
  // ステータス: 🔵 滞在中
  // ============================================
  console.log('\n🔵 パターン4: 現在滞在中\n');

  const occupiedProperties = [
    {
      name: 'ムーンビーチ近く スイート',
      checkoutDate: 3, // 3日後
      lat: 26.4856,
      lng: 127.8334,
    },
  ];

  for (let i = 0; i < occupiedProperties.length; i++) {
    const prop = occupiedProperties[i];
    const propertyId = DUMMY_PREFIX + `property_occupied_${i + 1}`;

    const checkoutDate = new Date(now);
    checkoutDate.setDate(checkoutDate.getDate() + prop.checkoutDate);

    await db.collection('properties').doc(propertyId).set({
      hostId,
      name: prop.name,
      address: `沖縄県国頭郡恩納村`,
      location: new GeoPoint(prop.lat, prop.lng),
      rooms: 3,
      settings: {
        defaultCheckoutTime: '11:00',
      },
      currentGuest: {
        checkInDate: Timestamp.fromDate(new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)),
        checkOutDate: Timestamp.fromDate(checkoutDate),
        guestCount: 4,
        note: '長期滞在ゲスト',
      },
      nextGuest: null, // 次の予約なし
      cleaningScheduled: false,
      statusColor: 'blue', // 🔵 滞在中
      isDummy: true,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    console.log(`🔵 ${prop.name} - ゲスト滞在中 (退出: ${prop.checkoutDate}日後)`);
  }

  console.log('\n' + '='.repeat(50));
  console.log('🎉 実践的なデータ作成完了！');
  console.log('='.repeat(50));
  console.log('\n【ステータス色分け】');
  console.log('🔴 赤: 緊急募集中（チェックインまで4時間以内）');
  console.log('🟠 橙: 募集中（チェックイン予定あり）');
  console.log('🟢 緑: 清掃手配済み（準備OK）');
  console.log('🟡 黄: 退出予定あり、清掃未手配（要対応）');
  console.log('🔵 青: ゲスト滞在中');
}

createRealisticData().catch(console.error);
