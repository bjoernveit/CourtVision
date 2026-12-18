import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  Film,
  Lock,
  Play,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomStat,
  EventType,
  Game,
  GameEvent,
  Player,
  PlayOutcome,
  Quarter,
  ShotClassification,
  TeamSide,
} from '../types/basketball';
import {
  EVENT_TYPE_LABELS,
  formatVideoTime,
  LIMITS,
  QUARTERS,
} from '../lib/validation';
import { YouTubePlayer, type YouTubePlayerHandle } from './YouTubePlayer';

export interface SeasonClipItem {
  game: Game;
  event: GameEvent;
  relatedEvents?: GameEvent[];
}

export interface ClipEventUpdates {
  note?: string;
  tags?: string[];
  shotClassifications?: string[];
  turnoverReason?: string;
  playOutcome?: PlayOutcome;
  timestampSec?: number;
  quarter?: Quarter;
  teamSide?: TeamSide;
  teamId?: string;
  playerId?: string;
  isTeamStat?: boolean;
  eventType?: EventType;
  customStatId?: string;
  customStatLabel?: string;
}

interface SeasonClipModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  clips: SeasonClipItem[];
  initialIndex?: number;
  playersById: Map<string, Player>;
  defaultPreRollSec: number;
  isAdmin?: boolean;
  customStats?: CustomStat[];
  shotClassifications?: ShotClassification[];
  playTags?: string[];
  turnoverReasons?: string[];
  onUpdateEvent?: (
    gameId: string,
    eventId: string,
    updates: ClipEventUpdates
  ) => Promise<void>;
  onDeleteEvent?: (gameId: string, eventId: string) => Promise<void>;
  onClose: () => void;
  onOpenInGame: (gameId: string, timestampSec: number, eventId: string) => void;
}

const EDITABLE_EVENT_TYPES: EventType[] = [
  'shot_made_2',
  'shot_miss_2',
  'shot_made_3',
  'shot_miss_3',
  'ft_made',
  'ft_miss',
  'assist',
  'rebound_off',
  'rebound_def',
  'steal',
  'block',
  'turnover',
  'foul',
  'foul_offensive',
  'foul_drawn',
  'custom_stat',
  'video_tag',
];

function isShotEventType(type: EventType): boolean {
  return (
    type === 'shot_made_2' ||
    type === 'shot_miss_2' ||
    type === 'shot_made_3' ||
    type === 'shot_miss_3'
  );
}

function parseTimeInputToSec(raw: string, fallbackSec: number): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallbackSec;
  if (/^\d+$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec)
      ? Math.max(0, Math.min(LIMITS.TIMESTAMP_MAX_SEC, Math.round(sec)))
      : fallbackSec;
  }
  const parts = trimmed.split(':').map((p) => Number(p));
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) return fallbackSec;
  let total = fallbackSec;
  if (parts.length === 2) {
    total = parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    total = parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return Math.max(0, Math.min(LIMITS.TIMESTAMP_MAX_SEC, Math.round(total)));
}

