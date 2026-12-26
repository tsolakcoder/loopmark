import type { ActivityType, LatLngPoint, Territory, TrackPoint } from '../types/territory';

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineDistance(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computePathDistance(points: LatLngPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineDistance(points[i - 1], points[i]);
  }
  return total;
}

export function computePolygonPerimeter(points: LatLngPoint[]): number {
  if (points.length < 2) return 0;
  const open = computePathDistance(points);
  const first = points[0];
  const last = points[points.length - 1];
  return open + haversineDistance(last, first);
}

/**
 * Exact spherical excess area formula on a sphere of radius EARTH_RADIUS_M (in square meters).
 * Works cleanly for both CW and CCW rings.
 */
export function computeSphericalArea(points: LatLngPoint[]): number {
  if (points.length < 3) return 0;
  let total = 0;
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const lng1 = p1.lng * DEG_TO_RAD;
    const lng2 = p2.lng * DEG_TO_RAD;
    const lat1 = p1.lat * DEG_TO_RAD;
    const lat2 = p2.lat * DEG_TO_RAD;
    total += (lng2 - lng1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }

  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

function projectToLocalMeters(point: LatLngPoint, origin: LatLngPoint): { x: number; y: number } {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  return {
    x: (point.lng - origin.lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
    y: (point.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M,
  };
}

function unprojectFromLocalMeters(xy: { x: number; y: number }, origin: LatLngPoint): LatLngPoint {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  return {
    lat: origin.lat + (xy.y / EARTH_RADIUS_M) * RAD_TO_DEG,
    lng: origin.lng + (xy.x / (EARTH_RADIUS_M * (Math.abs(cosLat) < 1e-6 ? 1e-6 : cosLat))) * RAD_TO_DEG,
  };
}

export function computePolygonCentroid(points: LatLngPoint[]): LatLngPoint {
  if (points.length === 0) return { lat: 0, lng: 0 };
  if (points.length < 3) {
    const sumLat = points.reduce((s, p) => s + p.lat, 0);
    const sumLng = points.reduce((s, p) => s + p.lng, 0);
    return { lat: sumLat / points.length, lng: sumLng / points.length };
  }

  const origin = points[0];
  const local = points.map((p) => projectToLocalMeters(p, origin));
  let signedArea = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < local.length; i++) {
    const a = local[i];
    const b = local[(i + 1) % local.length];
    const cross = a.x * b.y - b.x * a.y;
    signedArea += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }

  if (Math.abs(signedArea) < 1e-5) {
    const sumLat = points.reduce((s, p) => s + p.lat, 0);
    const sumLng = points.reduce((s, p) => s + p.lng, 0);
    return { lat: sumLat / points.length, lng: sumLng / points.length };
  }

  signedArea *= 0.5;
  cx /= 6 * signedArea;
  cy /= 6 * signedArea;
  return unprojectFromLocalMeters({ x: cx, y: cy }, origin);
}

export function computeBounds(points: LatLngPoint[]) {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const p of points) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }
  return { north, south, east, west };
}

interface SegmentIntersectionResult {
  polygon: LatLngPoint[];
  intersection: LatLngPoint;
  hitSegmentIndex: number;
}

/**
 * Checks if the newest segment (trail[n-2] -> trail[n-1]) intersects any earlier
 * non-adjacent segment of the trail, extracting the closed loop polygon.
 */
export function findSelfIntersectionLoop(
  trail: TrackPoint[],
  minAreaM2 = 20
): SegmentIntersectionResult | null {
  const n = trail.length;
  if (n < 4) return null;

  const origin = trail[0];
  const a1 = projectToLocalMeters(trail[n - 2], origin);
  const a2 = projectToLocalMeters(trail[n - 1], origin);
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;

  // Check from oldest to newest non-adjacent segment so we prefer the largest loop
  for (let i = 0; i <= n - 4; i++) {
    const b1 = projectToLocalMeters(trail[i], origin);
    const b2 = projectToLocalMeters(trail[i + 1], origin);
    const dx2 = b2.x - b1.x;
    const dy2 = b2.y - b1.y;

    const denom = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(denom) < 1e-6) continue;

    const qpx = b1.x - a1.x;
    const qpy = b1.y - a1.y;
    const t = (qpx * dy2 - qpy * dx2) / denom;
    const u = (qpx * dy1 - qpy * dx1) / denom;

    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      const ix = a1.x + t * dx1;
      const iy = a1.y + t * dy1;
      const intersection = unprojectFromLocalMeters({ x: ix, y: iy }, origin);

      const loopPoints: LatLngPoint[] = [intersection];
      for (let k = i + 1; k <= n - 2; k++) {
        loopPoints.push({ lat: trail[k].lat, lng: trail[k].lng });
      }

      if (loopPoints.length >= 3 && computeSphericalArea(loopPoints) >= minAreaM2) {
        return {
          polygon: loopPoints,
          intersection,
          hitSegmentIndex: i,
        };
      }
    }
  }

  return null;
}

