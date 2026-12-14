import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Play, TrendingUp } from 'lucide-react';
import type { Game, GameEvent, Player, Quarter } from '../types/basketball';
import { groupEventsIntoClips } from '../lib/stats';
import { EVENT_TYPE_LABELS, formatVideoTime, QUARTERS } from '../lib/validation';

interface ScoringProgressionChartProps {
  game: Game;
  events: GameEvent[];
  filteredEvents: GameEvent[];
  playersById: Map<string, Player>;
  currentTime: number;
  duration: number;
  activeEventId: string | null;
  hasVideo: boolean;
  onSelectEvent: (ev: GameEvent) => void;
}

interface ScorePoint {
  index: number;
  event: GameEvent;
  relatedEvents: GameEvent[];
  teamSide: 'home' | 'away';
  pointsAdded: 1 | 2 | 3;
  timestampSec: number;
  homeScore: number;
  awayScore: number;
  diff: number;
  matchesFilter: boolean;
}

const SVG_W = 920;
const SVG_H = 340;
const PAD_L = 46;
const PAD_R = 24;
const PAD_T = 26;
const PAD_B = 34;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function getPointsForEvent(eventType: GameEvent['eventType']): 1 | 2 | 3 | 0 {
  if (eventType === 'shot_made_2') return 2;
  if (eventType === 'shot_made_3') return 3;
  if (eventType === 'ft_made') return 1;
  return 0;
}

function getQuarterRank(q: Quarter): number {
  const idx = QUARTERS.indexOf(q);
  return idx === -1 ? 99 : idx;
}

