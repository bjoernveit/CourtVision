import React, { useState } from 'react';
import { AlertCircle, Check, Clock, X } from 'lucide-react';
import type {
  BoxScoreRow,
  Game,
  TimelineOfficialStatsMap,
} from '../types/basketball';
import {
  clampMinutesSec,
  clampPlusMinus,
  formatMinutesSec,
} from '../lib/validation';
import { MinutesInput } from './MinutesInput';

interface TimelineOfficialStatsEditorProps {
  game: Game;
  homeRows: BoxScoreRow[];
  awayRows: BoxScoreRow[];
  onSave: (stats: TimelineOfficialStatsMap) => Promise<void>;
  onCancel: () => void;
}

function buildInitialSideState(
  rows: BoxScoreRow[],
  existing?: Record<string, { minutesSec: number; plusMinus: number }>
): Record<string, { minutesSec: number; plusMinus: number }> {
  const out: Record<string, { minutesSec: number; plusMinus: number }> = {};
  for (const r of rows) {
    if (r.isTeamRow) continue;
    const src = existing?.[r.rowKey];
    out[r.rowKey] = {
      minutesSec: clampMinutesSec(src?.minutesSec ?? r.minutesSec),
      plusMinus: clampPlusMinus(src?.plusMinus ?? r.plusMinus),
    };
  }
  return out;
}

export const TimelineOfficialStatsEditor: React.FC<
  TimelineOfficialStatsEditorProps
> = ({ game, homeRows, awayRows, onSave, onCancel }) => {
  const [homeMap, setHomeMap] = useState<
    Record<string, { minutesSec: number; plusMinus: number }>
  >(() => buildInitialSideState(homeRows, game.timelineOfficialStats?.home));
  const [awayMap, setAwayMap] = useState<
    Record<string, { minutesSec: number; plusMinus: number }>
  >(() => buildInitialSideState(awayRows, game.timelineOfficialStats?.away));
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const updateRowValue = (
    side: 'home' | 'away',
    rowKey: string,
    patch: Partial<{ minutesSec: number; plusMinus: number }>
  ) => {
    const setter = side === 'home' ? setHomeMap : setAwayMap;
    setter((prev) => ({
      ...prev,
      [rowKey]: {
        minutesSec: prev[rowKey]?.minutesSec ?? 0,
        plusMinus: prev[rowKey]?.plusMinus ?? 0,
        ...patch,
      },
    }));
  };

  const handleSave = async () => {
    setErrorMsg('');
    setSaving(true);
    try {
      await onSave({ home: homeMap, away: awayMap });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Spielminuten und +/- konnten nicht gespeichert werden.'
      );
    } finally {
      setSaving(false);
    }
  };

  const renderSidePanel = (
    side: 'home' | 'away',
    teamName: string,
    teamColor: string,
    rows: BoxScoreRow[],
    sideMap: Record<string, { minutesSec: number; plusMinus: number }>
  ) => {
    const playerRows = rows.filter((r) => !r.isTeamRow);
    const totalMinutesSec = playerRows.reduce(
      (sum, r) => sum + (sideMap[r.rowKey]?.minutesSec ?? 0),
      0
    );

    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: teamColor }}
            />
            <h3 className="text-sm font-semibold font-display text-slate-100">
              {teamName}
            </h3>
          </div>
          {playerRows.length > 0 && (
            <div className="text-xs font-mono tabular-nums text-slate-300">
              Gesamt MIN: {formatMinutesSec(totalMinutesSec)}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          {playerRows.length === 0 ? (
            <div className="py-6 px-4 text-center text-xs text-slate-500">
              Reine Team-Erfassung – Spielminuten und +/- werden nur für Einzelspieler erfasst.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  <th className="py-2 px-3">Spieler</th>
                  <th className="py-2 px-3 text-right font-mono">PTS</th>
                  <th
                    className="py-2 px-3 text-right font-mono"
                    title="Gespielte Minuten (z. B. 24:30 oder 25)"
                  >
                    MIN (MM:SS)
                  </th>
                  <th
                    className="py-2 px-3 text-right font-mono"
                    title="Offizielles Plus/Minus (+/-)"
                  >
                    +/-
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {playerRows.map((r) => {
                  const val = sideMap[r.rowKey] || {
                    minutesSec: r.minutesSec,
                    plusMinus: r.plusMinus,
                  };
                  return (
                    <tr key={r.rowKey} className="hover:bg-slate-800/30">
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-xs text-slate-400 w-6">
                            {r.jerseyNumber && r.jerseyNumber !== '–'
                              ? `#${r.jerseyNumber}`
                              : '–'}
                          </span>
                          <span className="text-xs font-medium text-slate-100">
                            {r.displayName}
                          </span>
                          {r.position && r.position !== '–' && (
                            <span className="text-[11px] text-slate-500">
                              {r.position}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-xs font-semibold text-orange-400">
                        {r.pts}
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        <MinutesInput
                          valueSec={val.minutesSec}
                          onChangeSec={(sec) =>
                            updateRowValue(side, r.rowKey, { minutesSec: sec })
                          }
                          className="w-20 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-right font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        />
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        <input
                          type="number"
                          min={-200}
                          max={200}
                          value={val.plusMinus}
                          onChange={(e) =>
                            updateRowValue(side, r.rowKey, {
                              plusMinus:
                                e.target.value === ''
                                  ? 0
                                  : clampPlusMinus(e.target.value),
                            })
                          }
                          className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-right font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-orange-500/35 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <Clock className="w-4 h-4 text-orange-400 shrink-0" />
          <span>
            Offizielle Spielminuten (z. B. <span className="font-mono text-slate-100">24:30</span> oder <span className="font-mono text-slate-100">25</span>) und +/- für Spieler in der Timeline-Auswertung eintragen.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            <span>Abbrechen</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Speichere...' : 'MIN & +/- speichern'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-500/10 border border-rose-500/40 rounded-lg px-3.5 py-2.5 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderSidePanel(
          'home',
          game.homeTeamName,
          game.homeTeamColor,
          homeRows,
          homeMap
        )}
        {renderSidePanel(
          'away',
          game.awayTeamName,
          game.awayTeamColor,
          awayRows,
          awayMap
        )}
      </div>
    </div>
  );
};
