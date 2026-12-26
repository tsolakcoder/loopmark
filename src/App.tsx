import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Crosshair,
  Layers,
  List,
  LocateFixed,
  LocateOff,
  X,
} from 'lucide-react';
import {
  type ActiveSession,
  type ActivityType,
  type AppSettings,
  type LatLngPoint,
  type MapStyleType,
  type Territory,
  type TrackPoint,
} from './types/territory';
import {
  checkProximityClosure,
  computePathDistance,
  computePolygonCentroid,
  computePolygonPerimeter,
  computeSphericalArea,
  distanceToStart,
  findSelfIntersectionLoop,
  formatArea,
  generateDemoLoopPoints,
  generateTerritoryName,
  haversineDistance,
  territoriesToGeoJson,
} from './lib/geometry';
import {
  loadActiveSession,
  loadSettings,
  loadTerritories,
  saveActiveSession,
  saveSettings,
  saveTerritories,
} from './lib/storage';
import { useGeolocation, useWakeLock } from './hooks/useGeolocation';
import { TerritoryMap } from './components/TerritoryMap';
import { TerritoryLedger } from './components/TerritoryLedger';
import { LiveControlsBar } from './components/LiveControlsBar';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

const MAP_STYLE_OPTIONS: { id: MapStyleType; label: string }[] = [
  { id: 'roadmap', label: 'Map' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'hybrid', label: 'Hybrid' },
];

