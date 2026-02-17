# LIFF + Firebase認証 - LINE内ブラウザでの問題と解決策

## 問題

LINE内ブラウザ（LIFF）でFirebase認証を行う際、以下の問題が発生する：

1. **`httpsCallable`が応答を返さない**
   - Cloud Functionはサーバー側で正常に実行される
   - しかしクライアントに応答が届かない（ハング状態）

2. **`signInWithCustomToken`がタイムアウトする**
   - カスタムトークンは正常に生成される（771文字のJWT）
   - しかし`signInWithCustomToken(auth, token)`が完了しない

## 原因

LINE内ブラウザの制限により、Firebase SDKの一部機能が正常に動作しない。
具体的には、Firebase SDKが使用するWebSocket接続やlong-pollingがブロックされている可能性がある。

## 解決策

Firebase SDKの代わりに**REST APIを直接使用**する。

### 1. Cloud Function呼び出し（httpsCallableの代替）

```typescript
// NG: LINE内ブラウザで動作しない
const functions = getFunctions(undefined, 'asia-northeast1');
const createFirebaseToken = httpsCallable(functions, 'createFirebaseToken');
const result = await createFirebaseToken({ ... });

// OK: fetchを直接使用
const response = await fetch(
  'https://asia-northeast1-PROJECT_ID.cloudfunctions.net/createFirebaseToken',
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: {
        liffUserId: userProfile.userId,
        displayName: userProfile.displayName,
        pictureUrl: userProfile.pictureUrl,
      }
    }),
  }
);
const result = await response.json();
const token = result.result?.token || result.token;
```

### 2. Firebase認証（signInWithCustomTokenの代替）

```typescript
// NG: LINE内ブラウザでタイムアウトする
await signInWithCustomToken(auth, token);

// OK: REST APIを直接使用
const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
const signInResponse = await fetch(
  `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: token,
      returnSecureToken: true,
    }),
  }
);

const signInResult = await signInResponse.json();
// signInResult.idToken, signInResult.refreshToken が取得できる

// SDKの状態も更新（バックグラウンドで試行、失敗しても問題なし）
signInWithCustomToken(auth, token).catch(() => {});
```

## 完全なコード例

```typescript
const signInWithLiffProfile = async (userProfile: UserProfile) => {
  try {
    // 1. Cloud Functionでカスタムトークンを取得
    const response = await fetch(
      'https://asia-northeast1-PROJECT_ID.cloudfunctions.net/createFirebaseToken',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            liffUserId: userProfile.userId,
            displayName: userProfile.displayName,
            pictureUrl: userProfile.pictureUrl,
          }
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const result = await response.json();
    const token = result.result?.token || result.token;

    if (!token) {
      throw new Error('Empty token');
    }

    // 2. REST APIでFirebase認証
    const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
    const signInResponse = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token,
          returnSecureToken: true,
        }),
      }
    );

    if (!signInResponse.ok) {
      const errorData = await signInResponse.json();
      throw new Error(`SignIn failed: ${JSON.stringify(errorData)}`);
    }

    const signInResult = await signInResponse.json();

    // 3. SDKの状態更新を試行（任意）
    if (signInResult.idToken) {
      signInWithCustomToken(auth, token).catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    console.log('認証完了！');
  } catch (error) {
    console.error('認証エラー:', error);
    throw error;
  }
};
```

## デバッグTips

LINE内ブラウザではコンソールが見えないため、以下の方法でデバッグする：

1. **画面にデバッグメッセージを表示**
```typescript
const [debugMessages, setDebugMessages] = useState<string[]>([]);
const addDebugMsg = (msg: string) => {
  setDebugMessages(prev => [...prev.slice(-9), `${new Date().toLocaleTimeString()}: ${msg}`]);
};

// JSX内に表示
{debugMessages.length > 0 && (
  <div className="fixed top-20 left-2 right-2 z-[9999] bg-black/80 text-green-400 text-xs p-2 rounded">
    {debugMessages.map((msg, i) => <div key={i}>{msg}</div>)}
  </div>
)}
```

2. **Firestoreにログを書き込む**（認証後のみ動作）

3. **Cloud Functionsのログを確認**
```bash
firebase functions:log -n 50
```

## 注意事項

- REST APIを使用する場合、Firebase API Keyが必要（環境変数で管理）
- Firestoreのセキュリティルールは引き続き動作する
- `liff.init()`自体も不安定な場合があるため、リトライロジックを実装推奨

## 関連リンク

- [Firebase Auth REST API](https://firebase.google.com/docs/reference/rest/auth)
- [LIFF Documentation](https://developers.line.biz/ja/docs/liff/)
- [Identity Toolkit API](https://cloud.google.com/identity-platform/docs/reference/rest)

---
作成日: 2026-02-16
問題発生環境: iOS LINE内ブラウザ (LIFF)
