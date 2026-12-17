import React, { useMemo, useRef, useState } from 'react';
import { Play, Search, Trash2, Edit3, Check, X, RotateCcw, Crosshair } from 'lucide-react';
import type {
  CustomStat,
  EventFilterState,
  EventType,
  Game,
  GameEvent,
  Player,
  PlayOutcome,
  Quarter,
  ShotClassification,
  TeamSide,
} from '../types/basketball';
import { EVENT_TYPE_LABELS, formatVideoTime, LIMITS, QUARTERS } from '../lib/validation';

interface EventTimelineListProps {
  game: Game;
  events: GameEvent[];
  filteredEvents: GameEvent[];
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  turnoverReasons: string[];
  filter: EventFilterState;
  activeEventId: string | null;
  currentTime?: number;
  hasVideo?: boolean;
  currentQuarter?: Quarter;
  readOnly?: boolean;
  onFilterChange: (next: EventFilterState) => void;
  onResetFilter: () => void;
  onSelectEvent: (ev: GameEvent) => void;
  onUpdateEvent: (
    eventId: string,
    updates: {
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
    }
  ) => Promise<void>;
  onDeleteEvent: (eventId: string) => Promise<void>;
}

const FILTER_ACTION_GROUPS: { label: string; types: EventType[] }[] = [
  { label: 'Alle', types: [] },
  { label: 'Treffer', types: ['shot_made_2', 'shot_made_3', 'ft_made'] },
  { label: 'Fehlwürfe', types: ['shot_miss_2', 'shot_miss_3', 'ft_miss'] },
  { label: '3er', types: ['shot_made_3', 'shot_miss_3'] },
  { label: 'Assists', types: ['assist'] },
  { label: 'Rebounds', types: ['rebound_off', 'rebound_def'] },
  { label: 'Defense', types: ['steal', 'block'] },
  { label: 'Turnover', types: ['turnover'] },
  { label: 'Fouls', types: ['foul', 'foul_offensive', 'foul_drawn'] },
  { label: 'Eigene Stats', types: ['custom_stat'] },
  { label: 'Video-Tags', types: ['video_tag'] },
];

