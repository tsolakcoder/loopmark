import { useCallback, useEffect, useRef, useState } from 'react';
import type { TrackPoint } from '../types/territory';

export type LocationPermissionState =
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'unknown';

export type LocationStatus = 'idle' | 'watching' | 'paused' | 'error';

interface UseGeolocationOptions {
  enabled: boolean;
  onPosition?: (point: TrackPoint) => void;
}

export function useGeolocation({ enabled, onPosition }: UseGeolocationOptions) {
  const [position, setPosition] = useState<TrackPoint | null>(null);
  const [permission, setPermission] = useState<LocationPermissionState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'unknown' : 'unavailable'
  );
  const [status, setStatus] = useState<LocationStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const onPositionRef = useRef(onPosition);

  useEffect(() => {
    onPositionRef.current = onPosition;
  }, [onPosition]);

  // Monitor browser geolocation permission state when supported
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setPermission('unavailable');
      return;
    }

    let permStatus: PermissionStatus | null = null;
    let active = true;

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((res) => {
          if (!active) return;
          permStatus = res;
          setPermission(res.state as LocationPermissionState);
          res.onchange = () => {
            setPermission(res.state as LocationPermissionState);
          };
        })
        .catch(() => {
          if (active) setPermission('prompt');
        });
    } else {
      setPermission('prompt');
    }

    return () => {
      active = false;
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, []);

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setStatus('paused');
  }, []);

  const startWatching = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setPermission('unavailable');
      setStatus('error');
      setErrorMessage('Geolocation is not supported on this device.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    setErrorMessage(null);
    setStatus('watching');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const point: TrackPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          speed: pos.coords.speed,
          timestamp: pos.timestamp || Date.now(),
        };
        setPermission('granted');
        setStatus('watching');
        setErrorMessage(null);
        setPosition(point);
        onPositionRef.current?.(point);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setPermission('denied');
          setStatus('error');
          setErrorMessage(
            'Location access was denied. Enable location permission in your browser settings to track live movement.'
          );
          if (watchIdRef.current !== null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
          }
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setStatus('error');
          setErrorMessage('GPS signal unavailable right now. Try moving outdoors or use Demo Walk.');
        } else if (err.code === err.TIMEOUT) {
          setErrorMessage('Waiting for a stronger GPS signal…');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 15000,
      }
    );
  }, []);

  useEffect(() => {
    if (enabled) {
      startWatching();
    } else {
      stopWatching();
    }
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [enabled, startWatching, stopWatching]);

  return {
    position,
    permission,
    status,
    errorMessage,
    requestLocation: startWatching,
    stopLocation: stopWatching,
  };
}

/**
 * Keeps the device screen awake while actively recording a walk/run/ride (where supported).
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let released = false;

    const acquire = async () => {
      try {
        const wl = navigator.wakeLock;
        if (!wl) return;
        const lock = await wl.request('screen');
        if (released) {
          await lock.release();
          return;
        }
        sentinel = lock;
      } catch {
        // Wake lock may be denied in background tabs or unsupported browsers
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !released) {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      released = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (sentinel) {
        void sentinel.release();
      }
    };
  }, [active]);
}
