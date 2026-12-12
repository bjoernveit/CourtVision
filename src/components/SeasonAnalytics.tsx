import React, { useCallback, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import type {
  CustomStat,
  Game,
  GameEvent,
  Player,
  ShotClassification,
  Team,
} from '../types/basketball';
import {
  computeMultiGameAnalytics,
  computeShotClassificationStats,
  formatPct,
  type PlayStatsRow,
} from '../lib/stats';
import { ShotChart } from './ShotChart';
import { PlaybookStatsPanel } from './PlaybookStatsPanel';
import { SeasonClipModal, type SeasonClipItem } from './SeasonClipModal';

interface SeasonAnalyticsProps {
  games: Game[];
  eventsByGame: Record<string, GameEvent[]>;
  loadingAllEvents: boolean;
  teams: Team[];
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  defaultPreRollSec?: number;
  onOpenGame: (
    gameId: string,
    focus?: { timestampSec?: number; eventId?: string }
  ) => void;
}

type TrendMetric = 'pts' | 'fgPct' | 'fg3Pct' | 'reb' | 'ast' | 'pir';

const METRIC_OPTIONS: { key: TrendMetric; label: string; unit: string }[] = [
  { key: 'pts', label: 'Punkte (PTS)', unit: 'PTS' },
  { key: 'fgPct', label: 'Feldwurfquote (FG%)', unit: '%' },
  { key: 'fg3Pct', label: 'Dreierquote (3P%)', unit: '%' },
  { key: 'reb', label: 'Rebounds (REB)', unit: 'REB' },
  { key: 'ast', label: 'Assists (AST)', unit: 'AST' },
  { key: 'pir', label: 'Effizienz (EFF)', unit: 'EFF' },
];

export const SeasonAnalytics: React.FC<SeasonAnalyticsProps> = ({
  games,
  eventsByGame,
  loadingAllEvents,
  teams,
  playersById,
  customStats,
  shotClassifications,
  defaultPreRollSec = 10,
  onOpenGame,
}) => {
  const [selectedTeamId, setSelectedTeamId] = useState<string>('all');
  const [metric, setMetric] = useState<TrendMetric>('pts');
  const [selectedPlayerFilter, setSelectedPlayerFilter] = useState<string>('all');
  const [selectedClassFilters, setSelectedClassFilters] = useState<string[]>([]);
  const [selectedPlayFilter, setSelectedPlayFilter] = useState<string>('');
  const [clipModal, setClipModal] = useState<{
    title: string;
    subtitle?: string;
    clips: SeasonClipItem[];
    initialIndex: number;
  } | null>(null);

  const gamesById = useMemo(() => {
    const map = new Map<string, Game>();
    for (const g of games) map.set(g.id, g);
    return map;
  }, [games]);

  const { trendPoints, playerAverages, allShotEvents } = useMemo(
    () => computeMultiGameAnalytics(games, eventsByGame, playersById, selectedTeamId),
    [games, eventsByGame, playersById, selectedTeamId]
  );

  // All events scoped to the selected team (for Playbook evaluation & play filtering)
  const allRelevantEvents = useMemo(() => {
    const out: GameEvent[] = [];
    for (const game of games) {
      const matchesTeam =
        selectedTeamId === 'all' ||
        game.homeTeamId === selectedTeamId ||
        game.awayTeamId === selectedTeamId;
      if (!matchesTeam) continue;
      const targetSide: 'home' | 'away' =
        selectedTeamId !== 'all' && game.awayTeamId === selectedTeamId ? 'away' : 'home';
      const events = eventsByGame[game.id] || [];
      for (const ev of events) {
        if (selectedTeamId !== 'all' && ev.teamSide !== targetSide) continue;
        out.push(ev);
      }
    }
    return out;
  }, [games, eventsByGame, selectedTeamId]);

  const availablePlayTags = useMemo(() => {
    const set = new Set<string>();
    for (const ev of allRelevantEvents) {
      for (const t of ev.tags) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
  }, [allRelevantEvents]);

  // Collect all shot events (including shots without court coordinates) for classification splits
  const allRelevantShotEvents = useMemo(() => {
    return allRelevantEvents.filter((ev) => {
      const isShot =
        ev.eventType === 'shot_made_2' ||
        ev.eventType === 'shot_miss_2' ||
        ev.eventType === 'shot_made_3' ||
        ev.eventType === 'shot_miss_3';
      if (!isShot) return false;
      if (selectedPlayerFilter !== 'all' && ev.playerId !== selectedPlayerFilter) return false;
      if (selectedPlayFilter && !ev.tags.includes(selectedPlayFilter)) return false;
      return true;
    });
  }, [allRelevantEvents, selectedPlayerFilter, selectedPlayFilter]);

  const classificationBreakdown = useMemo(
    () => computeShotClassificationStats(allRelevantShotEvents),
    [allRelevantShotEvents]
  );

  const turnoverBreakdown = useMemo(() => {
    const turnovers = allRelevantEvents.filter((ev) => {
      if (ev.eventType !== 'turnover') return false;
      if (selectedPlayerFilter !== 'all' && ev.playerId !== selectedPlayerFilter) return false;
      if (selectedPlayFilter && !ev.tags.includes(selectedPlayFilter)) return false;
      return true;
    });
    const total = turnovers.length;
    const map = new Map<string, { reason: string; events: GameEvent[] }>();
    for (const ev of turnovers) {
      const reason = ev.turnoverReason?.trim() || 'Ohne Grund';
      const entry = map.get(reason) || { reason, events: [] };
      entry.events.push(ev);
      map.set(reason, entry);
    }
    const rows = Array.from(map.values())
      .map((item) => ({
        reason: item.reason,
        count: item.events.length,
        sharePct: total > 0 ? Math.round((item.events.length / total) * 100) : 0,
        events: item.events,
      }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (a.reason === 'Ohne Grund') return 1;
        if (b.reason === 'Ohne Grund') return -1;
        return a.reason.localeCompare(b.reason, 'de');
      });
    return { total, rows };
  }, [allRelevantEvents, selectedPlayerFilter, selectedPlayFilter]);

  const classificationMetaByLabel = useMemo(() => {
    const map = new Map<string, ShotClassification>();
    for (const sc of shotClassifications) map.set(sc.label, sc);
    return map;
  }, [shotClassifications]);

  const availableClassFilterLabels = useMemo(() => {
    const map = new Map<string, { label: string; color: string }>();
    for (const sc of shotClassifications) {
      map.set(sc.label, { label: sc.label, color: sc.color });
    }
    for (const row of classificationBreakdown) {
      if (!map.has(row.label)) {
        map.set(row.label, { label: row.label, color: '#38bdf8' });
      }
    }
    return Array.from(map.values());
  }, [shotClassifications, classificationBreakdown]);

  const filteredShotEvents = useMemo(() => {
    return allShotEvents.filter((e) => {
      if (selectedPlayerFilter !== 'all' && e.playerId !== selectedPlayerFilter) {
        return false;
      }
      if (selectedPlayFilter && !e.tags.includes(selectedPlayFilter)) {
        return false;
      }
      if (selectedClassFilters.length > 0) {
        const classes = e.shotClassifications || [];
        if (!selectedClassFilters.every((c) => classes.includes(c))) {
          return false;
        }
      }
      return true;
    });
  }, [allShotEvents, selectedPlayerFilter, selectedPlayFilter, selectedClassFilters]);

  const openClipsForEvents = useCallback(
    (
      title: string,
      subtitle: string | undefined,
      sourceEvents: GameEvent[],
      initialEventId?: string
    ) => {
      const items: SeasonClipItem[] = [];
      for (const ev of sourceEvents) {
        const g = gamesById.get(ev.gameId);
        if (!g || !g.youtubeVideoId) continue;
        items.push({ game: g, event: ev });
      }
      if (items.length === 0) return;
      items.sort(
        (a, b) =>
          b.game.date.localeCompare(a.game.date) ||
          a.event.timestampSec - b.event.timestampSec
      );
      const idx = initialEventId
        ? Math.max(
            0,
            items.findIndex((c) => c.event.id === initialEventId)
          )
        : 0;
      setClipModal({
        title,
        subtitle,
        clips: items,
        initialIndex: idx,
      });
    },
    [gamesById]
  );

  const handleSelectPlay = (row: PlayStatsRow) => {
    setSelectedPlayFilter((prev) => (prev === row.playName ? '' : row.playName));
  };

  const handleOpenPlayClips = (row: PlayStatsRow) => {
    const matching = allRelevantEvents.filter((ev) => ev.tags.includes(row.playName));
    openClipsForEvents(
      `Spielzug: ${row.playName}`,
      `${matching.length} Aktionen über alle Spiele`,
      matching
    );
  };

  const handleOpenShotClip = useCallback(
    (ev: GameEvent) => {
      openClipsForEvents(
        'Saison Shot Chart – Würfe',
        `${filteredShotEvents.length} gefilterte Würfe`,
        filteredShotEvents,
        ev.id
      );
    },
    [filteredShotEvents, openClipsForEvents]
  );

  const toggleClassFilter = (label: string) => {
    setSelectedClassFilters((prev) =>
      prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label]
    );
  };

  const kpis = useMemo(() => {
    const n = trendPoints.length;
    if (n === 0) {
      return { gp: 0, ppg: '0.0', fgPct: '–', fg3Pct: '–', rpg: '0.0', apg: '0.0' };
    }
    const sumPts = trendPoints.reduce((s, p) => s + p.pts, 0);
    const sumFgm = trendPoints.reduce((s, p) => s + p.fgm, 0);
    const sumFga = trendPoints.reduce((s, p) => s + p.fga, 0);
    const sum3m = trendPoints.reduce((s, p) => s + p.fg3m, 0);
    const sum3a = trendPoints.reduce((s, p) => s + p.fg3a, 0);
    const sumReb = trendPoints.reduce((s, p) => s + p.reb, 0);
    const sumAst = trendPoints.reduce((s, p) => s + p.ast, 0);

    return {
      gp: n,
      ppg: (sumPts / n).toFixed(1),
      fgPct: formatPct(sumFgm, sumFga),
      fg3Pct: formatPct(sum3m, sum3a),
      rpg: (sumReb / n).toFixed(1),
      apg: (sumAst / n).toFixed(1),
    };
  }, [trendPoints]);

  // SVG Trend Chart Geometry
  const chartGeom = useMemo(() => {
    const w = 720;
    const h = 230;
    const padL = 42;
    const padR = 20;
    const padT = 20;
    const padB = 34;

    const vals = trendPoints.map((p) => p[metric]);
    const maxRaw = Math.max(...vals, metric === 'fgPct' || metric === 'fg3Pct' ? 100 : 10);
    const maxVal =
      metric === 'fgPct' || metric === 'fg3Pct' ? 100 : Math.ceil(maxRaw * 1.15);

    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const points = trendPoints.map((tp, idx) => {
      const x =
        trendPoints.length === 1
          ? padL + plotW / 2
          : padL + (idx / (trendPoints.length - 1)) * plotW;
      const y = padT + plotH - (tp[metric] / Math.max(1, maxVal)) * plotH;
      return { x, y, tp, val: tp[metric] };
    });

    const linePath = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${padT + plotH} L ${points[0].x.toFixed(1)} ${padT + plotH} Z`
        : '';

    return { w, h, padL, padR, padT, padB, plotH, maxVal, points, linePath, areaPath };
  }, [trendPoints, metric]);

  const activeMetricMeta = METRIC_OPTIONS.find((m) => m.key === metric)!;
  const visibleCustomStats = customStats.filter((c) => c.includeInBoxScore);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-100">
            Leistungsanalyse über die Zeit
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Entwicklung von Punkten, Wurfquoten und Spielerdurchschnitten über alle analysierten Spiele hinweg.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {loadingAllEvents && (
            <span className="text-xs text-slate-400">Lade Spieldaten...</span>
          )}
          <select
            value={selectedTeamId}
            onChange={(e) => setSelectedTeamId(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
          >
            <option value="all">Alle Spiele (Heimteam-Fokus)</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                Team: {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Spiele', value: String(kpis.gp) },
          { label: 'Ø Punkte', value: kpis.ppg },
          { label: 'Feldwurf %', value: kpis.fgPct },
          { label: 'Dreier %', value: kpis.fg3Pct },
          { label: 'Ø Rebounds', value: kpis.rpg },
          { label: 'Ø Assists', value: kpis.apg },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3"
          >
            <div className="text-xs text-slate-400">{item.label}</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-100">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Trend Chart + Aggregated Shot Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Trendverlauf nach Spieltag
            </h2>
            <div className="flex flex-wrap gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              {METRIC_OPTIONS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMetric(m.key)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                    metric === m.key
                      ? 'bg-orange-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.unit}
                </button>
              ))}
            </div>
          </div>

          {trendPoints.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-500">
              Keine Spiele für diese Auswahl vorhanden.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartGeom.w} ${chartGeom.h}`}
                className="w-full h-auto min-w-[460px]"
                role="img"
                aria-label="Trendverlauf"
              >
                <defs>
                  <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f97316" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#f97316" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = chartGeom.padT + chartGeom.plotH * (1 - frac);
                  const val = Math.round(chartGeom.maxVal * frac);
                  return (
                    <g key={frac}>
                      <line
                        x1={chartGeom.padL}
                        y1={y}
                        x2={chartGeom.w - chartGeom.padR}
                        y2={y}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={chartGeom.padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {chartGeom.areaPath && (
                  <path d={chartGeom.areaPath} fill="url(#trendGrad)" />
                )}
                {chartGeom.linePath && (
                  <path
                    d={chartGeom.linePath}
                    fill="none"
                    stroke="#f97316"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {chartGeom.points.map((pt) => (
                  <g
                    key={pt.tp.gameId}
                    onClick={() => onOpenGame(pt.tp.gameId)}
                    className="cursor-pointer group"
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="5"
                      fill="#0f172a"
                      stroke="#f97316"
                      strokeWidth="2.5"
                    />
                    <text
                      x={pt.x}
                      y={pt.y - 10}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {pt.val}
                      {activeMetricMeta.unit === '%' ? '%' : ''}
                    </text>
                    <text
                      x={pt.x}
                      y={chartGeom.h - 10}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {pt.tp.date.slice(5)}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </div>

        {/* Multi-Game Shot Chart */}
        <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Saison Shot Chart ({filteredShotEvents.length} Würfe)
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {availablePlayTags.length > 0 && (
                <select
                  value={selectedPlayFilter}
                  onChange={(e) => setSelectedPlayFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
                >
                  <option value="">Alle Spielzüge</option>
                  {availablePlayTags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={selectedPlayerFilter}
                onChange={(e) => setSelectedPlayerFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="all">Alle Spieler</option>
                {playerAverages.map((row) => (
                  <option key={row.playerId} value={row.playerId}>
                    #{row.jerseyNumber} {row.name}
                  </option>
                ))}
              </select>
              {filteredShotEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    openClipsForEvents(
                      'Saison Shot Chart – Würfe',
                      `${filteredShotEvents.length} gefilterte Würfe`,
                      filteredShotEvents
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                  title="Alle gefilterten Würfe als Video-Playlist abspielen"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Clips ({filteredShotEvents.length})</span>
                </button>
              )}
            </div>
          </div>

          {availableClassFilterLabels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {availableClassFilterLabels.map((sc) => {
                const active = selectedClassFilters.includes(sc.label);
                return (
                  <button
                    key={sc.label}
                    type="button"
                    onClick={() => toggleClassFilter(sc.label)}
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

          <ShotChart
            events={filteredShotEvents}
            playersById={playersById}
            homeColor="#f97316"
            awayColor="#38bdf8"
            onSelectShotEvent={handleOpenShotClip}
          />
          {filteredShotEvents.length > 0 && (
            <p className="text-[11px] text-slate-500">
              Klick auf einen Wurfmarker oder auf „Clips“ öffnet die Videoszene direkt.
            </p>
          )}
        </div>
      </div>

      {/* Playbook / Spielzug Evaluation Across Games */}
      <PlaybookStatsPanel
        events={allRelevantEvents}
        title="Spielzug-Auswertung über alle Spiele"
        subtitle="Klicke auf einen Spielzug, um den Saison Shot Chart zu filtern, oder auf „Clips“, um die Szenen direkt abzuspielen."
        selectedPlayFilter={selectedPlayFilter}
        onSelectPlay={handleSelectPlay}
        onOpenPlayClips={handleOpenPlayClips}
      />

      {/* Shot Classification Breakdown */}
      {classificationBreakdown.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Wurf-Analyse nach Klassifizierung
            </h2>
            <span className="text-xs text-slate-400">
              Trefferquoten je Wurf-Merkmal (Mehrfachzuordnung berücksichtigt)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 px-3">Merkmal</th>
                  <th className="py-2.5 px-3">Gruppe</th>
                  <th className="py-2.5 px-3 text-right font-mono">FG</th>
                  <th className="py-2.5 px-3 text-right font-mono">FG%</th>
                  <th className="py-2.5 px-3 text-right font-mono">2PT</th>
                  <th className="py-2.5 px-3 text-right font-mono">3PT</th>
                  <th className="py-2.5 px-3 text-right font-mono">PTS</th>
                  <th className="py-2.5 px-3 text-right">Clips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {classificationBreakdown.map((row) => {
                  const meta = classificationMetaByLabel.get(row.label);
                  const pct = row.fga > 0 ? Math.round((row.fgm / row.fga) * 100) : 0;
                  return (
                    <tr key={row.label} className="hover:bg-slate-800/35 text-xs">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 font-medium text-slate-100">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: meta?.color || '#38bdf8' }}
                          />
                          {row.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                        {meta?.group || '–'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                        {row.fgm}/{row.fga}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="inline-flex items-center gap-2 justify-end">
                          <div className="w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-orange-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-semibold text-orange-400 w-9 text-right">
                            {formatPct(row.fgm, row.fga)}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                        {row.fg2a > 0 ? `${row.fg2m}/${row.fg2a} (${formatPct(row.fg2m, row.fg2a)})` : '–'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                        {row.fg3a > 0 ? `${row.fg3m}/${row.fg3a} (${formatPct(row.fg3m, row.fg3a)})` : '–'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-100">
                        {row.pts}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            const matching = allRelevantShotEvents.filter((ev) =>
                              (ev.shotClassifications || []).includes(row.label)
                            );
                            openClipsForEvents(
                              `Wurf-Klassifizierung: ${row.label}`,
                              `${matching.length} Würfe über alle Spiele`,
                              matching
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Clips</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Turnover Breakdown by Reason */}
      {turnoverBreakdown.total > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Turnover-Analyse nach Grund ({turnoverBreakdown.total})
            </h2>
            <span className="text-xs text-slate-400">
              Ursachen und Häufigkeit über alle Spiele
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 px-3">Turnover-Grund</th>
                  <th className="py-2.5 px-3 text-right font-mono">Anzahl</th>
                  <th className="py-2.5 px-3 text-right font-mono">Anteil</th>
                  <th className="py-2.5 px-3 text-right">Clips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {turnoverBreakdown.rows.map((row) => (
                  <tr key={row.reason} className="hover:bg-slate-800/35 text-xs">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          row.reason === 'Ohne Grund' ? 'text-slate-400' : 'text-slate-100'
                        }`}
                      >
                        {row.reason}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-300">
                      {row.count}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-rose-500"
                            style={{ width: `${row.sharePct}%` }}
                          />
                        </div>
                        <span className="font-semibold text-slate-200 w-9 text-right">
                          {row.sharePct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          openClipsForEvents(
                            `Turnover-Grund: ${row.reason}`,
                            `${row.count} Turnovers über alle Spiele`,
                            row.events
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Clips</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Player Season Averages Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Spieler-Statistiken über alle Spiele
          </h2>
          <span className="text-xs text-slate-400">Durchschnitte pro Spiel (GP)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 px-3">Spieler</th>
                <th className="py-2.5 px-2.5 text-right font-mono">GP</th>
                <th className="py-2.5 px-2.5 text-right font-mono">PTS</th>
                <th className="py-2.5 px-2.5 text-right font-mono">PPG</th>
                <th className="py-2.5 px-2.5 text-right font-mono">RPG</th>
                <th className="py-2.5 px-2.5 text-right font-mono">APG</th>
                <th className="py-2.5 px-2.5 text-right font-mono">SPG</th>
                <th className="py-2.5 px-2.5 text-right font-mono">BPG</th>
                <th className="py-2.5 px-2.5 text-right font-mono">TPG</th>
                <th className="py-2.5 px-2.5 text-right font-mono" title="Gezogene Fouls pro Spiel">FDPG</th>
                <th className="py-2.5 px-2.5 text-right font-mono">FG%</th>
                <th className="py-2.5 px-2.5 text-right font-mono">3P%</th>
                <th className="py-2.5 px-2.5 text-right font-mono">FT%</th>
                <th className="py-2.5 px-2.5 text-right font-mono">EFF</th>
                {visibleCustomStats.map((cs) => (
                  <th key={cs.id} className="py-2.5 px-2.5 text-right font-mono">
                    {cs.code}
                  </th>
                ))}
                <th className="py-2.5 px-3 text-right">Clips</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {playerAverages.length === 0 ? (
                <tr>
                  <td
                    colSpan={15 + visibleCustomStats.length}
                    className="py-10 text-center text-xs text-slate-500"
                  >
                    Noch keine Spielerstatistiken über Spiele hinweg erfasst.
                  </td>
                </tr>
              ) : (
                playerAverages.map((row) => (
                  <tr key={row.playerId} className="hover:bg-slate-800/35 text-xs">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono text-orange-400 mr-2">
                        #{row.jerseyNumber}
                      </span>
                      <span className="font-medium text-slate-100">{row.name}</span>
                      <span className="text-slate-500 ml-1.5">{row.position}</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.gamesPlayed}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.ptsTotal}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-orange-400">
                      {row.ppg}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                      {row.rpg}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                      {row.apg}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.spg}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.bpg}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
                      {row.tpg}
                    </td>
                    <td
                      className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-300"
                      title={`${row.fdTotal} gezogene Fouls gesamt`}
                    >
                      {row.fdpg}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {formatPct(row.fgm, row.fga)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {formatPct(row.fg3m, row.fg3a)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {formatPct(row.ftm, row.fta)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-400">
                      {row.pirAvg}
                    </td>
                    {visibleCustomStats.map((cs) => (
                      <td
                        key={cs.id}
                        className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
                      >
                        {row.customTotals[cs.id] || 0}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          const matching = allRelevantEvents.filter(
                            (ev) => ev.playerId === row.playerId
                          );
                          openClipsForEvents(
                            `#${row.jerseyNumber} ${row.name}`,
                            `${matching.length} Aktionen in ${row.gamesPlayed} Spielen`,
                            matching
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Clips</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SeasonClipModal
        isOpen={Boolean(clipModal)}
        title={clipModal?.title || ''}
        subtitle={clipModal?.subtitle}
        clips={clipModal?.clips || []}
        initialIndex={clipModal?.initialIndex || 0}
        playersById={playersById}
        defaultPreRollSec={defaultPreRollSec}
        onClose={() => setClipModal(null)}
        onOpenInGame={(gameId, timestampSec, eventId) =>
          onOpenGame(gameId, { timestampSec, eventId })
        }
      />
    </div>
  );
};
