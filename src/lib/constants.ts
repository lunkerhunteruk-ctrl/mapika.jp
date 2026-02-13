/**
 * Mapika Constants
 */

// App URLs
export const URLS = {
  LANDING: '/',
  CREW: '/crew',
  HOST: '/host',
} as const;

// LIFF URLs (External)
export const LIFF_URLS = {
  CREW: 'https://liff.line.me/2009119170-QRoM98xM',
  HOST: 'https://liff.line.me/2009119170-Zn9SINOi',
} as const;

// Default Map Settings (Tokyo Center)
export const DEFAULT_MAP_CENTER = {
  lat: 35.6762,
  lng: 139.6503,
};

export const DEFAULT_MAP_ZOOM = 12;

// Task Status Labels
export const TASK_STATUS_LABELS: Record<string, string> = {
  open: '募集中',
  matched: 'マッチング済み',
  in_progress: '作業中',
  reviewing: 'AI判定中',
  completed: '完了',
  cancelled: 'キャンセル',
};

// Pricing Model Labels
export const PRICING_MODEL_LABELS: Record<string, string> = {
  fixed: '固定報酬',
  hourly: '時給制',
};

// Transportation Labels
export const TRANSPORTATION_LABELS: Record<string, string> = {
  car: '車',
  bike: 'バイク',
  public: '公共交通機関',
};
