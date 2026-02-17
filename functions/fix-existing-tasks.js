const admin = require('firebase-admin');

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: 'mapika-487214'
});

const db = admin.firestore();

async function fixTasks() {
  console.log('既存タスクを修正中...\n');

  const tasksSnapshot = await db.collection('tasks').get();

  console.log(`${tasksSnapshot.size}件のタスクを確認中...`);

  let fixed = 0;
  const batch = db.batch();

  for (const doc of tasksSnapshot.docs) {
    const data = doc.data();
    const updates = {};

    // priceRating が欠けている場合は計算して追加
    if (!data.priceRating) {
      let priceRating = 3;
      if (data.marketAverage && data.marketAverage > 0 && data.pricing && data.pricing.amount) {
        const ratio = data.pricing.amount / data.marketAverage;
        if (ratio >= 1.3) priceRating = 5;
        else if (ratio >= 1.1) priceRating = 4;
        else if (ratio >= 0.9) priceRating = 3;
        else if (ratio >= 0.7) priceRating = 2;
        else priceRating = 1;
      }
      updates.priceRating = priceRating;
    }

    // assignedCrewId が欠けている場合は null を設定
    if (data.assignedCrewId === undefined) {
      updates.assignedCrewId = null;
    }

    // matchedAt が欠けている場合は null を設定
    if (data.matchedAt === undefined) {
      updates.matchedAt = null;
    }

    if (Object.keys(updates).length > 0) {
      batch.update(doc.ref, updates);
      fixed++;
      console.log(`  ${doc.id}: ${Object.keys(updates).join(', ')} を追加`);
    }
  }

  if (fixed > 0) {
    await batch.commit();
    console.log(`\n✅ ${fixed}件のタスクを修正しました`);
  } else {
    console.log('\n✓ 修正が必要なタスクはありません');
  }
}

fixTasks()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('エラー:', error);
    process.exit(1);
  });