export const ScoringProgressionChart: React.FC<ScoringProgressionChartProps> = React.memo(({
  game,
  events,
  filteredEvents,
  playersById,
  currentTime,
  duration,
  activeEventId,
  hasVideo,
  onSelectEvent,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const hoverSeekTimerRef = useRef<number | null>(null);
  const [chartMode, setChartMode] = useState<'score' | 'diff'>('score');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoverAutoPlay, setHoverAutoPlay] = useState<boolean>(false);

  useEffect(() => {
    if (!hasVideo && hoverAutoPlay) {
      setHoverAutoPlay(false);
    }
  }, [hasVideo, hoverAutoPlay]);

  useEffect(() => {
    return () => {
      if (hoverSeekTimerRef.current !== null) {
        window.clearTimeout(hoverSeekTimerRef.current);
      }
    };
  }, []);

  const filteredIds = useMemo(() => {
    const s = new Set<string>();
    for (const ev of filteredEvents) s.add(ev.id);
    return s;
  }, [filteredEvents]);

  const clipByEventId = useMemo(() => {
    const groups = groupEventsIntoClips(events);
    const map = new Map<string, GameEvent[]>();
    for (const grp of groups) {
      for (const ev of grp.allEvents) {
        map.set(
          ev.id,
          grp.allEvents.filter((other) => other.id !== ev.id)
        );
      }
    }
    return map;
  }, [events]);

  const {
    points,
    quarterMarkers,
    minTime,
    maxTime,
    maxScore,
    maxAbsDiff,
    maxHomeLead,
    maxAwayLead,
    leadChanges,
    bestRun,
    finalHome,
    finalAway,
  } = useMemo(() => {
    const sorted = [...events].sort((a, b) => {
      if (a.timestampSec !== b.timestampSec) return a.timestampSec - b.timestampSec;
      const qr = getQuarterRank(a.quarter) - getQuarterRank(b.quarter);
      if (qr !== 0) return qr;
      return a.id.localeCompare(b.id);
    });

    const qStarts = new Map<Quarter, number>();
    for (const ev of sorted) {
      if (!qStarts.has(ev.quarter)) {
        qStarts.set(ev.quarter, ev.timestampSec);
      }
    }

    const pts: ScorePoint[] = [];
    let homeScore = 0;
    let awayScore = 0;
    let maxHLead = 0;
    let maxALead = 0;
    let prevLeader: 'home' | 'away' | null = null;
    let changes = 0;

    let currentRunSide: 'home' | 'away' | null = null;
    let currentRunPts = 0;
    let bestRunSide: 'home' | 'away' | null = null;
    let bestRunPts = 0;

    for (const ev of sorted) {
      const p = getPointsForEvent(ev.eventType);
      if (p === 0 || (ev.teamSide !== 'home' && ev.teamSide !== 'away')) continue;

      if (ev.teamSide === 'home') homeScore += p;
      else awayScore += p;

      const diff = homeScore - awayScore;
      if (diff > maxHLead) maxHLead = diff;
      if (-diff > maxALead) maxALead = -diff;

      if (diff > 0) {
        if (prevLeader === 'away') changes += 1;
        prevLeader = 'home';
      } else if (diff < 0) {
        if (prevLeader === 'home') changes += 1;
        prevLeader = 'away';
      }

      if (currentRunSide === ev.teamSide) {
        currentRunPts += p;
      } else {
        currentRunSide = ev.teamSide;
        currentRunPts = p;
      }
      if (currentRunPts > bestRunPts) {
        bestRunPts = currentRunPts;
        bestRunSide = currentRunSide;
      }

      pts.push({
        index: pts.length,
        event: ev,
        relatedEvents: clipByEventId.get(ev.id) || [],
        teamSide: ev.teamSide,
        pointsAdded: p,
        timestampSec: ev.timestampSec,
        homeScore,
        awayScore,
        diff,
        matchesFilter: filteredIds.has(ev.id),
      });
    }

    const lastEventTs = sorted.length > 0 ? sorted[sorted.length - 1].timestampSec : 0;
    const markerEntries: Array<{ quarter: Quarter; timestampSec: number }> = [];
    let maxMarkerTs = 0;
    if (game.quarterEndMarkers) {
      const definedEnds = QUARTERS.filter(
        (q) =>
          typeof game.quarterEndMarkers?.[q] === 'number' &&
          Number.isFinite(game.quarterEndMarkers[q])
      ).map((q) => ({ quarter: q, endSec: game.quarterEndMarkers![q]! }));
      definedEnds.sort(
        (a, b) => a.endSec - b.endSec || getQuarterRank(a.quarter) - getQuarterRank(b.quarter)
      );
      if (definedEnds.length > 0) {
        markerEntries.push({ quarter: 'Q1', timestampSec: 0 });
        for (const item of definedEnds) {
          if (item.endSec > maxMarkerTs) maxMarkerTs = item.endSec;
          const nextIdx = QUARTERS.indexOf(item.quarter) + 1;
          if (nextIdx < QUARTERS.length) {
            markerEntries.push({
              quarter: QUARTERS[nextIdx],
              timestampSec: item.endSec,
            });
          }
        }
      }
    }

    const endTs = Math.max(
      lastEventTs + 15,
      maxMarkerTs + 15,
      duration > 0 ? duration : 0,
      pts.length > 0 ? pts[pts.length - 1].timestampSec + 15 : 60
    );

    const qMarkers =
      markerEntries.length > 0
        ? markerEntries
        : Array.from(qStarts.entries())
            .map(([quarter, ts]) => ({ quarter, timestampSec: ts }))
            .sort((a, b) => getQuarterRank(a.quarter) - getQuarterRank(b.quarter));

    const peakScore = Math.max(10, homeScore, awayScore);
    const peakDiff = Math.max(4, maxHLead, maxALead);

    return {
      points: pts,
      quarterMarkers: qMarkers,
      minTime: 0,
      maxTime: Math.max(endTs, 60),
      maxScore: Math.ceil(peakScore / 5) * 5,
      maxAbsDiff: Math.ceil(peakDiff / 2) * 2,
      maxHomeLead: maxHLead,
      maxAwayLead: maxALead,
      leadChanges: changes,
      bestRun: bestRunSide ? { side: bestRunSide, pts: bestRunPts } : null,
      finalHome: homeScore,
      finalAway: awayScore,
    };
  }, [events, game.quarterEndMarkers, duration, clipByEventId, filteredIds]);

  const timeSpan = Math.max(1, maxTime - minTime);
  const toX = (t: number) => PAD_L + ((t - minTime) / timeSpan) * PLOT_W;
  const toScoreY = (score: number) =>
    PAD_T + PLOT_H - (Math.max(0, Math.min(maxScore, score)) / maxScore) * PLOT_H;
  const toDiffY = (diff: number) => {
    const clamped = Math.max(-maxAbsDiff, Math.min(maxAbsDiff, diff));
    return PAD_T + PLOT_H / 2 - (clamped / maxAbsDiff) * (PLOT_H / 2);
  };

  const { homeStepPath, awayStepPath, diffStepPath, diffZeroY, diffHomeArea, diffAwayArea } =
    useMemo(() => {
      if (points.length === 0) {
        return {
          homeStepPath: '',
          awayStepPath: '',
          diffStepPath: '',
          diffZeroY: PAD_T + PLOT_H / 2,
          diffHomeArea: '',
          diffAwayArea: '',
        };
      }

      const startX = toX(0);
      const endX = toX(maxTime);
      let hPath = `M ${startX.toFixed(1)} ${toScoreY(0).toFixed(1)}`;
      let aPath = `M ${startX.toFixed(1)} ${toScoreY(0).toFixed(1)}`;
      let dPath = `M ${startX.toFixed(1)} ${toDiffY(0).toFixed(1)}`;

      let prevH = 0;
      let prevA = 0;
      let prevD = 0;

      for (const pt of points) {
        const x = toX(pt.timestampSec);
        const hx = x.toFixed(1);
        hPath += ` H ${hx} V ${toScoreY(pt.homeScore).toFixed(1)}`;
        aPath += ` H ${hx} V ${toScoreY(pt.awayScore).toFixed(1)}`;
        dPath += ` H ${hx} V ${toDiffY(pt.diff).toFixed(1)}`;
        prevH = pt.homeScore;
        prevA = pt.awayScore;
        prevD = pt.diff;
      }

      hPath += ` H ${endX.toFixed(1)}`;
      aPath += ` H ${endX.toFixed(1)}`;
      dPath += ` H ${endX.toFixed(1)}`;
      void prevH;
      void prevA;
      void prevD;

      const zeroY = toDiffY(0);
      // Build clamped positive (home) and negative (away) step areas for diff mode
      let homeArea = `M ${startX.toFixed(1)} ${zeroY.toFixed(1)}`;
      let awayArea = `M ${startX.toFixed(1)} ${zeroY.toFixed(1)}`;
      let lastPosY = zeroY;
      let lastNegY = zeroY;

      for (const pt of points) {
        const x = toX(pt.timestampSec).toFixed(1);
        const posY = pt.diff > 0 ? toDiffY(pt.diff) : zeroY;
        const negY = pt.diff < 0 ? toDiffY(pt.diff) : zeroY;
        homeArea += ` H ${x} V ${posY.toFixed(1)}`;
        awayArea += ` H ${x} V ${negY.toFixed(1)}`;
        lastPosY = posY;
        lastNegY = negY;
      }
      void lastPosY;
      void lastNegY;
      homeArea += ` H ${endX.toFixed(1)} V ${zeroY.toFixed(1)} Z`;
      awayArea += ` H ${endX.toFixed(1)} V ${zeroY.toFixed(1)} Z`;

      return {
        homeStepPath: hPath,
        awayStepPath: aPath,
        diffStepPath: dPath,
        diffZeroY: zeroY,
        diffHomeArea: homeArea,
        diffAwayArea: awayArea,
      };
    }, [points, maxTime, maxScore, maxAbsDiff]);

  const yTicks = useMemo(() => {
    if (chartMode === 'score') {
      const steps = 4;
      const out: number[] = [];
      for (let i = 0; i <= steps; i++) {
        out.push(Math.round((maxScore / steps) * i));
      }
      return out;
    }
    const half = Math.round(maxAbsDiff / 2);
    return [-maxAbsDiff, -half, 0, half, maxAbsDiff];
  }, [chartMode, maxScore, maxAbsDiff]);

  const xTicks = useMemo(() => {
    const count = 6;
    const out: number[] = [];
    for (let i = 0; i <= count; i++) {
      out.push(Math.round((maxTime / count) * i));
    }
    return out;
  }, [maxTime]);

  const scheduleHoverSeek = (pt: ScorePoint) => {
    if (hoverSeekTimerRef.current !== null) {
      window.clearTimeout(hoverSeekTimerRef.current);
      hoverSeekTimerRef.current = null;
    }
    if (!hoverAutoPlay || !hasVideo) return;
    hoverSeekTimerRef.current = window.setTimeout(() => {
      onSelectEvent(pt.event);
    }, 280);
  };

  const clearHover = () => {
    if (hoverSeekTimerRef.current !== null) {
      window.clearTimeout(hoverSeekTimerRef.current);
      hoverSeekTimerRef.current = null;
    }
    setHoveredIndex(null);
  };

  const handleMouseMovePlot = (e: React.MouseEvent<SVGRectElement>) => {
    if (!svgRef.current || points.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * SVG_W;
    const my = ((e.clientY - rect.top) / rect.height) * SVG_H;

    let bestIdx = -1;
    let bestDist = Infinity;
    for (const pt of points) {
      const px = toX(pt.timestampSec);
      const py =
        chartMode === 'score'
          ? toScoreY(pt.teamSide === 'home' ? pt.homeScore : pt.awayScore)
          : toDiffY(pt.diff);
      const dx = px - mx;
      const dy = py - my;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = pt.index;
      }
    }

    if (bestIdx !== -1 && bestDist <= 72 * 72) {
      if (bestIdx !== hoveredIndex) {
        setHoveredIndex(bestIdx);
        scheduleHoverSeek(points[bestIdx]);
      }
    } else if (hoveredIndex !== null) {
      clearHover();
    }
  };

  const handleClickPlot = () => {
    if (hoveredIndex === null) return;
    const pt = points[hoveredIndex];
    if (!pt) return;
    if (hoverSeekTimerRef.current !== null) {
      window.clearTimeout(hoverSeekTimerRef.current);
      hoverSeekTimerRef.current = null;
    }
    onSelectEvent(pt.event);
  };

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] || null : null;

  const getActorLabel = (ev: GameEvent) => {
    if (ev.playerId) {
      const p = playersById.get(ev.playerId);
      if (p) return `${p.jerseyNumber ? `#${p.jerseyNumber} ` : ''}${p.name}`;
    }
    return ev.teamSide === 'home' ? game.homeTeamName : game.awayTeamName;
  };

  const playheadX =
    currentTime > 0 && currentTime <= maxTime ? toX(currentTime) : null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3.5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h3 className="text-sm font-semibold font-display text-slate-100 whitespace-nowrap">
            Punkteverlauf
          </h3>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <span
                className="w-2.5 h-0.5 rounded-full inline-block"
                style={{ backgroundColor: game.homeTeamColor }}
              />
              <span className="truncate max-w-[140px]">{game.homeTeamName}</span>
              <span className="font-mono tabular-nums font-semibold text-slate-100">
                {finalHome}
              </span>
            </span>
            <span className="text-slate-600">:</span>
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <span className="font-mono tabular-nums font-semibold text-slate-100">
                {finalAway}
              </span>
              <span className="truncate max-w-[140px]">{game.awayTeamName}</span>
              <span
                className="w-2.5 h-0.5 rounded-full inline-block"
                style={{ backgroundColor: game.awayTeamColor }}
              />
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasVideo && (
            <button
              type="button"
              onClick={() => setHoverAutoPlay((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                hoverAutoPlay
                  ? 'bg-orange-500/15 border-orange-500/50 text-orange-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
              title="Bei Hover auf einen Punkt springt das Video automatisch zu diesem Clip"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Video bei Hover</span>
            </button>
          )}

          <div className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setChartMode('score')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'score'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Punktestand
            </button>
            <button
              type="button"
              onClick={() => setChartMode('diff')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'diff'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Differenz (+/-)
            </button>
          </div>
        </div>
      </div>

      {/* Compact Game Flow Metrics */}
      {points.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 border-b border-slate-800/80 pb-2.5">
          <span>
            Scoring-Clips:{' '}
            <strong className="font-mono tabular-nums text-slate-200">
              {points.length}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Max. Führung:{' '}
            <strong className="font-mono tabular-nums text-slate-200">
              {game.homeTeamName} +{maxHomeLead}
            </strong>
            {' / '}
            <strong className="font-mono tabular-nums text-slate-200">
              {game.awayTeamName} +{maxAwayLead}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Führungswechsel:{' '}
            <strong className="font-mono tabular-nums text-slate-200">
              {leadChanges}
            </strong>
          </span>
          {bestRun && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Bester Run:{' '}
                <strong className="font-mono tabular-nums text-slate-200">
                  {bestRun.pts}:0
                </strong>{' '}
                ({bestRun.side === 'home' ? game.homeTeamName : game.awayTeamName})
              </span>
            </>
          )}
        </div>
      )}

      {points.length === 0 ? (
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-8 text-center space-y-2">
          <TrendingUp className="w-7 h-7 text-slate-600 mx-auto" />
          <div className="text-sm font-medium text-slate-200">
            Noch keine Punkte in der Zeitleiste erfasst
          </div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Sobald Treffer (2PT+, 3PT+ oder FT+) im Spiel erfasst sind, erscheint hier der interaktive Punkteverlauf mit Clip-Vorschau beim Darüberfahren.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5" onMouseLeave={clearHover}>
          <div className="relative bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label="Punkteverlauf Graph"
            >
              {/* Horizontal Grid Lines + Y Labels */}
              {yTicks.map((val) => {
                const y = chartMode === 'score' ? toScoreY(val) : toDiffY(val);
                const isZero = chartMode === 'diff' && val === 0;
                return (
                  <g key={val}>
                    <line
                      x1={PAD_L}
                      y1={y}
                      x2={SVG_W - PAD_R}
                      y2={y}
                      stroke={isZero ? '#475569' : '#1e293b'}
                      strokeWidth={isZero ? 1.2 : 0.8}
                      strokeDasharray={isZero ? undefined : '3 3'}
                    />
                    <text
                      x={PAD_L - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#94a3b8"
                      fontSize="10.5"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {chartMode === 'diff' && val > 0 ? `+${val}` : val}
                    </text>
                  </g>
                );
              })}

              {/* Quarter Boundary Markers */}
              {quarterMarkers.map((qm) => {
                const qx = toX(qm.timestampSec);
                return (
                  <g key={qm.quarter}>
                    <line
                      x1={qx}
                      y1={PAD_T}
                      x2={qx}
                      y2={SVG_H - PAD_B}
                      stroke="#334155"
                      strokeWidth="0.9"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={qx + 4}
                      y={PAD_T + 11}
                      fill="#94a3b8"
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {qm.quarter}
                    </text>
                  </g>
                );
              })}

              {/* X-Axis Timestamps */}
              {xTicks.map((t) => {
                const x = toX(t);
                return (
                  <text
                    key={t}
                    x={x}
                    y={SVG_H - 12}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {formatVideoTime(t)}
                  </text>
                );
              })}

              {/* Chart Paths */}
              {chartMode === 'score' ? (
                <>
                  <path
                    d={awayStepPath}
                    fill="none"
                    stroke={game.awayTeamColor}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                  <path
                    d={homeStepPath}
                    fill="none"
                    stroke={game.homeTeamColor}
                    strokeWidth="2.4"
                    strokeLinejoin="round"
                  />
                </>
              ) : (
                <>
                  <path
                    d={diffHomeArea}
                    fill={game.homeTeamColor}
                    fillOpacity="0.16"
                  />
                  <path
                    d={diffAwayArea}
                    fill={game.awayTeamColor}
                    fillOpacity="0.16"
                  />
                  <line
                    x1={PAD_L}
                    y1={diffZeroY}
                    x2={SVG_W - PAD_R}
                    y2={diffZeroY}
                    stroke="#64748b"
                    strokeWidth="1"
                  />
                  <path
                    d={diffStepPath}
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {/* Video Playhead Line */}
              {playheadX !== null && (
                <line
                  x1={playheadX}
                  y1={PAD_T}
                  x2={playheadX}
                  y2={SVG_H - PAD_B}
                  stroke="#f97316"
                  strokeOpacity="0.7"
                  strokeWidth="1.2"
                />
              )}

              {/* Hovered Crosshair */}
              {hoveredPoint && (
                <line
                  x1={toX(hoveredPoint.timestampSec)}
                  y1={PAD_T}
                  x2={toX(hoveredPoint.timestampSec)}
                  y2={SVG_H - PAD_B}
                  stroke="#f8fafc"
                  strokeOpacity="0.35"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
              )}

              {/* Scoring Event Markers */}
              {points.map((pt) => {
                const cx = toX(pt.timestampSec);
                const cy =
                  chartMode === 'score'
                    ? toScoreY(pt.teamSide === 'home' ? pt.homeScore : pt.awayScore)
                    : toDiffY(pt.diff);
                const color =
                  pt.teamSide === 'home' ? game.homeTeamColor : game.awayTeamColor;
                const isHovered = hoveredIndex === pt.index;
                const isActive = pt.event.id === activeEventId;
                const r = isHovered ? 5.5 : isActive ? 4.8 : pt.pointsAdded === 3 ? 3.5 : 2.9;

                return (
                  <g key={pt.event.id} className="pointer-events-none">
                    {(isHovered || isActive) && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r + 3.5}
                        fill={color}
                        fillOpacity="0.22"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={color}
                      stroke="#020617"
                      strokeWidth="1.2"
                      fillOpacity={pt.matchesFilter ? 1 : 0.35}
                    />
                  </g>
                );
              })}

              {/* Plot Interactive Overlay */}
              <rect
                x={PAD_L}
                y={PAD_T}
                width={PLOT_W}
                height={PLOT_H}
                fill="transparent"
                className="cursor-pointer"
                onMouseMove={handleMouseMovePlot}
                onClick={handleClickPlot}
              />
            </svg>
          </div>

          {/* Dedicated Clip Preview Strip on Hover (zero-layout-shift, never overlaps curves) */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 min-h-[72px] flex items-center justify-between gap-4">
            {hoveredPoint ? (
              (() => {
                const ev = hoveredPoint.event;
                const meta = EVENT_TYPE_LABELS[ev.eventType];
                const actor = getActorLabel(ev);
                const teamColor =
                  hoveredPoint.teamSide === 'home'
                    ? game.homeTeamColor
                    : game.awayTeamColor;
                const teamName =
                  hoveredPoint.teamSide === 'home'
                    ? game.homeTeamName
                    : game.awayTeamName;
                const assistRel = hoveredPoint.relatedEvents.find(
                  (r) => r.eventType === 'assist'
                );
                const combinedTags = Array.from(
                  new Set([
                    ...ev.tags,
                    ...hoveredPoint.relatedEvents.flatMap((r) => r.tags),
                  ])
                );
                const hasCourtPos = ev.shotX >= 0 && ev.shotY >= 0;

                return (
                  <>
                    <div className="flex items-center gap-3 min-w-0">
                      {hasCourtPos && (
                        <div className="shrink-0 w-14 h-12 rounded-lg border border-slate-800 bg-slate-900 overflow-hidden">
                          <svg viewBox="0 0 150 140" className="w-full h-full">
                            <rect x="0" y="0" width="150" height="140" fill="#0f172a" />
                            <rect
                              x="50.5"
                              y="0"
                              width="49"
                              height="58"
                              fill="none"
                              stroke="#334155"
                              strokeWidth="2"
                            />
                            <path
                              d="M 9 29.9 A 67.5 67.5 0 0 0 141 29.9"
                              fill="none"
                              stroke="#475569"
                              strokeWidth="2"
                            />
                            <circle
                              cx={(ev.shotX / 100) * 150}
                              cy={(ev.shotY / 100) * 140}
                              r="7"
                              fill="#10b981"
                              stroke={teamColor}
                              strokeWidth="2.5"
                            />
                          </svg>
                        </div>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono tabular-nums font-bold text-slate-100">
                            {hoveredPoint.homeScore} : {hoveredPoint.awayScore}
                          </span>
                          <span
                            className="font-mono tabular-nums font-semibold"
                            style={{ color: teamColor }}
                          >
                            +{hoveredPoint.pointsAdded} {teamName}
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-100 truncate">
                            {actor}
                          </span>
                          <span className="text-slate-400">
                            ({meta?.label || ev.eventType})
                          </span>
                          {assistRel && (
                            <span className="text-sky-300">
                              · Assist: {getActorLabel(assistRel)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span className="font-mono tabular-nums text-orange-400">
                            {ev.quarter} · {formatVideoTime(ev.timestampSec)}
                          </span>
                          {combinedTags.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-sky-300">{combinedTags.join(' · ')}</span>
                            </>
                          )}
                          {ev.shotClassifications && ev.shotClassifications.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-300">
                                {ev.shotClassifications.join(' · ')}
                              </span>
                            </>
                          )}
                          {ev.note && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-400 truncate max-w-xs">
                                {ev.note}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 text-orange-400 fill-current" />
                      <span>Clip abspielen</span>
                    </button>
                  </>
                );
              })()
            ) : (
              <div className="text-xs text-slate-400 flex items-center justify-between w-full gap-3">
                <span>
                  Fahre mit der Maus über einen Punkt im Graphen, um den zugehörigen Clip inklusive Wurfposition, Spielzug und Spielstand anzuzeigen.
                </span>
                <span className="text-slate-500 whitespace-nowrap hidden sm:inline">
                  Klick = Video-Sprung
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

ScoringProgressionChart.displayName = 'ScoringProgressionChart';
