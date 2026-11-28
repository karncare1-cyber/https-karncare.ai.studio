import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import {
  SERVICE_AREAS,
  SUPPORTED_UI_LANGUAGES,
  findNearestServiceArea,
  type AgreementRecord,
  type LanguageCode,
  type MarketplaceProvider,
  type MarketplaceService,
  type MarketplaceStaff,
  type ServiceAreaOption,
  type WorkspaceData,
} from '../types/karncare.ts';

const MANUAL_AREA_STORAGE_KEY = 'karncare_manual_service_area_id';

export type GeolocationStatus = 'idle' | 'detecting' | 'detected' | 'denied' | 'unavailable' | 'error';

interface DetectedCoords {
  lat: number;
  lng: number;
  accuracyMeters: number | null;
}

interface AuthContextValue {
  firebaseUser: User | null;
  idToken: string | null;
  loadingAuth: boolean;
  marketplace: {
    providers: MarketplaceProvider[];
    staff: MarketplaceStaff[];
    services: MarketplaceService[];
    agreements: AgreementRecord[];
  };
  marketplaceLoading: boolean;
  workspace: WorkspaceData | null;
  workspaceLoading: boolean;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  selectedServiceArea: ServiceAreaOption;
  detectedServiceArea: ServiceAreaOption | null;
  detectedCoords: DetectedCoords | null;
  detectedDistanceKm: number | null;
  withinServiceHub: boolean;
  geoStatus: GeolocationStatus;
  geoNote: string | null;
  isManualLocationOverride: boolean;
  selectServiceArea: (areaIdOrName: string) => void;
  detectUserLocation: (applyDetectedAsActive?: boolean) => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshMarketplace: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  availabilitySyncTick: number;
  errorBanner: string | null;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readSavedManualArea(): ServiceAreaOption | null {
  try {
    const savedId = window.localStorage.getItem(MANUAL_AREA_STORAGE_KEY);
    if (!savedId) return null;
    return SERVICE_AREAS.find((a) => a.id === savedId || a.name === savedId) ?? null;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const initialSavedArea = typeof window !== 'undefined' ? readSavedManualArea() : null;
  const [selectedServiceArea, setSelectedServiceArea] = useState<ServiceAreaOption>(
    initialSavedArea ?? SERVICE_AREAS[0]
  );
  const [isManualLocationOverride, setIsManualLocationOverride] = useState<boolean>(
    Boolean(initialSavedArea)
  );
  const [detectedServiceArea, setDetectedServiceArea] = useState<ServiceAreaOption | null>(null);
  const [detectedCoords, setDetectedCoords] = useState<DetectedCoords | null>(null);
  const [detectedDistanceKm, setDetectedDistanceKm] = useState<number | null>(null);
  const [withinServiceHub, setWithinServiceHub] = useState<boolean>(true);
  const [geoStatus, setGeoStatus] = useState<GeolocationStatus>('idle');
  const [geoNote, setGeoNote] = useState<string | null>(null);

  const [marketplace, setMarketplace] = useState<{
    providers: MarketplaceProvider[];
    staff: MarketplaceStaff[];
    services: MarketplaceService[];
    agreements: AgreementRecord[];
  }>({ providers: [], staff: [], services: [], agreements: [] });
  const [marketplaceLoading, setMarketplaceLoading] = useState(true);

  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [availabilitySyncTick, setAvailabilitySyncTick] = useState(0);

  const selectServiceArea = useCallback((areaIdOrName: string) => {
    const match = SERVICE_AREAS.find(
      (a) => a.id === areaIdOrName || a.name.toLowerCase() === areaIdOrName.toLowerCase()
    );
    if (!match) return;
    setSelectedServiceArea(match);
    setIsManualLocationOverride(true);
    try {
      window.localStorage.setItem(MANUAL_AREA_STORAGE_KEY, match.id);
    } catch {
      // Ignore storage quota / privacy mode restrictions
    }
  }, []);

  const detectUserLocation = useCallback((applyDetectedAsActive = true) => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGeoStatus('unavailable');
      setGeoNote('Browser location unavailable');
      return;
    }

    setGeoStatus('detecting');
    setGeoNote('Detecting location...');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const accuracyMeters = Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null;

        const nearest = findNearestServiceArea(lat, lng);
        setDetectedCoords({ lat, lng, accuracyMeters });
        setDetectedServiceArea(nearest.area);
        setDetectedDistanceKm(nearest.distanceKm);
        setWithinServiceHub(nearest.withinServiceHub);
        setGeoStatus('detected');
        setGeoNote(
          nearest.withinServiceHub
            ? `GPS near ${nearest.area.name} (${nearest.distanceKm} km)`
            : `Nearest Karncare hub: ${nearest.area.label} (${nearest.distanceKm} km away)`
        );

        if (applyDetectedAsActive) {
          setSelectedServiceArea(nearest.area);
          setIsManualLocationOverride(false);
          try {
            window.localStorage.removeItem(MANUAL_AREA_STORAGE_KEY);
          } catch {
            // Ignore storage restrictions
          }
        }
      },
      (err) => {
        if (err.code === 1) {
          setGeoStatus('denied');
          setGeoNote('Location permission declined');
        } else if (err.code === 2) {
          setGeoStatus('unavailable');
          setGeoNote('GPS position unavailable');
        } else {
          setGeoStatus('error');
          setGeoNote('Location lookup timed out');
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 300000,
      }
    );
  }, []);

  useEffect(() => {
    const hasManualOverride = Boolean(readSavedManualArea());
    detectUserLocation(!hasManualOverride);
  }, [detectUserLocation]);

  const refreshMarketplace = useCallback(async (silent = false) => {
    if (!silent) setMarketplaceLoading(true);
    try {
      const res = await fetch('/api/v1/marketplace');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load marketplace');
      setMarketplace(data);
    } catch (err: unknown) {
      if (!silent) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to load marketplace data');
      }
    } finally {
      if (!silent) setMarketplaceLoading(false);
    }
  }, []);

  const apiFetch = useCallback(
    async <T = any>(url: string, options?: RequestInit): Promise<T> => {
      const activeToken = firebaseUser ? await firebaseUser.getIdToken() : idToken;
      if (!activeToken) {
        throw new Error('Please sign in to perform this action.');
      }
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
          ...(options?.headers || {}),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      return data as T;
    },
    [firebaseUser, idToken]
  );

  const refreshWorkspace = useCallback(async () => {
    if (!firebaseUser) return;
    setWorkspaceLoading(true);
    try {
      const token = await firebaseUser.getIdToken();
      setIdToken(token);
      const res = await fetch('/api/v1/workspace', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to sync workspace');
      setWorkspace(data);
      if (data.currentUser?.preferredLanguage) {
        const isSupported = SUPPORTED_UI_LANGUAGES.some(
          (l) => l.code === data.currentUser.preferredLanguage
        );
        setLanguage(isSupported ? (data.currentUser.preferredLanguage as LanguageCode) : 'en');
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Workspace sync error');
    } finally {
      setWorkspaceLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    refreshMarketplace();
  }, [refreshMarketplace]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/v1/events/staff-availability');
    const handleUpdate = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as {
          staffId?: string;
          availabilityStatus?: string;
        };
        if (data.staffId && data.availabilityStatus) {
          setMarketplace((prev) => ({
            ...prev,
            staff: prev.staff.map((st) =>
              st.id === data.staffId
                ? { ...st, availabilityStatus: data.availabilityStatus! }
                : st
            ),
          }));
        }
      } catch {
        // Fallback to full marketplace re-sync
      }
      setAvailabilitySyncTick((t) => t + 1);
      refreshMarketplace(true);
    };
    es.addEventListener('staff_availability', handleUpdate as EventListener);
    return () => {
      es.removeEventListener('staff_availability', handleUpdate as EventListener);
      es.close();
    };
  }, [refreshMarketplace]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        const token = await user.getIdToken();
        setIdToken(token);
      } else {
        setIdToken(null);
        setWorkspace(null);
      }
      setLoadingAuth(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      refreshWorkspace();
    }
  }, [firebaseUser, refreshWorkspace]);

  const signInWithGoogle = async () => {
    setErrorBanner(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const token = await result.user.getIdToken();
      setIdToken(token);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Sign-in cancelled or failed');
    }
  };

  const logout = async () => {
    await signOut(auth);
    setIdToken(null);
    setWorkspace(null);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        idToken,
        loadingAuth,
        marketplace,
        marketplaceLoading,
        workspace,
        workspaceLoading,
        language,
        setLanguage,
        selectedServiceArea,
        detectedServiceArea,
        detectedCoords,
        detectedDistanceKm,
        withinServiceHub,
        geoStatus,
        geoNote,
        isManualLocationOverride,
        selectServiceArea,
        detectUserLocation,
        signInWithGoogle,
        logout,
        refreshMarketplace,
        refreshWorkspace,
        apiFetch,
        availabilitySyncTick,
        errorBanner,
        clearError: () => setErrorBanner(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
