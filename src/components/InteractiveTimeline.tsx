import React, { useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { GameEvent, Player } from '../types/basketball';
import { groupEventsIntoClips } from '../lib/stats';
import { EVENT_TYPE_LABELS, formatVideoTime } from '../lib/validation';

interface InteractiveTimelineProps {
  events: GameEvent[];
  filteredEvents: GameEvent[];
  playersById: Map<string, Player>;
  currentTime: number;
  duration: number;
  activeEventId: string | null;
  preRollSec: number;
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
  onPreRollChange,
  onSeek,
  onSelectEvent,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);

  const maxEventSec = useMemo(() => {
    let max = 0;
    for (const ev of events) {
      if (ev.timestampSec > max) max = ev.timestampSec;
    }
    return max;
  }, [events]);

  const effectiveDuration = Math.max(duration, maxEventSec + 15, currentTime + 10, 120);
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

      {/* Scrub Track with Event Pins */}
      <div
        ref={trackRef}
        onClick={handleTrackClick}
        className="relative h-10 bg-slate-950 border border-slate-800 rounded-lg cursor-pointer overflow-hidden select-none"
        role="slider"
        aria-label="Video-Zeitleiste mit Ereignis-Markierungen"
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDuration)}
        aria-valuenow={Math.round(currentTime)}
      >
        {/* Subtle progress fill (compositor transform) */}
        <div
          className="absolute inset-0 bg-slate-800/40 pointer-events-none origin-left"
          style={{ transform: `scaleX(${playheadPct / 100})` }}
        />

        {/* Center baseline */}
        <div className="absolute left-0 right-0 top-1/2 h-px bg-slate-800 pointer-events-none" />

        {/* Filtered Event Markers */}
        {filteredEvents.map((ev) => {
          const leftPct = Math.min(99.5, Math.max(0.5, (ev.timestampSec / effectiveDuration) * 100));
          const meta = EVENT_TYPE_LABELS[ev.eventType];
          const playerName = ev.playerId ? playersById.get(ev.playerId)?.name || '' : '';
          const isActive = ev.id === activeEventId;
          const topOffset =
            ev.teamSide === 'home' ? 'top-1.5' : ev.teamSide === 'away' ? 'bottom-1.5' : 'top-3.5';

          return (
            <button
              key={ev.id}
              type="button"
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
    </div>
  );
});

InteractiveTimeline.displayName = 'InteractiveTimeline';
