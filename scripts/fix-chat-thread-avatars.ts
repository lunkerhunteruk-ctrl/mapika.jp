/**
 * チャットスレッドにホスト情報追加
 */

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp({ projectId: 'mapika-487214' });
const db = getFirestore();

async function fixChatThreadAvatars() {
  console.log('🔧 Adding host info to chat threads...\n');

  // Get all chat threads
  const threadsSnapshot = await db.collection('chatThreads').get();

  console.log(`Found ${threadsSnapshot.size} threads\n`);

  for (const threadDoc of threadsSnapshot.docs) {
    const thread = threadDoc.data();
    
    // Skip if hostAvatar already exists
    if (thread.hostAvatar !== undefined) {
      console.log(`⏭️  Thread ${threadDoc.id} already has hostAvatar, skipping...`);
      continue;
    }

    const hostId = thread.hostId;
    if (!hostId) {
      console.log(`❌ Thread ${threadDoc.id} has no hostId, skipping...`);
      continue;
    }

    // Get host user info
    const hostDoc = await db.collection('users').doc(hostId).get();
    if (!hostDoc.exists) {
      console.log(`❌ Host ${hostId} not found, skipping...`);
      continue;
    }

    const host = hostDoc.data();
    const hostName = host?.profile?.displayName || 'オーナー';
    const hostAvatar = host?.profile?.pictureUrl || host?.profile?.avatarUrl || null;

    console.log(`✅ Updating thread ${threadDoc.id}: hostName=${hostName}, hasAvatar=${!!hostAvatar}`);
    await threadDoc.ref.update({ 
      hostName,
      hostAvatar 
    });
  }

  console.log('\n🎉 Done!');
}

fixChatThreadAvatars().catch(console.error);