export const EventTimelineList: React.FC<EventTimelineListProps> = React.memo(({
  game,
  events,
  filteredEvents,
  playersById,
  customStats,
  shotClassifications,
  turnoverReasons,
  filter,
  activeEventId,
  currentTime = 0,
  hasVideo = false,
  currentQuarter,
  readOnly = false,
  onFilterChange,
  onResetFilter,
  onSelectEvent,
  onUpdateEvent,
  onDeleteEvent,
}) => {
  const playheadRowRef = useRef<HTMLDivElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTeamSide, setEditTeamSide] = useState<TeamSide>('home');
  const [editPlayerId, setEditPlayerId] = useState<string>('__team__');
  const [editNote, setEditNote] = useState('');
  const [editTagsStr, setEditTagsStr] = useState('');
  const [editShotClasses, setEditShotClasses] = useState<string[]>([]);
  const [editTurnoverReason, setEditTurnoverReason] = useState('');
  const [editPlayOutcome, setEditPlayOutcome] = useState<PlayOutcome>('neutral');

  const allUsedTags = useMemo(() => {
    const set = new Set<string>();
    for (const ev of events) {
      for (const t of ev.tags) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
  }, [events]);

  const allAvailableShotClasses = useMemo(() => {
    const map = new Map<string, { label: string; color: string; group: string }>();
    for (const sc of shotClassifications) {
      map.set(sc.label, {
        label: sc.label,
        color: sc.color,
        group: sc.group.trim() || 'Allgemein',
      });
    }
    for (const ev of events) {
      for (const label of ev.shotClassifications || []) {
        if (!map.has(label)) {
          map.set(label, { label, color: '#38bdf8', group: 'Weitere' });
        }
      }
    }
    return Array.from(map.values());
  }, [shotClassifications, events]);

  const groupedAvailableShotClasses = useMemo(() => {
    const map = new Map<string, { label: string; color: string }[]>();
    for (const sc of allAvailableShotClasses) {
      const arr = map.get(sc.group) || [];
      arr.push({ label: sc.label, color: sc.color });
      map.set(sc.group, arr);
    }
    return Array.from(map.entries());
  }, [allAvailableShotClasses]);

  const displayEvents = useMemo(
    () => [...filteredEvents].reverse(),
    [filteredEvents]
  );

  const videoMarkerInsertIdx = useMemo(() => {
    if (!hasVideo) return -1;
    const idx = displayEvents.findIndex((ev) => ev.timestampSec <= currentTime);
    return idx === -1 ? displayEvents.length : idx;
  }, [hasVideo, displayEvents, currentTime]);

  const scrollToPlayhead = () => {
    playheadRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const gamePlayers = useMemo(() => {
    const ids = new Set([...game.homePlayerIds, ...game.awayPlayerIds]);
    for (const ev of events) {
      if (ev.playerId) ids.add(ev.playerId);
    }
    return Array.from(ids)
      .map((id) => playersById.get(id))
      .filter((p): p is Player => Boolean(p))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [game.homePlayerIds, game.awayPlayerIds, events, playersById]);

  const hasActiveFilter =
    filter.teamSide !== 'all' ||
    filter.playerId !== 'all' ||
    filter.eventTypes.length > 0 ||
    filter.quarter !== 'all' ||
    filter.tag !== '' ||
    filter.shotClassifications.length > 0 ||
    filter.customStatId !== '' ||
    filter.search.trim() !== '';

  const isShotEvent = (ev: GameEvent) =>
    ev.eventType === 'shot_made_2' ||
    ev.eventType === 'shot_miss_2' ||
    ev.eventType === 'shot_made_3' ||
    ev.eventType === 'shot_miss_3';

  const homeRosterPlayers = useMemo(
    () =>
      game.homePlayerIds
        .map((id) => playersById.get(id))
        .filter((p): p is Player => Boolean(p)),
    [game.homePlayerIds, playersById]
  );

  const awayRosterPlayers = useMemo(
    () =>
      game.awayPlayerIds
        .map((id) => playersById.get(id))
        .filter((p): p is Player => Boolean(p)),
    [game.awayPlayerIds, playersById]
  );

  const startEditing = (ev: GameEvent) => {
    if (readOnly) return;
    setEditingId(ev.id);
    setEditTeamSide(ev.teamSide);
    setEditPlayerId(ev.isTeamStat || !ev.playerId ? '__team__' : ev.playerId);
    setEditNote(ev.note);
    setEditTagsStr(ev.tags.join(', '));
    setEditShotClasses(ev.shotClassifications || []);
    setEditTurnoverReason(ev.turnoverReason || '');
    setEditPlayOutcome(ev.playOutcome || 'neutral');
  };

  const handleEditTeamSideChange = (nextSide: TeamSide) => {
    setEditTeamSide(nextSide);
    if (nextSide === 'neutral') {
      setEditPlayerId('__team__');
      return;
    }
    const mode = nextSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
    const roster = nextSide === 'home' ? game.homePlayerIds : game.awayPlayerIds;
    if (mode === 'team_only' || roster.length === 0) {
      setEditPlayerId('__team__');
    } else if (!roster.includes(editPlayerId)) {
      setEditPlayerId(roster[0]);
    }
  };

  const toggleFilterShotClass = (label: string) => {
    const next = filter.shotClassifications.includes(label)
      ? filter.shotClassifications.filter((c) => c !== label)
      : [...filter.shotClassifications, label];
    onFilterChange({ ...filter, shotClassifications: next });
  };

  const toggleEditShotClass = (label: string) => {
    setEditShotClasses((prev) =>
      prev.includes(label)
        ? prev.filter((c) => c !== label)
        : [...prev, label].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX)
    );
  };

  const saveEdit = async (ev: GameEvent) => {
    const tags = editTagsStr
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const isTeam = editTeamSide === 'neutral' || editPlayerId === '__team__' || !editPlayerId;
    const teamId =
      editTeamSide === 'home'
        ? game.homeTeamId
        : editTeamSide === 'away'
        ? game.awayTeamId
        : '';
    await onUpdateEvent(ev.id, {
      teamSide: editTeamSide,
      teamId,
      playerId: isTeam ? '' : editPlayerId,
      isTeamStat: isTeam,
      note: editNote,
      tags,
      playOutcome: editPlayOutcome,
      ...(isShotEvent(ev) ? { shotClassifications: editShotClasses } : {}),
      ...(ev.eventType === 'turnover' ? { turnoverReason: editTurnoverReason } : {}),
    });
    setEditingId(null);
  };

  const isSameTypeList = (a: EventType[], b: EventType[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl flex flex-col overflow-hidden">
      {/* Filter Header */}
      <div className="p-3.5 border-b border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold font-display text-slate-100">
              Spiel-Zeitleiste & Aktionen
            </h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              ({filteredEvents.length})
            </span>
          </div>
          <div className="flex items-center gap-3">
            {hasVideo && (
              <button
                type="button"
                onClick={scrollToPlayhead}
                className="text-xs text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Zur aktuellen Videoposition in der Liste springen"
              >
                <Crosshair className="w-3 h-3" />
                <span>Videoposition</span>
              </button>
            )}
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetFilter}
                className="text-xs text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Filter zurücksetzen</span>
              </button>
            )}
          </div>
        </div>

        {/* Search + Dropdown Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filter.search}
              onChange={(e) => onFilterChange({ ...filter, search: e.target.value })}
              placeholder="Suchen (Spieler, Tag, Notiz)..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
            />
          </div>

          <select
            value={filter.playerId}
            onChange={(e) => onFilterChange({ ...filter, playerId: e.target.value })}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
          >
            <option value="all">Alle Spieler</option>
            <option value="__team__">Nur Team-Aktionen</option>
            {gamePlayers.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.jerseyNumber || '–'} {p.name}
              </option>
            ))}
          </select>

          <select
            value={filter.tag}
            onChange={(e) => onFilterChange({ ...filter, tag: e.target.value })}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
          >
            <option value="">Alle Spielzug-Tags</option>
            {allUsedTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex gap-1.5">
            <select
              value={filter.quarter}
              onChange={(e) =>
                onFilterChange({ ...filter, quarter: e.target.value as Quarter | 'all' })
              }
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
            >
              <option value="all">Alle Viertel</option>
              {QUARTERS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>

            {customStats.length > 0 && (
              <select
                value={filter.customStatId}
                onChange={(e) =>
                  onFilterChange({
                    ...filter,
                    customStatId: e.target.value,
                    eventTypes: e.target.value ? ['custom_stat'] : [],
                  })
                }
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="">Eigene Stats</option>
                {customStats.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {cs.code} – {cs.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Action-Type Quick Filter Tabs */}
        <div className="flex flex-wrap gap-1">
          {FILTER_ACTION_GROUPS.map((group) => {
            const active =
              group.types.length === 0
                ? filter.eventTypes.length === 0 && !filter.customStatId
                : isSameTypeList(filter.eventTypes, group.types) && !filter.customStatId;

            return (
              <button
                key={group.label}
                type="button"
                onClick={() =>
                  onFilterChange({
                    ...filter,
                    eventTypes: group.types,
                    customStatId: '',
                  })
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-orange-500 text-white'
                    : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {group.label}
              </button>
            );
          })}
        </div>

        {/* Multi-Select Shot Classification Filter */}
        {allAvailableShotClasses.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800/70">
            <span className="text-[11px] text-slate-500 mr-1">Wurf-Merkmale:</span>
            {allAvailableShotClasses.map((sc) => {
              const active = filter.shotClassifications.includes(sc.label);
              return (
                <button
                  key={sc.label}
                  type="button"
                  onClick={() => toggleFilterShotClass(sc.label)}
                  className={`px-2 py-0.5 rounded-md text-[11px] border inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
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
        )}
      </div>

      {/* Timeline Event Rows (latest entries first) */}
      <div className="divide-y divide-slate-800/70 max-h-[520px] 2xl:max-h-[680px] overflow-y-auto">
        {(() => {
          const playheadMarker = hasVideo ? (
            <div
              key="__video-playhead__"
              ref={playheadRowRef}
              className="px-3.5 py-2 bg-orange-500/10 border-y border-orange-500/40 flex items-center gap-3 select-none"
              aria-label={`Aktuelle Videoposition ${formatVideoTime(currentTime)}`}
            >
              <span className="font-mono tabular-nums text-xs font-bold text-orange-400 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                {formatVideoTime(currentTime)}
              </span>
              <div className="flex-1 min-w-0 flex items-center gap-2">
                {currentQuarter && (
                  <span className="font-mono text-[11px] text-orange-300/90 shrink-0">
                    {currentQuarter}
                  </span>
                )}
                <span className="text-xs font-semibold text-orange-200 whitespace-nowrap shrink-0">
                  Aktuelle Videoposition
                </span>
                <div className="h-px flex-1 bg-orange-500/35" />
              </div>
            </div>
          ) : null;

          if (displayEvents.length === 0) {
            return (
              <>
                {playheadMarker}
                <div className="py-10 px-4 text-center text-xs text-slate-500">
                  {events.length === 0
                    ? 'Noch keine Ereignisse erfasst. Starte das Video und klicke auf eine Aktion oder direkt aufs Spielfeld.'
                    : 'Keine Ereignisse entsprechen dem aktuellen Filter.'}
                </div>
              </>
            );
          }

          return (
            <>
              {displayEvents.map((ev, index) => {
                const meta = EVENT_TYPE_LABELS[ev.eventType];
                const player = ev.playerId ? playersById.get(ev.playerId) : undefined;
                const teamName =
                  ev.teamSide === 'home'
                    ? game.homeTeamName
                    : ev.teamSide === 'away'
                    ? game.awayTeamName
                    : 'Allgemein';
                const teamColor =
                  ev.teamSide === 'home'
                    ? game.homeTeamColor
                    : ev.teamSide === 'away'
                    ? game.awayTeamColor
                    : '#64748b';
                const isActive = ev.id === activeEventId;
                const isEditing = editingId === ev.id;

                return (
                  <React.Fragment key={ev.id}>
                    {videoMarkerInsertIdx === index && playheadMarker}
                    <div
                      className={`px-3.5 py-2.5 transition-colors ${
                        isActive ? 'bg-orange-500/10' : 'hover:bg-slate-800/40'
                      }`}
                    >
                <div className="flex items-start justify-between gap-3">
                  {/* Clickable Timestamp + Description */}
                  <button
                    type="button"
                    onClick={() => onSelectEvent(ev)}
                    className="flex-1 min-w-0 text-left flex items-start gap-3 group"
                  >
                    <span className="mt-0.5 font-mono tabular-nums text-xs font-semibold text-orange-400 group-hover:text-orange-300 inline-flex items-center gap-1 shrink-0">
                      <Play className="w-3 h-3 fill-current" />
                      {formatVideoTime(ev.timestampSec)}
                    </span>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono text-[11px] text-slate-400">
                          {ev.quarter}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className="font-semibold"
                          style={{ color: meta.color }}
                        >
                          {ev.customStatLabel || meta.label}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-200 font-medium inline-flex items-center gap-1.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: teamColor }}
                          />
                          {player
                            ? `#${player.jerseyNumber || '–'} ${player.name}`
                            : teamName}
                        </span>
                      </div>

                      {((ev.shotClassifications && ev.shotClassifications.length > 0) ||
                        ev.turnoverReason ||
                        ev.tags.length > 0 ||
                        ev.playOutcome === 'success' ||
                        ev.playOutcome === 'fail' ||
                        ev.note) && (
                        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {ev.playOutcome === 'success' && (
                            <span className="text-emerald-400 font-medium">
                              Spielzug: Erfolg
                            </span>
                          )}
                          {ev.playOutcome === 'fail' && (
                            <span className="text-rose-400 font-medium">
                              Spielzug: Kein Erfolg
                            </span>
                          )}
                          {(ev.playOutcome === 'success' || ev.playOutcome === 'fail') &&
                            (ev.turnoverReason ||
                              (ev.shotClassifications && ev.shotClassifications.length > 0) ||
                              ev.tags.length > 0 ||
                              ev.note) && <span className="text-slate-600">·</span>}
                          {ev.turnoverReason && (
                            <span className="text-rose-300 font-medium">
                              Grund: {ev.turnoverReason}
                            </span>
                          )}
                          {ev.turnoverReason &&
                            ((ev.shotClassifications && ev.shotClassifications.length > 0) ||
                              ev.tags.length > 0 ||
                              ev.note) && <span className="text-slate-600">·</span>}
                          {ev.shotClassifications && ev.shotClassifications.length > 0 && (
                            <span className="text-sky-300">
                              {ev.shotClassifications.join(' · ')}
                            </span>
                          )}
                          {ev.shotClassifications &&
                            ev.shotClassifications.length > 0 &&
                            (ev.tags.length > 0 || ev.note) && (
                              <span className="text-slate-600">·</span>
                            )}
                          {ev.tags.length > 0 && (
                            <span className="text-slate-300">
                              {ev.tags.join(' · ')}
                            </span>
                          )}
                          {ev.tags.length > 0 && ev.note && (
                            <span className="text-slate-600">—</span>
                          )}
                          {ev.note && <span className="truncate">{ev.note}</span>}
                        </div>
                      )}
                    </div>
                  </button>

                  {/* Row Actions */}
                  {!readOnly && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(ev))}
                        className="p-1.5 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
                        title="Spieler, Tags oder Notiz bearbeiten"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteEvent(ev.id)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                        title="Ereignis löschen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Inline Editor */}
                {!readOnly && isEditing && (
                  <div className="mt-2 pt-2 border-t border-slate-800 space-y-2">
                    {/* Player & Team Correction */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <div className="sm:col-span-5 flex items-center gap-1 bg-slate-950 p-0.5 rounded-md border border-slate-800">
                        {(
                          [
                            { id: 'home', label: game.homeTeamName },
                            { id: 'away', label: game.awayTeamName },
                            ...(ev.eventType === 'video_tag' || ev.teamSide === 'neutral'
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
                          <div className="text-[11px] text-slate-400 px-2 py-1 bg-slate-950 border border-slate-800 rounded-md">
                            Allgemeiner Video-Zeitstempel (ohne Teamzuordnung)
                          </div>
                        ) : (
                          <select
                            value={editPlayerId}
                            onChange={(e) => setEditPlayerId(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                          >
                            <option value="__team__">
                              Team-Statistik (
                              {editTeamSide === 'home' ? game.homeTeamName : game.awayTeamName})
                            </option>
                            {(editTeamSide === 'home' ? homeRosterPlayers : awayRosterPlayers).map(
                              (p) => (
                                <option key={p.id} value={p.id}>
                                  #{p.jerseyNumber || '–'} {p.name}
                                </option>
                              )
                            )}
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

                    {isShotEvent(ev) && groupedAvailableShotClasses.length > 0 && (
                      <div className="pt-1.5 border-t border-slate-800/70 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-medium text-slate-400">
                              Wurf-Klassifizierung (Mehrfachauswahl)
                            </span>
                            {editShotClasses.length > 0 && (
                              <span className="text-[11px] font-mono text-orange-400">
                                {editShotClasses.length} aktiv
                              </span>
                            )}
                          </div>
                          {editShotClasses.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setEditShotClasses([])}
                              className="text-[11px] text-slate-400 hover:text-slate-200"
                            >
                              Zurücksetzen
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {groupedAvailableShotClasses.map(([groupName, items]) => (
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
                                      className={`px-2 py-1 rounded-md text-[11px] border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                                        selected
                                          ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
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

                    {ev.eventType === 'turnover' && (
                      <div className="pt-1.5 border-t border-slate-800/70 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-400">
                            Turnover-Grund
                          </span>
                          {editTurnoverReason && (
                            <button
                              type="button"
                              onClick={() => setEditTurnoverReason('')}
                              className="text-[11px] text-slate-400 hover:text-slate-200"
                            >
                              Keine Angabe
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(editTurnoverReason && !turnoverReasons.includes(editTurnoverReason)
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
                                className={`px-2 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                                  selected
                                    ? 'bg-rose-500/20 border-rose-400 text-rose-200 font-medium'
                                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                                }`}
                              >
                                {reason}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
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
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={editTagsStr}
                          onChange={(e) => setEditTagsStr(e.target.value)}
                          placeholder="Tags (kommagetrennt)..."
                          className="sm:col-span-5 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        />
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="Notiz..."
                          maxLength={240}
                          className="sm:col-span-5 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        />
                        <div className="sm:col-span-2 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => saveEdit(ev)}
                            className="flex-1 py-1 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs inline-flex items-center justify-center"
                            title="Speichern"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="flex-1 py-1 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs inline-flex items-center justify-center"
                            title="Abbrechen"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  </div>
                  </React.Fragment>
                );
              })}
              {videoMarkerInsertIdx === displayEvents.length && playheadMarker}
            </>
          );
        })()}
      </div>
    </div>
  );
});

EventTimelineList.displayName = 'EventTimelineList';
