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

// マーカーアイコンの設定
const createTaskIcon = (task: TaskForMap) => {
  const rating = task.priceRating || 3;
  const isEmergency = task.is_emergency;

  let size = 40;
  let color = '#3B82F6'; // blue
  let borderColor = '#1D4ED8';
  let emoji = '🧹';

  if (isEmergency) {
    size = 48;
    color = '#EF4444';
    borderColor = '#B91C1C';
    emoji = '🚨';
  } else if (rating === 5) {
    size = 48;
    color = '#F59E0B';
    borderColor = '#D97706';
    emoji = '⭐';
  } else if (rating === 4) {
    size = 44;
    color = '#10B981';
    borderColor = '#059669';
    emoji = '✨';
  } else if (rating <= 2) {
    size = 36;
    color = '#9CA3AF';
    borderColor = '#6B7280';
  }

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
        font-size: ${size * 0.45}px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        ${rating === 5 || isEmergency ? 'animation: pulse 2s infinite;' : ''}
      ">
        ${emoji}
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

// 物件マーカーアイコンの設定
const createPropertyIcon = (property: PropertyForMap) => {
  const size = 44;
  let color = '#10B981'; // emerald
  let borderColor = '#059669';
  let emoji = '🏠';

  // ステータスに応じて色を変更
  if (property.status === 'cleaning_waiting') {
    color = '#F97316'; // orange
    borderColor = '#EA580C';
    emoji = '⏳';
  } else if (property.status === 'cleaning_in_progress') {
    color = '#3B82F6'; // blue
    borderColor = '#2563EB';
    emoji = '🧹';
  } else if (property.status === 'cleaning_done') {
    color = '#10B981'; // green
    borderColor = '#059669';
    emoji = '✅';
  } else if (property.status === 'guest_staying') {
    color = '#EC4899'; // pink
    borderColor = '#DB2777';
    emoji = '🛏️';
  }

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
        font-size: ${size * 0.45}px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
      ">
        ${emoji}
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
      background: #3B82F6;
      border: 4px solid white;
      border-radius: 50%;
      box-shadow: 0 0 0 2px #3B82F6, 0 2px 8px rgba(0,0,0,0.3);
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
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* カスタムスタイル */}
      <style>{`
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
        .leaflet-popup-content-wrapper {
          border-radius: 12px;
        }
        .leaflet-popup-content {
          margin: 12px;
        }
      `}</style>

      {/* 案件数/物件数バッジ */}
      <div className="absolute top-4 left-4 bg-white px-3 py-2 rounded-full shadow-md z-[1000]">
        <span className="text-sm font-medium text-gray-700">
          {properties.length > 0 ? (
            // 物件表示モード
            <span className="text-emerald-500">
              🏠 {properties.length}件
            </span>
          ) : (
            // タスク表示モード
            <>
              {tasks.filter(t => t.is_emergency).length > 0 && (
                <span className="text-red-500 mr-2">
                  🚨 {tasks.filter(t => t.is_emergency).length}
                </span>
              )}
              <span className="text-blue-500">
                📍 {tasks.length}件
              </span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