function createId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [territories, setTerritories] = useState<Territory[]>(() => loadTerritories());
  const [session, setSession] = useState<ActiveSession | null>(() => loadActiveSession());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const [selectedTerritoryId, setSelectedTerritoryId] = useState<string | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const [tapToWalkActive, setTapToWalkActive] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulatedPosition, setSimulatedPosition] = useState<TrackPoint | null>(null);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [focusTerritorySignal, setFocusTerritorySignal] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [captureToast, setCaptureToast] = useState<Territory | null>(null);

  const mapCenterRef = useRef<LatLngPoint>({ lat: 37.7749, lng: -122.4194 });
  const simTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Listen for Google Maps quota/auth events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Persist territories, active session, and settings
  useEffect(() => {
    saveTerritories(territories);
  }, [territories]);

  useEffect(() => {
    saveActiveSession(session);
  }, [session]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Tick timer while recording
  useEffect(() => {
    if (!session) return;
    setNowTs(Date.now());
    const id = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session]);

  // Keep phone screen awake while actively recording
  useWakeLock(Boolean(session));

  const stopSimulation = useCallback(() => {
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setIsSimulating(false);
    setSimulatedPosition(null);
  }, []);

  const showCaptureToast = useCallback((territory: Territory) => {
    setCaptureToast(territory);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setCaptureToast(null);
    }, 4500);
  }, []);

  const finalizeTerritory = useCallback(
    (
      active: ActiveSession,
      polygon: LatLngPoint[],
      closureMethod: Territory['closureMethod']
    ) => {
      const areaM2 = computeSphericalArea(polygon);
      if (areaM2 < 5 || polygon.length < 3) return null;

      const createdAt = Date.now();
      const newTerritory: Territory = {
        id: createId(),
        name: generateTerritoryName(active.activity, createdAt),
        activity: active.activity,
        color: active.color,
        polygon,
        centroid: computePolygonCentroid(polygon),
        areaM2,
        perimeterM: computePolygonPerimeter(polygon),
        durationMs: Math.max(1000, createdAt - active.startedAt),
        createdAt,
        closureMethod,
      };

      setTerritories((prev) => [newTerritory, ...prev]);
      setSelectedTerritoryId(newTerritory.id);
      setTapToWalkActive(false);
      stopSimulation();
      showCaptureToast(newTerritory);
      return newTerritory;
    },
    [showCaptureToast, stopSimulation]
  );

  const sessionRef = useRef<ActiveSession | null>(session);

  const commitSession = useCallback((next: ActiveSession | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const appendPointToSession = useCallback(
    (point: TrackPoint, options?: { bypassAccuracyFilter?: boolean; minStepM?: number }) => {
      const cfg = settingsRef.current;
      const prev = sessionRef.current;
      if (!prev) return;

      // Filter noisy GPS jumps unless bypassed (e.g., simulation or manual tap)
      if (
        !options?.bypassAccuracyFilter &&
        typeof point.accuracy === 'number' &&
        point.accuracy > cfg.minAccuracyM
      ) {
        return;
      }

      const last = prev.trail[prev.trail.length - 1];
      const minStep = options?.minStepM ?? 3;
      if (last && haversineDistance(last, point) < minStep) {
        return;
      }

      const nextTrail = [...prev.trail, point].slice(-2000);
      const nextDistance = computePathDistance(nextTrail);

      if (cfg.autoCloseLoops) {
        // 1. Check self-intersection loop capture first
        const intersect = findSelfIntersectionLoop(nextTrail, 20);
        if (intersect) {
          commitSession(null);
          finalizeTerritory(prev, intersect.polygon, 'auto-intersection');
          return;
        }

        // 2. Check proximity return to start pin
        if (checkProximityClosure(nextTrail, cfg.snapRadiusM, 40)) {
          const poly = nextTrail.slice(0, -1).map((p) => ({ lat: p.lat, lng: p.lng }));
          if (poly.length >= 3 && computeSphericalArea(poly) >= 10) {
            commitSession(null);
            finalizeTerritory(prev, poly, 'auto-proximity');
            return;
          }
        }
      }

      commitSession({
        ...prev,
        trail: nextTrail,
        distanceM: nextDistance,
      });
    },
    [commitSession, finalizeTerritory]
  );

  // Live always-on GPS tracking
  const isSimulatingRef = useRef(isSimulating);
  useEffect(() => {
    isSimulatingRef.current = isSimulating;
  }, [isSimulating]);

  const handleGpsPosition = useCallback(
    (point: TrackPoint) => {
      if (sessionRef.current?.source === 'gps' && !isSimulatingRef.current) {
        appendPointToSession(point);
      }
    },
    [appendPointToSession]
  );

  const geo = useGeolocation({
    enabled: settings.alwaysOnLocation,
    onPosition: handleGpsPosition,
  });

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStartRecording = useCallback(() => {
    stopSimulation();
    setSelectedTerritoryId(null);
    const initialTrail: TrackPoint[] = geo.position ? [geo.position] : [];
    commitSession({
      id: createId(),
      activity: settings.preferredActivity,
      color: settings.preferredColor,
      startedAt: Date.now(),
      trail: initialTrail,
      distanceM: 0,
      source: 'gps',
    });
    if (!geo.position && settings.alwaysOnLocation) {
      geo.requestLocation();
    }
  }, [commitSession, geo, settings.alwaysOnLocation, settings.preferredActivity, settings.preferredColor, stopSimulation]);

  const handleCloseManually = useCallback(() => {
    const active = sessionRef.current;
    if (!active || active.trail.length < 3) return;
    const polygon = active.trail.map((p) => ({ lat: p.lat, lng: p.lng }));
    const created = finalizeTerritory(active, polygon, 'manual');
    if (created) {
      commitSession(null);
    }
  }, [commitSession, finalizeTerritory]);

  const handleDiscardSession = useCallback(() => {
    stopSimulation();
    setTapToWalkActive(false);
    commitSession(null);
  }, [commitSession, stopSimulation]);

  const handleToggleTapToWalk = useCallback(() => {
    stopSimulation();
    setTapToWalkActive((prev) => {
      const next = !prev;
      if (next && !sessionRef.current) {
        setSelectedTerritoryId(null);
        commitSession({
          id: createId(),
          activity: settings.preferredActivity,
          color: settings.preferredColor,
          startedAt: Date.now(),
          trail: [],
          distanceM: 0,
          source: 'tap',
        });
      }
      return next;
    });
  }, [commitSession, settings.preferredActivity, settings.preferredColor, stopSimulation]);

  const handleMapTapPoint = useCallback(
    (point: LatLngPoint) => {
      const trackPt: TrackPoint = {
        lat: point.lat,
        lng: point.lng,
        timestamp: Date.now(),
        accuracy: 3,
      };
      setSimulatedPosition(trackPt);
      if (!sessionRef.current) {
        commitSession({
          id: createId(),
          activity: settings.preferredActivity,
          color: settings.preferredColor,
          startedAt: Date.now(),
          trail: [trackPt],
          distanceM: 0,
          source: 'tap',
        });
      } else {
        appendPointToSession(trackPt, { bypassAccuracyFilter: true, minStepM: 1 });
      }
    },
    [appendPointToSession, commitSession, settings.preferredActivity, settings.preferredColor]
  );

  const handleStartDemoWalk = useCallback(() => {
    stopSimulation();
    setTapToWalkActive(false);
    setSelectedTerritoryId(null);

    const origin = geo.position
      ? { lat: geo.position.lat, lng: geo.position.lng }
      : mapCenterRef.current;

    const loopPoints = generateDemoLoopPoints(origin, 130, 26);
    const first: TrackPoint = {
      lat: loopPoints[0].lat,
      lng: loopPoints[0].lng,
      timestamp: Date.now(),
      accuracy: 4,
    };

    const newSession: ActiveSession = {
      id: createId(),
      activity: settings.preferredActivity,
      color: settings.preferredColor,
      startedAt: Date.now(),
      trail: [first],
      distanceM: 0,
      source: 'simulated',
    };

    commitSession(newSession);
    setSimulatedPosition(first);
    setIsSimulating(true);
    setSettings((prev) => ({ ...prev, followUser: true }));

    // On mobile, collapse the drawer so user watches the loop draw live
    if (window.innerWidth < 900) {
      setLedgerOpen(false);
    }

    let stepIdx = 1;
    simTimerRef.current = window.setInterval(() => {
      if (stepIdx >= loopPoints.length) {
        stopSimulation();
        return;
      }
      const nextPt = loopPoints[stepIdx];
      const prevPt = loopPoints[stepIdx - 1];
      const heading =
        (Math.atan2(nextPt.lng - prevPt.lng, nextPt.lat - prevPt.lat) * 180) / Math.PI;
      const trackPt: TrackPoint = {
        lat: nextPt.lat,
        lng: nextPt.lng,
        timestamp: Date.now(),
        accuracy: 4,
        heading,
      };
      setSimulatedPosition(trackPt);
      appendPointToSession(trackPt, { bypassAccuracyFilter: true, minStepM: 1 });
      stepIdx += 1;
    }, 320);
  }, [appendPointToSession, geo.position, settings.preferredActivity, settings.preferredColor, stopSimulation]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (simTimerRef.current !== null) window.clearInterval(simTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Keyboard Escape closes selection/menus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMapMenuOpen(false);
        if (selectedTerritoryId) setSelectedTerritoryId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedTerritoryId]);

  const handleUpdateTerritory = useCallback(
    (id: string, patch: Partial<Pick<Territory, 'name' | 'notes' | 'color'>>) => {
      setTerritories((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    },
    []
  );

  const handleDeleteTerritory = useCallback((id: string) => {
    setTerritories((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleClearAll = useCallback(() => {
    setTerritories([]);
    setSelectedTerritoryId(null);
  }, []);

  const handleExportGeoJson = useCallback(
    (subset?: Territory[]) => {
      const target = subset ?? territories;
      if (target.length === 0) return;
      const data = JSON.stringify(territoriesToGeoJson(target), null, 2);
      const blob = new Blob([data], { type: 'application/geo+json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        target.length === 1
          ? `loopmark-${target[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.geojson`
          : `loopmark-territories-${new Date().toISOString().slice(0, 10)}.geojson`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
    [territories]
  );

  const handleFocusTerritory = useCallback((id: string) => {
    setFocusTerritorySignal({ id, nonce: Date.now() });
    setSettings((prev) => ({ ...prev, followUser: false }));
  }, []);

  const handleSelectTerritoryFromMap = useCallback((id: string) => {
    setSelectedTerritoryId(id);
    setLedgerOpen(true);
  }, []);

  const handleRecenter = useCallback(() => {
    setSettings((prev) => ({ ...prev, followUser: true }));
    setRecenterSignal((n) => n + 1);
    if (!geo.position && settings.alwaysOnLocation) {
      geo.requestLocation();
    }
  }, [geo, settings.alwaysOnLocation]);

  const handleToggleAlwaysOn = useCallback(() => {
    setSettings((prev) => ({ ...prev, alwaysOnLocation: !prev.alwaysOnLocation }));
  }, []);

  const handleMapCenterChange = useCallback((center: LatLngPoint) => {
    mapCenterRef.current = center;
  }, []);

  const handleUserDragMap = useCallback(() => {
    if (settings.followUser) {
      setSettings((prev) => ({ ...prev, followUser: false }));
    }
  }, [settings.followUser]);

  const previewAreaM2 = useMemo(() => {
    if (!session || session.trail.length < 3) return 0;
    return computeSphericalArea(session.trail);
  }, [session]);

  const distToStartM = useMemo(() => {
    if (!session || session.trail.length < 2) return 0;
    return distanceToStart(session.trail);
  }, [session]);

  const nearStart = Boolean(
    session &&
      session.trail.length >= 4 &&
      session.distanceM >= 40 &&
      distToStartM <= settings.snapRadiusM
  );

  const totalAreaM2 = useMemo(
    () => territories.reduce((sum, t) => sum + t.areaM2, 0),
    [territories]
  );

  const locationLabel = !settings.alwaysOnLocation
    ? 'Location Off'
    : geo.permission === 'denied'
      ? 'Permission Blocked'
      : geo.position
        ? `GPS ±${Math.round(geo.position.accuracy ?? 0)}m`
        : 'Locating…';

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#F6F6F3] flex flex-col">
      {/* Demo Key Quota Banner (Case A) */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Main viewport container */}
      <div className="relative flex-1 min-h-0 w-full">
        {MAPS_API_KEY ? (
          <APIProvider apiKey={MAPS_API_KEY}>
            <TerritoryMap
              territories={territories}
              selectedTerritoryId={selectedTerritoryId}
              onSelectTerritory={handleSelectTerritoryFromMap}
              userPosition={geo.position}
              simulatedPosition={simulatedPosition}
              session={session}
              snapRadiusM={settings.snapRadiusM}
              nearStart={nearStart}
              mapType={settings.mapType}
              followUser={settings.followUser}
              onUserDragMap={handleUserDragMap}
              tapToWalkActive={tapToWalkActive}
              onMapTapPoint={handleMapTapPoint}
              recenterSignal={recenterSignal}
              focusTerritorySignal={focusTerritorySignal}
              onCenterChange={handleMapCenterChange}
            />
          </APIProvider>
        ) : (
          <div className="flex items-center justify-center w-full h-full bg-[#ECECE6] p-6 text-center">
            <div className="max-w-sm">
              <p className="font-display text-xl font-semibold text-[#111827]">
                Google Maps key not configured
              </p>
              <p className="mt-2 text-sm text-[#52525B]">
                Enable Google Maps Platform in your environment secrets to render the live territory map.
              </p>
            </div>
          </div>
        )}

        {/* Top Floating Compact Header */}
        <header className="pointer-events-none absolute top-0 left-0 right-0 z-30 flex items-center justify-between gap-3 px-3 sm:px-4 pt-safe">
          <div className="pointer-events-auto flex items-center gap-3 bg-white/95 backdrop-blur-md border border-black/10 shadow-sm rounded-xl px-3.5 h-11">
            <span className="font-display text-base font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
              Loopmark
            </span>
            {!ledgerOpen && (
              <>
                <span className="h-4 w-px bg-black/10" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setLedgerOpen(true)}
                  className="flex items-center gap-1.5 text-xs font-medium text-[#111827] hover:text-[#0E9F6E] transition-colors whitespace-nowrap shrink-0"
                >
                  <List className="w-3.5 h-3.5" />
                  <span className="font-mono tabular-nums">{formatArea(totalAreaM2)}</span>
                </button>
              </>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleAlwaysOn}
              title={
                settings.alwaysOnLocation
                  ? 'Pause always-on location tracking'
                  : 'Enable always-on location tracking'
              }
              className={`flex items-center gap-1.5 px-3 h-11 rounded-xl border text-xs font-medium backdrop-blur-md shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                settings.alwaysOnLocation && geo.permission !== 'denied'
                  ? 'bg-white/95 border-black/10 text-[#111827] hover:bg-white'
                  : 'bg-amber-50/95 border-amber-200 text-amber-900 hover:bg-amber-50'
              }`}
            >
              {settings.alwaysOnLocation && geo.permission !== 'denied' ? (
                <LocateFixed className="w-3.5 h-3.5 text-[#0E9F6E]" />
              ) : (
                <LocateOff className="w-3.5 h-3.5 text-amber-700" />
              )}
              <span className="font-mono tabular-nums hidden sm:inline">
                {locationLabel}
              </span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMapMenuOpen((o) => !o)}
                aria-label="Map layer"
                className="flex items-center justify-center w-11 h-11 rounded-xl bg-white/95 backdrop-blur-md border border-black/10 shadow-sm text-[#111827] hover:bg-white transition-colors"
              >
                <Layers className="w-4 h-4" />
              </button>
              {mapMenuOpen && (
                <div className="absolute right-0 mt-2 w-32 bg-white/95 backdrop-blur-md border border-black/10 shadow-lg rounded-xl p-1 z-40">
                  {MAP_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        handleUpdateSettings({ mapType: opt.id });
                        setMapMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
                        settings.mapType === opt.id
                          ? 'bg-[#111827] text-white'
                          : 'text-[#111827] hover:bg-[#F6F6F3]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleRecenter}
              aria-label="Center on my location"
              title="Center on my location"
              className={`flex items-center justify-center w-11 h-11 rounded-xl border shadow-sm backdrop-blur-md transition-colors ${
                settings.followUser
                  ? 'bg-[#111827] border-[#111827] text-white'
                  : 'bg-white/95 border-black/10 text-[#111827] hover:bg-white'
              }`}
            >
              <Crosshair className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Left Desktop Ledger Panel */}
        {ledgerOpen && (
          <aside className="hidden md:block absolute top-16 left-4 bottom-4 w-[328px] z-20 rounded-2xl overflow-hidden border border-black/10 shadow-lg">
            <TerritoryLedger
              territories={territories}
              selectedId={selectedTerritoryId}
              onSelectTerritory={setSelectedTerritoryId}
              onFocusTerritory={handleFocusTerritory}
              onUpdateTerritory={handleUpdateTerritory}
              onDeleteTerritory={handleDeleteTerritory}
              onClearAll={handleClearAll}
              onExportGeoJson={handleExportGeoJson}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onCloseDrawer={() => setLedgerOpen(false)}
              onStartDemoWalk={handleStartDemoWalk}
              onRequestLocation={geo.requestLocation}
              permission={geo.permission}
            />
          </aside>
        )}

        {/* Mobile Bottom Sheet Ledger */}
        {ledgerOpen && (
          <div className="md:hidden fixed inset-0 z-40 flex flex-col justify-end bg-black/35 backdrop-blur-[2px]">
            <button
              type="button"
              aria-label="Dismiss drawer"
              onClick={() => setLedgerOpen(false)}
              className="flex-1 w-full"
            />
            <div className="h-[68dvh] w-full rounded-t-3xl overflow-hidden shadow-2xl">
              <TerritoryLedger
                territories={territories}
                selectedId={selectedTerritoryId}
                onSelectTerritory={setSelectedTerritoryId}
                onFocusTerritory={(id) => {
                  handleFocusTerritory(id);
                  setLedgerOpen(false);
                }}
                onUpdateTerritory={handleUpdateTerritory}
                onDeleteTerritory={handleDeleteTerritory}
                onClearAll={handleClearAll}
                onExportGeoJson={handleExportGeoJson}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onCloseDrawer={() => setLedgerOpen(false)}
                onStartDemoWalk={handleStartDemoWalk}
                onRequestLocation={geo.requestLocation}
                permission={geo.permission}
              />
            </div>
          </div>
        )}

        {/* Subtle GPS Permission / Error Notice */}
        {settings.alwaysOnLocation && geo.errorMessage && !isSimulating && (
          <div
            className={`absolute top-16 right-4 z-20 max-w-xs bg-white/95 backdrop-blur-md border border-black/10 shadow-md rounded-xl px-3.5 py-2.5 text-xs text-[#111827] ${
              ledgerOpen ? 'md:left-auto' : ''
            }`}
          >
            <p className="leading-snug text-[#52525B]">{geo.errorMessage}</p>
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={geo.requestLocation}
                className="font-semibold text-[#0E9F6E] hover:underline"
              >
                Retry GPS
              </button>
              <button
                type="button"
                onClick={handleStartDemoWalk}
                className="font-semibold text-[#111827] hover:underline"
              >
                Try Demo Loop
              </button>
            </div>
          </div>
        )}

        {/* Territory Claimed Toast */}
        {captureToast && (
          <div
            role="status"
            className="animate-capture-pop absolute top-20 left-1/2 z-40 flex items-center gap-3 bg-[#111827] text-white px-4 py-3 rounded-xl shadow-xl max-w-[92vw]"
          >
            <span
              className="w-3 h-3 rounded-sm shrink-0"
              style={{ backgroundColor: captureToast.color }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-xs font-medium text-white/70">Territory claimed</p>
              <p className="text-sm font-semibold tabular-nums truncate">
                {formatArea(captureToast.areaM2)} · {captureToast.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCaptureToast(null)}
              aria-label="Dismiss notification"
              className="p-1 text-white/60 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Bottom-Center Floating Controls Dock */}
        <div
          className={`pointer-events-none absolute bottom-0 right-0 z-20 px-3 sm:px-4 pb-safe flex justify-center transition-[left] ${
            ledgerOpen ? 'left-0 md:left-[344px]' : 'left-0'
          }`}
        >
          <div className="pointer-events-auto w-full flex justify-center">
            <LiveControlsBar
              session={session}
              activity={settings.preferredActivity}
              color={settings.preferredColor}
              onChangeActivity={(a: ActivityType) =>
                handleUpdateSettings({ preferredActivity: a })
              }
              onChangeColor={(c: string) =>
                handleUpdateSettings({ preferredColor: c })
              }
              onStartRecording={handleStartRecording}
              onCloseShape={handleCloseManually}
              onDiscardSession={handleDiscardSession}
              onStartDemoWalk={handleStartDemoWalk}
              onToggleTapToWalk={handleToggleTapToWalk}
              tapToWalkActive={tapToWalkActive}
              isSimulating={isSimulating}
              elapsedMs={session ? Math.max(0, nowTs - session.startedAt) : 0}
              previewAreaM2={previewAreaM2}
              distToStartM={distToStartM}
              nearStart={nearStart}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
