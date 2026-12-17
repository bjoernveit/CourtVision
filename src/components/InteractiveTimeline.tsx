import React, { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Flag, Play, RotateCcw, X } from 'lucide-react';
import type { GameEvent, Player, Quarter, QuarterEndMarkers } from '../types/basketball';
import { groupEventsIntoClips } from '../lib/stats';
import {
  EVENT_TYPE_LABELS,
  formatVideoTime,
  hasQuarterEndMarkers,
  QUARTERS,
  resolveQuarterForTimestamp,
} from '../lib/validation';

interface InteractiveTimelineProps {
  events: GameEvent[];
  filteredEvents: GameEvent[];
  playersById: Map<string, Player>;
  currentTime: number;
  duration: number;
  activeEventId: string | null;
  preRollSec: number;
  quarterEndMarkers?: QuarterEndMarkers;
  readOnly?: boolean;
  onUpdateQuarterEndMarkers?: (markers: QuarterEndMarkers) => Promise<void>;
  onPreRollChange: (sec: number) => void;
  onSeek: (sec: number) => void;
  onSelectEvent: (ev: GameEvent) => void;
}

export const InteractiveTimeline: React.FC<InteractiveTimelineProps> = React.memo(({
  events,
  filteredEvents,
  playersById,
  currentTime,
  duration,
  activeEventId,
  preRollSec,
  quarterEndMarkers,
  readOnly = false,
  onUpdateQuarterEndMarkers,
  onPreRollChange,
  onSeek,
  onSelectEvent,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [markerBusy, setMarkerBusy] = useState(false);
  const [markerError, setMarkerError] = useState('');
  const [hoveredEvent, setHoveredEvent] = useState<GameEvent | null>(null);
  const [hoverTrackSec, setHoverTrackSec] = useState<number | null>(null);

  const maxEventSec = useMemo(() => {
    let max = 0;
    for (const ev of events) {
      if (ev.timestampSec > max) max = ev.timestampSec;
    }
    return max;
  }, [events]);

  const maxMarkerSec = useMemo(() => {
    if (!quarterEndMarkers) return 0;
    let max = 0;
    for (const q of QUARTERS) {
      const val = quarterEndMarkers[q];
      if (typeof val === 'number' && val > max) max = val;
    }
    return max;
  }, [quarterEndMarkers]);

  const effectiveDuration = Math.max(
    duration,
    maxEventSec + 15,
    maxMarkerSec + 15,
    currentTime + 10,
    120
  );
  const playheadPct = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));

  const preRollOptions = useMemo(() => {
    const base = [0, 2, 5, 10, 15];
    if (!base.includes(preRollSec)) {
      base.push(preRollSec);
      base.sort((a, b) => a - b);
    }
    return base;
  }, [preRollSec]);

  const clipGroups = useMemo(
    () => groupEventsIntoClips(filteredEvents),
    [filteredEvents]
  );

  const activeGroupIdx = useMemo(
    () =>
      clipGroups.findIndex((g) =>
        g.allEvents.some((e) => e.id === activeEventId)
      ),
    [clipGroups, activeEventId]
  );

  const sortedMarkers = useMemo(() => {
    const out: Array<{ quarter: Quarter; endSec: number }> = [];
    if (!quarterEndMarkers) return out;
    for (const q of QUARTERS) {
      const val = quarterEndMarkers[q];
      if (typeof val === 'number' && Number.isFinite(val)) {
        out.push({ quarter: q, endSec: val });
      }
    }
    out.sort(
      (a, b) =>
        a.endSec - b.endSec ||
        QUARTERS.indexOf(a.quarter) - QUARTERS.indexOf(b.quarter)
    );
    return out;
  }, [quarterEndMarkers]);

  const quarterBands = useMemo(() => {
    if (sortedMarkers.length === 0) return [];
    const bands: Array<{ quarter: Quarter; startPct: number; widthPct: number }> = [];
    let prevSec = 0;
    for (const m of sortedMarkers) {
      const startPct = (prevSec / effectiveDuration) * 100;
      const endPct = Math.min(100, (m.endSec / effectiveDuration) * 100);
      if (endPct > startPct) {
        bands.push({
          quarter: m.quarter,
          startPct,
          widthPct: endPct - startPct,
        });
      }
      prevSec = m.endSec;
    }
    const lastQ = sortedMarkers[sortedMarkers.length - 1].quarter;
    const nextIdx = Math.min(QUARTERS.length - 1, QUARTERS.indexOf(lastQ) + 1);
    const tailStartPct = (prevSec / effectiveDuration) * 100;
    if (tailStartPct < 100) {
      bands.push({
        quarter: QUARTERS[nextIdx],
        startPct: tailStartPct,
        widthPct: 100 - tailStartPct,
      });
    }
    return bands;
  }, [sortedMarkers, effectiveDuration]);

  const visibleMarkerQuarters = useMemo(() => {
    const base: Quarter[] = ['Q1', 'Q2', 'Q3', 'Q4'];
    if (
      quarterEndMarkers?.Q4 !== undefined ||
      quarterEndMarkers?.OT1 !== undefined
    ) {
      base.push('OT1');
    }
    if (
      quarterEndMarkers?.OT1 !== undefined ||
      quarterEndMarkers?.OT2 !== undefined
    ) {
      base.push('OT2');
    }
    return base;
  }, [quarterEndMarkers]);

  const nextUnsetQuarter = useMemo(
    () =>
      visibleMarkerQuarters.find(
        (q) =>
          quarterEndMarkers?.[q] === undefined ||
          !Number.isFinite(quarterEndMarkers[q])
      ) ?? null,
    [visibleMarkerQuarters, quarterEndMarkers]
  );

  const hasAnyMarkers = hasQuarterEndMarkers(quarterEndMarkers);
  const currentAutoQuarter = useMemo(
    () => resolveQuarterForTimestamp(currentTime, quarterEndMarkers),
    [currentTime, quarterEndMarkers]
  );

  const saveValidatedMarkers = async (next: QuarterEndMarkers) => {
    if (!onUpdateQuarterEndMarkers || markerBusy) return;

    // Validate chronological quarter order (Q1 < Q2 < Q3 < Q4 < OT1 < OT2)
    let prev: { q: Quarter; sec: number } | null = null;
    for (const q of QUARTERS) {
      const val = next[q];
      if (typeof val === 'number' && Number.isFinite(val)) {
        if (prev && val <= prev.sec) {
          setMarkerError(
            `Ende ${q} (${formatVideoTime(val)}) muss nach Ende ${prev.q} (${formatVideoTime(
              prev.sec
            )}) liegen.`
          );
          return;
        }
        prev = { q, sec: val };
      }
    }

    setMarkerError('');
    setMarkerBusy(true);
    try {
      await onUpdateQuarterEndMarkers(next);
    } catch (err) {
      setMarkerError(
        err instanceof Error
          ? err.message
          : 'Viertelmarkierung konnte nicht gespeichert werden.'
      );
    } finally {
      setMarkerBusy(false);
    }
  };

  const handleSetMarkerAtCurrentTime = (q: Quarter) => {
    const ts = Math.max(0, Math.round(currentTime));
    const next: QuarterEndMarkers = { ...(quarterEndMarkers || {}), [q]: ts };
    void saveValidatedMarkers(next);
  };

  const handleRemoveMarker = (q: Quarter) => {
    const next: QuarterEndMarkers = { ...(quarterEndMarkers || {}) };
    delete next[q];
    void saveValidatedMarkers(next);
  };

  const handleClearAllMarkers = () => {
    void saveValidatedMarkers({});
  };

  const jumpPrev = () => {
    if (clipGroups.length === 0) return;
    if (activeGroupIdx > 0) {
      onSelectEvent(clipGroups[activeGroupIdx - 1].primaryEvent);
    } else {
      const prev = [...clipGroups]
        .reverse()
        .find((g) => g.primaryEvent.timestampSec < currentTime - 1);
      onSelectEvent((prev || clipGroups[0]).primaryEvent);
    }
  };

  const jumpNext = () => {
    if (clipGroups.length === 0) return;
    if (activeGroupIdx !== -1 && activeGroupIdx < clipGroups.length - 1) {
      onSelectEvent(clipGroups[activeGroupIdx + 1].primaryEvent);
    } else {
      const next = clipGroups.find((g) => g.primaryEvent.timestampSec > currentTime + 1);
      onSelectEvent((next || clipGroups[0]).primaryEvent);
    }
  };

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * effectiveDuration);
  };

  const handleTrackMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHoverTrackSec(Math.round(ratio * effectiveDuration));
  };

  const handleTrackMouseLeave = () => {
    setHoverTrackSec(null);
    setHoveredEvent(null);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-semibold text-slate-200">Video-Zeitleiste</span>
          <span className="text-slate-500">·</span>
          <span className="text-slate-400 font-mono tabular-nums">
            {clipGroups.length} {clipGroups.length === 1 ? 'Clip' : 'Clips'} ({filteredEvents.length} von {events.length} Aktionen)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <span>Vorlauf:</span>
            <select
              value={preRollSec}
              onChange={(e) => onPreRollChange(Number(e.target.value))}
              className="bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-200 font-mono tabular-nums focus:outline-none focus:border-orange-500"
            >
              {preRollOptions.map((sec) => (
                <option key={sec} value={sec}>
                  {sec === 0 ? '0s' : `-${sec}s`}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={jumpPrev}
              disabled={filteredEvents.length === 0}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              title="Vorheriger gefilterter Clip"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Zurück</span>
            </button>
            <button
              type="button"
              onClick={jumpNext}
              disabled={filteredEvents.length === 0}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              title="Nächster gefilterter Clip"
            >
              <Play className="w-3 h-3 text-orange-400" />
              <span>Nächster Clip</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrub Track with Quarter Zones & Event Pins */}
      <div
        ref={trackRef}
        onClick={handleTrackClick}
        onMouseMove={handleTrackMouseMove}
        onMouseLeave={handleTrackMouseLeave}
        className="relative h-11 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer overflow-hidden select-none"
        role="slider"
        aria-label="Video-Zeitleiste mit Ereignis- und Viertel-Markierungen"
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDuration)}
        aria-valuenow={Math.round(currentTime)}
      >
        {/* Alternating Quarter Segment Shading */}
        {quarterBands.map((band, idx) => (
          <div
            key={`${band.quarter}-${idx}`}
            className={`absolute top-0 bottom-0 pointer-events-none ${
              idx % 2 === 1 ? 'bg-sky-500/[0.045]' : ''
            }`}
            style={{
              left: `${band.startPct}%`,
              width: `${band.widthPct}%`,
            }}
          >
            {band.widthPct >= 6 && (
              <span className="absolute bottom-0.5 left-1.5 text-[9px] font-mono font-semibold text-slate-600">
                {band.quarter}
              </span>
            )}
          </div>
        ))}

        {/* Subtle progress fill (compositor transform) */}
        <div
          className="absolute inset-0 bg-slate-800/40 pointer-events-none origin-left"
          style={{ transform: `scaleX(${playheadPct / 100})` }}
        />

        {/* Center baseline */}
        <div className="absolute left-0 right-0 top-1/2 h-px bg-slate-800 pointer-events-none" />

        {/* Quarter-End Boundary Markers */}
        {sortedMarkers.map((m) => {
          const leftPct = Math.min(99.2, Math.max(0.8, (m.endSec / effectiveDuration) * 100));
          return (
            <button
              key={`qend-${m.quarter}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSeek(m.endSec);
              }}
              style={{ left: `${leftPct}%` }}
              title={`Ende ${m.quarter} · ${formatVideoTime(m.endSec)} (Klick zum Springen)`}
              className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-amber-400/90 hover:bg-amber-300 z-20 group focus-visible:outline-none"
            >
              <span className="absolute top-0 left-0.5 px-1 py-0.5 rounded-br bg-amber-500/90 text-[9px] font-mono font-bold text-slate-950 leading-none whitespace-nowrap shadow-sm group-hover:bg-amber-400">
                {m.quarter}
              </span>
            </button>
          );
        })}

        {/* Filtered Event Markers */}
        {filteredEvents.map((ev) => {
          const leftPct = Math.min(99.5, Math.max(0.5, (ev.timestampSec / effectiveDuration) * 100));
          const meta = EVENT_TYPE_LABELS[ev.eventType];
          const playerName = ev.playerId ? playersById.get(ev.playerId)?.name || '' : '';
          const isActive = ev.id === activeEventId;
          const topOffset =
            ev.teamSide === 'home' ? 'top-1.5' : ev.teamSide === 'away' ? 'bottom-1.5' : 'top-4';

          return (
            <button
              key={ev.id}
              type="button"
              onMouseEnter={() => setHoveredEvent(ev)}
              onMouseLeave={() => setHoveredEvent((prev) => (prev?.id === ev.id ? null : prev))}
              onClick={(e) => {
                e.stopPropagation();
                onSelectEvent(ev);
              }}
              style={{
                left: `${leftPct}%`,
                backgroundColor: meta.color,
              }}
              title={`${formatVideoTime(ev.timestampSec)} · ${ev.quarter} · ${
                ev.customStatLabel || meta.label
              }${playerName ? ` (${playerName})` : ''}`}
              className={`absolute ${topOffset} -translate-x-1/2 w-2.5 h-2.5 rounded-sm transition-transform hover:scale-150 focus-visible:outline-none ${
                isActive ? 'ring-2 ring-white scale-150 z-20' : 'opacity-90 z-10'
              }`}
            />
          );
        })}

        {/* Playhead Needle */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-orange-500 z-30 pointer-events-none"
          style={{ left: `${playheadPct}%` }}
        >
          <div className="w-2.5 h-2.5 bg-orange-500 rounded-full -translate-x-[4px] -translate-y-0.5" />
        </div>
      </div>

      {/* Hover Info Readout (zero-seek preview) */}
      <div className="min-h-[20px] flex items-center justify-between gap-2 text-[11px] text-slate-400">
        {hoveredEvent ? (
          (() => {
            const meta = EVENT_TYPE_LABELS[hoveredEvent.eventType];
            const player = hoveredEvent.playerId
              ? playersById.get(hoveredEvent.playerId)
              : undefined;
            const actor = player
              ? `${player.jerseyNumber ? `#${player.jerseyNumber} ` : ''}${player.name}`
              : hoveredEvent.isTeamStat
              ? 'Team'
              : '';
            return (
              <div className="flex flex-wrap items-center gap-1.5 min-w-0 truncate">
                <span className="font-mono tabular-nums text-orange-400 font-semibold">
                  {formatVideoTime(hoveredEvent.timestampSec)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-300">{hoveredEvent.quarter}</span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-200">
                  {hoveredEvent.customStatLabel || meta.label}
                </span>
                {actor && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300 truncate">{actor}</span>
                  </>
                )}
                {hoveredEvent.tags.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300 truncate">
                      {hoveredEvent.tags.join(' · ')}
                    </span>
                  </>
                )}
              </div>
            );
          })()
        ) : hoverTrackSec !== null ? (
          <div className="flex items-center gap-1.5 font-mono tabular-nums">
            <span className="text-slate-300">{formatVideoTime(hoverTrackSec)}</span>
            {hasAnyMarkers && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">
                  {resolveQuarterForTimestamp(hoverTrackSec, quarterEndMarkers) || 'Q1'}
                </span>
              </>
            )}
          </div>
        ) : (
          <span className="text-slate-500">
            Hover zeigt Infos · Klick springt zum Zeitpunkt oder Clip
          </span>
        )}
      </div>

      {/* Quarter-End Marker Controls */}
      {!readOnly && onUpdateQuarterEndMarkers && (
        <div className="pt-1 border-t border-slate-800/80 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-0.5">
                Viertelabschluss:
              </span>

              {nextUnsetQuarter && (
                <button
                  type="button"
                  disabled={markerBusy}
                  onClick={() => handleSetMarkerAtCurrentTime(nextUnsetQuarter)}
                  title={`Viertelabschluss für ${nextUnsetQuarter} auf aktuelle Videozeit (${formatVideoTime(
                    currentTime
                  )}) setzen`}
                  className="px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Flag className="w-3 h-3" />
                  <span>
                    Ende {nextUnsetQuarter} @ {formatVideoTime(currentTime)}
                  </span>
                </button>
              )}

              {visibleMarkerQuarters.map((q) => {
                const ts = quarterEndMarkers?.[q];
                const isSet = typeof ts === 'number' && Number.isFinite(ts);
                if (!isSet) {
                  if (q === nextUnsetQuarter) return null;
                  return (
                    <button
                      key={q}
                      type="button"
                      disabled={markerBusy}
                      onClick={() => handleSetMarkerAtCurrentTime(q)}
                      title={`Ende ${q} auf ${formatVideoTime(currentTime)} setzen`}
                      className="px-2 py-1 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      + {q}
                    </button>
                  );
                }

                return (
                  <div
                    key={q}
                    className="inline-flex items-center rounded-md bg-slate-950 border border-amber-500/35 overflow-hidden text-[11px] font-mono tabular-nums"
                  >
                    <button
                      type="button"
                      onClick={() => onSeek(ts)}
                      title={`Zu Ende ${q} (${formatVideoTime(ts)}) springen`}
                      className="px-2 py-1 text-amber-300 hover:bg-amber-500/10 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {q} · {formatVideoTime(ts)}
                    </button>
                    <button
                      type="button"
                      disabled={markerBusy}
                      onClick={() => handleSetMarkerAtCurrentTime(q)}
                      title={`Ende ${q} auf aktuelle Zeit (${formatVideoTime(currentTime)}) verschieben`}
                      className="px-1.5 py-1 border-l border-slate-800 text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={markerBusy}
                      onClick={() => handleRemoveMarker(q)}
                      title={`Markierung Ende ${q} entfernen`}
                      className="px-1.5 py-1 border-l border-slate-800 text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {hasAnyMarkers && (
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span className="font-mono tabular-nums">
                  Aktuell: <strong className="text-orange-400">{currentAutoQuarter || 'Q1'}</strong> (auto)
                </span>
                <button
                  type="button"
                  disabled={markerBusy}
                  onClick={handleClearAllMarkers}
                  className="text-slate-500 hover:text-rose-400 underline underline-offset-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  Alle löschen
                </button>
              </div>
            )}
          </div>

          {markerError && (
            <p className="text-[11px] text-rose-400">{markerError}</p>
          )}
        </div>
      )}
    </div>
  );
});

InteractiveTimeline.displayName = 'InteractiveTimeline';
