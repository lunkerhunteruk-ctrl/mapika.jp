# Schedule Management System - Implementation Plan

## 概要 (Overview)

オーナーが複数物件を効率的に管理できるスケジュール管理システムの再構築プランです。
iCal自動連動、手動スケジューリング、クルー写真レポート、AI評価を統合した「しっかりした骨組み」を構築し、段階的に機能追加できる構造を目指します。

## 現状分析 (Current State Analysis)

### 既存の実装状況

**データ構造 (85%完成)**
- `src/types/schema.ts`: 包括的な型定義が完了
  - Task (draft→open→matched→in_progress→reviewing→completed workflow)
  - Reservation (iCal連動)
  - CleaningPhoto (写真レポート)
  - AIAnalysisResult (AI評価結果)
  - IssueReport (問題報告)

**Cloud Functions (80%完成)**
- `functions/src/index.ts`:
  - `syncAirbnbCalendar`: 6時間ごとのiCal自動同期 ✓
  - `manualSyncIcal`: 手動同期用callable関数 ✓
  - `createDraftCleaningTask`: draft taskの自動生成 ✓
  - `analyzeCleaningReport`: Vertex AI (Gemini 2.0 Flash Lite)による写真評価 ✓

**UI コンポーネント (60%完成)**
- `src/components/host/ScheduleView.tsx`: 398行、4フィルターモード実装済み
- `src/components/host/CalendarView.tsx`: 277行、月間カレンダー実装済み
- しかし、6タブ構成で白画面問題が発生

### 根本的な問題

1. **タブ構成の不具合**: 4タブ→6タブへの拡張で表示が破綻
2. **データフローの未整理**: iCal→draft→publishの自動化が不完全
3. **コンポーネント間の連携不足**: カレンダー↔スケジュール↔タスク詳細の遷移が未実装
4. **レイアウトの脆弱性**: `flex-1` → `h-screen` 等の場当たり的修正で根本解決せず

## アーキテクチャ設計 (Architecture Design)

### 1. 新タブ構成 (5タブ → 効率的な情報設計)

**オーナービュー:**
```
1. 📅 カレンダー (Calendar) - 全体俯瞰
2. 📋 スケジュール (Schedule) - 詳細管理
3. 🗺️ マップ (Map) - 地理的配置
4. 🏠 物件 (Properties) - 物件管理
5. ⚡ 進行中 (Active) - 現在のタスク
```

**クルービュー (変更なし):**
```
1. 🗺️ マップ
2. 📋 応募済み
3. 👤 プロフィール
```

### 2. データフロー設計

```
[iCal URL]
    ↓ (6時間ごと or 手動同期)
[Cloud Function: syncAirbnbCalendar]
    ↓
[Reservations Collection] ← チェックイン/アウト日時
    ↓
[Cloud Function: createDraftCleaningTask]
    ↓ (チェックアウト日に基づき自動生成)
[Tasks Collection: status='draft']
    ↓ (オーナーが確認→公開)
[Tasks Collection: status='open']
    ↓ (クルーが応募→マッチング)
[Tasks Collection: status='matched']
    ↓ (クルー到着→写真アップロード)
[CleaningPhotos Collection]
    ↓ (作業完了→AI評価)
[Cloud Function: analyzeCleaningReport]
    ↓
[AIAnalysisResults Collection]
    ↓
[Tasks Collection: status='completed']
```

### 3. コンポーネント階層設計

```
UnifiedApp.tsx
├── [カレンダータブ]
│   └── CalendarView.tsx (再設計)
│       ├── MonthGrid (月間表示)
│       ├── EventIndicators (予約・清掃・draft表示)
│       └── → onClick → DayDetailModal
│           ├── ReservationCard[]
│           ├── TaskCard[] (draft/open/matched/in_progress)
│           └── → onClick → TaskDetailDrawer
│
├── [スケジュールタブ]
│   └── ScheduleView.tsx (再設計)
│       ├── FilterBar (全て/draft/募集中/進行中)
│       ├── TimelineList (時系列表示)
│       │   ├── PropertyGrouping (物件ごとにグループ化)
│       │   └── TaskCard (クルー情報・時刻・ステータス)
│       └── → onClick → TaskDetailDrawer
│
├── [マップタブ]
│   └── MapView (既存、変更なし)
│
├── [物件タブ]
│   └── PropertiesView.tsx (再設計)
│       ├── PropertyCard[] (写真・名前・住所)
│       ├── iCalSyncButton (手動同期)
│       └── → onClick → PropertyDetailModal
│           ├── iCalURL設定
│           ├── 直近の予約一覧
│           └── draft task一覧 + 公開ボタン
│
└── [進行中タブ]
    └── ActiveTasksView (既存、変更なし)

共通コンポーネント:
├── TaskDetailDrawer.tsx (既存、拡張)
│   ├── ステータス表示
│   ├── クルー情報
│   ├── 写真レポート表示 (CleaningPhotos)
│   ├── AI評価結果表示 (AIAnalysisResults)
│   └── 問題報告表示 (IssueReports)
│
├── DayDetailModal.tsx (新規)
│   ├── 選択日の予約一覧
│   └── 選択日のタスク一覧
│
└── PhotoReportViewer.tsx (新規)
    ├── エリア別写真グリッド
    ├── AI評価スコア表示
    └── 問題検出ハイライト
```