export function checkProximityClosure(
  trail: TrackPoint[],
  snapRadiusM: number,
  minPathM = 40
): boolean {
  if (trail.length < 4) return false;
  const distance = computePathDistance(trail);
  if (distance < minPathM) return false;
  const start = trail[0];
  const latest = trail[trail.length - 1];
  return haversineDistance(start, latest) <= snapRadiusM;
}

export function distanceToStart(trail: TrackPoint[]): number {
  if (trail.length < 2) return 0;
  return haversineDistance(trail[0], trail[trail.length - 1]);
}

export function formatArea(areaM2: number): string {
  if (areaM2 < 10000) {
    return `${Math.round(areaM2).toLocaleString()} m²`;
  }
  if (areaM2 < 1000000) {
    return `${(areaM2 / 10000).toFixed(2)} ha`;
  }
  return `${(areaM2 / 1000000).toFixed(2)} km²`;
}

export function formatAreaCompact(areaM2: number): string {
  if (areaM2 < 10000) {
    return `${Math.round(areaM2).toLocaleString()} m²`;
  }
  if (areaM2 < 1000000) {
    return `${(areaM2 / 10000).toFixed(1)} ha`;
  }
  return `${(areaM2 / 1000000).toFixed(2)} km²`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatPace(distanceM: number, durationMs: number): string {
  if (distanceM < 10 || durationMs < 1000) return '—';
  const minPerKm = durationMs / 60000 / (distanceM / 1000);
  if (!Number.isFinite(minPerKm) || minPerKm > 99) return '—';
  const mins = Math.floor(minPerKm);
  const secs = Math.round((minPerKm - mins) * 60);
  return `${mins}:${String(secs === 60 ? 0 : secs).padStart(2, '0')} /km`;
}

export function generateTerritoryName(activity: ActivityType, timestamp: number): string {
  const date = new Date(timestamp);
  const hour = date.getHours();
  const timeOfDay =
    hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 21 ? 'Evening' : 'Night';
  const label =
    activity === 'walk'
      ? 'Walk'
      : activity === 'run'
        ? 'Run'
        : activity === 'cycle'
          ? 'Ride'
          : 'Loop';
  const monthDay = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${timeOfDay} ${label} · ${monthDay}`;
}

/**
 * Generates an organic rectangular-ish neighborhood loop centered near `center`
 * so desktop users can test real trail drawing and automatic loop closure.
 */
export function generateDemoLoopPoints(
  center: LatLngPoint,
  radiusMeters = 140,
  steps = 28
): LatLngPoint[] {
  const points: LatLngPoint[] = [];
  const startAngle = Math.random() * Math.PI * 2;
  const aspectX = 0.85 + Math.random() * 0.45;
  const aspectY = 0.85 + Math.random() * 0.4;
  const offsetDist = radiusMeters * 0.45;
  const offsetAngle = Math.random() * Math.PI * 2;
  const loopCenter = unprojectFromLocalMeters(
    {
      x: Math.cos(offsetAngle) * offsetDist,
      y: Math.sin(offsetAngle) * offsetDist,
    },
    center
  );

  for (let i = 0; i <= steps; i++) {
    const theta = startAngle + (i / steps) * Math.PI * 2;
    const harmonic = 1 + 0.14 * Math.sin(theta * 3 + 0.4) + 0.08 * Math.cos(theta * 2 - 0.7);
    const x = Math.cos(theta) * radiusMeters * aspectX * harmonic;
    const y = Math.sin(theta) * radiusMeters * aspectY * harmonic;
    points.push(unprojectFromLocalMeters({ x, y }, loopCenter));
  }

  return points;
}

export function territoriesToGeoJson(territories: Territory[]) {
  return {
    type: 'FeatureCollection' as const,
    features: territories.map((t) => {
      const ring = t.polygon.map((p) => [p.lng, p.lat]);
      if (ring.length > 0) {
        ring.push([ring[0][0], ring[0][1]]);
      }
      return {
        type: 'Feature' as const,
        properties: {
          id: t.id,
          name: t.name,
          activity: t.activity,
          color: t.color,
          areaM2: Math.round(t.areaM2),
          perimeterM: Math.round(t.perimeterM),
          durationMs: t.durationMs,
          createdAt: new Date(t.createdAt).toISOString(),
          closureMethod: t.closureMethod,
          notes: t.notes ?? '',
        },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [ring],
        },
      };
    }),
  };
}
