/**
 * クループロフィール更新スクリプト
 * LINEアイコン・ニックネームを追加
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

initializeApp({ projectId: 'mapika-487214' });
const db = getFirestore();

async function updateCrewProfiles() {
  console.log('👤 クループロフィール更新開始...\n');

  const crewId = 'DUMMY_TEST_crew_001';

  // 1人目: 山田太郎
  await db.collection('users').doc(crewId).update({
    profile: {
      displayName: '山田 太郎',
      lineId: 'dummy_crew_taro',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=taro&backgroundColor=b6e3f4',
      address_area: '沖縄県恩納村',
      phone: '090-1234-5678',
      bio: '恩納村在住3年目。民泊清掃歴2年、丁寧な作業を心がけています。緊急対応可能です！',
    },
    updatedAt: Timestamp.now(),
  });
  console.log('✅ 山田太郎 プロフィール更新');

  // 2人目: 佐藤花子（新規追加）
  const crew2Id = 'DUMMY_TEST_crew_002';
  await db.collection('users').doc(crew2Id).set({
    uid: crew2Id,
    role: 'crew',
    stripeAccountId: 'acct_dummy_test_2',
    profile: {
      displayName: '佐藤 花子',
      lineId: 'dummy_crew_hanako',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=hanako&backgroundColor=ffdfbf',
      address_area: '沖縄県読谷村',
      phone: '090-9876-5432',
      bio: '読谷村から恩納村エリアをカバー。元ホテル清掃スタッフ。細かいところまでピカピカにします✨',
    },
    crew_capabilities: {
      can_emergency_response: true,
      can_restock_supplies: true,
      transportation: 'car',
    },
    stats: {
      rating_avg: 4.7,
      review_count: 15,
      jobs_completed: 32,
      cancel_count: 1,
    },
    isDummy: true,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  console.log('✅ 佐藤花子 新規追加');

  // 3人目: 比嘉健一（新規追加）
  const crew3Id = 'DUMMY_TEST_crew_003';
  await db.collection('users').doc(crew3Id).set({
    uid: crew3Id,
    role: 'crew',
    stripeAccountId: 'acct_dummy_test_3',
    profile: {
      displayName: '比嘉 健一',
      lineId: 'dummy_crew_kenichi',
      avatarUrl: 'https://api.dicebear.com/7.x/avataaars/svg?seed=kenichi&backgroundColor=c0aede',
      address_area: '沖縄県恩納村',
      phone: '090-5555-1234',
      bio: '地元恩納村出身。軽トラ持ちなので大型ゴミ回収も対応可能。朝7時から稼働OK！',
    },
    crew_capabilities: {
      can_emergency_response: true,
      can_restock_supplies: true,
      transportation: 'truck',
    },
    stats: {
      rating_avg: 4.9,
      review_count: 42,
      jobs_completed: 89,
      cancel_count: 0,
    },
    isDummy: true,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  console.log('✅ 比嘉健一 新規追加');

  // マッチ済み・進行中タスクにクルーを割り当て
  const crews = [crewId, crew2Id, crew3Id];
  const tasks = await db.collection('tasks')
    .where('isDummy', '==', true)
    .get();

  let matchedCount = 0;
  for (const doc of tasks.docs) {
    const data = doc.data();
    if (data.status === 'matched' || data.status === 'in_progress') {
      const crewToAssign = crews[matchedCount % crews.length];
      await doc.ref.update({
        assignedCrewId: crewToAssign,
      });
      matchedCount++;
    }
  }
  console.log(`\n✅ ${matchedCount} 件のタスクにクルー割り当て完了`);

  console.log('\n🎉 プロフィール更新完了！');
  console.log('\nマッチング済みタスクを確認すると、以下のクルーが表示されます:');
  console.log('  👤 山田太郎 - 恩納村在住、緊急対応可');
  console.log('  👤 佐藤花子 - 読谷村、元ホテル清掃');
  console.log('  👤 比嘉健一 - 地元出身、軽トラ持ち');
}

updateCrewProfiles().catch(console.error);
