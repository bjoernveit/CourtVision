import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

interface VersionManifest {
  version?: string;
  builtAt?: string;
}

const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';

const POLL_INTERVAL_MS = 60_000;
const INITIAL_CHECK_DELAY_MS = 1_500;
const MIN_CHECK_GAP_MS = 10_000;

export const AppUpdateBanner: React.FC = () => {
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);

  const lastCheckAtRef = useRef<number>(0);
  const checkingRef = useRef<boolean>(false);

  const checkForUpdate = useCallback(async (force = false) => {
    if (!CURRENT_BUILD_ID) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (checkingRef.current) return;

    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < MIN_CHECK_GAP_MS) {
      return;
    }

    checkingRef.current = true;
    lastCheckAtRef.current = now;

    try {
      const versionUrl = new URL('version.json', window.location.href);
      versionUrl.searchParams.set('t', String(now));

      const response = await fetch(versionUrl.toString(), {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });

      if (!response.ok) return;
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return;
      }

      const data = (await response.json()) as VersionManifest;
      const remoteVersion =
        typeof data?.version === 'string' ? data.version.trim() : '';

      if (remoteVersion && remoteVersion !== CURRENT_BUILD_ID) {
        setAvailableVersion(remoteVersion);
      }
    } catch {
      // Network glitches or offline state should silently retry on next event
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void checkForUpdate(true);
    }, INITIAL_CHECK_DELAY_MS);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    }, POLL_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };

    const handleFocus = () => {
      void checkForUpdate(false);
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      void checkForUpdate(Boolean(event.persisted));
    };

    const handleOnline = () => {
      void checkForUpdate(true);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, [checkForUpdate]);

  const handleReload = useCallback(async () => {
    if (reloading) return;
    setReloading(true);

    try {
      const cleanupTasks: Promise<unknown>[] = [];
      if ('caches' in window) {
        cleanupTasks.push(
          window.caches
            .keys()
            .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
            .catch(() => undefined)
        );
      }
      if ('serviceWorker' in navigator) {
        cleanupTasks.push(
          navigator.serviceWorker
            .getRegistrations()
            .then((regs) => Promise.all(regs.map((reg) => reg.update())))
            .catch(() => undefined)
        );
      }
      if (cleanupTasks.length > 0) {
        await Promise.race([
          Promise.all(cleanupTasks),
          new Promise((resolve) => window.setTimeout(resolve, 300)),
        ]);
      }
    } catch {
      // Ignore cache cleanup errors and proceed with cache-bypassing reload
    }

    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('v', availableVersion || String(Date.now()));
    if (nextUrl.toString() === window.location.href) {
      nextUrl.searchParams.set('_cb', String(Date.now()));
    }
    window.location.replace(nextUrl.toString());
  }, [availableVersion, reloading]);

  if (!availableVersion || dismissedVersion === availableVersion) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:max-w-sm z-50 mb-[env(safe-area-inset-bottom)]"
    >
      <div className="bg-slate-900/95 backdrop-blur-md border border-orange-500/45 rounded-xl shadow-2xl px-3.5 py-2.5 flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-orange-500/15 border border-orange-500/30 flex items-center justify-center shrink-0">
          <RefreshCw
            className={`w-4 h-4 text-orange-400 ${reloading ? 'animate-spin' : ''}`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-slate-100 leading-tight">
            Neue Version verfügbar
          </p>
          <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
            Neu laden, um aktuelle Änderungen zu öffnen.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleReload()}
          disabled={reloading}
          className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          {reloading ? 'Lädt...' : 'Neu laden'}
        </button>
        <button
          type="button"
          onClick={() => setDismissedVersion(availableVersion)}
          disabled={reloading}
          aria-label="Update-Hinweis ausblenden"
          title="Später"
          className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
