import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { TaskForMap } from '@/types';

// 物件データ型
export interface PropertyForMap {
  id: string;
  name: string;
  status: string;
  geo: { lat: number; lng: number };
  address?: string;
}

interface LeafletMapProps {
  tasks?: TaskForMap[];
  onTaskClick?: (task: TaskForMap) => void;
  properties?: PropertyForMap[];
  onPropertyClick?: (property: PropertyForMap) => void;
  userLocation?: { lat: number; lng: number } | null;
  center: { lat: number; lng: number };
}

// SVGアイコン定義
const SVG_ICONS = {
  sparkle: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707"/><circle cx="12" cy="12" r="4"/></svg>`,
  emergency: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="white" stroke="white" stroke-width="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`,
  bed: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M3 7v11m0-4h18m0 4V8a1 1 0 00-1-1H8v5"/><circle cx="7" cy="11" r="2"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  location: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`,
};

// マーカーアイコンの設定
const createTaskIcon = (task: TaskForMap) => {
  const rating = task.priceRating || 3;
  const isEmergency = task.is_emergency;

  let size = 40;
  let color = '#00BF00'; // brand green
  let borderColor = '#00A000';
  let icon = SVG_ICONS.sparkle;

  if (isEmergency) {
    size = 48;
    color = '#EF4444';
    borderColor = '#B91C1C';
    icon = SVG_ICONS.emergency;
  } else if (rating === 5) {
    size = 48;
    color = '#F59E0B';
    borderColor = '#D97706';
    icon = SVG_ICONS.star;
  } else if (rating === 4) {
    size = 44;
    color = '#00BF00';
    borderColor = '#00A000';
    icon = SVG_ICONS.sparkle;
  } else if (rating <= 2) {
    size = 36;
    color = '#9CA3AF';
    borderColor = '#6B7280';
  }

  const iconSize = Math.round(size * 0.5);
  return L.divIcon({
    className: 'custom-marker',
    html: `
      <div style="
        width: ${size}px;
        height: ${size}px;
        background: ${color};
        border: 3px solid ${borderColor};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        ${rating === 5 || isEmergency ? 'animation: pulse 2s infinite;' : ''}
      ">
        <div style="width: ${iconSize}px; height: ${iconSize}px;">${icon}</div>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

// 物件マーカーアイコンの設定
const createPropertyIcon = (property: PropertyForMap) => {
  const size = 44;
  let color = '#00BF00'; // brand green
  let borderColor = '#00A000';
  let icon = SVG_ICONS.home;
  let animation = '';

  // ステータスに応じて色とアニメーションを変更
  if (property.status === 'cleaning_waiting') {
    color = '#F97316'; // orange
    borderColor = '#EA580C';
    icon = SVG_ICONS.clock;
  } else if (property.status === 'cleaning_in_progress') {
    color = '#00BF00'; // brand green
    borderColor = '#00A000';
    icon = SVG_ICONS.sparkle;
    animation = 'animation: pulse-cleaning 2.5s ease-in-out infinite;';
  } else if (property.status === 'cleaning_done') {
    color = '#00BF00'; // brand green
    borderColor = '#00A000';
    icon = SVG_ICONS.check;
  } else if (property.status === 'guest_staying') {
    color = '#EC4899'; // pink
    borderColor = '#DB2777';
    icon = SVG_ICONS.bed;
  } else if (property.status === 'recruiting_crew') {
    color = '#00BF00'; // brand green
    borderColor = '#00A000';
    icon = SVG_ICONS.search;
    animation = 'animation: pulse-recruiting 3s ease-in-out infinite;';
  }

  const iconSize = Math.round(size * 0.5);
  return L.divIcon({
    className: 'custom-marker',
    html: `
      <div style="
        width: ${size}px;
        height: ${size}px;
        background: ${color};
        border: 3px solid ${borderColor};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        ${animation}
      ">
        <div style="width: ${iconSize}px; height: ${iconSize}px;">${icon}</div>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

const currentLocationIcon = L.divIcon({
  className: 'current-location-marker',
  html: `
    <div style="
      width: 20px;
      height: 20px;
      background: #00BF00;
      border: 4px solid white;
      border-radius: 50%;
      box-shadow: 0 0 0 2px #00BF00, 0 2px 8px rgba(0,0,0,0.3);
    "></div>
  `,
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

export function LeafletMap({ tasks = [], onTaskClick, properties = [], onPropertyClick, userLocation, center }: LeafletMapProps) {
  const mapRef = useRef<L.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const propertyMarkersRef = useRef<L.Marker[]>([]);
  const userMarkerRef = useRef<L.Marker | null>(null);

  // マップ初期化
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    // マップ作成
    const map = L.map(mapContainerRef.current, {
      center: [center.lat, center.lng],
      zoom: 14,
      zoomControl: false,
      // Google Mapsと同じ操作感
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      boxZoom: true,
    });

    // OpenStreetMapタイル
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    // ズームコントロール（右下）
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // センター変更時
  useEffect(() => {
    if (mapRef.current && center) {
      mapRef.current.setView([center.lat, center.lng], mapRef.current.getZoom());
    }
  }, [center]);

  // タスクマーカー更新
  useEffect(() => {
    if (!mapRef.current) return;

    // 既存マーカー削除
    markersRef.current.forEach(marker => marker.remove());
    markersRef.current = [];

    // 新しいマーカー追加
    tasks.forEach(task => {
      const marker = L.marker([task.geo.lat, task.geo.lng], {
        icon: createTaskIcon(task),
      })
        .addTo(mapRef.current!)
        .on('click', () => {
          // マーカークリックで詳細ドロワーを開く
          if (onTaskClick) onTaskClick(task);
        });

      markersRef.current.push(marker);
    });
  }, [tasks, onTaskClick]);

  // 物件マーカー更新
  useEffect(() => {
    if (!mapRef.current) return;

    // 既存マーカー削除
    propertyMarkersRef.current.forEach(marker => marker.remove());
    propertyMarkersRef.current = [];

    // 新しいマーカー追加
    properties.forEach(property => {
      const marker = L.marker([property.geo.lat, property.geo.lng], {
        icon: createPropertyIcon(property),
      })
        .addTo(mapRef.current!)
        .on('click', () => {
          if (onPropertyClick) onPropertyClick(property);
        });

      propertyMarkersRef.current.push(marker);
    });
  }, [properties, onPropertyClick]);

  // ユーザー位置マーカー
  useEffect(() => {
    if (!mapRef.current) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.remove();
      userMarkerRef.current = null;
    }

    if (userLocation) {
      userMarkerRef.current = L.marker([userLocation.lat, userLocation.lng], {
        icon: currentLocationIcon,
        zIndexOffset: 1000,
      })
        .addTo(mapRef.current)
        .bindPopup('現在地');
    }
  }, [userLocation]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={mapContainerRef}
        className="w-full h-full"
        style={{ touchAction: 'pan-x pan-y' }}
      />

      {/* カスタムスタイル */}
      <style>{`
        .leaflet-container {
          touch-action: pan-x pan-y !important;
          -ms-touch-action: pan-x pan-y !important;
        }
        .custom-marker {
          background: transparent !important;
          border: none !important;
        }
        .current-location-marker {
          background: transparent !important;
          border: none !important;
        }
        @keyframes pulse {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.1); opacity: 0.9; }
        }
        /* 清掃中: 速めのボワンボワン */
        @keyframes pulse-cleaning {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
            box-shadow: 0 2px 8px rgba(59, 130, 246, 0.3);
          }
          50% {
            transform: scale(1.15);
            opacity: 0.85;
            box-shadow: 0 4px 20px rgba(59, 130, 246, 0.5);
          }
        }
        /* クルー募集中: ゆったりボワンボワン */
        @keyframes pulse-recruiting {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
            box-shadow: 0 2px 8px rgba(6, 182, 212, 0.3);
          }
          50% {
            transform: scale(1.12);
            opacity: 0.9;
            box-shadow: 0 6px 25px rgba(6, 182, 212, 0.6);
          }
        }
        .leaflet-popup-content-wrapper {
          border-radius: 12px;
        }
        .leaflet-popup-content {
          margin: 12px;
        }
      `}</style>

      {/* 案件数/物件数バッジ */}
      <div className="absolute top-4 left-4 bg-white px-3 py-2 rounded-full shadow-md z-[1000]">
        <span className="text-sm font-medium text-gray-700 flex items-center gap-1.5">
          {properties.length > 0 ? (
            // 物件表示モード
            <span className="flex items-center gap-1" style={{ color: '#00BF00' }}>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>
              {properties.length}件
            </span>
          ) : (
            // タスク表示モード
            <>
              {tasks.filter(t => t.is_emergency).length > 0 && (
                <span className="text-red-500 mr-1 flex items-center gap-1">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                  {tasks.filter(t => t.is_emergency).length}
                </span>
              )}
              <span className="flex items-center gap-1" style={{ color: '#00BF00' }}>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                {tasks.length}件
              </span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
