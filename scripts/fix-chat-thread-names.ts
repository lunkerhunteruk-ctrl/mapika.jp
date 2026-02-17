/**
 * チャットスレッドの物件名修正スクリプト
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp({ projectId: 'mapika-487214' });
const db = getFirestore();

async function fixChatThreadNames() {
  console.log('🔧 Fixing chat thread property names...\n');

  // Get all chat threads with '物件名不明'
  const threadsSnapshot = await db.collection('chatThreads')
    .where('propertyName', '==', '物件名不明')
    .get();

  console.log(`Found ${threadsSnapshot.size} threads with '物件名不明'\n`);

  for (const threadDoc of threadsSnapshot.docs) {
    const thread = threadDoc.data();
    const taskId = thread.taskId;

    // Get task to find the property name
    const taskDoc = await db.collection('tasks').doc(taskId).get();
    if (!taskDoc.exists) {
      console.log(`❌ Task ${taskId} not found, skipping...`);
      continue;
    }

    const task = taskDoc.data();
    const propertyName = task?.propertyName || '物件';

    if (propertyName && propertyName !== '物件名不明') {
      console.log(`✅ Updating thread ${threadDoc.id}: "${propertyName}"`);
      await threadDoc.ref.update({ propertyName });
    } else {
      console.log(`⚠️ Task ${taskId} also has no propertyName, skipping...`);
    }
  }

  console.log('\n🎉 Done!');
}

fixChatThreadNames().catch(console.error);
