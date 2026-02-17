const admin = require('firebase-admin');
const serviceAccount = require('./firebase-admin-key.json');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

const db = admin.firestore();

async function checkTasks() {
  const tasksSnapshot = await db.collection('tasks').get();
  
  console.log('=== All Tasks ===');
  console.log('Total tasks:', tasksSnapshot.size);
  console.log('');
  
  const statusCounts = {};
  const problemTasks = [];
  
  tasksSnapshot.docs.forEach(doc => {
    const data = doc.data();
    const status = data.status || 'unknown';
    statusCounts[status] = (statusCounts[status] || 0) + 1;
    
    // Check for open/matched tasks
    if (status === 'open' || status === 'matched') {
      problemTasks.push({
        id: doc.id,
        status,
        propertyId: data.propertyId,
        hostId: data.hostId,
        scheduledDate: data.scheduledDate,
        pricing: data.pricing,
      });
    }
  });
  
  console.log('Status counts:', statusCounts);
  console.log('');
  
  if (problemTasks.length > 0) {
    console.log('=== Open/Matched Tasks (potential issues) ===');
    problemTasks.forEach(task => {
      console.log('Task ID:', task.id);
      console.log('  Status:', task.status);
      console.log('  Property ID:', task.propertyId);
      console.log('  Host ID:', task.hostId);
      console.log('  Scheduled Date:', task.scheduledDate ? new Date(task.scheduledDate._seconds * 1000) : 'null');
      console.log('  Pricing:', task.pricing);
      console.log('');
    });
  }
}

checkTasks().then(() => process.exit(0)).catch(e => {
  console.error(e);
  process.exit(1);
});
