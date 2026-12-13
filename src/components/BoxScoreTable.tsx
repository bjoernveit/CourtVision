import React from 'react';
import type { BoxScoreRow, CustomStat, EventType } from '../types/basketball';
import {
  formatPct,
  formatPtsPerTsa,
  formatTsa,
  getPtsPerTsaColor,
} from '../lib/stats';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
} from '../lib/validation';

interface BoxScoreTableProps {
  teamName: string;
  teamColor: string;
  trackingMode: 'players' | 'team_only';
  rows: BoxScoreRow[];
  totals: BoxScoreRow;
  customStats: CustomStat[];
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
  manualMode?: boolean;
  onFilterByPlayer?: (playerId: string | null, eventTypes?: EventType[]) => void;
}

export const BoxScoreTable: React.FC<BoxScoreTableProps> = React.memo(({
  teamName,
  teamColor,
  trackingMode,
  rows,
  totals,
  customStats,
  tsaThresholds = DEFAULT_PTS_PER_TSA_THRESHOLDS,
  tsaColors = DEFAULT_PTS_PER_TSA_COLORS,
  manualMode = false,
  onFilterByPlayer,
}) => {
  const visibleCustomStats = customStats.filter((c) => c.includeInBoxScore);

  const renderRow = (row: BoxScoreRow, isTotal = false) => {
    const filterTarget = row.isTeamRow ? '__team__' : row.playerId;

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
      </tr>
    );
  };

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

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
              <th className="py-2 px-3 sticky left-0 bg-slate-950/90 whitespace-nowrap">Spieler</th>
              <th className="py-2 px-2.5 text-right font-mono">PTS</th>
              <th className="py-2 px-2.5 text-right font-mono">FG</th>
              <th className="py-2 px-2.5 text-right font-mono">FG%</th>
              <th className="py-2 px-2.5 text-right font-mono">3P</th>
              <th className="py-2 px-2.5 text-right font-mono">3P%</th>
              <th className="py-2 px-2.5 text-right font-mono">FT</th>
              <th className="py-2 px-2.5 text-right font-mono">FT%</th>
              <th
                className="py-2 px-2.5 text-right font-mono"
                title="True Shooting Attempts (FGA + 0,44 × FTA)"
              >
                TSA
              </th>
              <th
                className="py-2 px-2.5 text-right font-mono whitespace-nowrap"
                title="Punkte pro True Shooting Attempt (PTS / TSA)"
              >
                PKT/TSA
              </th>
              <th className="py-2 px-2.5 text-right font-mono">OR</th>
              <th className="py-2 px-2.5 text-right font-mono">DR</th>
              <th className="py-2 px-2.5 text-right font-mono">REB</th>
              <th className="py-2 px-2.5 text-right font-mono">AST</th>
              <th className="py-2 px-2.5 text-right font-mono">STL</th>
              <th className="py-2 px-2.5 text-right font-mono">BLK</th>
              <th className="py-2 px-2.5 text-right font-mono">TOV</th>
              <th className="py-2 px-2.5 text-right font-mono" title="Begangene Fouls">PF</th>
              <th className="py-2 px-2.5 text-right font-mono" title="Gezogene Fouls">FD</th>
              <th className="py-2 px-2.5 text-right font-mono">EFF</th>
              {visibleCustomStats.map((cs) => (
                <th
                  key={cs.id}
                  title={cs.label}
                  className="py-2 px-2.5 text-right font-mono whitespace-nowrap"
                >
                  {cs.code}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={20 + visibleCustomStats.length}
                  className="py-6 text-center text-xs text-slate-500"
                >
                  Noch keine Statistiken erfasst.
                </td>
              </tr>
            ) : (
              <>
                {rows.map((r) => renderRow(r, false))}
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
