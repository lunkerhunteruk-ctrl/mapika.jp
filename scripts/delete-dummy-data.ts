/**
 * ダミーデータ削除スクリプト
 * isDummy: true のデータを全て削除
 *
 * 実行: npx ts-node scripts/delete-dummy-data.ts
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

// Firebase Admin初期化
initializeApp({
  projectId: 'mapika-487214',
});

const db = getFirestore();

async function deleteDummyData() {
  console.log('🗑️  ダミーデータ削除開始...\n');

  const collections = ['users', 'properties', 'tasks'];
  let totalDeleted = 0;

  for (const collectionName of collections) {
    const snapshot = await db
      .collection(collectionName)
      .where('isDummy', '==', true)
      .get();

    if (snapshot.empty) {
      console.log(`${collectionName}: 削除対象なし`);
      continue;
    }

    const batch = db.batch();
    snapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
    });

    await batch.commit();
    console.log(`✅ ${collectionName}: ${snapshot.size}件削除`);
    totalDeleted += snapshot.size;
  }

  console.log(`\n🎉 合計 ${totalDeleted} 件のダミーデータを削除しました`);
}

deleteDummyData().catch(console.error);
