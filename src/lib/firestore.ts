/**
 * Firestore CRUD Operations
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
  GeoPoint,
  serverTimestamp,
  writeBatch,
  increment,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  User,
  Property,
  Task,
  Review,
  Notification,
  CreateInput,
  UpdateInput,
} from '@/types';

// ============================================
// Users
// ============================================

export async function getUser(uid: string): Promise<User | null> {
  const docRef = doc(db, 'users', uid);
  const docSnap = await getDoc(docRef);
  if (!docSnap.exists()) return null;
  return { uid: docSnap.id, ...docSnap.data() } as User;
}

export async function createUser(uid: string, data: Partial<User>): Promise<void> {
  const docRef = doc(db, 'users', uid);
  await setDoc(docRef, {
    uid,
    role: data.role || 'crew',
    stripeAccountId: null,
    profile: data.profile || {
      displayName: '',
      lineId: '',
      avatarUrl: '',
      address_area: '',
    },
    crew_capabilities: data.role === 'crew' ? {
      can_emergency_response: false,
      can_restock_supplies: false,
      transportation: 'public',
    } : null,
    stats: {
      rating_avg: 5.0,
      review_count: 0,
      jobs_completed: 0,
      cancel_count: 0,
    },
    creditBalance: {
      amount: 0,
      lastUpdatedAt: serverTimestamp(),
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function updateUser(uid: string, data: UpdateInput<User>): Promise<void> {
  const docRef = doc(db, 'users', uid);
  await updateDoc(docRef, {
    ...data,
    updatedAt: serverTimestamp(),
  });
}

export async function updateUserStats(
  uid: string,
  field: 'rating_avg' | 'review_count' | 'jobs_completed' | 'cancel_count',
  value: number
): Promise<void> {
  const docRef = doc(db, 'users', uid);
  await updateDoc(docRef, {
    [`stats.${field}`]: increment(value),
    updatedAt: serverTimestamp(),
  });
}

// ============================================
// Properties
// ============================================

export async function getProperty(id: string): Promise<Property | null> {
  const docRef = doc(db, 'properties', id);
  const docSnap = await getDoc(docRef);
  if (!docSnap.exists()) return null;
  return { id: docSnap.id, ...docSnap.data() } as Property;
}

export async function getPropertiesByHost(hostId: string): Promise<Property[]> {
  const q = query(
    collection(db, 'properties'),
    where('hostId', '==', hostId),
    orderBy('createdAt', 'desc')
  );
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Property[];
}

export async function createProperty(
  data: CreateInput<Property>
): Promise<string> {
  const docRef = doc(collection(db, 'properties'));
  await setDoc(docRef, {
    ...data,
    location: new GeoPoint(
      (data.location as any).latitude || 0,
      (data.location as any).longitude || 0
    ),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function updateProperty(
  id: string,
  data: UpdateInput<Property>
): Promise<void> {
  const docRef = doc(db, 'properties', id);
  const updateData = { ...data, updatedAt: serverTimestamp() } as Record<string, unknown>;

  if (data.location) {
    updateData.location = new GeoPoint(
      (data.location as any).latitude || 0,
      (data.location as any).longitude || 0
    );
  }

  await updateDoc(docRef, updateData as any);
}

export async function deleteProperty(id: string): Promise<void> {
  const docRef = doc(db, 'properties', id);
  await deleteDoc(docRef);
}

// ============================================
// Tasks
// ============================================

export async function getTask(id: string): Promise<Task | null> {
  const docRef = doc(db, 'tasks', id);
  const docSnap = await getDoc(docRef);
  if (!docSnap.exists()) return null;
  return { id: docSnap.id, ...docSnap.data() } as Task;
}

export async function createTask(data: {
  propertyId: string;
  hostId: string;
  geo: { lat: number; lng: number };
  scheduledDate: Date;
  checkoutTime: string;
  pricing: {
    model: 'fixed' | 'hourly';
    amount: number;
    estimated_hours?: number;
  };
  is_emergency?: boolean;
  notes?: string;
}): Promise<string> {
  const docRef = doc(collection(db, 'tasks'));
  await setDoc(docRef, {
    propertyId: data.propertyId,
    hostId: data.hostId,
    status: 'open',
    pricing: {
      model: data.pricing.model,
      amount: data.pricing.amount,
      currency: 'jpy',
      estimated_hours: data.pricing.estimated_hours || 0,
    },
    is_emergency: data.is_emergency || false,
    geo: new GeoPoint(data.geo.lat, data.geo.lng),
    assignedCrewId: null,
    matchedAt: null,
    scheduledDate: Timestamp.fromDate(data.scheduledDate),
    checkoutTime: data.checkoutTime,
    notes: data.notes || '',
    repostedCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function updateTask(
  id: string,
  data: UpdateInput<Task>
): Promise<void> {
  const docRef = doc(db, 'tasks', id);
  const updateData = { ...data, updatedAt: serverTimestamp() } as Record<string, unknown>;

  if (data.geo) {
    updateData.geo = new GeoPoint(
      (data.geo as any).lat || (data.geo as any).latitude || 0,
      (data.geo as any).lng || (data.geo as any).longitude || 0
    );
  }

  await updateDoc(docRef, updateData as any);
}

export async function startTask(taskId: string): Promise<void> {
  await updateTask(taskId, { status: 'in_progress' });
}

export async function submitTaskForReview(
  taskId: string,
  imageUrls: string[]
): Promise<void> {
  const docRef = doc(db, 'tasks', taskId);
  await updateDoc(docRef, {
    status: 'reviewing',
    'report.imageUrls': imageUrls,
    'report.submittedAt': serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// ============================================
// Reviews
// ============================================

export async function createReview(data: {
  taskId: string;
  fromUserId: string;
  toUserId: string;
  type: 'host_to_crew' | 'crew_to_host';
  metrics: {
    communication: 1 | 2 | 3 | 4 | 5;
    quality: 1 | 2 | 3 | 4 | 5;
    speed: 1 | 2 | 3 | 4 | 5;
  };
  comment: string;
}): Promise<string> {
  const batch = writeBatch(db);

  // レビューを作成
  const reviewRef = doc(collection(db, 'reviews'));
  batch.set(reviewRef, {
    ...data,
    createdAt: serverTimestamp(),
  });

  // 対象ユーザーの統計を更新
  const avgRating = (data.metrics.communication + data.metrics.quality + data.metrics.speed) / 3;
  const userRef = doc(db, 'users', data.toUserId);

  // 現在の統計を取得して新しい平均を計算
  const userDoc = await getDoc(userRef);
  if (userDoc.exists()) {
    const userData = userDoc.data();
    const currentAvg = userData.stats?.rating_avg || 5.0;
    const currentCount = userData.stats?.review_count || 0;
    const newAvg = ((currentAvg * currentCount) + avgRating) / (currentCount + 1);

    batch.update(userRef, {
      'stats.rating_avg': Math.round(newAvg * 10) / 10,
      'stats.review_count': increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return reviewRef.id;
}

export async function getReviewsForUser(userId: string): Promise<Review[]> {
  const q = query(
    collection(db, 'reviews'),
    where('toUserId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Review[];
}

export async function getReviewsForTask(taskId: string): Promise<Review[]> {
  const q = query(
    collection(db, 'reviews'),
    where('taskId', '==', taskId)
  );
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Review[];
}

// ============================================
// Notifications
// ============================================

export async function createNotification(data: {
  userId: string;
  type: Notification['type'];
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<string> {
  const docRef = doc(collection(db, 'notifications'));
  await setDoc(docRef, {
    ...data,
    read: false,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
}

export async function getNotifications(
  userId: string,
  unreadOnly: boolean = false
): Promise<Notification[]> {
  let q = query(
    collection(db, 'notifications'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );

  if (unreadOnly) {
    q = query(
      collection(db, 'notifications'),
      where('userId', '==', userId),
      where('read', '==', false),
      orderBy('createdAt', 'desc')
    );
  }

  const querySnapshot = await getDocs(q);
  return querySnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Notification[];
}

export async function markNotificationAsRead(id: string): Promise<void> {
  const docRef = doc(db, 'notifications', id);
  await updateDoc(docRef, { read: true });
}

export async function markAllNotificationsAsRead(userId: string): Promise<void> {
  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', userId),
    where('read', '==', false)
  );
  const querySnapshot = await getDocs(q);

  const batch = writeBatch(db);
  querySnapshot.docs.forEach((doc) => {
    batch.update(doc.ref, { read: true });
  });
  await batch.commit();
}

// ============================================
// Chat Messages
// ============================================

export async function sendChatMessage(data: {
  taskId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  type?: 'text' | 'image' | 'system';
  imageUrl?: string;
}): Promise<string> {
  const docRef = doc(collection(db, 'chats', data.taskId, 'messages'));
  await setDoc(docRef, {
    ...data,
    type: data.type || 'text',
    timestamp: serverTimestamp(),
  });
  return docRef.id;
}
