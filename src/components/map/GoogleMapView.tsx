import { useEffect, useRef, useState } from 'react';
import type { TaskForMap } from '@/types';
import type { PropertyForMap } from './LeafletMap';

interface GoogleMapViewProps {
  tasks?: TaskForMap[];
  onTaskClick?: (task: TaskForMap) => void;
  properties?: PropertyForMap[];
  onPropertyClick?: (property: PropertyForMap) => void;
  userLocation?: { lat: number; lng: number } | null;
  center: { lat: number; lng: number };
}

// SVGアイコンをData URLに変換
const createMarkerIcon = (color: string, svgContent: string, size: number = 44) => {
  const svg = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
      <!-- 透明な背景でクリック領域を確保 -->
      <rect x="0" y="0" width="${size}" height="${size}" fill="transparent"/>
      <circle cx="${size/2}" cy="${size/2}" r="${size/2 - 3}" fill="${color}" stroke="${color === '#00BF00' ? '#00A000' : '#000'}" stroke-width="3"/>
      <g transform="translate(${size/4}, ${size/4}) scale(${size/48})">
        ${svgContent}
      </g>
    </svg>
  `;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
};

// 透明な背景を追加してクリック領域を確保
const iconBgRect = '<rect x="0" y="0" width="24" height="24" fill="transparent"/>';
const homeIconSvg = iconBgRect + '<path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" fill="none" stroke="white" stroke-width="2"/>';
const sparkleIconSvg = iconBgRect + '<path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707" fill="none" stroke="white" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="white" fill-opacity="0.3" stroke="white" stroke-width="2"/>';
const emergencyIconSvg = iconBgRect + '<polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" fill="none" stroke="white" stroke-width="2"/><line x1="12" y1="8" x2="12" y2="12" stroke="white" stroke-width="2"/><line x1="12" y1="16" x2="12.01" y2="16" stroke="white" stroke-width="2"/>';
const clockIconSvg = iconBgRect + '<circle cx="12" cy="12" r="10" fill="white" fill-opacity="0.3" stroke="white" stroke-width="2"/><polyline points="12,6 12,12 16,14" fill="none" stroke="white" stroke-width="2"/>';

export function GoogleMapView({
  tasks = [],
  onTaskClick,
  properties = [],
  onPropertyClick,
  userLocation,
  center
}: GoogleMapViewProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<google.maps.Marker[]>([]);
  const [mapLoaded, setMapLoaded] = useState(false);

  // マップ初期化
  useEffect(() => {
    console.log('[GoogleMap] Initializing map...', {
      hasMapRef: !!mapRef.current,
      hasMapInstance: !!mapInstanceRef.current,
      hasGoogleAPI: !!window.google,
      center
    });

    if (!mapRef.current) {
      console.error('[GoogleMap] Map container ref is null');
      return;
    }

    if (mapInstanceRef.current) {
      console.log('[GoogleMap] Map already initialized');
      return;
    }

    if (!window.google) {
      console.error('[GoogleMap] Google Maps API not loaded');
      alert('Googleマップの読み込みに失敗しました。ページを再読み込みしてください。');
      return;
    }

    try {
      console.log('[GoogleMap] Creating map instance...');
      const map = new google.maps.Map(mapRef.current, {
        center: { lat: center.lat, lng: center.lng },
        zoom: 14,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: false,
      });

      mapInstanceRef.current = map;
      setMapLoaded(true);
      console.log('[GoogleMap] Map initialized successfully');
    } catch (error) {
      console.error('[GoogleMap] Error initializing map:', error);
      alert('マップの初期化に失敗しました: ' + (error as Error).message);
    }
  }, [center.lat, center.lng]);

  // センター変更
  useEffect(() => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setCenter({ lat: center.lat, lng: center.lng });
    }
  }, [center]);

  // マーカー更新
  useEffect(() => {
    console.log('[GoogleMap] Updating markers...', {
      hasMapInstance: !!mapInstanceRef.current,
      mapLoaded,
      tasksCount: tasks.length,
      propertiesCount: properties.length
    });

    if (!mapInstanceRef.current || !mapLoaded) {
      console.log('[GoogleMap] Map not ready for markers');
      return;
    }

    try {
      // 既存マーカー削除
      markersRef.current.forEach(marker => marker.setMap(null));
      markersRef.current = [];
      console.log('[GoogleMap] Cleared existing markers');

    // タスクマーカー（家アイコンを使用）
    tasks.forEach(task => {
      const rating = task.priceRating || 3;
      const isEmergency = task.is_emergency;

      let color = '#00BF00';
      let icon = homeIconSvg;  // 家アイコンに統一
      let size = 40;

      if (isEmergency) {
        color = '#EF4444';
        icon = emergencyIconSvg;
        size = 48;
      } else if (rating === 5) {
        color = '#F59E0B';
        size = 48;
      } else if (rating <= 2) {
        color = '#9CA3AF';
        size = 36;
      }

      const marker = new google.maps.Marker({
        position: { lat: task.geo.lat, lng: task.geo.lng },
        map: mapInstanceRef.current!,
        icon: {
          url: createMarkerIcon(color, icon, size),
          scaledSize: new google.maps.Size(size, size),
          anchor: new google.maps.Point(size / 2, size / 2),
        },
      });

      marker.addListener('click', () => {
        if (onTaskClick) onTaskClick(task);
      });

      markersRef.current.push(marker);
    });

    // 物件マーカー
    properties.forEach(property => {
      let color = '#00BF00';
      let icon = homeIconSvg;

      if (property.status === 'cleaning_waiting') {
        color = '#F97316';
        icon = clockIconSvg;
      } else if (property.status === 'cleaning_in_progress') {
        color = '#00BF00';
        icon = sparkleIconSvg;
      }

      const marker = new google.maps.Marker({
        position: { lat: property.geo.lat, lng: property.geo.lng },
        map: mapInstanceRef.current!,
        icon: {
          url: createMarkerIcon(color, icon, 44),
          scaledSize: new google.maps.Size(44, 44),
          anchor: new google.maps.Point(22, 22),
        },
      });

      marker.addListener('click', () => {
        if (onPropertyClick) onPropertyClick(property);
      });

      markersRef.current.push(marker);
    });

    // ユーザー位置マーカー
    if (userLocation) {
      const userMarker = new google.maps.Marker({
        position: { lat: userLocation.lat, lng: userLocation.lng },
        map: mapInstanceRef.current!,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 10,
          fillColor: '#00BF00',
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 4,
        },
        zIndex: 1000,
      });

      markersRef.current.push(userMarker);
    }

    console.log('[GoogleMap] Markers updated successfully', {
      totalMarkers: markersRef.current.length
    });
  } catch (error) {
    console.error('[GoogleMap] Error updating markers:', error);
    alert('マーカーの表示に失敗しました: ' + (error as Error).message);
  }
  }, [tasks, properties, userLocation, onTaskClick, onPropertyClick, mapLoaded]);

  return (
    <div className="relative w-full h-full">
      <div ref={mapRef} className="w-full h-full" />

      {/* 案件数/物件数バッジ */}
      <div className="absolute top-4 left-4 bg-white px-3 py-2 rounded-full shadow-md z-[1000]">
        <span className="text-sm font-medium text-gray-700 flex items-center gap-1.5">
          {properties.length > 0 ? (
            <span className="flex items-center gap-1" style={{ color: '#00BF00' }}>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>
              </svg>
              {properties.length}件
            </span>
          ) : (
            <>
              {tasks.filter(t => t.is_emergency).length > 0 && (
                <span className="text-red-500 mr-1 flex items-center gap-1">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/>
                    <line x1="12" y1="8" x2="12" y2="12"/>
                    <line x1="12" y1="16" x2="12.01" y2="16"/>
                  </svg>
                  {tasks.filter(t => t.is_emergency).length}
                </span>
              )}
              <span className="flex items-center gap-1" style={{ color: '#00BF00' }}>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/>
                  <path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/>
                </svg>
                {tasks.length}件
              </span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
