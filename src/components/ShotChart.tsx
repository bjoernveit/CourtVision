import React, { useMemo, useRef, useState } from 'react';
import type { GameEvent, Player } from '../types/basketball';
import {
  formatVideoTime,
  getShotZoneLabel,
  isThreePointCoordinate,
} from '../lib/validation';
import { formatPct } from '../lib/stats';

interface ShotChartProps {
  events: GameEvent[];
  playersById: Map<string, Player>;
  homeColor: string;
  awayColor: string;
  interactive?: boolean;
  pendingShot?: { x: number; y: number } | null;
  onSelectCourtLocation?: (x: number, y: number, isThree: boolean) => void;
  onSelectShotEvent?: (ev: GameEvent) => void;
  compact?: boolean;
}

export const ShotChart: React.FC<ShotChartProps> = React.memo(({
  events,
  playersById,
  homeColor,
  awayColor,
  interactive = false,
  pendingShot = null,
  onSelectCourtLocation,
  onSelectShotEvent,
  compact = false,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredShot, setHoveredShot] = useState<GameEvent | null>(null);

  const shotEvents = useMemo(
    () =>
      events.filter(
        (ev) =>
          (ev.eventType === 'shot_made_2' ||
            ev.eventType === 'shot_miss_2' ||
            ev.eventType === 'shot_made_3' ||
            ev.eventType === 'shot_miss_3') &&
          ev.shotX >= 0 &&
          ev.shotY >= 0
      ),
    [events]
  );

  const zoneStats = useMemo(() => {
    const zones = {
      paint: { label: 'Zone / Ring', made: 0, att: 0 },
      mid: { label: 'Mitteldistanz', made: 0, att: 0 },
      corner3: { label: 'Corner 3', made: 0, att: 0 },
      arc3: { label: 'Wing / Top 3', made: 0, att: 0 },
    };

    for (const ev of shotEvents) {
      const made = ev.eventType === 'shot_made_2' || ev.eventType === 'shot_made_3';
      const label = getShotZoneLabel(ev.shotX, ev.shotY);
      if (label.startsWith('Corner 3')) {
        zones.corner3.att += 1;
        if (made) zones.corner3.made += 1;
      } else if (label.includes('3')) {
        zones.arc3.att += 1;
        if (made) zones.arc3.made += 1;
      } else if (label.includes('Korbnähe')) {
        zones.paint.att += 1;
        if (made) zones.paint.made += 1;
      } else {
        zones.mid.att += 1;
        if (made) zones.mid.made += 1;
      }
    }
    return Object.values(zones);
  }, [shotEvents]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!interactive || !onSelectCourtLocation || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const xPct = Math.max(1, Math.min(99, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(1, Math.min(99, ((e.clientY - rect.top) / rect.height) * 100));
    const roundedX = Math.round(xPct * 10) / 10;
    const roundedY = Math.round(yPct * 10) / 10;
    onSelectCourtLocation(roundedX, roundedY, isThreePointCoordinate(roundedX, roundedY));
  };

  return (
    <div className="space-y-3">
      <div
        className={`relative mx-auto w-full rounded-xl overflow-hidden border border-slate-800 bg-slate-900 ${
          compact ? 'max-w-[400px]' : 'max-w-[460px]'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox="0 0 150 140"
          onClick={handleSvgClick}
          className={`w-full h-auto max-h-[430px] block select-none ${
            interactive ? 'cursor-crosshair' : 'cursor-default'
          }`}
          role="img"
          aria-label="Basketball Half-Court Shot Chart"
        >
          {/* Hardwood / Tactical Court Background */}
          <rect x="0" y="0" width="150" height="140" fill="#0f172a" />
          {/* Subtle wood plank grid */}
          <g stroke="#1e293b" strokeWidth="0.35">
            <line x1="0" y1="20" x2="150" y2="20" />
            <line x1="0" y1="40" x2="150" y2="40" />
            <line x1="0" y1="60" x2="150" y2="60" />
            <line x1="0" y1="80" x2="150" y2="80" />
            <line x1="0" y1="100" x2="150" y2="100" />
            <line x1="0" y1="120" x2="150" y2="120" />
          </g>

          {/* Paint / Key (FIBA 4.9m wide x 5.8m deep -> x: 50.5..99.5, y: 0..58) */}
          <rect
            x="50.5"
            y="0"
            width="49"
            height="58"
            fill="#1e293b"
            fillOpacity="0.65"
            stroke="#475569"
            strokeWidth="0.8"
          />

          {/* Free throw circle */}
          <circle
            cx="75"
            cy="58"
            r="18"
            fill="none"
            stroke="#475569"
            strokeWidth="0.8"
          />
          <path
            d="M 57 58 A 18 18 0 0 1 93 58"
            fill="none"
            stroke="#475569"
            strokeWidth="0.6"
            strokeDasharray="2 2"
          />

          {/* Three-point line (FIBA 6.75m arc + corner lines at 0.9m from sideline -> x=9 and x=141) */}
          <line x1="9" y1="0" x2="9" y2="29.9" stroke="#64748b" strokeWidth="0.9" />
          <line x1="141" y1="0" x2="141" y2="29.9" stroke="#64748b" strokeWidth="0.9" />
          <path
            d="M 9 29.9 A 67.5 67.5 0 0 0 141 29.9"
            fill="none"
            stroke="#64748b"
            strokeWidth="0.9"
          />

          {/* Restricted area arc */}
          <path
            d="M 62.5 15.75 A 12.5 12.5 0 0 0 87.5 15.75"
            fill="none"
            stroke="#475569"
            strokeWidth="0.7"
          />

          {/* Backboard & Rim (x=75, y=15.75) */}
          <line x1="66" y1="12" x2="84" y2="12" stroke="#cbd5e1" strokeWidth="1.2" />
          <circle
            cx="75"
            cy="15.75"
            r="2.4"
            fill="none"
            stroke="#f97316"
            strokeWidth="1.2"
          />

          {/* Outer boundary & half-court line */}
          <rect
            x="0.5"
            y="0.5"
            width="149"
            height="139"
            fill="none"
            stroke="#475569"
            strokeWidth="1"
          />
          <circle
            cx="75"
            cy="140"
            r="18"
            fill="none"
            stroke="#475569"
            strokeWidth="0.8"
          />

          {/* Shot Markers */}
          {shotEvents.map((ev) => {
            const cx = (ev.shotX / 100) * 150;
            const cy = (ev.shotY / 100) * 140;
            const isMade = ev.eventType === 'shot_made_2' || ev.eventType === 'shot_made_3';
            const teamAccent =
              ev.teamSide === 'home' ? homeColor : ev.teamSide === 'away' ? awayColor : '#94a3b8';

            return (
              <g
                key={ev.id}
                onClick={
                  onSelectShotEvent
                    ? (e) => {
                        e.stopPropagation();
                        onSelectShotEvent(ev);
                      }
                    : undefined
                }
                onMouseEnter={onSelectShotEvent ? () => setHoveredShot(ev) : undefined}
                onMouseLeave={onSelectShotEvent ? () => setHoveredShot(null) : undefined}
                className={onSelectShotEvent ? 'cursor-pointer' : 'pointer-events-none'}
              >
                {/* Invisible hit target for easy clicking */}
                <circle cx={cx} cy={cy} r="4.5" fill="transparent" />
                {isMade ? (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="2.4"
                    fill="#10b981"
                    stroke={teamAccent}
                    strokeWidth="0.9"
                  />
                ) : (
                  <g stroke="#f43f5e" strokeWidth="1.15" strokeLinecap="round">
                    <line x1={cx - 1.9} y1={cy - 1.9} x2={cx + 1.9} y2={cy + 1.9} />
                    <line x1={cx + 1.9} y1={cy - 1.9} x2={cx - 1.9} y2={cy + 1.9} />
                  </g>
                )}
              </g>
            );
          })}

          {/* Pending Shot Location Reticle */}
          {pendingShot && (
            <g>
              <circle
                cx={(pendingShot.x / 100) * 150}
                cy={(pendingShot.y / 100) * 140}
                r="4.2"
                fill="#f97316"
                fillOpacity="0.25"
                stroke="#f97316"
                strokeWidth="1"
              />
              <circle
                cx={(pendingShot.x / 100) * 150}
                cy={(pendingShot.y / 100) * 140}
                r="1.3"
                fill="#f97316"
              />
            </g>
          )}
        </svg>

        {/* Hover Tooltip */}
        {hoveredShot && (
          <div className="pointer-events-none absolute bottom-2 left-2 right-2 bg-slate-950/95 border border-slate-700 rounded-lg px-3 py-2 text-xs flex items-center justify-between gap-3">
            <div className="min-w-0 truncate">
              <span className="font-semibold text-slate-100">
                {hoveredShot.playerId
                  ? playersById.get(hoveredShot.playerId)?.name || 'Spieler'
                  : 'Team'}
              </span>
              <span className="text-slate-400">
                {' '}
                ·{' '}
                {hoveredShot.eventType === 'shot_made_2'
                  ? '2PT Treffer'
                  : hoveredShot.eventType === 'shot_miss_2'
                  ? '2PT Fehlwurf'
                  : hoveredShot.eventType === 'shot_made_3'
                  ? '3PT Treffer'
                  : '3PT Fehlwurf'}
              </span>
              {hoveredShot.shotClassifications && hoveredShot.shotClassifications.length > 0 && (
                <span className="text-sky-300">
                  {' '}
                  · {hoveredShot.shotClassifications.join(' · ')}
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums text-orange-400 shrink-0">
              {hoveredShot.quarter} · {formatVideoTime(hoveredShot.timestampSec)}
            </span>
          </div>
        )}
      </div>

      {/* Legend & Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 px-0.5">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
            <span>Treffer</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="text-rose-500 font-bold leading-none">×</span>
            <span>Fehlwurf</span>
          </span>
        </div>
        {interactive && (
          <span className="text-slate-400">
            {onSelectShotEvent
              ? 'Klick aufs Feld = Wurfposition erfassen · Marker = Clips öffnen'
              : 'Klick aufs Feld = Wurfposition erfassen'}
          </span>
        )}
      </div>

      {/* Zone Breakdown */}
      {!compact && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {zoneStats.map((z) => (
            <div
              key={z.label}
              className="bg-slate-900/70 border border-slate-800 rounded-lg px-2.5 py-2"
            >
              <div className="text-[11px] text-slate-400 truncate">{z.label}</div>
              <div className="mt-0.5 flex items-baseline justify-between font-mono tabular-nums">
                <span className="text-sm font-semibold text-slate-100">
                  {formatPct(z.made, z.att)}
                </span>
                <span className="text-xs text-slate-400">
                  {z.made}/{z.att}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

ShotChart.displayName = 'ShotChart';
