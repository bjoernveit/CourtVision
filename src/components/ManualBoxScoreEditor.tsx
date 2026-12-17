import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  BoxScoreRow,
  CustomStat,
  Game,
  GameEvent,
  ManualBoxScoreEntry,
  Player,
} from '../types/basketball';
import {
  boxScoreRowToManualEntry,
  computeBoxScore,
  formatPtsPerTsa,
  formatTsa,
  getPtsPerTsaColor,
  hasAnyBoxScoreStat,
  manualEntryToBoxScoreRow,
} from '../lib/stats';
import {
  clampMinutesSec,
  clampPlusMinus,
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
  formatMinutesSec,
  MANUAL_BOX_ROWS_MAX,
} from '../lib/validation';
import { getLastManualBoxRuleDiagnosis } from '../lib/firestoreService';
import { MinutesInput } from './MinutesInput';

interface ManualBoxScoreEditorProps {
  game: Game;
  events: GameEvent[];
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
  onSave: (
    homeEntries: ManualBoxScoreEntry[],
    awayEntries: ManualBoxScoreEntry[]
  ) => Promise<void>;
  onCancel: () => void;
}

function createBlankPlayerEntry(player: Player): ManualBoxScoreEntry {
  return {
    rowKey: player.id,
    playerId: player.id,
    displayName: player.name,
    jerseyNumber: player.jerseyNumber || '',
    position: player.position || '',
    isTeamRow: false,
    minutesSec: 0,
    plusMinus: 0,
    fg2m: 0,
    fg2a: 0,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    oreb: 0,
    dreb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    fd: 0,
    customCounts: {},
  };
}

function createBlankTeamEntry(
  side: 'home' | 'away',
  teamName: string,
  existingKeys: string[]
): ManualBoxScoreEntry {
  const baseKey = `team_${side}`;
  let rowKey = baseKey;
  let counter = 2;
  while (existingKeys.includes(rowKey)) {
    rowKey = `${baseKey}_${counter}`;
    counter += 1;
  }
  return {
    rowKey,
    playerId: null,
    displayName: `${teamName} (Team)`,
    jerseyNumber: 'TM',
    position: '',
    isTeamRow: true,
    minutesSec: 0,
    plusMinus: 0,
    fg2m: 0,
    fg2a: 0,
    fg3m: 0,
    fg3a: 0,
    ftm: 0,
    fta: 0,
    oreb: 0,
    dreb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    fd: 0,
    customCounts: {},
  };
}

function buildInitialSideEntries(
  side: 'home' | 'away',
  game: Game,
  events: GameEvent[],
  playersById: Map<string, Player>,
  customStats: CustomStat[]
): ManualBoxScoreEntry[] {
  const existing =
    side === 'home' ? game.manualHomeBoxScore : game.manualAwayBoxScore;
  if (existing && existing.length > 0) {
    return existing.map((entry) => ({
      ...entry,
      customCounts: { ...(entry.customCounts || {}) },
    }));
  }

  // If game has timeline events with stats on this side, pre-populate from timeline
  const timelineGame: Game = { ...game, manualBoxScore: false };
  const timelineBox = computeBoxScore(
    events,
    side,
    playersById,
    timelineGame,
    customStats
  );
  if (hasAnyBoxScoreStat(timelineBox.totals) && timelineBox.rows.length > 0) {
    return timelineBox.rows
      .slice(0, MANUAL_BOX_ROWS_MAX)
      .map(boxScoreRowToManualEntry);
  }

  const trackingMode =
    side === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
  const rosterIds = side === 'home' ? game.homePlayerIds : game.awayPlayerIds;
  const teamName = side === 'home' ? game.homeTeamName : game.awayTeamName;

  if (trackingMode === 'team_only') {
    return [createBlankTeamEntry(side, teamName, [])];
  }

  const rosterEntries: ManualBoxScoreEntry[] = [];
  for (const pid of rosterIds) {
    const p = playersById.get(pid);
    if (p) rosterEntries.push(createBlankPlayerEntry(p));
  }

  if (rosterEntries.length > 0) {
    return rosterEntries.slice(0, MANUAL_BOX_ROWS_MAX);
  }

  return [createBlankTeamEntry(side, teamName, [])];
}

