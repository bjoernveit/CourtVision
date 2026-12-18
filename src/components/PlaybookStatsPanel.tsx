import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Play, Target } from 'lucide-react';
import type { GameEvent } from '../types/basketball';
import {
  computePlaybookStats,
  formatPct,
  formatPtsPerTsa,
  formatTsa,
  getPtsPerTsaColor,
  type PlayStatsRow,
} from '../lib/stats';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
} from '../lib/validation';

interface PlaybookStatsPanelProps {
  events: GameEvent[];
  title?: string;
  subtitle?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  showTeamToggle?: boolean;
  teamSide?: 'home' | 'away';
  onTeamSideChange?: (side: 'home' | 'away') => void;
  embedded?: boolean;
  selectedPlayFilter?: string;
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
  onSelectPlay?: (row: PlayStatsRow) => void;
  onOpenPlayClips?: (row: PlayStatsRow) => void;
}

type SortKey =
  | 'playName'
  | 'evaluatedRuns'
  | 'successRatePct'
  | 'ppp'
  | 'pts'
  | 'tsa'
  | 'ptsPerTsa'
  | 'efgPct'
  | 'fg3Pct'
  | 'ast'
  | 'tov'
  | 'oreb';

type SortDir = 'asc' | 'desc';

export const PlaybookStatsPanel: React.FC<PlaybookStatsPanelProps> = React.memo(
  ({
    events,
    title = 'Spielzug-Auswertung',
    subtitle = 'Auswertung aller getaggten Spielzüge nach Erfolgsquote, Punkten pro Ausführung (PPP) und Wurfquoten.',
    homeTeamName,
    awayTeamName,
    showTeamToggle = false,
    teamSide,
    onTeamSideChange,
    embedded = false,
    selectedPlayFilter = '',
    tsaThresholds = DEFAULT_PTS_PER_TSA_THRESHOLDS,
    tsaColors = DEFAULT_PTS_PER_TSA_COLORS,
    onSelectPlay,
    onOpenPlayClips,
  }) => {
    const [internalTeamFilter, setInternalTeamFilter] = useState<'home' | 'away'>('home');
    const teamFilter: 'home' | 'away' = teamSide ?? internalTeamFilter;
    const handleTeamFilterChange = (side: 'home' | 'away') => {
      onTeamSideChange?.(side);
      if (teamSide === undefined) {
        setInternalTeamFilter(side);
      }
    };
    const [sortKey, setSortKey] = useState<SortKey>('evaluatedRuns');
    const [sortDir, setSortDir] = useState<SortDir>('desc');

    const handleSelectSort = (key: SortKey, isQuickChip = false) => {
      if (isQuickChip) {
        setSortKey(key);
        setSortDir('desc');
        return;
      }
      if (sortKey === key) {
        setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      } else {
        setSortKey(key);
        setSortDir(key === 'playName' ? 'asc' : 'desc');
      }
    };

    const scopedEvents = useMemo(() => {
      if (!showTeamToggle && teamSide === undefined) return events;
      return events.filter((ev) => ev.teamSide === teamFilter);
    }, [events, showTeamToggle, teamSide, teamFilter]);

    const rows = useMemo(() => {
      const base = computePlaybookStats(scopedEvents);
      const compareNullable = (
        a: number | null | undefined,
        b: number | null | undefined,
        dir: SortDir
      ) => {
        const aOk = a !== null && a !== undefined && Number.isFinite(a);
        const bOk = b !== null && b !== undefined && Number.isFinite(b);
        if (!aOk && !bOk) return 0;
        if (!aOk) return 1;
        if (!bOk) return -1;
        return dir === 'asc' ? (a as number) - (b as number) : (b as number) - (a as number);
      };

      const getVal = (row: PlayStatsRow, key: SortKey): number | null => {
        switch (key) {
          case 'evaluatedRuns':
            return row.evaluatedRuns;
          case 'successRatePct':
            return row.successRatePct;
          case 'ppp':
            return row.evaluatedRuns > 0 ? row.ppp : null;
          case 'pts':
            return row.pts;
          case 'tsa':
            return row.tsa;
          case 'ptsPerTsa':
            return row.ptsPerTsa;
          case 'efgPct':
            return row.efgPct;
          case 'fg3Pct':
            return row.fg3a > 0 ? row.fg3m / row.fg3a : null;
          case 'ast':
            return row.ast;
          case 'tov':
            return row.tov;
          case 'oreb':
            return row.oreb;
          default:
            return null;
        }
      };

      return [...base].sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'playName') {
          cmp = a.playName.localeCompare(b.playName, 'de');
          if (sortDir === 'desc') cmp = -cmp;
        } else {
          cmp = compareNullable(getVal(a, sortKey), getVal(b, sortKey), sortDir);
        }
        if (cmp !== 0) return cmp;
        if (b.evaluatedRuns !== a.evaluatedRuns) return b.evaluatedRuns - a.evaluatedRuns;
        return a.playName.localeCompare(b.playName, 'de');
      });
    }, [scopedEvents, sortKey, sortDir]);

    const highlights = useMemo(() => {
      const evaluated = rows.filter((r) => r.evaluatedRuns > 0);
      if (evaluated.length === 0) return null;
      const qualified = evaluated.filter((r) => r.evaluatedRuns >= 2);
      const pool = qualified.length > 0 ? qualified : evaluated;
      const bestRate = [...pool].sort(
        (a, b) => (b.successRatePct ?? -1) - (a.successRatePct ?? -1)
      )[0];
      const bestPpp = [...pool].sort((a, b) => b.ppp - a.ppp)[0];
      const mostUsed = [...evaluated].sort((a, b) => b.evaluatedRuns - a.evaluatedRuns)[0];
      return { bestRate, bestPpp, mostUsed };
    }, [rows]);

    return (
      <div
        className={
          embedded
            ? 'overflow-hidden'
            : 'bg-slate-900 border border-slate-800 rounded-xl overflow-hidden'
        }
      >
        <div
          className={`px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 ${
            embedded ? 'bg-slate-950/30' : ''
          }`}
        >
          <div>
            {embedded ? (
              <h3 className="text-sm font-semibold font-display text-slate-100">{title}</h3>
            ) : (
              <h2 className="text-sm font-semibold font-display text-slate-100">{title}</h2>
            )}
            <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showTeamToggle && homeTeamName && awayTeamName && (
              <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                {(
                  [
                    { id: 'home', label: homeTeamName },
                    { id: 'away', label: awayTeamName },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTeamFilterChange(item.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      teamFilter === item.id
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-500 px-1.5 inline-flex items-center gap-1">
                <ArrowUpDown className="w-3 h-3" />
              </span>
              {(
                [
                  { key: 'evaluatedRuns', label: 'Häufigkeit' },
                  { key: 'successRatePct', label: 'Erfolg %' },
                  { key: 'ppp', label: 'PPP' },
                  { key: 'ptsPerTsa', label: 'PKT/TSA' },
                  { key: 'pts', label: 'Punkte' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectSort(opt.key, true)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    sortKey === opt.key
                      ? 'bg-orange-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {highlights && (
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-800 bg-slate-950/50 border-b border-slate-800">
            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">Meistgespielt</div>
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {highlights.mostUsed.playName}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-sm font-bold text-slate-100">
                  {highlights.mostUsed.evaluatedRuns}×
                </div>
                <div className="text-[11px] text-slate-400">{highlights.mostUsed.pts} PTS</div>
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">Höchste Erfolgsquote</div>
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {highlights.bestRate.playName}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-sm font-bold text-emerald-400">
                  {highlights.bestRate.successRatePct !== null
                    ? `${highlights.bestRate.successRatePct}%`
                    : '–'}
                </div>
                <div className="text-[11px] text-slate-400">
                  {highlights.bestRate.successRuns}/{highlights.bestRate.evaluatedRuns}
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">Effizientester Spielzug</div>
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {highlights.bestPpp.playName}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-sm font-bold text-orange-400">
                  {highlights.bestPpp.ppp.toFixed(2)} PPP
                </div>
                <div className="text-[11px] text-slate-400">
                  {highlights.bestPpp.efgPct !== null
                    ? `${highlights.bestPpp.efgPct}% eFG`
                    : `${highlights.bestPpp.pts} PTS`}
                </div>
              </div>
            </div>
          </div>
        )}

        {rows.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <Target className="w-6 h-6 text-slate-600 mx-auto" />
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Noch keine Spielzüge erfasst. Wähle im Video-Tagger einen Spielzug-Tag (z.B. Pick &amp; Roll, Horns, ATO) aus und erfasse Würfe, Turnovers oder markiere direkt mit „Spielzug Erfolg / Kein Erfolg“.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  {(
                    [
                      { key: 'playName', label: 'Spielzug', align: 'left' as const },
                      { key: 'evaluatedRuns', label: 'Ausf.' },
                      { key: 'successRatePct', label: 'Erfolgsquote' },
                      { key: 'ppp', label: 'PPP', title: 'Punkte pro Ausführung' },
                      { key: 'pts', label: 'PTS' },
                      { key: 'tsa', label: 'TSA', title: 'True Shooting Attempts (FGA + 0,44 × FTA)' },
                      {
                        key: 'ptsPerTsa',
                        label: 'PKT/TSA',
                        title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                      },
                      { key: 'efgPct', label: 'FG / eFG%' },
                      { key: 'fg3Pct', label: '3PT' },
                      { key: 'ast', label: 'AST' },
                      { key: 'tov', label: 'TOV' },
                      { key: 'oreb', label: 'OREB' },
                    ] as Array<{
                      key: SortKey;
                      label: string;
                      align?: 'left' | 'right';
                      title?: string;
                    }>
                  ).map((col) => {
                    const active = sortKey === col.key;
                    const alignLeft = col.align === 'left';
                    return (
                      <th
                        key={col.key}
                        title={
                          col.title
                            ? `${col.title} (Klick zum Sortieren)`
                            : 'Klick zum Sortieren'
                        }
                        className={`py-2.5 ${
                          alignLeft ? 'px-3 text-left' : 'px-2.5 text-right font-mono'
                        } whitespace-nowrap select-none`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectSort(col.key)}
                          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            alignLeft ? '' : 'justify-end w-full'
                          } ${active ? 'text-orange-400' : 'text-slate-400 hover:text-slate-100'}`}
                        >
                          <span>{col.label}</span>
                          {active && (
                            <span className="text-[9px] leading-none" aria-hidden="true">
                              {sortDir === 'desc' ? '▼' : '▲'}
                            </span>
                          )}
                        </button>
                      </th>
                    );
                  })}
                  {(onSelectPlay || onOpenPlayClips) && (
                    <th className="py-2.5 px-3 text-right">Clips</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map((row) => {
                  const pct = row.successRatePct;
                  const barColor =
                    pct === null
                      ? 'bg-slate-600'
                      : pct >= 55
                      ? 'bg-emerald-500'
                      : pct >= 40
                      ? 'bg-amber-500'
                      : 'bg-rose-500';
                  const textColor =
                    pct === null
                      ? 'text-slate-400'
                      : pct >= 55
                      ? 'text-emerald-400'
                      : pct >= 40
                      ? 'text-amber-400'
                      : 'text-rose-400';
                  const isSelected = selectedPlayFilter === row.playName;

                  return (
                    <tr
                      key={row.playName}
                      onClick={() => onSelectPlay?.(row)}
                      className={`text-xs transition-colors ${
                        onSelectPlay ? 'cursor-pointer' : ''
                      } ${
                        isSelected
                          ? 'bg-orange-500/15 hover:bg-orange-500/20'
                          : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-100">{row.playName}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {row.clipCount} {row.clipCount === 1 ? 'Clip' : 'Clips'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200 font-medium">
                        {row.evaluatedRuns}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {pct !== null ? (
                          <div className="inline-flex items-center gap-2 justify-end">
                            <div className="w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden hidden sm:block">
                              <div
                                className={`h-full ${barColor}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className={`font-semibold ${textColor}`}>{pct}%</span>
                            <span className="text-[11px] text-slate-500">
                              ({row.successRuns}/{row.evaluatedRuns})
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500">–</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-orange-400">
                        {row.evaluatedRuns > 0 ? row.ppp.toFixed(2) : '–'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-100">
                        {row.pts}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                        {formatTsa(row.tsa)}
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-500"
                        style={
                          row.ptsPerTsa !== null
                            ? { color: getPtsPerTsaColor(row.ptsPerTsa, tsaThresholds, tsaColors) }
                            : undefined
                        }
                      >
                        {formatPtsPerTsa(row.ptsPerTsa)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {row.fga > 0
                          ? `${row.fgm}-${row.fga} (${row.efgPct ?? 0}%)`
                          : '–'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {row.fg3a > 0
                          ? `${row.fg3m}-${row.fg3a} (${formatPct(row.fg3m, row.fg3a)})`
                          : '–'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-sky-300">
                        {row.ast}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
                        {row.tov}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-300">
                        {row.oreb}
                      </td>
                      {(onSelectPlay || onOpenPlayClips) && (
                        <td className="py-2.5 px-3 text-right">
                          {onOpenPlayClips ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPlayClips(row);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap"
                              title="Clips zu diesem Spielzug abspielen"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Clips</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-400 hover:text-orange-300 whitespace-nowrap">
                              <Play className="w-3 h-3 fill-current" />
                              <span>{isSelected ? 'Aktiv' : 'Clips'}</span>
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }
);

PlaybookStatsPanel.displayName = 'PlaybookStatsPanel';
