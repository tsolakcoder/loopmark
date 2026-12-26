import { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import type { ActiveSession, LatLngPoint, Territory } from '../types/territory';

interface TerritoryPolygonsProps {
  territories: Territory[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/**
 * Renders claimed territory polygons imperatively via useRef so Google Maps
 * Polygon instances are never placed in React state and update cleanly.
 */
export function TerritoryPolygons({
  territories,
  selectedId,
  onSelect,
}: TerritoryPolygonsProps) {
  const map = useMap();
  const polygonsRef = useRef<Record<string, google.maps.Polygon>>({});
  const onSelectRef = useRef(onSelect);
  const selectedIdRef = useRef(selectedId);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (!map) return;

    const current = polygonsRef.current;
    const nextIds: Record<string, true> = {};

    for (const territory of territories) {
      nextIds[territory.id] = true;
      const isSelected = territory.id === selectedId;
      const existing = current[territory.id];

      if (existing) {
        existing.setPaths(territory.polygon);
        existing.setOptions({
          strokeColor: territory.color,
          fillColor: territory.color,
          fillOpacity: isSelected ? 0.34 : 0.2,
          strokeWeight: isSelected ? 3.5 : 2,
          strokeOpacity: isSelected ? 1 : 0.85,
          zIndex: isSelected ? 20 : 10,
        });
      } else {
        const poly = new google.maps.Polygon({
          map,
          paths: territory.polygon,
          strokeColor: territory.color,
          strokeOpacity: isSelected ? 1 : 0.85,
          strokeWeight: isSelected ? 3.5 : 2,
          fillColor: territory.color,
          fillOpacity: isSelected ? 0.34 : 0.2,
          zIndex: isSelected ? 20 : 10,
          clickable: true,
        });
        poly.addListener('click', () => {
          onSelectRef.current(territory.id);
        });
        poly.addListener('mouseover', () => {
          const sel = territory.id === selectedIdRef.current;
          poly.setOptions({ fillOpacity: sel ? 0.38 : 0.3, strokeWeight: sel ? 3.5 : 3 });
        });
        poly.addListener('mouseout', () => {
          const sel = territory.id === selectedIdRef.current;
          poly.setOptions({
            fillOpacity: sel ? 0.34 : 0.2,
            strokeWeight: sel ? 3.5 : 2,
          });
        });
        current[territory.id] = poly;
      }
    }

    for (const id of Object.keys(current)) {
      if (!nextIds[id]) {
        current[id].setMap(null);
        delete current[id];
      }
    }
  }, [map, territories, selectedId]);

  useEffect(() => {
    const current = polygonsRef.current;
    return () => {
      for (const id of Object.keys(current)) {
        current[id].setMap(null);
        delete current[id];
      }
    };
  }, []);

  return null;
}

interface ActiveTrailOverlayProps {
  session: ActiveSession | null;
  snapRadiusM: number;
  nearStart: boolean;
}

/**
 * Renders the active walk/run trail polyline, dashed preview closing edge,
 * ghost closing polygon, and start-point snap radius circle via useRef.
 */
export function ActiveTrailOverlay({
  session,
  snapRadiusM,
  nearStart,
}: ActiveTrailOverlayProps) {
  const map = useMap();
  const trailLineRef = useRef<google.maps.Polyline | null>(null);
  const trailOutlineRef = useRef<google.maps.Polyline | null>(null);
  const closingLineRef = useRef<google.maps.Polyline | null>(null);
  const ghostPolygonRef = useRef<google.maps.Polygon | null>(null);
  const snapCircleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;

    const trail = session?.trail ?? [];
    const color = session?.color ?? '#0E9F6E';
    const latLngPath: LatLngPoint[] = trail.map((p) => ({ lat: p.lat, lng: p.lng }));

    // White halo behind active trail for crisp legibility on satellite/roadmap
    if (latLngPath.length >= 2) {
      if (!trailOutlineRef.current) {
        trailOutlineRef.current = new google.maps.Polyline({
          map,
          path: latLngPath,
          strokeColor: '#FFFFFF',
          strokeOpacity: 0.9,
          strokeWeight: 7,
          zIndex: 28,
          clickable: false,
        });
      } else {
        trailOutlineRef.current.setMap(map);
        trailOutlineRef.current.setPath(latLngPath);
      }

      if (!trailLineRef.current) {
        trailLineRef.current = new google.maps.Polyline({
          map,
          path: latLngPath,
          strokeColor: color,
          strokeOpacity: 1,
          strokeWeight: 4,
          zIndex: 30,
          clickable: false,
        });
      } else {
        trailLineRef.current.setMap(map);
        trailLineRef.current.setPath(latLngPath);
        trailLineRef.current.setOptions({ strokeColor: color });
      }
    } else {
      trailOutlineRef.current?.setMap(null);
      trailLineRef.current?.setMap(null);
    }

    // Dashed closing edge + subtle ghost polygon preview when >= 3 points
    if (latLngPath.length >= 3) {
      const first = latLngPath[0];
      const last = latLngPath[latLngPath.length - 1];
      const dashSymbol: google.maps.Symbol = {
        path: 'M 0,-1 0,1',
        strokeOpacity: 0.9,
        scale: 3,
      };

      if (!closingLineRef.current) {
        closingLineRef.current = new google.maps.Polyline({
          map,
          path: [last, first],
          strokeColor: color,
          strokeOpacity: 0,
          strokeWeight: 2,
          icons: [{ icon: dashSymbol, offset: '0', repeat: '12px' }],
          zIndex: 27,
          clickable: false,
        });
      } else {
        closingLineRef.current.setMap(map);
        closingLineRef.current.setPath([last, first]);
        closingLineRef.current.setOptions({
          strokeColor: color,
          icons: [{ icon: dashSymbol, offset: '0', repeat: '12px' }],
        });
      }

      if (!ghostPolygonRef.current) {
        ghostPolygonRef.current = new google.maps.Polygon({
          map,
          paths: latLngPath,
          strokeOpacity: 0,
          fillColor: color,
          fillOpacity: nearStart ? 0.24 : 0.12,
          zIndex: 24,
          clickable: false,
        });
      } else {
        ghostPolygonRef.current.setMap(map);
        ghostPolygonRef.current.setPaths(latLngPath);
        ghostPolygonRef.current.setOptions({
          fillColor: color,
          fillOpacity: nearStart ? 0.24 : 0.12,
        });
      }
    } else {
      closingLineRef.current?.setMap(null);
      ghostPolygonRef.current?.setMap(null);
    }

    // Start snap radius ring
    if (latLngPath.length >= 1) {
      const start = latLngPath[0];
      if (!snapCircleRef.current) {
        snapCircleRef.current = new google.maps.Circle({
          map,
          center: start,
          radius: snapRadiusM,
          strokeColor: color,
          strokeOpacity: nearStart ? 0.95 : 0.55,
          strokeWeight: nearStart ? 2.5 : 1.5,
          fillColor: color,
          fillOpacity: nearStart ? 0.2 : 0.08,
          zIndex: 25,
          clickable: false,
        });
      } else {
        snapCircleRef.current.setMap(map);
        snapCircleRef.current.setCenter(start);
        snapCircleRef.current.setRadius(snapRadiusM);
        snapCircleRef.current.setOptions({
          strokeColor: color,
          fillColor: color,
          strokeOpacity: nearStart ? 0.95 : 0.55,
          strokeWeight: nearStart ? 2.5 : 1.5,
          fillOpacity: nearStart ? 0.2 : 0.08,
        });
      }
    } else {
      snapCircleRef.current?.setMap(null);
    }
  }, [map, session, snapRadiusM, nearStart]);

  useEffect(() => {
    return () => {
      trailLineRef.current?.setMap(null);
      trailOutlineRef.current?.setMap(null);
      closingLineRef.current?.setMap(null);
      ghostPolygonRef.current?.setMap(null);
      snapCircleRef.current?.setMap(null);
    };
  }, []);

  return null;
}

interface UserAccuracyCircleProps {
  center: LatLngPoint | null;
  accuracyM?: number;
}

export function UserAccuracyCircle({ center, accuracyM }: UserAccuracyCircleProps) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;

    if (center && accuracyM && accuracyM > 0 && accuracyM < 500) {
      if (!circleRef.current) {
        circleRef.current = new google.maps.Circle({
          map,
          center,
          radius: accuracyM,
          strokeColor: '#2563EB',
          strokeOpacity: 0.35,
          strokeWeight: 1,
          fillColor: '#2563EB',
          fillOpacity: 0.09,
          zIndex: 18,
          clickable: false,
        });
      } else {
        circleRef.current.setMap(map);
        circleRef.current.setCenter(center);
        circleRef.current.setRadius(accuracyM);
      }
    } else {
      circleRef.current?.setMap(null);
    }
  }, [map, center, accuracyM]);

  useEffect(() => {
    return () => {
      circleRef.current?.setMap(null);
    };
  }, []);

  return null;
}