function normalizeEntriesForSave(
  entries: ManualBoxScoreEntry[]
): ManualBoxScoreEntry[] {
  return entries.slice(0, MANUAL_BOX_ROWS_MAX).map((e) => {
    const fg2m = Math.max(0, Math.round(e.fg2m || 0));
    const fg2a = Math.max(fg2m, Math.round(e.fg2a || 0));
    const fg3m = Math.max(0, Math.round(e.fg3m || 0));
    const fg3a = Math.max(fg3m, Math.round(e.fg3a || 0));
    const ftm = Math.max(0, Math.round(e.ftm || 0));
    const fta = Math.max(ftm, Math.round(e.fta || 0));
    return {
      ...e,
      minutesSec: e.isTeamRow ? 0 : clampMinutesSec(e.minutesSec),
      plusMinus: e.isTeamRow ? 0 : clampPlusMinus(e.plusMinus),
      fg2m,
      fg2a,
      fg3m,
      fg3a,
      ftm,
      fta,
      oreb: Math.max(0, Math.round(e.oreb || 0)),
      dreb: Math.max(0, Math.round(e.dreb || 0)),
      ast: Math.max(0, Math.round(e.ast || 0)),
      stl: Math.max(0, Math.round(e.stl || 0)),
      blk: Math.max(0, Math.round(e.blk || 0)),
      tov: Math.max(0, Math.round(e.tov || 0)),
      pf: Math.max(0, Math.round(e.pf || 0)),
      fd: Math.max(0, Math.round(e.fd || 0)),
    };
  });
}

type NumericFieldKey =
  | 'fg2m'
  | 'fg2a'
  | 'fg3m'
  | 'fg3a'
  | 'ftm'
  | 'fta'
  | 'oreb'
  | 'dreb'
  | 'ast'
  | 'stl'
  | 'blk'
  | 'tov'
  | 'pf'
  | 'fd';

