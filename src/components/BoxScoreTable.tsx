import React, { useMemo, useState } from 'react';
import type { BoxScoreRow, CustomStat, EventType } from '../types/basketball';
import {
  computePlayerAdvancedStats,
  computeTeamAdvancedStats,
  formatAdvancedPct,
  formatPct,
  formatPtsPerTsa,
  formatTsa,
  getPtsPerTsaColor,
  type AdvancedPctStats,
} from '../lib/stats';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
  formatMinutesSec,
  formatPlusMinus,
} from '../lib/validation';

interface BoxScoreTableProps {
  teamName: string;
  teamColor: string;
  trackingMode: 'players' | 'team_only';
  rows: BoxScoreRow[];
  totals: BoxScoreRow;
  opponentTotals?: BoxScoreRow;
  customStats: CustomStat[];
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
  manualMode?: boolean;
  statMode?: 'standard' | 'advanced';
  onFilterByPlayer?: (playerId: string | null, eventTypes?: EventType[]) => void;
}

type SortDirection = 'asc' | 'desc';

function compareNullableNumbers(
  a: number | null | undefined,
  b: number | null | undefined,
  dir: SortDirection
): number {
  const aValid = a !== null && a !== undefined && Number.isFinite(a);
  const bValid = b !== null && b !== undefined && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return dir === 'asc' ? (a as number) - (b as number) : (b as number) - (a as number);
}

function getPlusMinusTone(val: number | null | undefined, hasData: boolean): string {
  if (!hasData || val === null || val === undefined || !Number.isFinite(val)) {
    return 'text-slate-500';
  }
  const rounded = Math.round(val);
  if (rounded > 0) return 'text-emerald-400';
  if (rounded < 0) return 'text-rose-400';
  return 'text-slate-300';
}

