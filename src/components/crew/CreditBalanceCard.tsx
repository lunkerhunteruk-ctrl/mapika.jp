import { useState, useEffect, useCallback } from 'react';
import { doc, onSnapshot, collection, query, where, orderBy, limit, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { CreditTransaction } from '@/types/schema';

interface CreditBalanceCardProps {
  userId: string;
  showHistory?: boolean;
}

// 相対時間表示
function formatRelativeTime(timestamp: Timestamp): string {
  const now = new Date();
  const date = timestamp.toDate();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 1) return 'たった今';
  if (diffMins < 60) return `${diffMins}分前`;
  if (diffHours < 24) return `${diffHours}時間前`;
  if (diffDays < 7) return `${diffDays}日前`;
  return date.toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' });
}

export function CreditBalanceCard({ userId, showHistory = true }: CreditBalanceCardProps) {
  const [creditBalance, setCreditBalance] = useState(0);
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [showTransactions, setShowTransactions] = useState(false);
  const [loading, setLoading] = useState(true);

  // クレジット残高をリアルタイムで取得
  useEffect(() => {
    if (!userId) return;

    const userRef = doc(db, 'users', userId);
    const unsubscribe = onSnapshot(userRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        setCreditBalance(data.creditBalance?.amount || 0);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [userId]);

  // 取引履歴を取得
  useEffect(() => {
    if (!userId || !showHistory) return;

    const q = query(
      collection(db, 'creditTransactions'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(10)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const txns: CreditTransaction[] = [];
      snapshot.forEach((doc) => {
        txns.push({ id: doc.id, ...doc.data() } as CreditTransaction);
      });
      setTransactions(txns);
    });

    return () => unsubscribe();
  }, [userId, showHistory]);

  const toggleTransactions = useCallback(() => {
    setShowTransactions(!showTransactions);
  }, [showTransactions]);

  if (loading) {
    return (
      <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-xl p-4 text-white animate-pulse">
        <div className="h-6 bg-white/20 rounded w-24 mb-2"></div>
        <div className="h-10 bg-white/20 rounded w-32"></div>
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-xl overflow-hidden">
      {/* メインカード */}
      <div className="p-4 text-white">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-emerald-100 text-sm flex items-center gap-1">
              <span>💰</span>
              クレジット残高
            </p>
            <p className="text-3xl font-bold mt-1">
              ¥{creditBalance.toLocaleString()}
            </p>
          </div>
          {creditBalance > 0 && (
            <div className="text-right">
              <p className="text-emerald-100 text-xs">次回の仕事で使える</p>
              <p className="text-sm font-medium">最大10%割引</p>
            </div>
          )}
        </div>

        {/* 使い方説明 */}
        {creditBalance > 0 && (
          <div className="mt-3 bg-white/10 rounded-lg p-3 text-sm">
            <p className="text-emerald-100">
              例: ¥10,000の仕事 → 最大¥1,000使用可能
            </p>
            <p className="text-emerald-100 mt-1">
              → 受取額: ¥8,000 + ¥1,000 = <span className="font-bold text-white">¥9,000</span>
            </p>
          </div>
        )}

        {/* 紹介で獲得メッセージ */}
        {creditBalance === 0 && (
          <div className="mt-3 bg-white/10 rounded-lg p-3 text-sm text-emerald-100">
            友達を紹介すると<span className="font-bold text-white">¥2,000</span>のクレジットがもらえます！
          </div>
        )}
      </div>

      {/* 取引履歴セクション */}
      {showHistory && transactions.length > 0 && (
        <div className="border-t border-emerald-400/30">
          <button
            onClick={toggleTransactions}
            className="w-full px-4 py-3 flex items-center justify-between text-white hover:bg-white/5 transition-colors"
          >
            <span className="text-sm">取引履歴</span>
            <svg
              className={`w-4 h-4 transition-transform ${showTransactions ? 'rotate-180' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {showTransactions && (
            <div className="bg-white max-h-64 overflow-y-auto">
              {transactions.map((txn) => (
                <div
                  key={txn.id}
                  className="px-4 py-3 border-b border-gray-100 flex items-center justify-between"
                >
                  <div>
                    <p className="text-sm font-medium text-gray-800">
                      {txn.description}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {formatRelativeTime(txn.createdAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`font-bold ${txn.amount >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                      {txn.amount >= 0 ? '+' : ''}¥{Math.abs(txn.amount).toLocaleString()}
                    </p>
                    <p className="text-xs text-gray-400">
                      残高: ¥{txn.balanceAfter.toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
