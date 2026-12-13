import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Game, GameEvent, Player } from '../types/basketball';
import { EVENT_TYPE_LABELS, formatVideoTime } from '../lib/validation';
import { YouTubePlayer, type YouTubePlayerHandle } from './YouTubePlayer';

export interface SeasonClipItem {
  game: Game;
  event: GameEvent;
  relatedEvents?: GameEvent[];
}

interface SeasonClipModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  clips: SeasonClipItem[];
  initialIndex?: number;
  playersById: Map<string, Player>;
  defaultPreRollSec: number;
  onClose: () => void;
  onOpenInGame: (gameId: string, timestampSec: number, eventId: string) => void;
}

export const SeasonClipModal: React.FC<SeasonClipModalProps> = ({
  isOpen,
  title,
  subtitle,
  clips,
  initialIndex = 0,
  playersById,
  defaultPreRollSec,
  onClose,
  onOpenInGame,
}) => {
  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [preRollSec, setPreRollSec] = useState(defaultPreRollSec);
  const prevVideoIdRef = useRef<string | null>(null);

  useEffect(() => {
    setPreRollSec(defaultPreRollSec);
  }, [defaultPreRollSec]);

  useEffect(() => {
    if (!isOpen) return;
    const clamped = Math.max(0, Math.min(clips.length - 1, initialIndex));
    setActiveIndex(clamped);
    prevVideoIdRef.current = clips[clamped]?.game.youtubeVideoId || null;
  }, [isOpen, initialIndex, clips]);

  const activeClip = clips[activeIndex] || null;
  const activeVideoId = activeClip?.game.youtubeVideoId || '';
  const targetStartSec = activeClip
    ? Math.max(0, activeClip.event.timestampSec - preRollSec)
    : 0;

  // When switching between clips from the SAME video, seek immediately without recreating iframe
  useEffect(() => {
    if (!isOpen || !activeClip) return;
    if (prevVideoIdRef.current === activeVideoId) {
      playerRef.current?.seekTo(targetStartSec, true);
    }
    prevVideoIdRef.current = activeVideoId;
  }, [isOpen, activeIndex, activeVideoId, targetStartSec, activeClip]);

  // Escape & arrow navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowUp' && activeIndex > 0) {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowDown' && activeIndex < clips.length - 1) {
        e.preventDefault();
        setActiveIndex((i) => Math.min(clips.length - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, activeIndex, clips.length, onClose]);

  const preRollOptions = useMemo(() => {
    const base = [0, 2, 5, 10, 15];
    if (!base.includes(preRollSec)) {
      base.push(preRollSec);
      base.sort((a, b) => a - b);
    }
    return base;
  }, [preRollSec]);

  if (!isOpen || !activeClip) return null;

  const getActorLabel = (ev: GameEvent, game: Game) =>
    ev.playerId
      ? playersById.get(ev.playerId)?.name || 'Spieler'
      : ev.teamSide === 'home'
      ? game.homeTeamName
      : ev.teamSide === 'away'
      ? game.awayTeamName
      : 'Team';

  const getEventLabel = (ev: GameEvent) =>
    ev.eventType === 'custom_stat'
      ? ev.customStatLabel || 'Custom'
      : EVENT_TYPE_LABELS[ev.eventType]?.label || ev.eventType;

  const activePlayerName = getActorLabel(activeClip.event, activeClip.game);
  const activeEventLabel = getEventLabel(activeClip.event);

  const handleSelectClip = (idx: number) => {
    if (idx === activeIndex) {
      playerRef.current?.seekTo(targetStartSec, true);
    } else {
      setActiveIndex(idx);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[95vw] xl:max-w-[1600px] max-h-[92vh] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-orange-400 shrink-0" />
              <h2 className="text-base font-semibold font-display text-slate-100 truncate">
                {title}
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                ({activeIndex + 1}/{clips.length})
              </span>
            </div>
            {subtitle && (
              <p className="text-xs text-slate-400 mt-0.5 truncate">{subtitle}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="text-xs text-slate-400 inline-flex items-center gap-1.5">
              <span>Vorlauf:</span>
              <select
                value={preRollSec}
                onChange={(e) => setPreRollSec(Number(e.target.value))}
                className="bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-orange-500"
              >
                {preRollOptions.map((sec) => (
                  <option key={sec} value={sec}>
                    -{sec}s
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInGame(
                  activeClip.game.id,
                  activeClip.event.timestampSec,
                  activeClip.event.id
                );
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <span>Im Spiel öffnen</span>
              <ExternalLink className="w-3.5 h-3.5 text-orange-400" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Schließen"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Player + Playlist */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left: Video & Active Clip Controls */}
          <div className="lg:col-span-8 p-4 space-y-3 lg:overflow-y-auto">
            <YouTubePlayer
              ref={playerRef}
              videoId={activeClip.game.youtubeVideoId}
              youtubeUrl={activeClip.game.youtubeUrl}
              initialStartSec={targetStartSec}
              autoPlayOnReady
            />

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-medium text-slate-100 truncate">
                  {activeClip.game.title} ·{' '}
                  <span className="font-mono tabular-nums text-orange-400">
                    {activeClip.event.quarter} {formatVideoTime(activeClip.event.timestampSec)}
                  </span>
                </div>
                <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-200">{activePlayerName}</span>
                  <span>·</span>
                  <span>{activeEventLabel}</span>
                  {activeClip.relatedEvents &&
                    activeClip.relatedEvents.map((rel) => (
                      <React.Fragment key={rel.id}>
                        <span>·</span>
                        <span className="text-emerald-300">
                          + {getEventLabel(rel)} ({getActorLabel(rel, activeClip.game)})
                        </span>
                      </React.Fragment>
                    ))}
                  {activeClip.event.turnoverReason && (
                    <>
                      <span>·</span>
                      <span className="text-rose-300 font-medium">
                        Grund: {activeClip.event.turnoverReason}
                      </span>
                    </>
                  )}
                  {activeClip.event.tags.length > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-sky-300">
                        {activeClip.event.tags.join(', ')}
                      </span>
                    </>
                  )}
                  {activeClip.event.playOutcome === 'success' && (
                    <span className="text-emerald-400 font-medium">· Erfolg</span>
                  )}
                  {activeClip.event.playOutcome === 'fail' && (
                    <span className="text-rose-400 font-medium">· Kein Erfolg</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => playerRef.current?.seekTo(targetStartSec, true)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  title="Aktuelle Szene erneut abspielen"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Szene neu</span>
                </button>
                <button
                  type="button"
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Vorheriger</span>
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= clips.length - 1}
                  onClick={() =>
                    setActiveIndex((i) => Math.min(clips.length - 1, i + 1))
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <span>Nächster</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Right: Clip Playlist */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-950/60 flex flex-col min-h-[260px] lg:min-h-0">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">
                Clips ({clips.length})
              </span>
              <span className="text-slate-500">Klick springt direkt zur Szene</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {clips.map((clip, idx) => {
                const isActive = idx === activeIndex;
                const pName = getActorLabel(clip.event, clip.game);
                const evLabel = getEventLabel(clip.event);
                const relatedSummary = (clip.relatedEvents || [])
                  .map((rel) => `+ ${getEventLabel(rel)} (${getActorLabel(rel, clip.game)})`)
                  .join(' · ');
                const combinedTags = Array.from(
                  new Set([
                    ...clip.event.tags,
                    ...(clip.relatedEvents || []).flatMap((re) => re.tags),
                  ])
                );

                return (
                  <button
                    key={clip.event.id}
                    type="button"
                    onClick={() => handleSelectClip(idx)}
                    className={`w-full text-left px-4 py-2.5 transition-colors flex items-start justify-between gap-2 ${
                      isActive ? 'bg-orange-500/15' : 'hover:bg-slate-800/45'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {pName} · <span className="text-slate-300">{evLabel}</span>
                        {relatedSummary && (
                          <span className="text-emerald-300 font-normal"> · {relatedSummary}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {clip.game.title} ({clip.game.date})
                      </div>
                      {(clip.event.turnoverReason ||
                        combinedTags.length > 0 ||
                        (clip.event.shotClassifications?.length ?? 0) > 0) && (
                        <div className="text-[11px] text-sky-300 truncate">
                          {[
                            ...(clip.event.turnoverReason
                              ? [`Grund: ${clip.event.turnoverReason}`]
                              : []),
                            ...combinedTags,
                            ...(clip.event.shotClassifications || []),
                          ].join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 text-right font-mono tabular-nums space-y-0.5">
                      <div
                        className={`text-xs font-semibold inline-flex items-center gap-1 ${
                          isActive ? 'text-orange-400' : 'text-slate-300'
                        }`}
                      >
                        {isActive && <Play className="w-3 h-3 fill-current" />}
                        <span>{formatVideoTime(clip.event.timestampSec)}</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {clip.event.quarter}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