export const BoxScoreTable: React.FC<BoxScoreTableProps> = React.memo(({
  teamName,
  teamColor,
  trackingMode,
  rows,
  totals,
  opponentTotals,
  customStats,
  tsaThresholds = DEFAULT_PTS_PER_TSA_THRESHOLDS,
  tsaColors = DEFAULT_PTS_PER_TSA_COLORS,
  manualMode = false,
  statMode = 'standard',
  onFilterByPlayer,
}) => {
  const visibleCustomStats = useMemo(
    () => customStats.filter((c) => c.includeInBoxScore),
    [customStats]
  );
  const hasPlayerRows = useMemo(
    () => rows.some((r) => !r.isTeamRow),
    [rows]
  );

  const [sortState, setSortState] = useState<{ key: string; dir: SortDirection }>({
    key: 'pts',
    dir: 'desc',
  });

  const handleSort = (key: string) => {
    setSortState((prev) => {
      if (prev.key === key) {
        return { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' };
      }
      return { key, dir: key === 'name' ? 'asc' : 'desc' };
    });
  };

  const advancedByKey = useMemo(() => {
    const map = new Map<string, AdvancedPctStats>();
    for (const row of rows) {
      map.set(row.rowKey, computePlayerAdvancedStats(row, totals, opponentTotals));
    }
    return map;
  }, [rows, totals, opponentTotals]);

  const totalAdvanced = useMemo(
    () => computeTeamAdvancedStats(totals, opponentTotals),
    [totals, opponentTotals]
  );

  const sortedRows = useMemo(() => {
    const playerRows = rows.filter((r) => !r.isTeamRow);
    const teamRows = rows.filter((r) => r.isTeamRow);

    const getNumericValue = (row: BoxScoreRow, key: string): number | null => {
      const adv = advancedByKey.get(row.rowKey);
      switch (key) {
        case 'minutesSec':
          return row.minutesSec > 0 ? row.minutesSec : null;
        case 'plusMinus':
          return row.minutesSec > 0 || row.plusMinus !== 0 ? row.plusMinus : null;
        case 'pts':
          return row.pts;
        case 'fgm':
          return row.fgm;
        case 'fgPct':
          return row.fga > 0 ? row.fgm / row.fga : null;
        case 'fg2m':
          return row.fg2m;
        case 'fg2Pct':
          return row.fg2a > 0 ? row.fg2m / row.fg2a : null;
        case 'fg3m':
          return row.fg3m;
        case 'fg3Pct':
          return row.fg3a > 0 ? row.fg3m / row.fg3a : null;
        case 'ftm':
          return row.ftm;
        case 'ftPct':
          return row.fta > 0 ? row.ftm / row.fta : null;
        case 'tsa':
          return row.tsa;
        case 'ptsPerTsa':
          return row.ptsPerTsa;
        case 'oreb':
          return row.oreb;
        case 'dreb':
          return row.dreb;
        case 'reb':
          return row.reb;
        case 'ast':
          return row.ast;
        case 'stl':
          return row.stl;
        case 'blk':
          return row.blk;
        case 'tov':
          return row.tov;
        case 'pf':
          return row.pf;
        case 'fd':
          return row.fd;
        case 'pir':
          return row.pir;
        case 'threePAr':
          return adv?.threePAr ?? null;
        case 'astPct':
          return adv?.astPct ?? null;
        case 'orbPct':
          return adv?.orbPct ?? null;
        case 'drbPct':
          return adv?.drbPct ?? null;
        case 'rebPct':
          return adv?.rebPct ?? null;
        case 'blkPct':
          return adv?.blkPct ?? null;
        case 'stlPct':
          return adv?.stlPct ?? null;
        case 'tovPct':
          return adv?.tovPct ?? null;
        case 'usgPct':
          return adv?.usgPct ?? null;
        default:
          if (key.startsWith('custom_')) {
            const csId = key.slice('custom_'.length);
            return row.customCounts[csId] || 0;
          }
          return row.pts;
      }
    };

    const sortedPlayers = [...playerRows].sort((a, b) => {
      let cmp = 0;
      if (sortState.key === 'name') {
        cmp = a.displayName.localeCompare(b.displayName, 'de');
        if (sortState.dir === 'desc') cmp = -cmp;
      } else {
        cmp = compareNullableNumbers(
          getNumericValue(a, sortState.key),
          getNumericValue(b, sortState.key),
          sortState.dir
        );
      }
      if (cmp !== 0) return cmp;
      if (b.pts !== a.pts) return b.pts - a.pts;
      return (Number(a.jerseyNumber) || 999) - (Number(b.jerseyNumber) || 999);
    });

    return [...sortedPlayers, ...teamRows];
  }, [rows, sortState, advancedByKey]);

  const renderSortHeader = (
    key: string,
    label: string,
    options?: {
      align?: 'left' | 'right';
      title?: string;
      stickyLeft?: boolean;
      extraClass?: string;
    }
  ) => {
    const isActive = sortState.key === key;
    const align = options?.align ?? 'right';
    return (
      <th
        key={key}
        title={options?.title ? `${options.title} (Klick zum Sortieren)` : 'Klick zum Sortieren'}
        className={`py-2 ${align === 'left' ? 'px-3 text-left' : 'px-2.5 text-right font-mono'} ${
          options?.stickyLeft ? 'sticky left-0 bg-slate-950/90 z-10' : ''
        } whitespace-nowrap select-none ${options?.extraClass ?? ''}`}
      >
        <button
          type="button"
          onClick={() => handleSort(key)}
          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
            align === 'right' ? 'justify-end w-full' : ''
          } ${isActive ? 'text-orange-400' : 'text-slate-400 hover:text-slate-100'}`}
        >
          <span>{label}</span>
          {isActive && (
            <span className="text-[9px] leading-none" aria-hidden="true">
              {sortState.dir === 'desc' ? '▼' : '▲'}
            </span>
          )}
        </button>
      </th>
    );
  };

  const renderRow = (row: BoxScoreRow, isTotal = false) => {
    const filterTarget = row.isTeamRow ? '__team__' : row.playerId;
    const adv = isTotal
      ? totalAdvanced
      : advancedByKey.get(row.rowKey) ?? computePlayerAdvancedStats(row, totals, opponentTotals);

    const hasPlayerPlusMinus = !isTotal && !row.isTeamRow && (row.minutesSec > 0 || row.plusMinus !== 0);
    const rowPlusMinusDisplay = formatPlusMinus(row.plusMinus, hasPlayerPlusMinus);
    const rowPlusMinusTone = getPlusMinusTone(row.plusMinus, hasPlayerPlusMinus);

    return (
      <tr
        key={row.rowKey}
        className={`border-b border-slate-800/70 transition-colors ${
          isTotal
            ? 'bg-slate-950/80 font-semibold text-slate-100'
            : 'hover:bg-slate-800/40 text-slate-200'
        }`}
      >
        <td className="py-2 px-3 sticky left-0 bg-slate-900 whitespace-nowrap">
          <button
            type="button"
            disabled={isTotal || !onFilterByPlayer}
            onClick={() => filterTarget && onFilterByPlayer?.(filterTarget)}
            className={`text-left inline-flex items-center gap-2 ${
              !isTotal && onFilterByPlayer ? 'hover:text-orange-400 cursor-pointer' : ''
            }`}
          >
            {!isTotal && (
              <span className="font-mono tabular-nums text-xs text-slate-400 w-6">
                {row.jerseyNumber ? `#${row.jerseyNumber}` : 'TM'}
              </span>
            )}
            <span className="text-xs font-medium">{row.displayName}</span>
            {!isTotal && row.position && (
              <span className="text-[11px] text-slate-500">{row.position}</span>
            )}
          </button>
        </td>
        {statMode === 'advanced' ? (
          <>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {formatTsa(row.tsa)}
            </td>
            <td
              className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-slate-500"
              style={
                row.ptsPerTsa !== null
                  ? { color: getPtsPerTsaColor(row.ptsPerTsa, tsaThresholds, tsaColors) }
                  : undefined
              }
            >
              {formatPtsPerTsa(row.ptsPerTsa)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {formatAdvancedPct(adv.threePAr)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-sky-300">
              {formatAdvancedPct(adv.astPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-amber-300">
              {formatAdvancedPct(adv.orbPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-blue-300">
              {formatAdvancedPct(adv.drbPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium text-slate-200">
              {formatAdvancedPct(adv.rebPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-violet-300">
              {formatAdvancedPct(adv.blkPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-cyan-300">
              {formatAdvancedPct(adv.stlPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-rose-300">
              {formatAdvancedPct(adv.tovPct)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-emerald-300">
              {formatAdvancedPct(adv.usgPct)}
            </td>
          </>
        ) : (
          <>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-orange-400">
              {row.pts}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              <button
                type="button"
                disabled={isTotal || row.fga === 0 || !onFilterByPlayer}
                onClick={() =>
                  filterTarget &&
                  onFilterByPlayer?.(filterTarget, [
                    'shot_made_2',
                    'shot_miss_2',
                    'shot_made_3',
                    'shot_miss_3',
                  ])
                }
                className={!isTotal && row.fga > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.fgm}-{row.fga}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {formatPct(row.fgm, row.fga)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              <button
                type="button"
                disabled={isTotal || row.fg2a === 0 || !onFilterByPlayer}
                onClick={() =>
                  filterTarget &&
                  onFilterByPlayer?.(filterTarget, ['shot_made_2', 'shot_miss_2'])
                }
                className={!isTotal && row.fg2a > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.fg2m}-{row.fg2a}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {formatPct(row.fg2m, row.fg2a)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              <button
                type="button"
                disabled={isTotal || row.fg3a === 0 || !onFilterByPlayer}
                onClick={() =>
                  filterTarget && onFilterByPlayer?.(filterTarget, ['shot_made_3', 'shot_miss_3'])
                }
                className={!isTotal && row.fg3a > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.fg3m}-{row.fg3a}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {formatPct(row.fg3m, row.fg3a)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {row.ftm}-{row.fta}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {formatPct(row.ftm, row.fta)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {formatTsa(row.tsa)}
            </td>
            <td
              className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-slate-500"
              style={
                row.ptsPerTsa !== null
                  ? { color: getPtsPerTsaColor(row.ptsPerTsa, tsaThresholds, tsaColors) }
                  : undefined
              }
            >
              {formatPtsPerTsa(row.ptsPerTsa)}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {row.oreb}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {row.dreb}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium">
              <button
                type="button"
                disabled={isTotal || row.reb === 0 || !onFilterByPlayer}
                onClick={() =>
                  filterTarget &&
                  onFilterByPlayer?.(filterTarget, ['rebound_off', 'rebound_def'])
                }
                className={!isTotal && row.reb > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.reb}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              <button
                type="button"
                disabled={isTotal || row.ast === 0 || !onFilterByPlayer}
                onClick={() => filterTarget && onFilterByPlayer?.(filterTarget, ['assist'])}
                className={!isTotal && row.ast > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.ast}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">{row.stl}</td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">{row.blk}</td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-rose-300">
              {row.tov}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              <button
                type="button"
                disabled={isTotal || row.pf === 0 || !onFilterByPlayer}
                onClick={() =>
                  filterTarget && onFilterByPlayer?.(filterTarget, ['foul', 'foul_offensive'])
                }
                className={!isTotal && row.pf > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.pf}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-emerald-300">
              <button
                type="button"
                disabled={isTotal || row.fd === 0 || !onFilterByPlayer}
                onClick={() =>
                  filterTarget && onFilterByPlayer?.(filterTarget, ['foul_drawn'])
                }
                className={!isTotal && row.fd > 0 ? 'hover:text-orange-400 underline-offset-2 hover:underline' : ''}
              >
                {row.fd}
              </button>
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium text-emerald-400">
              {row.pir}
            </td>
            {visibleCustomStats.map((cs) => (
              <td
                key={cs.id}
                className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300"
              >
                {row.customCounts[cs.id] || 0}
              </td>
            ))}
          </>
        )}
        {hasPlayerRows && (
          <>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {!isTotal && row.isTeamRow ? '–' : formatMinutesSec(row.minutesSec)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium ${
                isTotal || row.isTeamRow ? 'text-slate-500' : rowPlusMinusTone
              }`}
            >
              {isTotal || row.isTeamRow ? '–' : rowPlusMinusDisplay}
            </td>
          </>
        )}
      </tr>
    );
  };

  const emptyColSpan =
    (statMode === 'advanced' ? 12 : 22 + visibleCustomStats.length) +
    (hasPlayerRows ? 2 : 0);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: teamColor }}
          />
          <h3 className="text-sm font-semibold font-display text-slate-100">{teamName}</h3>
          <span className="text-xs text-slate-400">
            ·{' '}
            {manualMode
              ? 'Direkt erfasst'
              : trackingMode === 'team_only'
              ? 'Nur Team-Statistik'
              : 'Einzelspieler-Statistik'}
          </span>
        </div>
        <span className="font-mono tabular-nums text-sm font-bold text-slate-100">
          {totals.pts} PTS
        </span>
      </div>

      {statMode === 'advanced' && hasPlayerRows && totals.minutesSec === 0 && (
        <div className="px-4 py-2 bg-slate-950/60 border-b border-slate-800 text-[11px] text-amber-300/90">
          Hinweis: Für spielzeitabhängige Raten (AST %, ORB %, DRB %, REB %, BLK %, STL %, Usage %) bitte zuerst Spielminuten eintragen.
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
              {renderSortHeader('name', 'Spieler', { align: 'left', stickyLeft: true })}
              {statMode === 'advanced' ? (
                <>
                  {renderSortHeader('tsa', 'TSA', {
                    title: 'True Shooting Attempts (FGA + 0,44 × FTA)',
                  })}
                  {renderSortHeader('ptsPerTsa', 'PKT/TSA', {
                    title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                  })}
                  {renderSortHeader('threePAr', '3PAr', {
                    title: '3-Point Attempt Rate (3PA / FGA)',
                  })}
                  {renderSortHeader('astPct', 'AST %', {
                    title: 'Assist Percentage (Anteil unterstützter Team-Körbe während Einsatzzeit)',
                  })}
                  {renderSortHeader('orbPct', 'ORB %', {
                    title: 'Offensive Rebound Percentage',
                  })}
                  {renderSortHeader('drbPct', 'DRB %', {
                    title: 'Defensive Rebound Percentage',
                  })}
                  {renderSortHeader('rebPct', 'REB %', {
                    title: 'Total Rebound Percentage',
                  })}
                  {renderSortHeader('blkPct', 'BLK %', {
                    title: 'Block Percentage',
                  })}
                  {renderSortHeader('stlPct', 'STL %', {
                    title: 'Steal Percentage',
                  })}
                  {renderSortHeader('tovPct', 'TOV %', {
                    title: 'Turnover Percentage (TOV / (FGA + 0,44 × FTA + TOV))',
                  })}
                  {renderSortHeader('usgPct', 'Usage %', {
                    title: 'Usage Percentage (Anteil genutzter Team-Possessions während Einsatzzeit)',
                  })}
                </>
              ) : (
                <>
                  {renderSortHeader('pts', 'PTS', { title: 'Punkte' })}
                  {renderSortHeader('fgm', 'FG', { title: 'Feldwürfe gesamt (Treffer-Versuche)' })}
                  {renderSortHeader('fgPct', 'FG%', { title: 'Feldwurfquote gesamt' })}
                  {renderSortHeader('fg2m', '2P', { title: '2-Punkte-Würfe (2er: Treffer-Versuche)' })}
                  {renderSortHeader('fg2Pct', '2P%', { title: 'Zweierquote (2er%)' })}
                  {renderSortHeader('fg3m', '3P', { title: '3-Punkte-Würfe (3er: Treffer-Versuche)' })}
                  {renderSortHeader('fg3Pct', '3P%', { title: 'Dreierquote (3er%)' })}
                  {renderSortHeader('ftm', 'FT', { title: 'Freiwürfe' })}
                  {renderSortHeader('ftPct', 'FT%', { title: 'Freiwurfquote' })}
                  {renderSortHeader('tsa', 'TSA', {
                    title: 'True Shooting Attempts (FGA + 0,44 × FTA)',
                  })}
                  {renderSortHeader('ptsPerTsa', 'PKT/TSA', {
                    title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                  })}
                  {renderSortHeader('oreb', 'OR', { title: 'Offensiv-Rebounds' })}
                  {renderSortHeader('dreb', 'DR', { title: 'Defensiv-Rebounds' })}
                  {renderSortHeader('reb', 'REB', { title: 'Rebounds gesamt' })}
                  {renderSortHeader('ast', 'AST', { title: 'Assists' })}
                  {renderSortHeader('stl', 'STL', { title: 'Steals' })}
                  {renderSortHeader('blk', 'BLK', { title: 'Blocks' })}
                  {renderSortHeader('tov', 'TOV', { title: 'Turnovers' })}
                  {renderSortHeader('pf', 'PF', { title: 'Begangene Fouls' })}
                  {renderSortHeader('fd', 'FD', { title: 'Gezogene Fouls' })}
                  {renderSortHeader('pir', 'EFF', { title: 'Effizienz (PIR)' })}
                  {visibleCustomStats.map((cs) =>
                    renderSortHeader(`custom_${cs.id}`, cs.code, { title: cs.label })
                  )}
                </>
              )}
              {hasPlayerRows && (
                <>
                  {renderSortHeader('minutesSec', 'MIN', { title: 'Spielminuten' })}
                  {renderSortHeader('plusMinus', '+/-', { title: 'Plus/Minus' })}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={emptyColSpan}
                  className="py-6 text-center text-xs text-slate-500"
                >
                  Noch keine Statistiken erfasst.
                </td>
              </tr>
            ) : (
              <>
                {sortedRows.map((r) => renderRow(r, false))}
                {renderRow(totals, true)}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});

BoxScoreTable.displayName = 'BoxScoreTable';
