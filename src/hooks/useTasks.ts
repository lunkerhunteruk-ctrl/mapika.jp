import { useState, useEffect } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  orderBy,
  QueryConstraint,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { TaskStatus, TaskForMap } from '@/types';

interface UseTasksOptions {
  status?: TaskStatus | TaskStatus[];
  hostId?: string;
  crewId?: string;
  excludeCancelled?: boolean;
}

interface UseTasksReturn {
  tasks: TaskForMap[];
  loading: boolean;
  error: Error | null;
  refresh: () => void;
}

/**
 * Firestoreのtasksコレクションをリアルタイム購読するカスタムフック
 */
export function useTasks(options: UseTasksOptions = {}): UseTasksReturn {
  const [tasks, setTasks] = useState<TaskForMap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = () => setRefreshKey((k) => k + 1);

  useEffect(() => {
    const constraints: QueryConstraint[] = [];

    // ステータスフィルター
    if (options.status) {
      if (Array.isArray(options.status)) {
        constraints.push(where('status', 'in', options.status));
      } else {
        constraints.push(where('status', '==', options.status));
      }
    } else if (options.excludeCancelled) {
      // キャンセル済みを除外
      constraints.push(where('status', 'not-in', ['cancelled']));
    }

    // ホストIDフィルター
    if (options.hostId) {
      constraints.push(where('hostId', '==', options.hostId));
    }

    // CrewIDフィルター
    if (options.crewId) {
      constraints.push(where('assignedCrewId', '==', options.crewId));
    }

    // 作成日順でソート
    constraints.push(orderBy('createdAt', 'desc'));

    const q = query(collection(db, 'tasks'), ...constraints);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const taskList: TaskForMap[] = snapshot.docs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            propertyId: data.propertyId,
            hostId: data.hostId,
            status: data.status,
            pricing: {
              model: data.pricing?.model || 'fixed',
              amount: data.pricing?.amount || 0,
              currency: data.pricing?.currency || 'jpy',
              estimated_hours: data.pricing?.estimated_hours,
            },
            payment: data.payment,
            is_emergency: data.is_emergency || false,
            geo: {
              lat: data.geo?.latitude || 0,
              lng: data.geo?.longitude || 0,
            },
            assignedCrewId: data.assignedCrewId,
            matchedAt: data.matchedAt,
            scheduledDate: data.scheduledDate,
            checkoutTime: data.checkoutTime,
            notes: data.notes,
            cancelInfo: data.cancelInfo,
            repostedCount: data.repostedCount || 0,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          } as TaskForMap;
        });

        setTasks(taskList);
        setLoading(false);
      },
      (err) => {
        console.error('[useTasks] Error:', err);
        setError(err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [options.status, options.hostId, options.crewId, options.excludeCancelled, refreshKey]);

  return { tasks, loading, error, refresh };
}

/**
 * 募集中のタスクのみを取得するフック（Crew向け）
 */
export function useOpenTasks(): UseTasksReturn {
  return useTasks({ status: 'open' });
}

/**
 * 特定ホストのタスクを取得するフック
 */
export function useHostTasks(hostId: string): UseTasksReturn {
  return useTasks({ hostId, excludeCancelled: true });
}

/**
 * 特定Crewの担当タスクを取得するフック
 */
export function useCrewTasks(crewId: string): UseTasksReturn {
  return useTasks({ crewId, excludeCancelled: true });
}

/**
 * アクティブなタスク（マッチング済み・作業中）を取得
 */
export function useActiveTasks(userId: string, role: 'crew' | 'host'): UseTasksReturn {
  if (role === 'crew') {
    return useTasks({
      crewId: userId,
      status: ['matched', 'in_progress', 'reviewing'],
    });
  }
  return useTasks({
    hostId: userId,
    status: ['matched', 'in_progress', 'reviewing'],
  });
}