### 4. レイアウト戦略

**問題の原因:** 動的高さ計算の失敗、flex-1の誤用、タブ増加による再レンダリング負荷

**解決策:**
```tsx
// UnifiedApp.tsx - 固定高さ戦略
<div className="h-screen flex flex-col">
  {/* ヘッダー: 固定高さ */}
  <header className="h-14 shrink-0">{...}</header>

  {/* タブバー: 固定高さ */}
  <nav className="h-12 shrink-0">{...}</nav>

  {/* コンテンツエリア: 残り全体を使用 */}
  <main className="flex-1 overflow-hidden">
    {hostViewMode === 'calendar' && (
      <div className="h-full w-full">
        <CalendarView {...} />
      </div>
    )}
    {hostViewMode === 'schedule' && (
      <div className="h-full w-full">
        <ScheduleView {...} />
      </div>
    )}
    {/* ... 他のタブ */}
  </main>
</div>

// 各ビューコンポーネント内部
// CalendarView.tsx / ScheduleView.tsx
<div className="h-full w-full flex flex-col">
  <header className="shrink-0">{/* 固定ヘッダー */}</header>
  <div className="flex-1 overflow-y-auto">{/* スクロール可能コンテンツ */}</div>
  <footer className="shrink-0">{/* 固定フッター */}</footer>
</div>
```

## 実装フェーズ (Implementation Phases)

### Phase 1: レイアウト基盤の再構築 (2時間)

**目的:** 白画面問題の根本解決、タブ切り替えの安定化

**ファイル:**
- `src/pages/UnifiedApp.tsx`
- `src/components/host/CalendarView.tsx`
- `src/components/host/ScheduleView.tsx`
- `src/components/host/PropertiesView.tsx`

**作業内容:**
1. UnifiedApp.tsx の高さ計算をh-screen固定戦略に変更
2. 各ビューコンポーネントを `h-full w-full flex flex-col` パターンに統一
3. タブ切り替え時の条件分岐を最適化 (React.memo活用)
4. CSS Grid/Flexboxの適切な使い分け

**検証:**
- 6タブすべてで正常表示
- タブ切り替え時のちらつきなし
- スクロール動作が滑らか

### Phase 2: CalendarView の完全実装 (3時間)

**目的:** 全物件の予約・清掃状況を一目で把握できるカレンダー

**ファイル:**
- `src/components/host/CalendarView.tsx` (全面書き直し)
- `src/components/host/DayDetailModal.tsx` (新規作成)

**作業内容:**
1. 月間カレンダーグリッド (既存の42日生成ロジック維持)
2. 各日付セルに表示:
   - 予約数 (青ドット)
   - 公開中清掃タスク数 (緑ドット)
   - draft清掃タスク数 (オレンジドット)
   - 完了済み清掃タスク数 (グレーチェック)
3. 日付クリック → DayDetailModal表示
   - その日の予約一覧 (物件名、ゲスト名、チェックイン/アウト)
   - その日のタスク一覧 (物件名、ステータス、クルー名)
   - タスクカードクリック → TaskDetailDrawer表示
4. 予約とタスクの紐付け表示 (checkOut日の清掃タスク)

**検証:**
- 複数物件の予約が正しくカレンダーに表示
- draft taskが視覚的に区別可能
- 日付クリックでモーダルが開く

### Phase 3: ScheduleView の時系列表示実装 (3時間)

**目的:** 時間軸でのタスク管理、draft→openの公開フロー

**ファイル:**
- `src/components/host/ScheduleView.tsx` (大幅改修)

**作業内容:**
1. フィルターバー拡張:
   - 全て / draft / 募集中 / 進行中 / 完了
   - 日付範囲選択 (今日から7日間 / 30日間 / すべて)
   - 物件フィルター (複数選択可能)
2. タイムライン表示:
   - 日付セクション区切り (今日、明日、3日後...)
   - 物件ごとにグループ化
   - 各タスクカードに表示:
     - 清掃予定時刻 (scheduledDate + cleaningStartTime)
     - クルー情報 (名前、アバター、評価)
     - ステータスバッジ (色分け)
     - 報酬額
3. draft task専用UI:
   - 一括公開ボタン
   - 個別編集ボタン (時刻・報酬調整)
   - 削除ボタン (誤生成時)