export const ManualBoxScoreEditor: React.FC<ManualBoxScoreEditorProps> = ({
  game,
  events,
  playersById,
  customStats,
  tsaThresholds = DEFAULT_PTS_PER_TSA_THRESHOLDS,
  tsaColors = DEFAULT_PTS_PER_TSA_COLORS,
  onSave,
  onCancel,
}) => {
  const [homeEntries, setHomeEntries] = useState<ManualBoxScoreEntry[]>(() =>
    buildInitialSideEntries('home', game, events, playersById, customStats)
  );
  const [awayEntries, setAwayEntries] = useState<ManualBoxScoreEntry[]>(() =>
    buildInitialSideEntries('away', game, events, playersById, customStats)
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [diagMsg, setDiagMsg] = useState('');

  const visibleCustomStats = useMemo(
    () => customStats.filter((c) => c.includeInBoxScore),
    [customStats]
  );

  const allPlayersSorted = useMemo(
    () =>
      Array.from(playersById.values()).sort((a, b) =>
        a.name.localeCompare(b.name, 'de')
      ),
    [playersById]
  );

  const homeHasTimelineEvents = useMemo(
    () => events.some((ev) => ev.teamSide === 'home'),
    [events]
  );
  const awayHasTimelineEvents = useMemo(
    () => events.some((ev) => ev.teamSide === 'away'),
    [events]
  );

  const updateField = (
    side: 'home' | 'away',
    rowKey: string,
    field: NumericFieldKey,
    rawValue: string
  ) => {
    const parsed = rawValue === '' ? 0 : Math.max(0, Math.floor(Number(rawValue) || 0));
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;

    setter((prev) =>
      prev.map((entry) => {
        if (entry.rowKey !== rowKey) return entry;
        const next = { ...entry, [field]: parsed };
        if (field === 'fg2m') next.fg2a = Math.max(next.fg2a, parsed);
        if (field === 'fg3m') next.fg3a = Math.max(next.fg3a, parsed);
        if (field === 'ftm') next.fta = Math.max(next.fta, parsed);
        return next;
      })
    );
  };

  const updateMinutesSec = (
    side: 'home' | 'away',
    rowKey: string,
    minutesSec: number
  ) => {
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) =>
      prev.map((entry) =>
        entry.rowKey === rowKey
          ? { ...entry, minutesSec: clampMinutesSec(minutesSec) }
          : entry
      )
    );
  };

  const updatePlusMinus = (
    side: 'home' | 'away',
    rowKey: string,
    rawValue: string
  ) => {
    const parsed = rawValue === '' ? 0 : clampPlusMinus(rawValue);
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) =>
      prev.map((entry) =>
        entry.rowKey === rowKey ? { ...entry, plusMinus: parsed } : entry
      )
    );
  };

  const clampAttemptsOnBlur = (side: 'home' | 'away', rowKey: string) => {
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) =>
      prev.map((entry) => {
        if (entry.rowKey !== rowKey) return entry;
        return {
          ...entry,
          fg2a: Math.max(entry.fg2a, entry.fg2m),
          fg3a: Math.max(entry.fg3a, entry.fg3m),
          fta: Math.max(entry.fta, entry.ftm),
        };
      })
    );
  };

  const updateCustomCount = (
    side: 'home' | 'away',
    rowKey: string,
    customStatId: string,
    rawValue: string
  ) => {
    const parsed = rawValue === '' ? 0 : Math.max(0, Math.floor(Number(rawValue) || 0));
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) =>
      prev.map((entry) => {
        if (entry.rowKey !== rowKey) return entry;
        return {
          ...entry,
          customCounts: {
            ...entry.customCounts,
            [customStatId]: parsed,
          },
        };
      })
    );
  };

  const addPlayerRow = (side: 'home' | 'away', playerId: string) => {
    if (!playerId) return;
    const player = playersById.get(playerId);
    if (!player) return;
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) => {
      if (prev.length >= MANUAL_BOX_ROWS_MAX) return prev;
      if (prev.some((e) => e.playerId === playerId && !e.isTeamRow)) return prev;
      return [...prev, createBlankPlayerEntry(player)];
    });
  };

  const addTeamRow = (side: 'home' | 'away') => {
    const teamName = side === 'home' ? game.homeTeamName : game.awayTeamName;
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) => {
      if (prev.length >= MANUAL_BOX_ROWS_MAX) return prev;
      const keys = prev.map((e) => e.rowKey);
      return [...prev, createBlankTeamEntry(side, teamName, keys)];
    });
  };

  const removeRow = (side: 'home' | 'away', rowKey: string) => {
    const setter = side === 'home' ? setHomeEntries : setAwayEntries;
    setter((prev) => prev.filter((e) => e.rowKey !== rowKey));
  };

  const importFromTimeline = (side: 'home' | 'away') => {
    const timelineGame: Game = { ...game, manualBoxScore: false };
    const box = computeBoxScore(events, side, playersById, timelineGame, customStats);
    const converted = box.rows
      .slice(0, MANUAL_BOX_ROWS_MAX)
      .map(boxScoreRowToManualEntry);
    if (side === 'home') setHomeEntries(converted);
    else setAwayEntries(converted);
  };

  const handleSave = async () => {
    setErrorMsg('');
    setDiagMsg('');
    setSaving(true);
    try {
      await onSave(
        normalizeEntriesForSave(homeEntries),
        normalizeEntriesForSave(awayEntries)
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Box Score konnte nicht gespeichert werden.'
      );
      setDiagMsg(getLastManualBoxRuleDiagnosis());
    } finally {
      setSaving(false);
    }
  };

  const computeSummary = (entries: ManualBoxScoreEntry[]) => {
    const rows = entries.map((e) =>
      manualEntryToBoxScoreRow(e, customStats, playersById)
    );
    const total: BoxScoreRow = {
      rowKey: 'total',
      playerId: null,
      displayName: 'Gesamt',
      jerseyNumber: '',
      position: '',
      isTeamRow: true,
      minutesSec: 0,
      plusMinus: 0,
      pts: 0,
      fgm: 0,
      fga: 0,
      fg2m: 0,
      fg2a: 0,
      fg3m: 0,
      fg3a: 0,
      ftm: 0,
      fta: 0,
      oreb: 0,
      dreb: 0,
      reb: 0,
      ast: 0,
      stl: 0,
      blk: 0,
      tov: 0,
      pf: 0,
      fd: 0,
      pir: 0,
      tsa: 0,
      ptsPerTsa: null,
      customCounts: {},
    };

    for (const r of rows) {
      if (!r.isTeamRow) {
        total.minutesSec += r.minutesSec;
      }
      total.pts += r.pts;
      total.fgm += r.fgm;
      total.fga += r.fga;
      total.fg2m += r.fg2m;
      total.fg2a += r.fg2a;
      total.fg3m += r.fg3m;
      total.fg3a += r.fg3a;
      total.ftm += r.ftm;
      total.fta += r.fta;
      total.oreb += r.oreb;
      total.dreb += r.dreb;
      total.reb += r.reb;
      total.ast += r.ast;
      total.stl += r.stl;
      total.blk += r.blk;
      total.tov += r.tov;
      total.pf += r.pf;
      total.fd += r.fd;
      total.pir += r.pir;
      for (const [csId, count] of Object.entries(r.customCounts)) {
        total.customCounts[csId] = (total.customCounts[csId] || 0) + count;
      }
    }
    total.tsa = Number((total.fga + 0.44 * total.fta).toFixed(2));
    total.ptsPerTsa =
      total.tsa > 0 ? Number((total.pts / total.tsa).toFixed(2)) : null;

    return { rows, total };
  };

  const homeSummary = useMemo(
    () => computeSummary(homeEntries),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [homeEntries, customStats, playersById]
  );
  const awaySummary = useMemo(
    () => computeSummary(awayEntries),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [awayEntries, customStats, playersById]
  );

  const renderSideTable = (
    side: 'home' | 'away',
    teamName: string,
    teamColor: string,
    entries: ManualBoxScoreEntry[],
    hasTimelineEvents: boolean,
    summary: { rows: BoxScoreRow[]; total: BoxScoreRow }
  ) => {
    const { rows, total } = summary;
    const hasPlayerRows = entries.some((e) => !e.isTeamRow);
    const usedPlayerIds = new Set(
      entries.filter((e) => !e.isTeamRow && e.playerId).map((e) => e.playerId!)
    );
    const availablePlayers = allPlayersSorted.filter(
      (p) => !usedPlayerIds.has(p.id)
    );

    const inputClass =
      'w-12 bg-slate-950 border border-slate-800 rounded px-1 py-1 text-right font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-orange-500';

    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: teamColor }}
            />
            <h3 className="text-sm font-semibold font-display text-slate-100">
              {teamName}
            </h3>
            <span className="font-mono tabular-nums text-xs font-bold text-orange-400">
              {total.pts} PTS
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasTimelineEvents && (
              <button
                type="button"
                onClick={() => importFromTimeline(side)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 transition-colors"
                title="Aktuelle Werte aus der Video-Zeitleiste als Vorlage laden"
              >
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>Aus Zeitleiste übernehmen</span>
              </button>
            )}

            {availablePlayers.length > 0 && entries.length < MANUAL_BOX_ROWS_MAX && (
              <select
                value=""
                onChange={(e) => addPlayerRow(side, e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="">+ Spieler hinzufügen...</option>
                {availablePlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.jerseyNumber ? `#${p.jerseyNumber} ` : ''}
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {entries.length < MANUAL_BOX_ROWS_MAX && (
              <button
                type="button"
                onClick={() => addTeamRow(side)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 inline-flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Team-Zeile</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                <th className="py-2 px-3 sticky left-0 bg-slate-950/95 whitespace-nowrap">
                  Spieler
                </th>
                <th className="py-2 px-2 text-right font-mono">PTS</th>
                <th className="py-2 px-1.5 text-right font-mono text-slate-400" title="Feldwürfe gesamt (2PM+3PM - 2PA+3PA)">
                  FG
                </th>
                <th className="py-2 px-1.5 text-right font-mono" title="2-Punkte Treffer">
                  2PM
                </th>
                <th className="py-2 px-1.5 text-right font-mono" title="2-Punkte Versuche">
                  2PA
                </th>
                <th className="py-2 px-1.5 text-right font-mono" title="3-Punkte Treffer">
                  3PM
                </th>
                <th className="py-2 px-1.5 text-right font-mono" title="3-Punkte Versuche">
                  3PA
                </th>
                <th className="py-2 px-1.5 text-right font-mono" title="Freiwürfe Treffer">
                  FTM
                </th>
                <th className="py-2 px-1.5 text-right font-mono" title="Freiwürfe Versuche">
                  FTA
                </th>
                <th className="py-2 px-2 text-right font-mono">TSA</th>
                <th className="py-2 px-2 text-right font-mono whitespace-nowrap">
                  PKT/TSA
                </th>
                <th className="py-2 px-1.5 text-right font-mono">OR</th>
                <th className="py-2 px-1.5 text-right font-mono">DR</th>
                <th className="py-2 px-2 text-right font-mono">REB</th>
                <th className="py-2 px-1.5 text-right font-mono">AST</th>
                <th className="py-2 px-1.5 text-right font-mono">STL</th>
                <th className="py-2 px-1.5 text-right font-mono">BLK</th>
                <th className="py-2 px-1.5 text-right font-mono">TOV</th>
                <th className="py-2 px-1.5 text-right font-mono">PF</th>
                <th className="py-2 px-1.5 text-right font-mono">FD</th>
                <th className="py-2 px-2 text-right font-mono">EFF</th>
                {visibleCustomStats.map((cs) => (
                  <th
                    key={cs.id}
                    title={cs.label}
                    className="py-2 px-1.5 text-right font-mono whitespace-nowrap"
                  >
                    {cs.code}
                  </th>
                ))}
                {hasPlayerRows && (
                  <>
                    <th className="py-2 px-1.5 text-right font-mono" title="Gespielte Minuten (MM:SS oder Minuten)">
                      MIN
                    </th>
                    <th className="py-2 px-1.5 text-right font-mono" title="Plus/Minus (+/-)">
                      +/-
                    </th>
                  </>
                )}
                <th className="py-2 px-2 text-right font-mono" />
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td
                    colSpan={(hasPlayerRows ? 24 : 22) + visibleCustomStats.length}
                    className="py-6 text-center text-xs text-slate-500"
                  >
                    Keine Zeilen vorhanden. Füge Spieler oder eine Team-Zeile hinzu.
                  </td>
                </tr>
              ) : (
                entries.map((entry, idx) => {
                  const computed = rows[idx];
                  const fg2Mismatch = entry.fg2a < entry.fg2m;
                  const fg3Mismatch = entry.fg3a < entry.fg3m;
                  const ftMismatch = entry.fta < entry.ftm;

                  return (
                    <tr
                      key={entry.rowKey}
                      className="border-b border-slate-800/70 hover:bg-slate-800/30"
                    >
                      <td className="py-1.5 px-3 sticky left-0 bg-slate-900 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-xs text-slate-400 w-6">
                            {entry.isTeamRow
                              ? 'TM'
                              : computed.jerseyNumber && computed.jerseyNumber !== '–'
                              ? `#${computed.jerseyNumber}`
                              : '–'}
                          </span>
                          <span className="text-xs font-medium text-slate-100">
                            {computed.displayName}
                          </span>
                        </div>
                      </td>

                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-xs font-semibold text-orange-400">
                        {computed.pts}
                      </td>

                      <td className="py-1.5 px-1.5 text-right font-mono tabular-nums text-xs text-slate-300">
                        {computed.fgm}-{computed.fga}
                      </td>

                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.fg2m}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'fg2m', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.fg2a}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'fg2a', e.target.value)
                          }
                          onBlur={() => clampAttemptsOnBlur(side, entry.rowKey)}
                          className={`${inputClass} ${
                            fg2Mismatch ? 'border-rose-500 text-rose-300' : ''
                          }`}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.fg3m}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'fg3m', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.fg3a}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'fg3a', e.target.value)
                          }
                          onBlur={() => clampAttemptsOnBlur(side, entry.rowKey)}
                          className={`${inputClass} ${
                            fg3Mismatch ? 'border-rose-500 text-rose-300' : ''
                          }`}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.ftm}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'ftm', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.fta}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'fta', e.target.value)
                          }
                          onBlur={() => clampAttemptsOnBlur(side, entry.rowKey)}
                          className={`${inputClass} ${
                            ftMismatch ? 'border-rose-500 text-rose-300' : ''
                          }`}
                        />
                      </td>

                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-xs text-slate-300">
                        {formatTsa(computed.tsa)}
                      </td>
                      <td
                        className="py-1.5 px-2 text-right font-mono tabular-nums text-xs font-semibold text-slate-500"
                        style={
                          computed.ptsPerTsa !== null
                            ? {
                                color: getPtsPerTsaColor(
                                  computed.ptsPerTsa,
                                  tsaThresholds,
                                  tsaColors
                                ),
                              }
                            : undefined
                        }
                      >
                        {formatPtsPerTsa(computed.ptsPerTsa)}
                      </td>

                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.oreb}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'oreb', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.dreb}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'dreb', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>

                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-xs font-medium text-slate-200">
                        {computed.reb}
                      </td>

                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.ast}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'ast', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.stl}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'stl', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.blk}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'blk', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.tov}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'tov', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.pf}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'pf', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>
                      <td className="py-1.5 px-1">
                        <input
                          type="number"
                          min={0}
                          value={entry.fd}
                          onChange={(e) =>
                            updateField(side, entry.rowKey, 'fd', e.target.value)
                          }
                          className={inputClass}
                        />
                      </td>

                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-xs font-medium text-emerald-400">
                        {computed.pir}
                      </td>

                      {visibleCustomStats.map((cs) => (
                        <td key={cs.id} className="py-1.5 px-1">
                          <input
                            type="number"
                            min={0}
                            value={entry.customCounts?.[cs.id] ?? 0}
                            onChange={(e) =>
                              updateCustomCount(
                                side,
                                entry.rowKey,
                                cs.id,
                                e.target.value
                              )
                            }
                            className={inputClass}
                          />
                        </td>
                      ))}

                      {hasPlayerRows &&
                        (entry.isTeamRow ? (
                          <>
                            <td className="py-1.5 px-1 text-right font-mono text-xs text-slate-600">
                              –
                            </td>
                            <td className="py-1.5 px-1 text-right font-mono text-xs text-slate-600">
                              –
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-1.5 px-1">
                              <MinutesInput
                                valueSec={entry.minutesSec ?? 0}
                                onChangeSec={(sec) =>
                                  updateMinutesSec(side, entry.rowKey, sec)
                                }
                                className="w-16 bg-slate-950 border border-slate-800 rounded px-1.5 py-1 text-right font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                              />
                            </td>
                            <td className="py-1.5 px-1">
                              <input
                                type="number"
                                min={-200}
                                max={200}
                                value={entry.plusMinus ?? 0}
                                onChange={(e) =>
                                  updatePlusMinus(side, entry.rowKey, e.target.value)
                                }
                                className={inputClass}
                              />
                            </td>
                          </>
                        ))}

                      <td className="py-1.5 px-2 text-right">
                        <button
                          type="button"
                          onClick={() => removeRow(side, entry.rowKey)}
                          title="Zeile entfernen"
                          className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}

              {entries.length > 0 && (
                <tr className="bg-slate-950/80 font-semibold text-slate-100 text-xs font-mono tabular-nums">
                  <td className="py-2 px-3 sticky left-0 bg-slate-950 font-sans">
                    Gesamt
                  </td>
                  <td className="py-2 px-2 text-right text-orange-400">
                    {total.pts}
                  </td>
                  <td className="py-2 px-1.5 text-right text-slate-200">
                    {total.fgm}-{total.fga}
                  </td>
                  <td className="py-2 px-1.5 text-right">{total.fg2m}</td>
                  <td className="py-2 px-1.5 text-right">{total.fg2a}</td>
                  <td className="py-2 px-1.5 text-right">{total.fg3m}</td>
                  <td className="py-2 px-1.5 text-right">{total.fg3a}</td>
                  <td className="py-2 px-1.5 text-right">{total.ftm}</td>
                  <td className="py-2 px-1.5 text-right">{total.fta}</td>
                  <td className="py-2 px-2 text-right">{formatTsa(total.tsa)}</td>
                  <td
                    className="py-2 px-2 text-right"
                    style={
                      total.ptsPerTsa !== null
                        ? {
                            color: getPtsPerTsaColor(
                              total.ptsPerTsa,
                              tsaThresholds,
                              tsaColors
                            ),
                          }
                        : undefined
                    }
                  >
                    {formatPtsPerTsa(total.ptsPerTsa)}
                  </td>
                  <td className="py-2 px-1.5 text-right">{total.oreb}</td>
                  <td className="py-2 px-1.5 text-right">{total.dreb}</td>
                  <td className="py-2 px-2 text-right">{total.reb}</td>
                  <td className="py-2 px-1.5 text-right">{total.ast}</td>
                  <td className="py-2 px-1.5 text-right">{total.stl}</td>
                  <td className="py-2 px-1.5 text-right">{total.blk}</td>
                  <td className="py-2 px-1.5 text-right text-rose-300">
                    {total.tov}
                  </td>
                  <td className="py-2 px-1.5 text-right">{total.pf}</td>
                  <td className="py-2 px-1.5 text-right text-emerald-300">
                    {total.fd}
                  </td>
                  <td className="py-2 px-2 text-right text-emerald-400">
                    {total.pir}
                  </td>
                  {visibleCustomStats.map((cs) => (
                    <td key={cs.id} className="py-2 px-1.5 text-right">
                      {total.customCounts[cs.id] || 0}
                    </td>
                  ))}
                  {hasPlayerRows && (
                    <>
                      <td className="py-2 px-1.5 text-right text-slate-300">
                        {formatMinutesSec(total.minutesSec)}
                      </td>
                      <td className="py-2 px-1.5 text-right text-slate-500">
                        –
                      </td>
                    </>
                  )}
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-orange-500/35 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <Users className="w-4 h-4 text-orange-400 shrink-0" />
          <span>
            Direkte Box-Score-Erfassung: Punkte, FG, TSA, PKT/TSA, REB und EFF werden automatisch berechnet.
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
            <span>{saving ? 'Speichere...' : 'Box Score speichern'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-500/10 border border-rose-500/40 rounded-lg px-3.5 py-2.5 text-xs text-rose-300 space-y-1">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-all">{errorMsg}</span>
          </div>
          {diagMsg && (
            <div className="pl-6 text-[11px] text-rose-200/90 font-mono break-all">
              Diagnose: {diagMsg}
            </div>
          )}
        </div>
      )}

      {renderSideTable(
        'home',
        game.homeTeamName,
        game.homeTeamColor,
        homeEntries,
        homeHasTimelineEvents,
        homeSummary
      )}

      {renderSideTable(
        'away',
        game.awayTeamName,
        game.awayTeamColor,
        awayEntries,
        awayHasTimelineEvents,
        awaySummary
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
        >
          Abbrechen
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{saving ? 'Speichere...' : 'Box Score speichern'}</span>
        </button>
      </div>
    </div>
  );
};
