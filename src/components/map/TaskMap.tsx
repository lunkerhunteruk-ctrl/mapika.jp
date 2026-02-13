import { useState, useEffect } from 'react';
import { GoogleMapView } from './GoogleMapView';
import type { PropertyForMap } from './LeafletMap';
import { DEFAULT_MAP_CENTER } from '@/lib/constants';
import type { TaskForMap } from '@/types';

interface TaskMapProps {
  tasks?: TaskForMap[];
  onTaskClick?: (task: TaskForMap) => void;
  properties?: PropertyForMap[];
  onPropertyClick?: (property: PropertyForMap) => void;
  loading?: boolean;
  userLocation?: { lat: number; lng: number } | null;
  defaultCenter?: { lat: number; lng: number };
}

/**
 * タスク/物件表示用のMapコンポーネント（Leaflet使用）
 */
export function TaskMap({ tasks = [], onTaskClick, properties = [], onPropertyClick, loading, userLocation, defaultCenter }: TaskMapProps) {
  const [mapCenter, setMapCenter] = useState(defaultCenter || DEFAULT_MAP_CENTER);

  // 親から位置情報が渡された場合はそれを使用
  useEffect(() => {
    if (userLocation) {
      setMapCenter(userLocation);
    }
  }, [userLocation]);

  return (
    <div className="relative w-full h-full">
      <GoogleMapView
        tasks={tasks}
        onTaskClick={onTaskClick}
        properties={properties}
        onPropertyClick={onPropertyClick}
        userLocation={userLocation}
        center={mapCenter}
      />

      {/* Loading Overlay */}
      {loading && (
        <div className="absolute inset-0 bg-white/70 flex items-center justify-center z-[1001]">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-[#00BF00] border-t-transparent" />
        </div>
      )}
    </div>
  );
}
