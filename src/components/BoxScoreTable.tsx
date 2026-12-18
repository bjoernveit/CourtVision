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
  hasAnyBoxScoreStat,
  type AdvancedPctStats,
} from '../lib/stats';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
  formatMinutesSec,
  formatPlusMinus,
} from '../lib/validation';

export interface BoxScoreFilterOptions {
  teamSide?: 'home' | 'away';
  customStatId?: string;
}

export interface OpponentBoxScoreComparison {
  teamName: string;
  teamColor: string;
  teamSide?: 'home' | 'away';
  totals: BoxScoreRow;
}

interface BoxScoreTableProps {
  teamName: string;
  teamColor: string;
  teamSide?: 'home' | 'away';
  trackingMode: 'players' | 'team_only';
  rows: BoxScoreRow[];
  totals: BoxScoreRow;
  opponentTotals?: BoxScoreRow;
  opponentComparison?: OpponentBoxScoreComparison;
  customStats: CustomStat[];
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
  manualMode?: boolean;
  statMode?: 'standard' | 'advanced';
  onFilterByPlayer?: (
    playerId: string | null,
    eventTypes?: EventType[],
    options?: BoxScoreFilterOptions
  ) => void;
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

function formatSignedInt(val: number): string {
  const rounded = Math.round(val);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

function formatSignedPctDiff(
  aMade: number,
  aAtt: number,
  bMade: number,
  bAtt: number
): { text: string; diff: number | null } {
  if (aAtt === 0 || bAtt === 0) return { text: '–', diff: null };
  const diff = Math.round((aMade / aAtt) * 100) - Math.round((bMade / bAtt) * 100);
  return {
    text: `${diff > 0 ? '+' : ''}${diff}%`,
    diff,
  };
}

function formatSignedDecimal(val: number, decimals: number): string {
  const fixed = val.toFixed(decimals);
  const num = Number(fixed);
  if (num > 0) return `+${fixed}`;
  if (num === 0) return (0).toFixed(decimals);
  return fixed;
}

function getDiffPolarityClass(
  diff: number | null,
  polarity: 'positive' | 'negative' | 'neutral'
): string {
  if (diff === null || polarity === 'neutral') return 'text-slate-300';
  if (Math.abs(diff) < 1e-6) return 'text-slate-400';
  const isGood = polarity === 'positive' ? diff > 0 : diff < 0;
  return isGood ? 'text-emerald-400' : 'text-rose-400';
}

const FG_ALL_TYPES: EventType[] = [
  'shot_made_2',
  'shot_miss_2',
  'shot_made_3',
  'shot_miss_3',
];
const FG2_TYPES: EventType[] = ['shot_made_2', 'shot_miss_2'];
const FG3_TYPES: EventType[] = ['shot_made_3', 'shot_miss_3'];
const FT_TYPES: EventType[] = ['ft_made', 'ft_miss'];
const PTS_TYPES: EventType[] = ['shot_made_2', 'shot_made_3', 'ft_made'];
const TSA_TYPES: EventType[] = [
  'shot_made_2',
  'shot_miss_2',
  'shot_made_3',
  'shot_miss_3',
  'ft_made',
  'ft_miss',
];
const USG_TYPES: EventType[] = [...TSA_TYPES, 'turnover'];

export const BoxScoreTable: React.FC<BoxScoreTableProps> = React.memo(({
  teamName,
  teamColor,
  teamSide,
  trackingMode,
  rows,
  totals,
  opponentTotals,
  opponentComparison,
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

  const oppComparisonAdvanced = useMemo(
    () =>
      opponentComparison
        ? computeTeamAdvancedStats(opponentComparison.totals, totals)
        : null,
    [opponentComparison, totals]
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

  const hideDuplicateTeamOnlyRow =
    trackingMode === 'team_only' &&
    !hasPlayerRows &&
    sortedRows.length === 1 &&
    sortedRows[0].isTeamRow;

  const displayRows = hideDuplicateTeamOnlyRow ? [] : sortedRows;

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

  const renderStatButton = (
    enabled: boolean,
    onClick: () => void,
    content: React.ReactNode,
    className = ''
  ) => {
    if (!enabled || !onFilterByPlayer) {
      return <span className={className}>{content}</span>;
    }
    return (
      <button
        type="button"
        onClick={onClick}
        className={`hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer ${className}`}
      >
        {content}
      </button>
    );
  };

  const renderRow = (
    row: BoxScoreRow,
    opts: {
      variant: 'normal' | 'total' | 'opponentTotal';
      rowSide?: 'home' | 'away';
      dotColor?: string;
      labelOverride?: string;
      advOverride?: AdvancedPctStats;
    }
  ) => {
    const isTotal = opts.variant !== 'normal';
    const isOpponentTotal = opts.variant === 'opponentTotal';
    const filterTarget: string | null = isTotal
      ? null
      : row.isTeamRow
      ? '__team__'
      : row.playerId;
    const effectiveSide = opts.rowSide ?? teamSide;
    const canFilter = Boolean(onFilterByPlayer) && (isTotal || Boolean(filterTarget));
    const triggerFilter = (eventTypes?: EventType[], customStatId?: string) => {
      if (!canFilter || !onFilterByPlayer) return;
      onFilterByPlayer(filterTarget, eventTypes, {
        teamSide: effectiveSide,
        customStatId,
      });
    };

    const adv =
      opts.advOverride ??
      (isTotal
        ? totalAdvanced
        : advancedByKey.get(row.rowKey) ?? computePlayerAdvancedStats(row, totals, opponentTotals));

    const hasPlayerPlusMinus =
      !isTotal && !row.isTeamRow && (row.minutesSec > 0 || row.plusMinus !== 0);
    const rowPlusMinusDisplay = formatPlusMinus(row.plusMinus, hasPlayerPlusMinus);
    const rowPlusMinusTone = getPlusMinusTone(row.plusMinus, hasPlayerPlusMinus);
    const hasAnyRowAction =
      hasAnyBoxScoreStat(row) || Object.values(row.customCounts).some((c) => c > 0);

    return (
      <tr
        key={isOpponentTotal ? `opp_${row.rowKey}` : row.rowKey}
        className={`border-b border-slate-800/70 transition-colors ${
          isOpponentTotal
            ? 'bg-slate-950/60 font-semibold text-slate-200'
            : isTotal
            ? 'bg-slate-950/80 font-semibold text-slate-100'
            : 'hover:bg-slate-800/40 text-slate-200'
        }`}
      >
        <td
          className={`py-2 px-3 sticky left-0 whitespace-nowrap ${
            isOpponentTotal
              ? 'bg-slate-950'
              : isTotal
              ? 'bg-slate-950'
              : 'bg-slate-900'
          }`}
        >
          <button
            type="button"
            disabled={!canFilter || (isTotal && !hasAnyRowAction)}
            onClick={() => triggerFilter()}
            className={`text-left inline-flex items-center gap-2 ${
              canFilter && (!isTotal || hasAnyRowAction)
                ? 'hover:text-orange-400 cursor-pointer'
                : ''
            }`}
          >
            {opts.dotColor && (
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: opts.dotColor }}
              />
            )}
            {!isTotal && (
              <span className="font-mono tabular-nums text-xs text-slate-400 w-6">
                {row.jerseyNumber ? `#${row.jerseyNumber}` : 'TM'}
              </span>
            )}
            <span className="text-xs font-medium">{opts.labelOverride || row.displayName}</span>
          </button>
        </td>
        {statMode === 'advanced' ? (
          <>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {renderStatButton(
                canFilter && row.tsa > 0,
                () => triggerFilter(TSA_TYPES),
                formatTsa(row.tsa)
              )}
            </td>
            <td
              className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-slate-500"
              style={
                row.ptsPerTsa !== null
                  ? { color: getPtsPerTsaColor(row.ptsPerTsa, tsaThresholds, tsaColors) }
                  : undefined
              }
            >
              {renderStatButton(
                canFilter && row.tsa > 0,
                () => triggerFilter(TSA_TYPES),
                formatPtsPerTsa(row.ptsPerTsa)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {renderStatButton(
                canFilter && row.fga > 0,
                () => triggerFilter(row.fg3a > 0 ? FG3_TYPES : FG_ALL_TYPES),
                formatAdvancedPct(adv.threePAr)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-sky-300">
              {renderStatButton(
                canFilter && row.ast > 0,
                () => triggerFilter(['assist']),
                formatAdvancedPct(adv.astPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-amber-300">
              {renderStatButton(
                canFilter && row.oreb > 0,
                () => triggerFilter(['rebound_off']),
                formatAdvancedPct(adv.orbPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-blue-300">
              {renderStatButton(
                canFilter && row.dreb > 0,
                () => triggerFilter(['rebound_def']),
                formatAdvancedPct(adv.drbPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium text-slate-200">
              {renderStatButton(
                canFilter && row.reb > 0,
                () => triggerFilter(['rebound_off', 'rebound_def']),
                formatAdvancedPct(adv.rebPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-violet-300">
              {renderStatButton(
                canFilter && row.blk > 0,
                () => triggerFilter(['block']),
                formatAdvancedPct(adv.blkPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-cyan-300">
              {renderStatButton(
                canFilter && row.stl > 0,
                () => triggerFilter(['steal']),
                formatAdvancedPct(adv.stlPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-rose-300">
              {renderStatButton(
                canFilter && row.tov > 0,
                () => triggerFilter(['turnover']),
                formatAdvancedPct(adv.tovPct)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-emerald-300">
              {renderStatButton(
                canFilter && (row.fga > 0 || row.fta > 0 || row.tov > 0),
                () => triggerFilter(USG_TYPES),
                formatAdvancedPct(adv.usgPct)
              )}
            </td>
          </>
        ) : (
          <>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-orange-400">
              {renderStatButton(
                canFilter && row.pts > 0,
                () => triggerFilter(PTS_TYPES),
                row.pts
              )}
            </td>
            <td
              className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-semibold text-slate-500"
              style={
                row.ptsPerTsa !== null
                  ? { color: getPtsPerTsaColor(row.ptsPerTsa, tsaThresholds, tsaColors) }
                  : undefined
              }
            >
              {renderStatButton(
                canFilter && row.tsa > 0,
                () => triggerFilter(TSA_TYPES),
                formatPtsPerTsa(row.ptsPerTsa)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {renderStatButton(
                canFilter && row.tsa > 0,
                () => triggerFilter(TSA_TYPES),
                formatTsa(row.tsa)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.fga > 0,
                () => triggerFilter(FG_ALL_TYPES),
                `${row.fgm}-${row.fga}`
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.fga > 0,
                () => triggerFilter(FG_ALL_TYPES),
                formatPct(row.fgm, row.fga)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.fg2a > 0,
                () => triggerFilter(FG2_TYPES),
                `${row.fg2m}-${row.fg2a}`
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.fg2a > 0,
                () => triggerFilter(FG2_TYPES),
                formatPct(row.fg2m, row.fg2a)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.fg3a > 0,
                () => triggerFilter(FG3_TYPES),
                `${row.fg3m}-${row.fg3a}`
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.fg3a > 0,
                () => triggerFilter(FG3_TYPES),
                formatPct(row.fg3m, row.fg3a)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.fta > 0,
                () => triggerFilter(FT_TYPES),
                `${row.ftm}-${row.fta}`
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.fta > 0,
                () => triggerFilter(FT_TYPES),
                formatPct(row.ftm, row.fta)
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.oreb > 0,
                () => triggerFilter(['rebound_off']),
                row.oreb
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.dreb > 0,
                () => triggerFilter(['rebound_def']),
                row.dreb
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium">
              {renderStatButton(
                canFilter && row.reb > 0,
                () => triggerFilter(['rebound_off', 'rebound_def']),
                row.reb
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.ast > 0,
                () => triggerFilter(['assist']),
                row.ast
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.stl > 0,
                () => triggerFilter(['steal']),
                row.stl
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs">
              {renderStatButton(
                canFilter && row.blk > 0,
                () => triggerFilter(['block']),
                row.blk
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-rose-300">
              {renderStatButton(
                canFilter && row.tov > 0,
                () => triggerFilter(['turnover']),
                row.tov
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-400">
              {renderStatButton(
                canFilter && row.pf > 0,
                () => triggerFilter(['foul', 'foul_offensive']),
                row.pf
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-emerald-300">
              {renderStatButton(
                canFilter && row.fd > 0,
                () => triggerFilter(['foul_drawn']),
                row.fd
              )}
            </td>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs font-medium text-emerald-400">
              {renderStatButton(
                canFilter && hasAnyRowAction,
                () => triggerFilter(),
                row.pir
              )}
            </td>
            {visibleCustomStats.map((cs) => {
              const count = row.customCounts[cs.id] || 0;
              return (
                <td
                  key={cs.id}
                  className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300"
                >
                  {renderStatButton(
                    canFilter && count > 0,
                    () => triggerFilter(['custom_stat'], cs.id),
                    count
                  )}
                </td>
              );
            })}
          </>
        )}
        {hasPlayerRows && (
          <>
            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-xs text-slate-300">
              {!isTotal && row.isTeamRow
                ? '–'
                : isOpponentTotal
                ? '–'
                : formatMinutesSec(row.minutesSec)}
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

  const renderDiffRow = (primary: BoxScoreRow, opponent: BoxScoreRow) => {
    const ptsDiff = primary.pts - opponent.pts;
    const tsaDiff = primary.tsa - opponent.tsa;
    const ptsPerTsaDiff =
      primary.ptsPerTsa !== null && opponent.ptsPerTsa !== null
        ? primary.ptsPerTsa - opponent.ptsPerTsa
        : null;
    const fgmDiff = primary.fgm - opponent.fgm;
    const fgaDiff = primary.fga - opponent.fga;
    const fgPct = formatSignedPctDiff(primary.fgm, primary.fga, opponent.fgm, opponent.fga);
    const fg2mDiff = primary.fg2m - opponent.fg2m;
    const fg2aDiff = primary.fg2a - opponent.fg2a;
    const fg2Pct = formatSignedPctDiff(primary.fg2m, primary.fg2a, opponent.fg2m, opponent.fg2a);
    const fg3mDiff = primary.fg3m - opponent.fg3m;
    const fg3aDiff = primary.fg3a - opponent.fg3a;
    const fg3Pct = formatSignedPctDiff(primary.fg3m, primary.fg3a, opponent.fg3m, opponent.fg3a);
    const ftmDiff = primary.ftm - opponent.ftm;
    const ftaDiff = primary.fta - opponent.fta;
    const ftPct = formatSignedPctDiff(primary.ftm, primary.fta, opponent.ftm, opponent.fta);
    const orebDiff = primary.oreb - opponent.oreb;
    const drebDiff = primary.dreb - opponent.dreb;
    const rebDiff = primary.reb - opponent.reb;
    const astDiff = primary.ast - opponent.ast;
    const stlDiff = primary.stl - opponent.stl;
    const blkDiff = primary.blk - opponent.blk;
    const tovDiff = primary.tov - opponent.tov;
    const pfDiff = primary.pf - opponent.pf;
    const fdDiff = primary.fd - opponent.fd;
    const pirDiff = primary.pir - opponent.pir;

    const advDiff = (a: number | null, b: number | null) =>
      a !== null && b !== null ? a - b : null;

    const threePArDiff = advDiff(totalAdvanced.threePAr, oppComparisonAdvanced?.threePAr ?? null);
    const astPctDiff = advDiff(totalAdvanced.astPct, oppComparisonAdvanced?.astPct ?? null);
    const orbPctDiff = advDiff(totalAdvanced.orbPct, oppComparisonAdvanced?.orbPct ?? null);
    const drbPctDiff = advDiff(totalAdvanced.drbPct, oppComparisonAdvanced?.drbPct ?? null);
    const rebPctDiff = advDiff(totalAdvanced.rebPct, oppComparisonAdvanced?.rebPct ?? null);
    const blkPctDiff = advDiff(totalAdvanced.blkPct, oppComparisonAdvanced?.blkPct ?? null);
    const stlPctDiff = advDiff(totalAdvanced.stlPct, oppComparisonAdvanced?.stlPct ?? null);
    const tovPctDiff = advDiff(totalAdvanced.tovPct, oppComparisonAdvanced?.tovPct ?? null);
    const usgPctDiff = advDiff(totalAdvanced.usgPct, oppComparisonAdvanced?.usgPct ?? null);

    return (
      <tr
        key={`diff_${primary.rowKey}`}
        className="bg-slate-950/90 border-t border-slate-700/80 text-xs font-mono tabular-nums"
      >
        <td className="py-2 px-3 sticky left-0 bg-slate-950 font-sans text-[11px] font-semibold text-slate-300 whitespace-nowrap">
          Differenz ({teamName})
        </td>
        {statMode === 'advanced' ? (
          <>
            <td className="py-2 px-2.5 text-right text-slate-300">
              {formatSignedDecimal(tsaDiff, 1)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-semibold ${getDiffPolarityClass(
                ptsPerTsaDiff,
                'positive'
              )}`}
            >
              {ptsPerTsaDiff !== null ? formatSignedDecimal(ptsPerTsaDiff, 2) : '–'}
            </td>
            <td className="py-2 px-2.5 text-right text-slate-300">
              {threePArDiff !== null ? `${formatSignedDecimal(threePArDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right ${getDiffPolarityClass(astPctDiff, 'positive')}`}
            >
              {astPctDiff !== null ? `${formatSignedDecimal(astPctDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right ${getDiffPolarityClass(orbPctDiff, 'positive')}`}
            >
              {orbPctDiff !== null ? `${formatSignedDecimal(orbPctDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right ${getDiffPolarityClass(drbPctDiff, 'positive')}`}
            >
              {drbPctDiff !== null ? `${formatSignedDecimal(drbPctDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                rebPctDiff,
                'positive'
              )}`}
            >
              {rebPctDiff !== null ? `${formatSignedDecimal(rebPctDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right ${getDiffPolarityClass(blkPctDiff, 'positive')}`}
            >
              {blkPctDiff !== null ? `${formatSignedDecimal(blkPctDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right ${getDiffPolarityClass(stlPctDiff, 'positive')}`}
            >
              {stlPctDiff !== null ? `${formatSignedDecimal(stlPctDiff, 1)}%` : '–'}
            </td>
            <td
              className={`py-2 px-2.5 text-right ${getDiffPolarityClass(tovPctDiff, 'negative')}`}
            >
              {tovPctDiff !== null ? `${formatSignedDecimal(tovPctDiff, 1)}%` : '–'}
            </td>
            <td className="py-2 px-2.5 text-right text-slate-400">
              {usgPctDiff !== null ? `${formatSignedDecimal(usgPctDiff, 1)}%` : '–'}
            </td>
          </>
        ) : (
          <>
            <td
              className={`py-2 px-2.5 text-right font-semibold ${getDiffPolarityClass(
                ptsDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(ptsDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-semibold ${getDiffPolarityClass(
                ptsPerTsaDiff,
                'positive'
              )}`}
            >
              {ptsPerTsaDiff !== null ? formatSignedDecimal(ptsPerTsaDiff, 2) : '–'}
            </td>
            <td className="py-2 px-2.5 text-right text-slate-300">
              {formatSignedDecimal(tsaDiff, 1)}
            </td>
            <td
              className={`py-2 px-2.5 text-right whitespace-nowrap ${getDiffPolarityClass(
                fgmDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(fgmDiff)} / {formatSignedInt(fgaDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                fgPct.diff,
                'positive'
              )}`}
            >
              {fgPct.text}
            </td>
            <td
              className={`py-2 px-2.5 text-right whitespace-nowrap ${getDiffPolarityClass(
                fg2mDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(fg2mDiff)} / {formatSignedInt(fg2aDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                fg2Pct.diff,
                'positive'
              )}`}
            >
              {fg2Pct.text}
            </td>
            <td
              className={`py-2 px-2.5 text-right whitespace-nowrap ${getDiffPolarityClass(
                fg3mDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(fg3mDiff)} / {formatSignedInt(fg3aDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                fg3Pct.diff,
                'positive'
              )}`}
            >
              {fg3Pct.text}
            </td>
            <td
              className={`py-2 px-2.5 text-right whitespace-nowrap ${getDiffPolarityClass(
                ftmDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(ftmDiff)} / {formatSignedInt(ftaDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                ftPct.diff,
                'positive'
              )}`}
            >
              {ftPct.text}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(orebDiff, 'positive')}`}>
              {formatSignedInt(orebDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(drebDiff, 'positive')}`}>
              {formatSignedInt(drebDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                rebDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(rebDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(astDiff, 'positive')}`}>
              {formatSignedInt(astDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(stlDiff, 'positive')}`}>
              {formatSignedInt(stlDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(blkDiff, 'positive')}`}>
              {formatSignedInt(blkDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(tovDiff, 'negative')}`}>
              {formatSignedInt(tovDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(pfDiff, 'negative')}`}>
              {formatSignedInt(pfDiff)}
            </td>
            <td className={`py-2 px-2.5 text-right ${getDiffPolarityClass(fdDiff, 'positive')}`}>
              {formatSignedInt(fdDiff)}
            </td>
            <td
              className={`py-2 px-2.5 text-right font-medium ${getDiffPolarityClass(
                pirDiff,
                'positive'
              )}`}
            >
              {formatSignedInt(pirDiff)}
            </td>
            {visibleCustomStats.map((cs) => {
              const diff = (primary.customCounts[cs.id] || 0) - (opponent.customCounts[cs.id] || 0);
              const polarity =
                cs.category === 'positive'
                  ? 'positive'
                  : cs.category === 'negative'
                  ? 'negative'
                  : 'neutral';
              return (
                <td
                  key={cs.id}
                  className={`py-2 px-2.5 text-right ${getDiffPolarityClass(diff, polarity)}`}
                >
                  {formatSignedInt(diff)}
                </td>
              );
            })}
          </>
        )}
        {hasPlayerRows && (
          <>
            <td className="py-2 px-2.5 text-right text-slate-500">–</td>
            <td className="py-2 px-2.5 text-right text-slate-500">–</td>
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
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: teamColor }}
          />
          <h3 className="text-sm font-semibold font-display text-slate-100">{teamName}</h3>
          {opponentComparison ? (
            <>
              <span className="text-xs text-slate-500">vs.</span>
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: opponentComparison.teamColor }}
              />
              <span className="text-sm font-semibold font-display text-slate-200">
                {opponentComparison.teamName}
              </span>
            </>
          ) : (
            <span className="text-xs text-slate-400">
              ·{' '}
              {manualMode
                ? 'Direkt erfasst'
                : trackingMode === 'team_only'
                ? 'Nur Team-Statistik'
                : 'Einzelspieler-Statistik'}
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums text-sm font-bold text-slate-100">
          {opponentComparison
            ? `${totals.pts} : ${opponentComparison.totals.pts} PTS`
            : `${totals.pts} PTS`}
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
              {renderSortHeader('name', hasPlayerRows ? 'Spieler' : 'Team / Vergleich', {
                align: 'left',
                stickyLeft: true,
              })}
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
                  {renderSortHeader('ptsPerTsa', 'PKT/TSA', {
                    title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                  })}
                  {renderSortHeader('tsa', 'TSA', {
                    title: 'True Shooting Attempts (FGA + 0,44 × FTA)',
                  })}
                  {renderSortHeader('fgm', 'FG', { title: 'Feldwürfe gesamt (Treffer-Versuche)' })}
                  {renderSortHeader('fgPct', 'FG%', { title: 'Feldwurfquote gesamt' })}
                  {renderSortHeader('fg2m', '2P', { title: '2-Punkte-Würfe (2er: Treffer-Versuche)' })}
                  {renderSortHeader('fg2Pct', '2P%', { title: 'Zweierquote (2er%)' })}
                  {renderSortHeader('fg3m', '3P', { title: '3-Punkte-Würfe (3er: Treffer-Versuche)' })}
                  {renderSortHeader('fg3Pct', '3P%', { title: 'Dreierquote (3er%)' })}
                  {renderSortHeader('ftm', 'FT', { title: 'Freiwürfe' })}
                  {renderSortHeader('ftPct', 'FT%', { title: 'Freiwurfquote' })}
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
            {rows.length === 0 && !opponentComparison ? (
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
                {displayRows.map((r) => renderRow(r, { variant: 'normal' }))}
                {renderRow(totals, {
                  variant: 'total',
                  rowSide: teamSide,
                  dotColor: opponentComparison ? teamColor : undefined,
                })}
                {opponentComparison && (
                  <>
                    {renderRow(opponentComparison.totals, {
                      variant: 'opponentTotal',
                      rowSide: opponentComparison.teamSide,
                      dotColor: opponentComparison.teamColor,
                      labelOverride: `${opponentComparison.teamName} Gesamt`,
                      advOverride: oppComparisonAdvanced ?? undefined,
                    })}
                    {renderDiffRow(totals, opponentComparison.totals)}
                  </>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});

BoxScoreTable.displayName = 'BoxScoreTable';
