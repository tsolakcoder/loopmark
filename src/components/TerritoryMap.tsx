import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  useMap,
  type MapCameraChangedEvent,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import type {
  ActiveSession,
  LatLngPoint,
  MapStyleType,
  Territory,
  TrackPoint,
} from '../types/territory';
import { computeBounds, formatAreaCompact } from '../lib/geometry';
import {
  ActiveTrailOverlay,
  TerritoryPolygons,
  UserAccuracyCircle,
} from './MapOverlays';

const FALLBACK_CENTER: LatLngPoint = { lat: 37.7749, lng: -122.4194 };

interface TerritoryMapProps {
  territories: Territory[];
  selectedTerritoryId: string | null;
  onSelectTerritory: (id: string) => void;
  userPosition: TrackPoint | null;
  simulatedPosition: TrackPoint | null;
  session: ActiveSession | null;
  snapRadiusM: number;
  nearStart: boolean;
  mapType: MapStyleType;
  followUser: boolean;
  onUserDragMap: () => void;
  tapToWalkActive: boolean;
  onMapTapPoint: (point: LatLngPoint) => void;
  recenterSignal: number;
  focusTerritorySignal: { id: string; nonce: number } | null;
  onCenterChange?: (center: LatLngPoint) => void;
}

function CameraController({
  targetPosition,
  followUser,
  isTapMode,
  recenterSignal,
  focusTerritory,
  onCenterChange,
}: {
  targetPosition: LatLngPoint | null;
  followUser: boolean;
  isTapMode: boolean;
  recenterSignal: number;
  focusTerritory: { territory: Territory; nonce: number } | null;
  onCenterChange?: (center: LatLngPoint) => void;
}) {
  const map = useMap();
  const hasCenteredOnceRef = useRef(false);
  const lastRecenterRef = useRef(0);
  const lastFocusNonceRef = useRef(0);
  const targetRef = useRef(targetPosition);

  useEffect(() => {
    targetRef.current = targetPosition;
  }, [targetPosition]);

  // Center on first real GPS fix automatically (never jump during manual tap mode)
  useEffect(() => {
    if (!map || !targetPosition || isTapMode) return;
    if (!hasCenteredOnceRef.current) {
      hasCenteredOnceRef.current = true;
      map.panTo(targetPosition);
      map.setZoom(16);
      onCenterChange?.(targetPosition);
    } else if (followUser) {
      map.panTo(targetPosition);
    }
  }, [map, targetPosition?.lat, targetPosition?.lng, followUser, isTapMode, onCenterChange]);

  // Explicit recenter button
  useEffect(() => {
    if (!map || recenterSignal === 0 || recenterSignal === lastRecenterRef.current) return;
    lastRecenterRef.current = recenterSignal;
    if (targetRef.current) {
      map.panTo(targetRef.current);
      if ((map.getZoom() ?? 0) < 16) {
        map.setZoom(17);
      }
    }
  }, [map, recenterSignal]);

  // Fit bounds to a chosen territory
  useEffect(() => {
    if (!map || !focusTerritory || focusTerritory.nonce === lastFocusNonceRef.current) return;
    lastFocusNonceRef.current = focusTerritory.nonce;
    const bounds = computeBounds(focusTerritory.territory.polygon);
    map.fitBounds(bounds, { top: 80, bottom: 160, left: 60, right: 60 });
  }, [map, focusTerritory]);

  return null;
}