4. タスクカードクリック → TaskDetailDrawer表示

**検証:**
- draftタスクの公開が正常動作
- フィルター切り替えが高速
- 時系列順ソートが正確

### Phase 4: 物件管理とiCal同期UI (2時間)

**目的:** 各物件のiCal URL管理と手動同期

**ファイル:**
- `src/components/host/PropertiesView.tsx` (既存改修)
- `src/lib/functions.ts` (manualSyncIcal呼び出し)

**作業内容:**
1. 物件カード表示:
   - 写真 (6枚グリッド)
   - 名前、住所
   - 最終同期日時
   - iCal同期ボタン
2. 物件詳細モーダル:
   - iCal URL入力フィールド
   - 同期設定 (自動同期ON/OFF)
   - defaultCheckoutTime設定
   - requires_photo_report設定
3. 同期ボタン実装:
   - manualSyncIcal関数呼び出し
   - ローディング状態表示
   - 成功/失敗トースト表示
   - 同期後のdraft task数表示
4. draft task一覧:
   - 物件ごとのdraftタスク表示
   - 一括公開ボタン

**検証:**
- iCal URLの保存・更新が正常動作
- 手動同期でReservationsが更新
- draft taskが自動生成

### Phase 5: TaskDetailDrawer 拡張 (写真レポート・AI評価) (3時間)

**目的:** クルーの作業進捗と品質評価の可視化

**ファイル:**
- `src/components/TaskDetailDrawer.tsx` (既存拡張)
- `src/components/PhotoReportViewer.tsx` (新規作成)

**作業内容:**
1. ステータスタイムライン表示:
   - draft作成日時
   - open公開日時
   - matched日時 (クルー名)
   - in_progress開始日時 (到着写真リンク)
   - reviewing開始日時 (完了写真枚数)
   - completed日時 (AI評価スコア)
2. 写真レポートセクション:
   - エリア別タブ (浴室、キッチン、リビング、寝室...)
   - 各エリアの写真グリッド表示
   - 拡大表示モーダル
   - AI分析結果オーバーレイ (問題検出箇所をハイライト)
3. AI評価結果セクション:
   - 総合スコア (0-100)
   - エリア別スコア
   - 検出された問題点リスト
   - 改善提案
4. 問題報告セクション:
   - クルーが報告した問題 (設備故障、破損等)
   - カテゴリー別表示
   - 深刻度バッジ
   - オーナーコメント入力欄

**検証:**
- CleaningPhotosが正しくエリア別表示
- AIAnalysisResultsが連動表示
- IssueReportsが一覧表示

### Phase 6: クルー側写真レポート機能 (2時間)

**目的:** クルーが現場で簡単に写真アップロード

**ファイル:**
- `src/pages/UnifiedApp.tsx` (crew側)
- `src/components/crew/PhotoUploadView.tsx` (新規作成)

**作業内容:**
1. タスク詳細に「写真をアップロード」ボタン追加
2. PhotoUploadView:
   - エリア選択UI (浴室、キッチン等)
   - カメラ起動ボタン (input type="file" accept="image/*" capture="environment")
   - 撮影済み写真プレビュー
   - 位置情報取得 (Geolocation API)
   - アップロードボタン → Firebase Storage → CleaningPhotos Collection
3. ステータス自動更新:
   - 初回写真アップロード時 → status='in_progress'
   - 全エリア撮影完了 → 「完了報告」ボタン表示 → status='reviewing'
4. AI評価トリガー:
   - status='reviewing'になったら自動でanalyzeCleaningReport呼び出し

**検証:**
- スマホカメラで撮影→アップロードが正常動作
- 位置情報が正しく保存
- ステータスが自動遷移

### Phase 7: 統合テストとデバッグ (2時間)

**目的:** 全体フローの動作確認

**テストシナリオ:**
1. iCal URLを設定 → 手動同期 → Reservations作成確認
2. draft task自動生成確認 → カレンダー・スケジュールビューで表示確認
3. draft task公開 → status='open'確認
4. クルーが応募 → status='matched'確認
5. クルーが写真アップロード → status='in_progress'確認
6. クルーが完了報告 → AI評価 → status='completed'確認
7. オーナーがTaskDetailDrawerで写真・評価確認

**検証項目:**
- 全タブで白画面なし
- データのリアルタイム更新 (Firestore listeners)
- エラーハンドリング (ネットワークエラー、権限エラー)
- ローディング状態の適切な表示
- トースト通知の適切なタイミング

## クリティカルファイル一覧

### 変更が必要なファイル

1. **src/pages/UnifiedApp.tsx** (Phase 1, 6)
   - タブ構成の再設計
   - レイアウト戦略の変更
   - Firestoreリスナーの最適化

2. **src/components/host/CalendarView.tsx** (Phase 2)
   - 全面書き直し
   - DayDetailModalとの連携