export const SeasonClipModal: React.FC<SeasonClipModalProps> = ({
  isOpen,
  title,
  subtitle,
  clips,
  initialIndex = 0,
  playersById,
  defaultPreRollSec,
  isAdmin = false,
  customStats = [],
  shotClassifications = [],
  playTags = [],
  turnoverReasons = [],
  onUpdateEvent,
  onDeleteEvent,
  onClose,
  onOpenInGame,
}) => {
  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [preRollSec, setPreRollSec] = useState(defaultPreRollSec);
  const prevVideoIdRef = useRef<string | null>(null);
  const wasOpenRef = useRef(false);

  // Admin inline editor state
  const [isEditing, setIsEditing] = useState(false);
  const [editTeamSide, setEditTeamSide] = useState<TeamSide>('home');
  const [editPlayerId, setEditPlayerId] = useState<string>('__team__');
  const [editEventType, setEditEventType] = useState<EventType>('shot_made_2');
  const [editCustomStatId, setEditCustomStatId] = useState<string>('');
  const [editQuarter, setEditQuarter] = useState<Quarter>('Q1');
  const [editTimeStr, setEditTimeStr] = useState<string>('0:00');
  const [editPlayOutcome, setEditPlayOutcome] = useState<PlayOutcome>('neutral');
  const [editShotClasses, setEditShotClasses] = useState<string[]>([]);
  const [editTurnoverReason, setEditTurnoverReason] = useState<string>('');
  const [editTagsStr, setEditTagsStr] = useState<string>('');
  const [editNote, setEditNote] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingClip, setDeletingClip] = useState(false);

  useEffect(() => {
    setPreRollSec(defaultPreRollSec);
  }, [defaultPreRollSec]);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      setIsEditing(false);
      setConfirmDelete(false);
      setEditError(null);
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const clamped = Math.max(0, Math.min(clips.length - 1, initialIndex));
      const initialClip = clips[clamped] || null;
      setSearchQuery('');
      setActiveClipId(initialClip?.event.id || null);
      prevVideoIdRef.current = initialClip?.game.youtubeVideoId || null;
      setIsEditing(false);
      setConfirmDelete(false);
      setEditError(null);
    }
  }, [isOpen, initialIndex, clips]);

  const getActorLabel = useCallback(
    (ev: GameEvent, game: Game) =>
      ev.playerId
        ? playersById.get(ev.playerId)?.name || 'Spieler'
        : ev.teamSide === 'home'
        ? game.homeTeamName
        : ev.teamSide === 'away'
        ? game.awayTeamName
        : 'Team',
    [playersById]
  );

  const getEventLabel = useCallback(
    (ev: GameEvent) =>
      ev.eventType === 'custom_stat'
        ? ev.customStatLabel || 'Custom'
        : EVENT_TYPE_LABELS[ev.eventType]?.label || ev.eventType,
    []
  );

  const filteredClips = useMemo(() => {
    const tokens = searchQuery
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return clips;

    return clips.filter((clip) => {
      const player = clip.event.playerId
        ? playersById.get(clip.event.playerId)
        : undefined;
      const relatedParts = (clip.relatedEvents || []).flatMap((rel) => {
        const relPlayer = rel.playerId
          ? playersById.get(rel.playerId)
          : undefined;
        return [
          getActorLabel(rel, clip.game),
          relPlayer?.jerseyNumber ? `#${relPlayer.jerseyNumber}` : '',
          getEventLabel(rel),
          ...rel.tags,
          ...(rel.shotClassifications || []),
          rel.note || '',
        ];
      });
      const outcomeLabel =
        clip.event.playOutcome === 'success'
          ? 'erfolg'
          : clip.event.playOutcome === 'fail'
          ? 'kein erfolg'
          : '';

      const haystack = [
        getActorLabel(clip.event, clip.game),
        player?.jerseyNumber ? `#${player.jerseyNumber}` : '',
        getEventLabel(clip.event),
        clip.game.title,
        clip.game.competition,
        clip.game.date,
        clip.game.homeTeamName,
        clip.game.awayTeamName,
        clip.event.quarter,
        formatVideoTime(clip.event.timestampSec),
        ...clip.event.tags,
        ...(clip.event.shotClassifications || []),
        clip.event.turnoverReason || '',
        outcomeLabel,
        clip.event.note || '',
        ...relatedParts,
      ]
        .join(' ')
        .toLowerCase();

      return tokens.every((token) => haystack.includes(token));
    });
  }, [clips, searchQuery, playersById, getActorLabel, getEventLabel]);

  const activeIndex = useMemo(() => {
    if (filteredClips.length === 0) return -1;
    const idx = activeClipId
      ? filteredClips.findIndex((c) => c.event.id === activeClipId)
      : -1;
    return idx >= 0 ? idx : 0;
  }, [filteredClips, activeClipId]);

  const activeClip = activeIndex >= 0 ? filteredClips[activeIndex] : null;
  const playerClip = useMemo(() => {
    if (activeClip) return activeClip;
    if (activeClipId) {
      const prev = clips.find((c) => c.event.id === activeClipId);
      if (prev) return prev;
    }
    return clips[0] || null;
  }, [activeClip, activeClipId, clips]);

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
  }, [isOpen, activeClip?.event.id, activeVideoId, targetStartSec]);

  // Close editor / delete confirm when switching active clip
  useEffect(() => {
    setIsEditing(false);
    setConfirmDelete(false);
    setEditError(null);
  }, [activeClip?.event.id]);

  // Escape & arrow navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isEditing) {
          setIsEditing(false);
          setEditError(null);
        } else if (confirmDelete) {
          setConfirmDelete(false);
        } else {
          onClose();
        }
      } else if (!isEditing && e.key === 'ArrowUp' && activeIndex > 0) {
        e.preventDefault();
        const prevClip = filteredClips[activeIndex - 1];
        if (prevClip) setActiveClipId(prevClip.event.id);
      } else if (
        !isEditing &&
        e.key === 'ArrowDown' &&
        activeIndex >= 0 &&
        activeIndex < filteredClips.length - 1
      ) {
        e.preventDefault();
        const nextClip = filteredClips[activeIndex + 1];
        if (nextClip) setActiveClipId(nextClip.event.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isEditing, confirmDelete, activeIndex, filteredClips, onClose]);

  const preRollOptions = useMemo(() => {
    const base = [0, 2, 5, 10, 15];
    if (!base.includes(preRollSec)) {
      base.push(preRollSec);
      base.sort((a, b) => a - b);
    }
    return base;
  }, [preRollSec]);

  const groupedShotClasses = useMemo(() => {
    const map = new Map<string, { label: string; color: string }[]>();
    const seen = new Set<string>();
    for (const sc of shotClassifications) {
      const grp = sc.group.trim() || 'Allgemein';
      const arr = map.get(grp) || [];
      arr.push({ label: sc.label, color: sc.color });
      map.set(grp, arr);
      seen.add(sc.label);
    }
    for (const label of editShotClasses) {
      if (!seen.has(label)) {
        const arr = map.get('Weitere') || [];
        arr.push({ label, color: '#38bdf8' });
        map.set('Weitere', arr);
        seen.add(label);
      }
    }
    return Array.from(map.entries());
  }, [shotClassifications, editShotClasses]);

  if (!isOpen || !playerClip) return null;

  const displayClip = activeClip || playerClip;
  const activePlayerName = getActorLabel(displayClip.event, displayClip.game);
  const activeEventLabel = getEventLabel(displayClip.event);
  const hasSearch = searchQuery.trim().length > 0;
  const canEditClips = isAdmin && Boolean(onUpdateEvent);
  const isClipGameLocked = Boolean(displayClip.game.completed);

  const homeRosterPlayers = displayClip.game.homePlayerIds
    .map((id) => playersById.get(id))
    .filter((p): p is Player => Boolean(p));
  const awayRosterPlayers = displayClip.game.awayPlayerIds
    .map((id) => playersById.get(id))
    .filter((p): p is Player => Boolean(p));

  const startEditingClip = () => {
    if (!canEditClips || isClipGameLocked) return;
    const ev = displayClip.event;
    setEditTeamSide(ev.teamSide);
    setEditPlayerId(ev.isTeamStat || !ev.playerId ? '__team__' : ev.playerId);
    setEditEventType(ev.eventType);
    setEditCustomStatId(ev.customStatId || customStats[0]?.id || '');
    setEditQuarter(ev.quarter);
    setEditTimeStr(formatVideoTime(ev.timestampSec));
    setEditPlayOutcome(ev.playOutcome || 'neutral');
    setEditShotClasses(ev.shotClassifications || []);
    setEditTurnoverReason(ev.turnoverReason || '');
    setEditTagsStr(ev.tags.join(', '));
    setEditNote(ev.note || '');
    setEditError(null);
    setConfirmDelete(false);
    setIsEditing(true);
  };

  const handleEditTeamSideChange = (nextSide: TeamSide) => {
    setEditTeamSide(nextSide);
    if (nextSide === 'neutral') {
      setEditPlayerId('__team__');
      return;
    }
    const g = displayClip.game;
    const mode = nextSide === 'home' ? g.homeTrackingMode : g.awayTrackingMode;
    const roster = nextSide === 'home' ? g.homePlayerIds : g.awayPlayerIds;
    if (mode === 'team_only' || roster.length === 0) {
      setEditPlayerId('__team__');
    } else if (!roster.includes(editPlayerId)) {
      setEditPlayerId(roster[0]);
    }
  };

  const toggleEditShotClass = (label: string) => {
    setEditShotClasses((prev) =>
      prev.includes(label)
        ? prev.filter((c) => c !== label)
        : [...prev, label].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX)
    );
  };

  const currentTagsList = editTagsStr
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const toggleQuickTag = (tag: string) => {
    const exists = currentTagsList.includes(tag);
    const next = exists
      ? currentTagsList.filter((t) => t !== tag)
      : [...currentTagsList, tag].slice(0, LIMITS.EVENT_TAGS_MAX);
    setEditTagsStr(next.join(', '));
  };

  const handleSaveEdit = async () => {
    if (!onUpdateEvent || savingEdit) return;
    const ev = displayClip.event;
    const g = displayClip.game;
    const tags = currentTagsList.slice(0, LIMITS.EVENT_TAGS_MAX);
    const isTeam =
      editTeamSide === 'neutral' || editPlayerId === '__team__' || !editPlayerId;
    const teamId =
      editTeamSide === 'home'
        ? g.homeTeamId
        : editTeamSide === 'away'
        ? g.awayTeamId
        : '';
    const nextTimestampSec = parseTimeInputToSec(editTimeStr, ev.timestampSec);
    const selectedCustomStat =
      editEventType === 'custom_stat'
        ? customStats.find((cs) => cs.id === editCustomStatId)
        : undefined;

    const updates: ClipEventUpdates = {
      teamSide: editTeamSide,
      teamId,
      playerId: isTeam ? '' : editPlayerId,
      isTeamStat: isTeam,
      eventType: editEventType,
      customStatId:
        editEventType === 'custom_stat'
          ? selectedCustomStat?.id || ev.customStatId || ''
          : '',
      customStatLabel:
        editEventType === 'custom_stat'
          ? selectedCustomStat?.label || ev.customStatLabel || 'Custom'
          : '',
      quarter: editQuarter,
      timestampSec: nextTimestampSec,
      playOutcome: editPlayOutcome,
      tags,
      note: editNote,
      ...(isShotEventType(editEventType)
        ? { shotClassifications: editShotClasses }
        : {}),
      ...(editEventType === 'turnover'
        ? { turnoverReason: editTurnoverReason }
        : {}),
    };

    setSavingEdit(true);
    setEditError(null);
    try {
      await onUpdateEvent(g.id, ev.id, updates);
      setIsEditing(false);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteEvent || deletingClip) return;
    setDeletingClip(true);
    setEditError(null);
    try {
      const nextFallback =
        filteredClips[activeIndex + 1]?.event.id ||
        filteredClips[activeIndex - 1]?.event.id ||
        null;
      await onDeleteEvent(displayClip.game.id, displayClip.event.id);
      setConfirmDelete(false);
      setIsEditing(false);
      if (nextFallback) setActiveClipId(nextFallback);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Löschen fehlgeschlagen.'
      );
    } finally {
      setDeletingClip(false);
    }
  };

  const handleSelectClip = (clip: SeasonClipItem, idx: number) => {
    if (idx === activeIndex) {
      playerRef.current?.seekTo(targetStartSec, true);
    } else {
      setActiveClipId(clip.event.id);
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
                ({activeIndex >= 0 ? `${activeIndex + 1}/${filteredClips.length}` : `0/${filteredClips.length}`})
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
                  displayClip.game.id,
                  displayClip.event.timestampSec,
                  displayClip.event.id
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
              videoId={playerClip.game.youtubeVideoId}
              youtubeUrl={playerClip.game.youtubeUrl}
              initialStartSec={Math.max(0, playerClip.event.timestampSec - preRollSec)}
              autoPlayOnReady
            />

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-medium text-slate-100 truncate">
                    {displayClip.game.title} ·{' '}
                    <span className="font-mono tabular-nums text-orange-400">
                      {displayClip.event.quarter} {formatVideoTime(displayClip.event.timestampSec)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-200">{activePlayerName}</span>
                    <span>·</span>
                    <span>{activeEventLabel}</span>
                    {displayClip.relatedEvents &&
                      displayClip.relatedEvents.map((rel) => (
                        <React.Fragment key={rel.id}>
                          <span>·</span>
                          <span className="text-emerald-300">
                            + {getEventLabel(rel)} ({getActorLabel(rel, displayClip.game)})
                          </span>
                        </React.Fragment>
                      ))}
                    {displayClip.event.turnoverReason && (
                      <>
                        <span>·</span>
                        <span className="text-rose-300 font-medium">
                          Grund: {displayClip.event.turnoverReason}
                        </span>
                      </>
                    )}
                    {displayClip.event.tags.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-sky-300">
                          {displayClip.event.tags.join(', ')}
                        </span>
                      </>
                    )}
                    {(displayClip.event.shotClassifications?.length ?? 0) > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-amber-300">
                          {displayClip.event.shotClassifications!.join(', ')}
                        </span>
                      </>
                    )}
                    {displayClip.event.playOutcome === 'success' && (
                      <span className="text-emerald-400 font-medium">· Erfolg</span>
                    )}
                    {displayClip.event.playOutcome === 'fail' && (
                      <span className="text-rose-400 font-medium">· Kein Erfolg</span>
                    )}
                    {displayClip.event.note && (
                      <>
                        <span>·</span>
                        <span className="text-slate-300 italic">{displayClip.event.note}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {canEditClips && (
                    isClipGameLocked ? (
                      <span
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-400 inline-flex items-center gap-1 whitespace-nowrap"
                        title="Abgeschlossene Spiele müssen zuerst wieder geöffnet werden, um Einträge zu ändern."
                      >
                        <Lock className="w-3 h-3 text-slate-500" />
                        <span>Spiel abgeschlossen</span>
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setIsEditing(false) : startEditingClip()
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                            isEditing
                              ? 'bg-orange-500/20 border border-orange-500/50 text-orange-300'
                              : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                          }`}
                          title="Eintrag direkt korrigieren"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isEditing ? 'Editor schließen' : 'Korrigieren'}</span>
                        </button>

                        {onDeleteEvent && !confirmDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(true)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 transition-colors"
                            title="Eintrag löschen"
                            aria-label="Eintrag löschen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      playerRef.current?.seekTo(
                        Math.max(0, displayClip.event.timestampSec - preRollSec),
                        true
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                    title="Aktuelle Szene erneut abspielen"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Szene neu</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => {
                      const prevClip = filteredClips[activeIndex - 1];
                      if (prevClip) setActiveClipId(prevClip.event.id);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Vorheriger</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex < 0 || activeIndex >= filteredClips.length - 1}
                    onClick={() => {
                      const nextClip = filteredClips[activeIndex + 1];
                      if (nextClip) setActiveClipId(nextClip.event.id);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <span>Nächster</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {confirmDelete && canEditClips && !isClipGameLocked && (
                <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-rose-300 font-medium">
                    Diesen Eintrag ({activePlayerName} · {activeEventLabel}) wirklich löschen?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingClip}
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      disabled={deletingClip}
                      onClick={handleConfirmDelete}
                      className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-medium disabled:opacity-50"
                    >
                      {deletingClip ? 'Lösche...' : 'Endgültig löschen'}
                    </button>
                  </div>
                </div>
              )}

              {editError && (
                <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                  {editError}
                </div>
              )}

              {isEditing && canEditClips && !isClipGameLocked && (
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  {/* Row 1: Team + Player */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5 flex items-center gap-1 bg-slate-900 p-0.5 rounded-md border border-slate-800">
                      {(
                        [
                          { id: 'home', label: displayClip.game.homeTeamName },
                          { id: 'away', label: displayClip.game.awayTeamName },
                          ...(editEventType === 'video_tag' || editTeamSide === 'neutral'
                            ? [{ id: 'neutral', label: 'Allgemein' }]
                            : []),
                        ] as { id: TeamSide; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleEditTeamSideChange(opt.id)}
                          className={`flex-1 px-2 py-1 rounded text-[11px] font-medium truncate transition-colors ${
                            editTeamSide === opt.id
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="sm:col-span-7">
                      {editTeamSide === 'neutral' ? (
                        <div className="text-[11px] text-slate-400 px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-md">
                          Allgemeiner Video-Zeitstempel (ohne Teamzuordnung)
                        </div>
                      ) : (
                        <select
                          value={editPlayerId}
                          onChange={(e) => setEditPlayerId(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        >
                          <option value="__team__">
                            Team-Statistik (
                            {editTeamSide === 'home'
                              ? displayClip.game.homeTeamName
                              : displayClip.game.awayTeamName}
                            )
                          </option>
                          {(editTeamSide === 'home'
                            ? homeRosterPlayers
                            : awayRosterPlayers
                          ).map((p) => (
                            <option key={p.id} value={p.id}>
                              #{p.jerseyNumber || '–'} {p.name}
                            </option>
                          ))}
                          {editPlayerId !== '__team__' &&
                            !(editTeamSide === 'home'
                              ? homeRosterPlayers
                              : awayRosterPlayers
                            ).some((p) => p.id === editPlayerId) && (
                              <option value={editPlayerId}>
                                {playersById.get(editPlayerId)
                                  ? `#${playersById.get(editPlayerId)!.jerseyNumber || '–'} ${playersById.get(editPlayerId)!.name}`
                                  : 'Aktueller Spieler'}
                              </option>
                            )}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Event Type, Custom Stat (if applicable), Quarter, Timestamp */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5">
                      <select
                        value={editEventType}
                        onChange={(e) =>
                          setEditEventType(e.target.value as EventType)
                        }
                        aria-label="Aktion"
                        className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                      >
                        {EDITABLE_EVENT_TYPES.map((typeKey) => (
                          <option key={typeKey} value={typeKey}>
                            {EVENT_TYPE_LABELS[typeKey]?.label || typeKey}
                          </option>
                        ))}
                      </select>
                    </div>

                    {editEventType === 'custom_stat' && (
                      <div className="sm:col-span-3">
                        <select
                          value={editCustomStatId}
                          onChange={(e) => setEditCustomStatId(e.target.value)}
                          aria-label="Eigene Statistik"
                          className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        >
                          {customStats.map((cs) => (
                            <option key={cs.id} value={cs.id}>
                              {cs.label} ({cs.code})
                            </option>
                          ))}
                          {editCustomStatId &&
                            !customStats.some((cs) => cs.id === editCustomStatId) && (
                              <option value={editCustomStatId}>
                                {displayClip.event.customStatLabel || 'Custom'}
                              </option>
                            )}
                        </select>
                      </div>
                    )}

                    <div
                      className={
                        editEventType === 'custom_stat'
                          ? 'sm:col-span-2'
                          : 'sm:col-span-3'
                      }
                    >
                      <select
                        value={editQuarter}
                        onChange={(e) => setEditQuarter(e.target.value as Quarter)}
                        aria-label="Viertel"
                        className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-orange-500"
                      >
                        {QUARTERS.map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-4 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editTimeStr}
                        onChange={(e) => setEditTimeStr(e.target.value)}
                        placeholder="MM:SS"
                        aria-label="Videozeit"
                        className="w-24 bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-orange-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const cur = playerRef.current?.getCurrentTime();
                          if (typeof cur === 'number' && Number.isFinite(cur) && cur >= 0) {
                            setEditTimeStr(formatVideoTime(Math.round(cur)));
                          }
                        }}
                        className="flex-1 px-2 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 inline-flex items-center justify-center gap-1 whitespace-nowrap"
                        title="Aktuelle Player-Zeit übernehmen"
                      >
                        <Clock className="w-3 h-3 text-orange-400" />
                        <span>Videozeit</span>
                      </button>
                    </div>
                  </div>

                  {/* Shot Classifications */}
                  {isShotEventType(editEventType) && groupedShotClasses.length > 0 && (
                    <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-400">
                          Wurf-Klassifizierung
                        </span>
                        {editShotClasses.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setEditShotClasses([])}
                            className="text-slate-400 hover:text-slate-200"
                          >
                            Zurücksetzen
                          </button>
                        )}
                      </div>
                      <div className="space-y-1">
                        {groupedShotClasses.map(([groupName, items]) => (
                          <div key={groupName} className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-slate-500 w-24 shrink-0 truncate">
                              {groupName}:
                            </span>
                            <div className="flex flex-wrap gap-1.5 flex-1">
                              {items.map((sc) => {
                                const selected = editShotClasses.includes(sc.label);
                                return (
                                  <button
                                    key={sc.label}
                                    type="button"
                                    onClick={() => toggleEditShotClass(sc.label)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] border inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                                      selected
                                        ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: sc.color }}
                                    />
                                    <span>{sc.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Turnover Reason */}
                  {editEventType === 'turnover' && (
                    <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-400">
                          Turnover-Grund
                        </span>
                        {editTurnoverReason && (
                          <button
                            type="button"
                            onClick={() => setEditTurnoverReason('')}
                            className="text-slate-400 hover:text-slate-200"
                          >
                            Keine Angabe
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(editTurnoverReason &&
                        !turnoverReasons.includes(editTurnoverReason)
                          ? [...turnoverReasons, editTurnoverReason]
                          : turnoverReasons
                        ).map((reason) => {
                          const selected = editTurnoverReason === reason;
                          return (
                            <button
                              key={reason}
                              type="button"
                              onClick={() =>
                                setEditTurnoverReason(selected ? '' : reason)
                              }
                              className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors whitespace-nowrap ${
                                selected
                                  ? 'bg-rose-500/20 border-rose-400 text-rose-200 font-medium'
                                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {reason}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Play Outcome + Play Tags Quick Select */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400 mr-1">
                      Spielzug-Ergebnis:
                    </span>
                    {(
                      [
                        { id: 'neutral', label: 'Standard' },
                        { id: 'success', label: 'Erfolg ✓' },
                        { id: 'fail', label: 'Kein Erfolg ✗' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEditPlayOutcome(opt.id)}
                        className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                          editPlayOutcome === opt.id
                            ? opt.id === 'success'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-medium'
                              : opt.id === 'fail'
                              ? 'bg-rose-500/20 border-rose-400 text-rose-200 font-medium'
                              : 'bg-slate-800 border-slate-600 text-slate-100 font-medium'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {playTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400 mr-1">
                        Spielzüge:
                      </span>
                      {playTags.map((tag) => {
                        const selected = currentTagsList.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleQuickTag(tag)}
                            className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors whitespace-nowrap ${
                              selected
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Tags text + Note + Save/Cancel */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={editTagsStr}
                      onChange={(e) => setEditTagsStr(e.target.value)}
                      placeholder="Tags / Spielzüge (kommagetrennt)..."
                      className="sm:col-span-5 bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                    />
                    <input
                      type="text"
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Notiz..."
                      maxLength={LIMITS.EVENT_NOTE_MAX}
                      className="sm:col-span-5 bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                    />
                    <div className="sm:col-span-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={handleSaveEdit}
                        className="flex-1 py-1.5 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1"
                        title="Änderungen speichern"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{savingEdit ? '...' : 'Speichern'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => {
                          setIsEditing(false);
                          setEditError(null);
                        }}
                        className="py-1.5 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs inline-flex items-center justify-center"
                        title="Abbrechen"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: Clip Playlist */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-950/60 flex flex-col min-h-[260px] lg:min-h-0">
            <div className="px-4 pt-3 pb-2.5 border-b border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  Clips ({filteredClips.length}
                  {hasSearch ? ` von ${clips.length}` : ''})
                </span>
                <span className="text-slate-500">Klick springt direkt zur Szene</span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Clips filtern (Spieler, Aktion, Tag, Viertel, Notiz...)"
                  aria-label="Clips durchsuchen"
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-orange-500"
                />
                {hasSearch && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-200"
                    aria-label="Suche leeren"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
              {filteredClips.length === 0 ? (
                <div className="px-4 py-8 text-center space-y-2">
                  <p className="text-xs text-slate-400">
                    Keine Clips für „{searchQuery.trim()}“ gefunden.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
                  >
                    Filter zurücksetzen
                  </button>
                </div>
              ) : (
                filteredClips.map((clip, idx) => {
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
                      onClick={() => handleSelectClip(clip, idx)}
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
                          (clip.event.shotClassifications?.length ?? 0) > 0 ||
                          clip.event.note) && (
                          <div className="text-[11px] text-sky-300 truncate">
                            {[
                              ...(clip.event.turnoverReason
                                ? [`Grund: ${clip.event.turnoverReason}`]
                                : []),
                              ...combinedTags,
                              ...(clip.event.shotClassifications || []),
                              ...(clip.event.note ? [clip.event.note] : []),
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
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