export function TerritoryMap({
  territories,
  selectedTerritoryId,
  onSelectTerritory,
  userPosition,
  simulatedPosition,
  session,
  snapRadiusM,
  nearStart,
  mapType,
  followUser,
  onUserDragMap,
  tapToWalkActive,
  onMapTapPoint,
  recenterSignal,
  focusTerritorySignal,
  onCenterChange,
}: TerritoryMapProps) {
  const [zoom, setZoom] = useState(14);
  const activePos = simulatedPosition ?? userPosition;
  const isSimulated = Boolean(simulatedPosition);

  const handleCameraChanged = useCallback(
    (ev: MapCameraChangedEvent) => {
      setZoom(ev.detail.zoom);
      onCenterChange?.({ lat: ev.detail.center.lat, lng: ev.detail.center.lng });
    },
    [onCenterChange]
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      if (!tapToWalkActive) return;
      const ll = ev.detail.latLng;
      if (ll) {
        onMapTapPoint({ lat: ll.lat, lng: ll.lng });
      }
    },
    [tapToWalkActive, onMapTapPoint]
  );

  const focusTerritoryObj =
    focusTerritorySignal &&
    territories.find((t) => t.id === focusTerritorySignal.id)
      ? {
          territory: territories.find((t) => t.id === focusTerritorySignal.id)!,
          nonce: focusTerritorySignal.nonce,
        }
      : null;

  const startPoint = session?.trail[0] ?? null;

  return (
    <div
      className={`relative w-full h-full ${tapToWalkActive ? 'cursor-crosshair' : ''}`}
      data-testid="territory-map-container"
    >
      <GoogleMap
        defaultCenter={activePos ?? FALLBACK_CENTER}
        defaultZoom={14}
        mapId="DEMO_MAP_ID"
        mapTypeId={mapType}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons={false}
        onCameraChanged={handleCameraChanged}
        onDragstart={onUserDragMap}
        onClick={handleMapClick}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <CameraController
          targetPosition={activePos ? { lat: activePos.lat, lng: activePos.lng } : null}
          followUser={followUser}
          isTapMode={tapToWalkActive}
          recenterSignal={recenterSignal}
          focusTerritory={focusTerritoryObj}
          onCenterChange={onCenterChange}
        />

        <TerritoryPolygons
          territories={territories}
          selectedId={selectedTerritoryId}
          onSelect={onSelectTerritory}
        />

        <ActiveTrailOverlay
          session={session}
          snapRadiusM={snapRadiusM}
          nearStart={nearStart}
        />

        {!isSimulated && userPosition && (
          <UserAccuracyCircle
            center={{ lat: userPosition.lat, lng: userPosition.lng }}
            accuracyM={userPosition.accuracy}
          />
        )}

        {/* Area labels at territory centroids when zoomed in sufficiently */}
        {zoom >= 13 &&
          territories.map((territory) => {
            const isSelected = territory.id === selectedTerritoryId;
            return (
              <AdvancedMarker
                key={`label-${territory.id}`}
                position={territory.centroid}
                zIndex={isSelected ? 40 : 15}
                onClick={() => onSelectTerritory(territory.id)}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTerritory(territory.id);
                  }}
                  className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shadow-sm border transition-transform hover:scale-105 ${
                    isSelected
                      ? 'bg-[#111827] text-white border-[#111827]'
                      : 'bg-white/92 text-[#111827] border-black/10 backdrop-blur-sm'
                  }`}
                >
                  {formatAreaCompact(territory.areaM2)}
                </button>
              </AdvancedMarker>
            );
          })}

        {/* Active loop start anchor */}
        {startPoint && (
          <AdvancedMarker
            position={{ lat: startPoint.lat, lng: startPoint.lng }}
            zIndex={45}
          >
            <div
              className="flex items-center justify-center rounded-full shadow-md border-2 border-white transition-transform"
              style={{
                width: nearStart ? 24 : 18,
                height: nearStart ? 24 : 18,
                backgroundColor: session?.color ?? '#0E9F6E',
              }}
              title="Loop start point — return here to close shape"
            >
              <div className="w-1.5 h-1.5 rounded-full bg-white" />
            </div>
          </AdvancedMarker>
        )}

        {/* Live user position marker */}
        {activePos && (
          <AdvancedMarker
            position={{ lat: activePos.lat, lng: activePos.lng }}
            zIndex={50}
          >
            <div className="relative flex items-center justify-center w-9 h-9">
              <div
                className="absolute inset-0 rounded-full opacity-25"
                style={{
                  backgroundColor: isSimulated ? session?.color ?? '#0E9F6E' : '#2563EB',
                }}
              />
              {typeof activePos.heading === 'number' && !Number.isNaN(activePos.heading) && (
                <div
                  className="absolute inset-0 flex items-start justify-center"
                  style={{ transform: `rotate(${activePos.heading}deg)` }}
                >
                  <div
                    className="w-0 h-0 -mt-1 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-b-[8px]"
                    style={{
                      borderBottomColor: isSimulated
                        ? session?.color ?? '#0E9F6E'
                        : '#2563EB',
                    }}
                  />
                </div>
              )}
              <div
                className="w-4 h-4 rounded-full border-[2.5px] border-white shadow-md"
                style={{
                  backgroundColor: isSimulated ? session?.color ?? '#0E9F6E' : '#2563EB',
                }}
              />
            </div>
          </AdvancedMarker>
        )}
      </GoogleMap>
    </div>
  );
}