3. **src/components/host/ScheduleView.tsx** (Phase 3)
   - フィルター機能の拡張
   - タイムライン表示の実装

4. **src/components/host/PropertiesView.tsx** (Phase 4)
   - iCal同期UIの追加
   - draft task一覧の表示

5. **src/components/TaskDetailDrawer.tsx** (Phase 5)
   - 写真レポートセクション追加
   - AI評価結果表示

### 新規作成が必要なファイル

1. **src/components/host/DayDetailModal.tsx** (Phase 2)
   - カレンダー日付クリック時のモーダル

2. **src/components/PhotoReportViewer.tsx** (Phase 5)
   - エリア別写真表示コンポーネント

3. **src/components/crew/PhotoUploadView.tsx** (Phase 6)
   - クルー用写真アップロードUI

### 変更不要 (既に完成)

- `src/types/schema.ts` (型定義は完璧)
- `functions/src/index.ts` (Cloud Functionsは動作中)
- `firestore.rules` (セキュリティルール適切)

## 検証計画 (End-to-End Verification)

### 開発環境での確認

1. **ローカル起動:**
   ```bash
   cd /Users/mari/Desktop/mapika.jp
   npm run dev
   ```

2. **Firestore Emulatorでのテスト:**
   ```bash
   firebase emulators:start --only firestore
   ```

3. **各フェーズごとの確認:**
   - Phase 1: 全タブクリック → 白画面なし
   - Phase 2: カレンダー表示 → 日付クリック → モーダル表示
   - Phase 3: スケジュール表示 → フィルター切り替え
   - Phase 4: 物件タブ → iCal同期ボタン → draft task生成
   - Phase 5: TaskDetailDrawer → 写真・AI評価表示
   - Phase 6: クルー側 → 写真アップロード → ステータス変化
   - Phase 7: 全体フロー通し

### 本番デプロイ前確認

1. **TypeScriptコンパイルエラーなし:**
   ```bash
   npm run build
   ```

2. **Firestore Rulesデプロイ:**
   ```bash
   firebase deploy --only firestore:rules
   ```

3. **Cloud Functionsデプロイ:**
   ```bash
   firebase deploy --only functions
   ```

4. **Xserverへのデプロイ:**
   ```bash
   cd ~/Desktop/SSH
   # SSH接続してdist/をアップロード
   ```

5. **本番環境テスト:**
   - 実際のiCal URL (Airbnb等)でテスト
   - 実機スマホでクルー側動作確認
   - 複数物件での動作確認

## リスクと対策

### リスク1: レイアウト崩れの再発

**対策:**
- 厳格なh-screen固定戦略の徹底
- 各コンポーネントでStorybook導入 (将来)
- Tailwind Playgroundでレイアウト事前検証

### リスク2: Firestoreリスナーの過剰発火

**対策:**
- useMemoで計算結果をキャッシュ
- React.memoでコンポーネント再レンダリング抑制
- onSnapshotのクリーンアップを確実に実行

### リスク3: 写真アップロードの失敗

**対策:**
- リトライロジック実装
- ローカルキャッシュ (失敗時に再送)
- エラーメッセージの詳細化

### リスク4: AI評価の遅延・失敗

**対策:**
- Vertex AI呼び出しのタイムアウト設定 (30秒)
- 評価失敗時も手動承認可能にする
- 評価結果をキャッシュ (再評価不要)

## 成功基準

✅ **Phase 1完了時:**
- 6タブすべてで白画面なし
- タブ切り替えが1秒以内

✅ **Phase 2完了時:**
- カレンダーに予約とタスクが正しく表示
- 日付クリックでモーダル表示

✅ **Phase 3完了時:**
- スケジュールビューでdraft/open/in_progressが区別可能
- draftタスクの公開が正常動作

✅ **Phase 4完了時:**
- iCal同期でReservationsとdraft taskが自動生成

✅ **Phase 5完了時:**
- TaskDetailDrawerで写真とAI評価が表示

✅ **Phase 6完了時:**
- クルーが写真アップロード→ステータス自動更新

✅ **Phase 7完了時:**
- 全体フロー (iCal同期→draft→公開→応募→作業→完了) が一気通貫で動作

## 次のステップ

このプランが承認されたら、**Phase 1から順番に実装**を開始します。
各フェーズごとにコミットし、動作確認してから次に進むことで、
問題の早期発見と修正が可能になります。

---

**推定実装時間:** 合計17時間 (7フェーズ)
**推奨作業スケジュール:** 1日3-4時間 × 5日間

この構造なら、将来的に以下の機能も追加しやすくなります:
- リマインダー通知 (清掃前日)
- クルーの自動マッチング (AIによる最適割り当て)
- 収支レポート (月次・年次)
- 複数オーナー間の物件共有
