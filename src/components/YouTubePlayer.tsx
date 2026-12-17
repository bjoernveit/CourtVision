import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { formatVideoTime } from '../lib/validation';
import type { Quarter } from '../types/basketball';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (ev: { target: YTPlayerInstance }) => void;
            onStateChange?: (ev: { data: number }) => void;
            onError?: (ev: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setPlaybackRate: (rate: number) => void;
  destroy: () => void;
}

export interface YouTubePlayerHandle {
  seekTo: (seconds: number, autoPlay?: boolean) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  getCurrentTime: () => number;
}

export interface LiveVideoScore {
  homeTeamName: string;
  awayTeamName: string;
  homeTeamColor: string;
  awayTeamColor: string;
  homeScore: number;
  awayScore: number;
  quarter: Quarter;
  quarterHomeScore: number;
  quarterAwayScore: number;
}

interface YouTubePlayerProps {
  videoId: string;
  youtubeUrl: string;
  initialStartSec?: number;
  autoPlayOnReady?: boolean;
  liveScore?: LiveVideoScore | null;
  fullscreenStatBar?: React.ReactNode;
  onFullscreenElementChange?: (el: HTMLElement | null) => void;
  onTimeUpdate?: (currentSec: number, durationSec: number, isPlaying: boolean) => void;
}

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const YouTubePlayer = React.memo(
  forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
    (
      {
        videoId,
        youtubeUrl,
        initialStartSec,
        autoPlayOnReady,
        liveScore,
        fullscreenStatBar,
        onFullscreenElementChange,
        onTimeUpdate,
      },
      ref
    ) => {
      const wrapperRef = useRef<HTMLDivElement | null>(null);
      const containerRef = useRef<HTMLDivElement | null>(null);
      const playerRef = useRef<YTPlayerInstance | null>(null);
      const [ready, setReady] = useState(false);
      const [isPlaying, setIsPlaying] = useState(false);
      const [currentTime, setCurrentTime] = useState(0);
      const [duration, setDuration] = useState(0);
      const [playbackRate, setPlaybackRate] = useState(1);
      const [embedError, setEmbedError] = useState<string | null>(null);
      const [isFullscreen, setIsFullscreen] = useState(false);

      const onTimeUpdateRef = useRef(onTimeUpdate);
      onTimeUpdateRef.current = onTimeUpdate;
      const onFullscreenElementChangeRef = useRef(onFullscreenElementChange);
      onFullscreenElementChangeRef.current = onFullscreenElementChange;
      const initialStartSecRef = useRef(initialStartSec);
      initialStartSecRef.current = initialStartSec;
      const autoPlayOnReadyRef = useRef(autoPlayOnReady);
      autoPlayOnReadyRef.current = autoPlayOnReady;
      const lastEmittedSecRef = useRef(-1);
      const lastEmittedDurRef = useRef(-1);
      const lastEmittedPlayRef = useRef(false);

      const emitTime = (secRaw: number, durRaw: number, playing: boolean, force = false) => {
        const sec = Math.max(0, Math.floor(secRaw));
        const dur = Math.max(0, Math.floor(durRaw));
        if (
          force ||
          sec !== lastEmittedSecRef.current ||
          dur !== lastEmittedDurRef.current ||
          playing !== lastEmittedPlayRef.current
        ) {
          lastEmittedSecRef.current = sec;
          lastEmittedDurRef.current = dur;
          lastEmittedPlayRef.current = playing;
          setCurrentTime(sec);
          if (dur > 0) setDuration(dur);
          onTimeUpdateRef.current?.(sec, dur, playing);
        }
      };

      useEffect(() => {
        let cancelled = false;
        setReady(false);
        setEmbedError(null);
        setCurrentTime(0);
        setDuration(0);
        lastEmittedSecRef.current = -1;
        lastEmittedDurRef.current = -1;
        lastEmittedPlayRef.current = false;

        void loadYouTubeApi().then(() => {
          if (cancelled || !containerRef.current || !window.YT?.Player) return;

          // Clear any leftover iframe
          containerRef.current.innerHTML = '';
          const targetEl = document.createElement('div');
          containerRef.current.appendChild(targetEl);

          const startAt = Math.max(0, Math.floor(initialStartSecRef.current || 0));
          playerRef.current = new window.YT.Player(targetEl, {
            videoId,
            playerVars: {
              controls: 0,
              disablekb: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              iv_load_policy: 3,
              fs: 0,
              origin: window.location.origin,
              ...(startAt > 0 ? { start: startAt } : {}),
            },
            events: {
              onReady: (ev) => {
                if (cancelled) return;
                const iframe = containerRef.current?.querySelector('iframe');
                if (iframe) {
                  iframe.setAttribute(
                    'allow',
                    'autoplay; encrypted-media; picture-in-picture; fullscreen'
                  );
                  iframe.setAttribute('allowfullscreen', 'true');
                }
                setReady(true);
                const dur = ev.target.getDuration() || 0;
                const initSec = Math.max(0, Math.floor(initialStartSecRef.current || 0));
                if (initSec > 0) {
                  ev.target.seekTo(initSec, true);
                }
                if (autoPlayOnReadyRef.current) {
                  ev.target.playVideo();
                }
                emitTime(initSec, dur, Boolean(autoPlayOnReadyRef.current), true);
              },
              onStateChange: (ev) => {
                if (cancelled) return;
                const playing = ev.data === (window.YT?.PlayerState?.PLAYING ?? 1);
                setIsPlaying(playing);
                const t = playerRef.current?.getCurrentTime() || 0;
                const d = playerRef.current?.getDuration() || 0;
                emitTime(t, d, playing, true);
              },
              onError: (ev) => {
                if (cancelled) return;
                if (ev.data === 101 || ev.data === 150) {
                  setEmbedError(
                    'Der YouTube-Uploader hat die Einbettung dieses Videos deaktiviert. Du kannst trotzdem Zeitstempel erfassen oder ein anderes Video verlinken.'
                  );
                } else {
                  setEmbedError(
                    'Das YouTube-Video konnte nicht geladen werden. Bitte prüfe den Link.'
                  );
                }
              },
            },
          });
        });

        return () => {
          cancelled = true;
          try {
            playerRef.current?.destroy();
          } catch {
            // ignore destroy errors
          }
          playerRef.current = null;
        };
      }, [videoId]);

      // Poll only while playing, and emit only when floored second / state changes
      useEffect(() => {
        if (!ready || !isPlaying) return;
        const interval = window.setInterval(() => {
          const p = playerRef.current;
          if (!p) return;
          try {
            const t = p.getCurrentTime() || 0;
            const d = p.getDuration() || 0;
            const playing = p.getPlayerState() === (window.YT?.PlayerState?.PLAYING ?? 1);
            if (playing !== isPlaying) setIsPlaying(playing);
            emitTime(t, d, playing, false);
          } catch {
            // ignore transient calls
          }
        }, 500);
        return () => window.clearInterval(interval);
      }, [ready, isPlaying]);

      const seekRelative = (delta: number) => {
        const p = playerRef.current;
        if (!p) return;
        const next = Math.max(0, (p.getCurrentTime() || 0) + delta);
        p.seekTo(next, true);
        emitTime(next, duration, isPlaying, true);
      };

      const togglePlay = () => {
        const p = playerRef.current;
        if (!p) return;
        if (isPlaying) {
          p.pauseVideo();
        } else {
          p.playVideo();
        }
      };

      const handleRateChange = (rate: number) => {
        setPlaybackRate(rate);
        try {
          playerRef.current?.setPlaybackRate(rate);
        } catch {
          // ignore
        }
      };

      useEffect(() => {
        const onFsChange = () => {
          const active = document.fullscreenElement === wrapperRef.current;
          setIsFullscreen(active);
          onFullscreenElementChangeRef.current?.(active ? wrapperRef.current : null);
        };
        document.addEventListener('fullscreenchange', onFsChange);
        return () => {
          document.removeEventListener('fullscreenchange', onFsChange);
          onFullscreenElementChangeRef.current?.(null);
        };
      }, []);

      const toggleFullscreen = () => {
        const el = wrapperRef.current;
        if (!el) return;
        if (document.fullscreenElement === el) {
          void document.exitFullscreen?.();
        } else {
          void el.requestFullscreen?.();
        }
      };

      useImperativeHandle(ref, () => ({
        seekTo: (seconds: number, autoPlay = true) => {
          const p = playerRef.current;
          const clamped = Math.max(0, seconds);
          if (p) {
            const state = p.getPlayerState?.();
            p.seekTo(clamped, true);
            if (autoPlay && state !== 1 && state !== 3) {
              p.playVideo();
            }
          }
          emitTime(clamped, duration, autoPlay || isPlaying, true);
        },
        play: () => playerRef.current?.playVideo(),
        pause: () => playerRef.current?.pauseVideo(),
        togglePlay,
        getCurrentTime: () => playerRef.current?.getCurrentTime() || currentTime,
      }));

      return (
        <div
          ref={wrapperRef}
          className={
            isFullscreen
              ? 'flex flex-col h-screen w-screen bg-black'
              : 'bg-slate-900 border border-slate-800 rounded-xl overflow-hidden [contain:layout_style]'
          }
        >
          {/* 16:9 YouTube Container */}
          <div
            className={
              isFullscreen
                ? 'relative flex-1 min-h-0 w-full bg-black'
                : 'relative aspect-video w-full bg-black [contain:strict]'
            }
          >
            <div ref={containerRef} className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full" />
            {ready && !embedError && (
              <div
                onClick={togglePlay}
                onDoubleClick={toggleFullscreen}
                title={isPlaying ? 'Klick zum Pausieren (Doppelklick: Vollbild)' : 'Klick zum Abspielen (Doppelklick: Vollbild)'}
                className="absolute inset-0 z-10 cursor-pointer bg-transparent select-none"
              />
            )}
            {embedError && (
              <div className="absolute inset-0 z-20 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-center gap-3">
                <AlertCircle className="w-8 h-8 text-amber-400" />
                <p className="text-sm text-slate-200 max-w-md">{embedError}</p>
                <a
                  href={youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors"
                >
                  <span>Auf YouTube öffnen</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>

          {/* Live Score Bar (only when not in manual box score mode) */}
          {liveScore && (
            <div className="px-3.5 py-2 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                <span className="font-sans font-medium text-slate-400">Live Score</span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-orange-400 font-semibold">{liveScore.quarter}</span>
              </div>

              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: liveScore.homeTeamColor }}
                  />
                  <span className="text-xs font-medium text-slate-200 truncate max-w-[110px] sm:max-w-[160px]">
                    {liveScore.homeTeamName}
                  </span>
                </div>
                <div className="font-mono tabular-nums text-base font-bold text-slate-100 px-1.5 whitespace-nowrap">
                  {liveScore.homeScore}
                  <span className="text-slate-600 mx-1">:</span>
                  {liveScore.awayScore}
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-medium text-slate-200 truncate max-w-[110px] sm:max-w-[160px]">
                    {liveScore.awayTeamName}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: liveScore.awayTeamColor }}
                  />
                </div>
              </div>

              <div
                className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap"
                title={`Punktestand im laufenden Viertel (${liveScore.quarter}) bis zur aktuellen Videozeit`}
              >
                {liveScore.quarter}:{' '}
                <span className="text-slate-200 font-semibold">
                  {liveScore.quarterHomeScore}:{liveScore.quarterAwayScore}
                </span>
              </div>
            </div>
          )}

          {/* Fullscreen Quick-Stat Bar */}
          {isFullscreen && fullscreenStatBar && (
            <div className="bg-slate-950/95 border-t border-slate-800 px-3 py-2">
              {fullscreenStatBar}
            </div>
          )}

          {/* Transport Bar */}
          <div className="px-3 py-2.5 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => seekRelative(-5)}
                title="5 Sekunden zurück"
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono tabular-nums inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>5s</span>
              </button>
              <button
                type="button"
                onClick={() => seekRelative(-2)}
                title="2 Sekunden zurück"
                className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0"
              >
                -2s
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Abspielen</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => seekRelative(2)}
                title="2 Sekunden vor"
                className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0"
              >
                +2s
              </button>
              <button
                type="button"
                onClick={() => seekRelative(5)}
                title="5 Sekunden vor"
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono tabular-nums inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <span>5s</span>
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Current Time Display */}
            <div className="font-mono tabular-nums text-xs text-slate-300 flex items-center gap-1.5">
              <span className="text-slate-100 font-semibold">{formatVideoTime(currentTime)}</span>
              <span className="text-slate-500">/</span>
              <span className="text-slate-400">
                {duration > 0 ? formatVideoTime(duration) : '--:--'}
              </span>
            </div>

            {/* Playback Speed + Fullscreen */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-950/70 p-0.5 rounded-lg border border-slate-800">
                {RATES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleRateChange(r)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                      playbackRate === r
                        ? 'bg-slate-800 text-orange-400 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {r}x
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Vollbild beenden' : 'Vollbild'}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors shrink-0"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      );
    }
  )
);

YouTubePlayer.displayName = 'YouTubePlayer';
