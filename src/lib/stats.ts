import type {
  BoxScoreRow,
  CustomStat,
  EventFilterState,
  Game,
  GameEvent,
  ManualBoxScoreEntry,
  Player,
  Quarter,
  ShotClassification,
} from '../types/basketball';
import {
  clampMinutesSec,
  clampPlusMinus,
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
  EVENT_TYPE_LABELS,
} from './validation';

export function computeTSA(fga: number, fta: number): number {
  return Number((fga + 0.44 * fta).toFixed(2));
}

export function computePtsPerTsa(
  pts: number,
  fga: number,
  fta: number
): number | null {
  const rawTsa = fga + 0.44 * fta;
  if (rawTsa <= 0) return null;
  return Number((pts / rawTsa).toFixed(2));
}

export function formatTsa(tsa: number): string {
  return tsa.toFixed(1);
}

export function formatPtsPerTsa(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '–';
  return val.toFixed(2);
}

export function getPtsPerTsaTierIndex(
  val: number | null,
  thresholds: [number, number, number] = DEFAULT_PTS_PER_TSA_THRESHOLDS
): 0 | 1 | 2 | 3 | null {
  if (val === null || !Number.isFinite(val)) return null;
  if (val < thresholds[0]) return 0;
  if (val < thresholds[1]) return 1;
  if (val < thresholds[2]) return 2;
  return 3;
}

export function getPtsPerTsaColor(
  val: number | null,
  thresholds: [number, number, number] = DEFAULT_PTS_PER_TSA_THRESHOLDS,
  colors: [string, string, string, string] = DEFAULT_PTS_PER_TSA_COLORS
): string | undefined {
  const idx = getPtsPerTsaTierIndex(val, thresholds);
  if (idx === null) return undefined;
  return colors[idx];
}

export interface AdvancedPctStats {
  threePAr: number | null; // 3PA / FGA * 100
  astPct: number | null; // 100 * AST / (((MP / (Tm_MP / 5)) * Tm_FGM) - FGM)
  orbPct: number | null; // 100 * (ORB * (Tm_MP / 5)) / (MP * (Tm_ORB + Opp_DRB))
  drbPct: number | null; // 100 * (DRB * (Tm_MP / 5)) / (MP * (Tm_DRB + Opp_ORB))
  rebPct: number | null; // 100 * (TRB * (Tm_MP / 5)) / (MP * (Tm_TRB + Opp_TRB))
  blkPct: number | null; // 100 * (BLK * (Tm_MP / 5)) / (MP * (Opp_FGA - Opp_FG3A))
  stlPct: number | null; // 100 * (STL * (Tm_MP / 5)) / (MP * Opp_Poss)
  tovPct: number | null; // 100 * TOV / (FGA + 0.44 * FTA + TOV)
  usgPct: number | null; // 100 * ((FGA + 0.44 * FTA + TOV) * (Tm_MP / 5)) / (MP * (Tm_FGA + 0.44 * Tm_FTA + Tm_TOV))
}

export function formatAdvancedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '–';
  return `${val.toFixed(1)}%`;
}

function createEmptyRow(
  rowKey: string,
  playerId: string | null,
  displayName: string,
  jerseyNumber: string,
  position: string,
  isTeamRow: boolean
): BoxScoreRow {
  return {
    rowKey,
    playerId,
    displayName,
    jerseyNumber,
    position,
    isTeamRow,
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
}

function applyEventToRow(row: BoxScoreRow, ev: GameEvent): void {
  switch (ev.eventType) {
    case 'shot_made_2':
      row.pts += 2;
      row.fgm += 1;
      row.fga += 1;
      row.fg2m += 1;
      row.fg2a += 1;
      break;
    case 'shot_miss_2':
      row.fga += 1;
      row.fg2a += 1;
      break;
    case 'shot_made_3':
      row.pts += 3;
      row.fgm += 1;
      row.fga += 1;
      row.fg3m += 1;
      row.fg3a += 1;
      break;
    case 'shot_miss_3':
      row.fga += 1;
      row.fg3a += 1;
      break;
    case 'ft_made':
      row.pts += 1;
      row.ftm += 1;
      row.fta += 1;
      break;
    case 'ft_miss':
      row.fta += 1;
      break;
    case 'assist':
      row.ast += 1;
      break;
    case 'rebound_off':
      row.oreb += 1;
      row.reb += 1;
      break;
    case 'rebound_def':
      row.dreb += 1;
      row.reb += 1;
      break;
    case 'turnover':
      row.tov += 1;
      break;
    case 'steal':
      row.stl += 1;
      break;
    case 'block':
      row.blk += 1;
      break;
    case 'foul':
    case 'foul_offensive':
      row.pf += 1;
      break;
    case 'foul_drawn':
      row.fd += 1;
      break;
    case 'custom_stat':
      if (ev.customStatId) {
        row.customCounts[ev.customStatId] = (row.customCounts[ev.customStatId] || 0) + 1;
      }
      break;
    case 'video_tag':
      break;
  }
}

function finalizeRow(row: BoxScoreRow): BoxScoreRow {
  const missedFg = row.fga - row.fgm;
  const missedFt = row.fta - row.ftm;
  row.pir = row.pts + row.reb + row.ast + row.stl + row.blk - (missedFg + missedFt + row.tov);
  row.tsa = computeTSA(row.fga, row.fta);
  row.ptsPerTsa = computePtsPerTsa(row.pts, row.fga, row.fta);
  return row;
}

export function hasAnyBoxScoreStat(
  row: Pick<
    BoxScoreRow,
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
    | 'fd'
    | 'customCounts'
  >
): boolean {
  if (
    row.fg2m > 0 ||
    row.fg2a > 0 ||
    row.fg3m > 0 ||
    row.fg3a > 0 ||
    row.ftm > 0 ||
    row.fta > 0 ||
    row.oreb > 0 ||
    row.dreb > 0 ||
    row.ast > 0 ||
    row.stl > 0 ||
    row.blk > 0 ||
    row.tov > 0 ||
    row.pf > 0 ||
    row.fd > 0
  ) {
    return true;
  }
  return Object.values(row.customCounts || {}).some((v) => v > 0);
}

export function manualEntryToBoxScoreRow(
  entry: ManualBoxScoreEntry,
  customStats: CustomStat[] = [],
  playersById?: Map<string, Player>
): BoxScoreRow {
  const livePlayer =
    !entry.isTeamRow && entry.playerId ? playersById?.get(entry.playerId) : undefined;
  const fg2m = Math.max(0, Math.round(entry.fg2m || 0));
  const fg2a = Math.max(fg2m, Math.round(entry.fg2a || 0));
  const fg3m = Math.max(0, Math.round(entry.fg3m || 0));
  const fg3a = Math.max(fg3m, Math.round(entry.fg3a || 0));
  const ftm = Math.max(0, Math.round(entry.ftm || 0));
  const fta = Math.max(ftm, Math.round(entry.fta || 0));
  const oreb = Math.max(0, Math.round(entry.oreb || 0));
  const dreb = Math.max(0, Math.round(entry.dreb || 0));
  const fgm = fg2m + fg3m;
  const fga = fg2a + fg3a;
  const pts = fg2m * 2 + fg3m * 3 + ftm;
  const reb = oreb + dreb;

  const customCounts: Record<string, number> = {};
  for (const cs of customStats) {
    customCounts[cs.id] = Math.max(0, Math.round(entry.customCounts?.[cs.id] || 0));
  }
  for (const [k, v] of Object.entries(entry.customCounts || {})) {
    if (customCounts[k] === undefined) {
      customCounts[k] = Math.max(0, Math.round(v || 0));
    }
  }

  return finalizeRow({
    rowKey: entry.rowKey,
    playerId: entry.playerId,
    displayName: livePlayer?.name || entry.displayName,
    jerseyNumber: entry.isTeamRow
      ? entry.jerseyNumber || 'TM'
      : livePlayer?.jerseyNumber || entry.jerseyNumber || '–',
    position: entry.isTeamRow
      ? entry.position || ''
      : livePlayer?.position || entry.position || '–',
    isTeamRow: entry.isTeamRow,
    minutesSec: entry.isTeamRow ? 0 : clampMinutesSec(entry.minutesSec),
    plusMinus: entry.isTeamRow ? 0 : clampPlusMinus(entry.plusMinus),
    pts,
    fgm,
    fga,
    fg2m,
    fg2a,
    fg3m,
    fg3a,
    ftm,
    fta,
    oreb,
    dreb,
    reb,
    ast: Math.max(0, Math.round(entry.ast || 0)),
    stl: Math.max(0, Math.round(entry.stl || 0)),
    blk: Math.max(0, Math.round(entry.blk || 0)),
    tov: Math.max(0, Math.round(entry.tov || 0)),
    pf: Math.max(0, Math.round(entry.pf || 0)),
    fd: Math.max(0, Math.round(entry.fd || 0)),
    pir: 0,
    tsa: 0,
    ptsPerTsa: null,
    customCounts,
  });
}

export function boxScoreRowToManualEntry(row: BoxScoreRow): ManualBoxScoreEntry {
  return {
    rowKey: row.rowKey,
    playerId: row.playerId,
    displayName: row.displayName,
    jerseyNumber: row.jerseyNumber === '–' ? '' : row.jerseyNumber,
    position: row.position === '–' ? '' : row.position,
    isTeamRow: row.isTeamRow,
    minutesSec: row.isTeamRow ? 0 : clampMinutesSec(row.minutesSec),
    plusMinus: row.isTeamRow ? 0 : clampPlusMinus(row.plusMinus),
    fg2m: row.fg2m,
    fg2a: Math.max(row.fg2a, row.fg2m),
    fg3m: row.fg3m,
    fg3a: Math.max(row.fg3a, row.fg3m),
    ftm: row.ftm,
    fta: Math.max(row.fta, row.ftm),
    oreb: row.oreb,
    dreb: row.dreb,
    ast: row.ast,
    stl: row.stl,
    blk: row.blk,
    tov: row.tov,
    pf: row.pf,
    fd: row.fd,
    customCounts: { ...row.customCounts },
  };
}

export function formatPct(made: number, attempts: number): string {
  if (attempts === 0) return '–';
  return `${Math.round((made / attempts) * 100)}%`;
}

export function computeBoxScore(
  events: GameEvent[],
  side: 'home' | 'away',
  playersById: Map<string, Player>,
  game: Game,
  customStats: CustomStat[]
): { rows: BoxScoreRow[]; totals: BoxScoreRow; score: number } {
  const sideEvents = events.filter((e) => e.teamSide === side);
  const trackingMode = side === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
  const rosterIds = side === 'home' ? game.homePlayerIds : game.awayPlayerIds;
  const teamName = side === 'home' ? game.homeTeamName : game.awayTeamName;
  const officialSideMap = game.timelineOfficialStats?.[side] || {};

  const applyTimelineOfficial = (row: BoxScoreRow) => {
    if (row.isTeamRow) return;
    const entry = officialSideMap[row.rowKey];
    if (entry) {
      row.minutesSec = clampMinutesSec(entry.minutesSec);
      row.plusMinus = clampPlusMinus(entry.plusMinus);
    }
  };

  const totals = createEmptyRow(`total_${side}`, null, `${teamName} Gesamt`, '', '', true);

  if (game.manualBoxScore) {
    const manualEntries =
      (side === 'home' ? game.manualHomeBoxScore : game.manualAwayBoxScore) || [];
    const converted = manualEntries.map((entry) =>
      manualEntryToBoxScoreRow(entry, customStats, playersById)
    );
    const playerRows = converted
      .filter((r) => !r.isTeamRow)
      .sort((a, b) => {
        if (b.pts !== a.pts) return b.pts - a.pts;
        return (Number(a.jerseyNumber) || 999) - (Number(b.jerseyNumber) || 999);
      });
    const teamRows = converted.filter((r) => r.isTeamRow);
    const rows = [...playerRows, ...teamRows];

    for (const r of rows) {
      if (!r.isTeamRow) {
        totals.minutesSec += r.minutesSec;
      }
      totals.pts += r.pts;
      totals.fgm += r.fgm;
      totals.fga += r.fga;
      totals.fg2m += r.fg2m;
      totals.fg2a += r.fg2a;
      totals.fg3m += r.fg3m;
      totals.fg3a += r.fg3a;
      totals.ftm += r.ftm;
      totals.fta += r.fta;
      totals.oreb += r.oreb;
      totals.dreb += r.dreb;
      totals.reb += r.reb;
      totals.ast += r.ast;
      totals.stl += r.stl;
      totals.blk += r.blk;
      totals.tov += r.tov;
      totals.pf += r.pf;
      totals.fd += r.fd;
      for (const [csId, count] of Object.entries(r.customCounts)) {
        totals.customCounts[csId] = (totals.customCounts[csId] || 0) + count;
      }
    }

    for (const cs of customStats) {
      if (totals.customCounts[cs.id] === undefined) {
        totals.customCounts[cs.id] = 0;
      }
    }

    return {
      rows,
      totals: finalizeRow(totals),
      score: totals.pts,
    };
  }

  if (trackingMode === 'team_only') {
    const teamRow = createEmptyRow(`team_${side}`, null, `${teamName} (Teamerfassung)`, 'TM', '', true);
    for (const ev of sideEvents) {
      applyEventToRow(teamRow, ev);
      applyEventToRow(totals, ev);
    }
    finalizeRow(teamRow);
    finalizeRow(totals);
    return { rows: [teamRow], totals, score: totals.pts };
  }

  const rowMap = new Map<string, BoxScoreRow>();

  for (const pid of rosterIds) {
    const p = playersById.get(pid);
    if (p) {
      const r = createEmptyRow(pid, pid, p.name, p.jerseyNumber || '–', p.position || '–', false);
      applyTimelineOfficial(r);
      rowMap.set(pid, r);
    }
  }

  const teamMiscRow = createEmptyRow(
    `team_misc_${side}`,
    null,
    'Team / Allgemein',
    'TM',
    '',
    true
  );
  let hasTeamMisc = false;

  for (const ev of sideEvents) {
    applyEventToRow(totals, ev);
    if (ev.isTeamStat || !ev.playerId) {
      if (ev.eventType !== 'video_tag') {
        hasTeamMisc = true;
      }
      applyEventToRow(teamMiscRow, ev);
    } else {
      let row = rowMap.get(ev.playerId);
      if (!row) {
        const p = playersById.get(ev.playerId);
        row = createEmptyRow(
          ev.playerId,
          ev.playerId,
          p?.name || 'Unbekannter Spieler',
          p?.jerseyNumber || '–',
          p?.position || '–',
          false
        );
        applyTimelineOfficial(row);
        rowMap.set(ev.playerId, row);
      }
      applyEventToRow(row, ev);
    }
  }

  const rows = Array.from(rowMap.values())
    .map(finalizeRow)
    .sort((a, b) => {
      if (b.pts !== a.pts) return b.pts - a.pts;
      return (Number(a.jerseyNumber) || 999) - (Number(b.jerseyNumber) || 999);
    });

  if (hasTeamMisc) {
    rows.push(finalizeRow(teamMiscRow));
  }

  totals.minutesSec = rows.reduce((sum, r) => sum + (r.isTeamRow ? 0 : r.minutesSec), 0);

  // Ensure customCounts keys exist cleanly
  for (const cs of customStats) {
    if (totals.customCounts[cs.id] === undefined) {
      totals.customCounts[cs.id] = 0;
    }
  }

  return {
    rows,
    totals: finalizeRow(totals),
    score: totals.pts,
  };
}

export function computeQuarterScores(events: GameEvent[]): Record<Quarter, { home: number; away: number }> {
  const quarters: Quarter[] = ['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2'];
  const result = {} as Record<Quarter, { home: number; away: number }>;
  for (const q of quarters) {
    result[q] = { home: 0, away: 0 };
  }

  for (const ev of events) {
    if (ev.teamSide !== 'home' && ev.teamSide !== 'away') continue;
    let pts = 0;
    if (ev.eventType === 'shot_made_2') pts = 2;
    else if (ev.eventType === 'shot_made_3') pts = 3;
    else if (ev.eventType === 'ft_made') pts = 1;
    if (pts > 0) {
      result[ev.quarter][ev.teamSide] += pts;
    }
  }

  return result;
}

export function filterEvents(
  events: GameEvent[],
  filter: EventFilterState,
  playersById: Map<string, Player>
): GameEvent[] {
  const searchLower = filter.search.trim().toLowerCase();

  return events.filter((ev) => {
    if (filter.teamSide !== 'all' && ev.teamSide !== filter.teamSide) return false;
    if (filter.quarter !== 'all' && ev.quarter !== filter.quarter) return false;

    if (filter.playerId !== 'all') {
      if (filter.playerId === '__team__') {
        if (!ev.isTeamStat && ev.playerId) return false;
      } else if (ev.playerId !== filter.playerId) {
        return false;
      }
    }

    if (filter.eventTypes.length > 0 && !filter.eventTypes.includes(ev.eventType)) {
      return false;
    }

    if (filter.customStatId && ev.customStatId !== filter.customStatId) {
      return false;
    }

    if (filter.tag && !ev.tags.includes(filter.tag)) {
      return false;
    }

    if (filter.shotClassifications.length > 0) {
      const evClasses = ev.shotClassifications || [];
      if (!filter.shotClassifications.every((c) => evClasses.includes(c))) {
        return false;
      }
    }

    if (searchLower) {
      const playerName = ev.playerId ? playersById.get(ev.playerId)?.name.toLowerCase() || '' : '';
      const jersey = ev.playerId ? playersById.get(ev.playerId)?.jerseyNumber.toLowerCase() || '' : '';
      const typeLabel = EVENT_TYPE_LABELS[ev.eventType]?.label.toLowerCase() || '';
      const shotClassText = (ev.shotClassifications || []).join(' ').toLowerCase();
      const reasonText = (ev.turnoverReason || '').toLowerCase();
      const haystack = `${playerName} ${jersey} ${typeLabel} ${reasonText} ${ev.customStatLabel.toLowerCase()} ${ev.note.toLowerCase()} ${ev.tags.join(' ').toLowerCase()} ${shotClassText}`;
      if (!haystack.includes(searchLower)) return false;
    }

    return true;
  });
}

export interface ShotClassificationBreakdown {
  label: string;
  fgm: number;
  fga: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  pts: number;
  tsa: number;
  ptsPerTsa: number | null;
}

export function computeShotClassificationStats(
  events: GameEvent[]
): ShotClassificationBreakdown[] {
  const map = new Map<string, ShotClassificationBreakdown>();

  for (const ev of events) {
    const is2m = ev.eventType === 'shot_made_2';
    const is2a = is2m || ev.eventType === 'shot_miss_2';
    const is3m = ev.eventType === 'shot_made_3';
    const is3a = is3m || ev.eventType === 'shot_miss_3';
    if (!is2a && !is3a) continue;

    const labels = ev.shotClassifications || [];
    for (const raw of labels) {
      const label = raw.trim();
      if (!label) continue;
      let entry = map.get(label);
      if (!entry) {
        entry = {
          label,
          fgm: 0,
          fga: 0,
          fg2m: 0,
          fg2a: 0,
          fg3m: 0,
          fg3a: 0,
          pts: 0,
          tsa: 0,
          ptsPerTsa: null,
        };
        map.set(label, entry);
      }
      entry.fga += 1;
      if (is2a) {
        entry.fg2a += 1;
        if (is2m) {
          entry.fg2m += 1;
          entry.fgm += 1;
          entry.pts += 2;
        }
      } else if (is3a) {
        entry.fg3a += 1;
        if (is3m) {
          entry.fg3m += 1;
          entry.fgm += 1;
          entry.pts += 3;
        }
      }
    }
  }

  return Array.from(map.values())
    .map((entry) => ({
      ...entry,
      tsa: computeTSA(entry.fga, 0),
      ptsPerTsa: computePtsPerTsa(entry.pts, entry.fga, 0),
    }))
    .sort((a, b) => {
      if (b.fga !== a.fga) return b.fga - a.fga;
      return a.label.localeCompare(b.label, 'de');
    });
}

export interface ShotClassificationBreakdownRow
  extends ShotClassificationBreakdown {
  color: string;
  sortOrder: number;
  sharePct: number;
  isUnclassified?: boolean;
}

export interface ShotClassificationBreakdownGroup {
  group: string;
  totalFga: number;
  rows: ShotClassificationBreakdownRow[];
}

export function groupShotClassificationBreakdown(
  rows: ShotClassificationBreakdown[],
  classifications: ShotClassification[],
  allShotEvents?: GameEvent[]
): ShotClassificationBreakdownGroup[] {
  const metaByLabel = new Map<string, ShotClassification>();
  const groupOrder = new Map<string, number>();

  for (const sc of classifications) {
    metaByLabel.set(sc.label, sc);
    const grp = sc.group.trim() || 'Allgemein';
    if (!groupOrder.has(grp)) {
      groupOrder.set(grp, sc.sortOrder);
    }
  }

  const byGroup = new Map<string, ShotClassificationBreakdownRow[]>();

  for (const row of rows) {
    const meta = metaByLabel.get(row.label);
    const grp = meta?.group?.trim() || 'Allgemein';
    const enriched: ShotClassificationBreakdownRow = {
      ...row,
      color: meta?.color || '#38bdf8',
      sortOrder: meta?.sortOrder ?? 9999,
      sharePct: 0,
      isUnclassified: false,
    };
    const arr = byGroup.get(grp) || [];
    arr.push(enriched);
    byGroup.set(grp, arr);
  }

  const isFieldGoal = (ev: GameEvent) =>
    ev.eventType === 'shot_made_2' ||
    ev.eventType === 'shot_miss_2' ||
    ev.eventType === 'shot_made_3' ||
    ev.eventType === 'shot_miss_3';

  const relevantShotEvents = allShotEvents
    ? allShotEvents.filter(isFieldGoal)
    : undefined;

  if (relevantShotEvents && relevantShotEvents.length > 0) {
    for (const [grp, groupRows] of byGroup.entries()) {
      const groupLabels = new Set<string>();
      for (const sc of classifications) {
        if ((sc.group.trim() || 'Allgemein') === grp) {
          groupLabels.add(sc.label.trim());
        }
      }
      for (const r of groupRows) {
        groupLabels.add(r.label.trim());
      }

      const unclassifiedShots = relevantShotEvents.filter((ev) => {
        const evLabels = (ev.shotClassifications || []).map((l) => l.trim()).filter(Boolean);
        return !evLabels.some((l) => groupLabels.has(l));
      });

      if (unclassifiedShots.length > 0) {
        let fgm = 0;
        let fg2m = 0;
        let fg2a = 0;
        let fg3m = 0;
        let fg3a = 0;
        let pts = 0;

        for (const ev of unclassifiedShots) {
          const is2m = ev.eventType === 'shot_made_2';
          const is2a = is2m || ev.eventType === 'shot_miss_2';
          const is3m = ev.eventType === 'shot_made_3';
          const is3a = is3m || ev.eventType === 'shot_miss_3';
          if (is2a) {
            fg2a += 1;
            if (is2m) {
              fg2m += 1;
              fgm += 1;
              pts += 2;
            }
          } else if (is3a) {
            fg3a += 1;
            if (is3m) {
              fg3m += 1;
              fgm += 1;
              pts += 3;
            }
          }
        }

        const fga = fg2a + fg3a;
        const tsa = computeTSA(fga, 0);
        const ptsPerTsa = computePtsPerTsa(pts, fga, 0);

        groupRows.push({
          label: 'Keine Angabe',
          fgm,
          fga,
          fg2m,
          fg2a,
          fg3m,
          fg3a,
          pts,
          tsa,
          ptsPerTsa,
          color: '#64748b',
          sortOrder: 999999,
          isUnclassified: true,
          sharePct: 0,
        });
      }
    }
  }

  return Array.from(byGroup.entries())
    .map(([group, groupRows]) => {
      const totalGroupAttempts =
        relevantShotEvents && relevantShotEvents.length > 0
          ? relevantShotEvents.length
          : groupRows.reduce((sum, r) => sum + r.fga, 0);
      const denominator = Math.max(
        totalGroupAttempts,
        groupRows.reduce((sum, r) => sum + r.fga, 0)
      );

      const enrichedRows = groupRows.map((r) => ({
        ...r,
        sharePct: denominator > 0 ? (r.fga / denominator) * 100 : 0,
      }));

      enrichedRows.sort((a, b) => {
        if (a.isUnclassified && !b.isUnclassified) return 1;
        if (!a.isUnclassified && b.isUnclassified) return -1;
        if (b.fga !== a.fga) return b.fga - a.fga;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.label.localeCompare(b.label, 'de');
      });

      return {
        group,
        totalFga: denominator,
        rows: enrichedRows,
      };
    })
    .sort((a, b) => {
      const aKnown = groupOrder.has(a.group);
      const bKnown = groupOrder.has(b.group);
      if (aKnown && !bKnown) return -1;
      if (!aKnown && bKnown) return 1;
      if (aKnown && bKnown) {
        const oa = groupOrder.get(a.group)!;
        const ob = groupOrder.get(b.group)!;
        if (oa !== ob) return oa - ob;
      }
      if (a.group === 'Allgemein' && b.group !== 'Allgemein') return 1;
      if (b.group === 'Allgemein' && a.group !== 'Allgemein') return -1;
      return a.group.localeCompare(b.group, 'de');
    });
}

export interface ClipGroup {
  id: string;
  primaryEvent: GameEvent;
  relatedEvents: GameEvent[];
  allEvents: GameEvent[];
}

const CLIP_EVENT_PRIORITY: Record<GameEvent['eventType'], number> = {
  shot_made_3: 1,
  shot_made_2: 1,
  shot_miss_3: 1,
  shot_miss_2: 1,
  ft_made: 1,
  ft_miss: 1,
  turnover: 2,
  foul_offensive: 2,
  block: 3,
  steal: 3,
  foul: 3,
  assist: 4,
  rebound_off: 4,
  rebound_def: 4,
  foul_drawn: 4,
  custom_stat: 5,
  video_tag: 5,
};

function isMadeFgType(t: GameEvent['eventType']): boolean {
  return t === 'shot_made_2' || t === 'shot_made_3';
}

function isMissedFgType(t: GameEvent['eventType']): boolean {
  return t === 'shot_miss_2' || t === 'shot_miss_3';
}

function isMissedAnyShotType(t: GameEvent['eventType']): boolean {
  return isMissedFgType(t) || t === 'ft_miss';
}

function isReboundType(t: GameEvent['eventType']): boolean {
  return t === 'rebound_off' || t === 'rebound_def';
}

function isShotOrFtType(t: GameEvent['eventType']): boolean {
  return isMadeFgType(t) || isMissedAnyShotType(t) || t === 'ft_made';
}

function isFoulType(t: GameEvent['eventType']): boolean {
  return t === 'foul' || t === 'foul_offensive';
}

function canImplicitlyPairEvents(a: GameEvent, b: GameEvent): boolean {
  if (a.gameId !== b.gameId) return false;
  const dt = Math.abs(a.timestampSec - b.timestampSec);

  // Made FG + Assist (same team)
  if (
    ((isMadeFgType(a.eventType) && b.eventType === 'assist') ||
      (isMadeFgType(b.eventType) && a.eventType === 'assist')) &&
    a.teamSide === b.teamSide &&
    dt <= 3
  ) {
    return true;
  }

  // Missed Shot / FT + Rebound (rebound happens at same sec or up to 3s after miss)
  if (
    isMissedAnyShotType(a.eventType) &&
    isReboundType(b.eventType) &&
    b.timestampSec >= a.timestampSec - 1 &&
    b.timestampSec <= a.timestampSec + 3
  ) {
    return true;
  }
  if (
    isMissedAnyShotType(b.eventType) &&
    isReboundType(a.eventType) &&
    a.timestampSec >= b.timestampSec - 1 &&
    a.timestampSec <= b.timestampSec + 3
  ) {
    return true;
  }

  // Block + Missed FG (opposite teams)
  if (
    ((a.eventType === 'block' && isMissedFgType(b.eventType)) ||
      (b.eventType === 'block' && isMissedFgType(a.eventType))) &&
    a.teamSide !== b.teamSide &&
    dt <= 2
  ) {
    return true;
  }

  // Turnover + Steal (opposite teams)
  if (
    ((a.eventType === 'turnover' && b.eventType === 'steal') ||
      (b.eventType === 'turnover' && a.eventType === 'steal')) &&
    a.teamSide !== b.teamSide &&
    dt <= 2
  ) {
    return true;
  }

  // Foul / Offensive Foul + Foul Drawn (opposite teams)
  if (
    ((isFoulType(a.eventType) && b.eventType === 'foul_drawn') ||
      (isFoulType(b.eventType) && a.eventType === 'foul_drawn')) &&
    a.teamSide !== b.teamSide &&
    dt <= 2
  ) {
    return true;
  }

  // Offensive Foul + Turnover (same team)
  if (
    ((a.eventType === 'foul_offensive' && b.eventType === 'turnover') ||
      (b.eventType === 'foul_offensive' && a.eventType === 'turnover')) &&
    a.teamSide === b.teamSide &&
    dt <= 2
  ) {
    return true;
  }

  // And-1: Made FG + Foul Drawn (same team) or Foul (opposite team)
  if (
    isMadeFgType(a.eventType) &&
    ((b.eventType === 'foul_drawn' && a.teamSide === b.teamSide) ||
      (b.eventType === 'foul' && a.teamSide !== b.teamSide)) &&
    dt <= 2
  ) {
    return true;
  }
  if (
    isMadeFgType(b.eventType) &&
    ((a.eventType === 'foul_drawn' && a.teamSide === b.teamSide) ||
      (a.eventType === 'foul' && a.teamSide !== b.teamSide)) &&
    dt <= 2
  ) {
    return true;
  }

  // Video Tag + concrete action at the same moment
  if (
    ((a.eventType === 'video_tag' && b.eventType !== 'video_tag') ||
      (b.eventType === 'video_tag' && a.eventType !== 'video_tag')) &&
    (a.teamSide === b.teamSide || a.teamSide === 'neutral' || b.teamSide === 'neutral') &&
    dt <= 1
  ) {
    return true;
  }

  return false;
}

function canMergeComponentsImplicitly(compA: GameEvent[], compB: GameEvent[]): boolean {
  const hasA = (pred: (t: GameEvent['eventType']) => boolean) =>
    compA.some((ev) => pred(ev.eventType));
  const hasB = (pred: (t: GameEvent['eventType']) => boolean) =>
    compB.some((ev) => pred(ev.eventType));

  if (hasA(isShotOrFtType) && hasB(isShotOrFtType)) return false;
  if (hasA((t) => t === 'assist') && hasB((t) => t === 'assist')) return false;
  if (hasA(isReboundType) && hasB(isReboundType)) return false;
  if (hasA((t) => t === 'turnover') && hasB((t) => t === 'turnover')) return false;
  if (hasA((t) => t === 'steal') && hasB((t) => t === 'steal')) return false;
  if (hasA((t) => t === 'block') && hasB((t) => t === 'block')) return false;
  if (hasA(isFoulType) && hasB(isFoulType)) return false;
  if (hasA((t) => t === 'foul_drawn') && hasB((t) => t === 'foul_drawn')) return false;

  return true;
}

export function groupEventsIntoClips(events: GameEvent[]): ClipGroup[] {
  const n = events.length;
  if (n === 0) return [];

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let curr = x;
    while (curr !== r) {
      const next = parent[curr];
      parent[curr] = r;
      curr = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const idToIndex = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    idToIndex.set(events[i].id, i);
  }

  // Pass 1: Explicit linkedEventId relationships (and sibling links sharing a parent)
  const sharedParentIdx = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const linkedId = events[i].linkedEventId;
    if (!linkedId) continue;
    const targetIdx = idToIndex.get(linkedId);
    if (targetIdx !== undefined && events[targetIdx].gameId === events[i].gameId) {
      union(i, targetIdx);
    }
    const prevSibling = sharedParentIdx.get(linkedId);
    if (prevSibling !== undefined && events[prevSibling].gameId === events[i].gameId) {
      union(i, prevSibling);
    } else {
      sharedParentIdx.set(linkedId, i);
    }
  }

  // Pass 2: Implicit complementary pairs within the same game
  const byGame = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const gid = events[i].gameId;
    const arr = byGame.get(gid);
    if (arr) arr.push(i);
    else byGame.set(gid, [i]);
  }

  for (const indices of byGame.values()) {
    if (indices.length < 2) continue;
    const candidates: { i: number; j: number; dt: number }[] = [];
    for (let aPos = 0; aPos < indices.length; aPos++) {
      const i = indices[aPos];
      for (let bPos = aPos + 1; bPos < indices.length; bPos++) {
        const j = indices[bPos];
        if (find(i) === find(j)) continue;
        if (canImplicitlyPairEvents(events[i], events[j])) {
          candidates.push({
            i,
            j,
            dt: Math.abs(events[i].timestampSec - events[j].timestampSec),
          });
        }
      }
    }

    if (candidates.length === 0) continue;
    candidates.sort((a, b) => a.dt - b.dt);

    const compMembers = new Map<number, GameEvent[]>();
    for (const idx of indices) {
      const r = find(idx);
      const list = compMembers.get(r);
      if (list) list.push(events[idx]);
      else compMembers.set(r, [events[idx]]);
    }

    for (const { i, j } of candidates) {
      const ra = find(i);
      const rb = find(j);
      if (ra === rb) continue;
      const memA = compMembers.get(ra) || [events[ra]];
      const memB = compMembers.get(rb) || [events[rb]];
      if (!canMergeComponentsImplicitly(memA, memB)) continue;
      union(ra, rb);
      const newRoot = find(ra);
      const merged = [...memA, ...memB];
      compMembers.delete(ra);
      compMembers.delete(rb);
      compMembers.set(newRoot, merged);
    }
  }

  const groupsByRoot = new Map<number, GameEvent[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const list = groupsByRoot.get(r);
    if (list) list.push(events[i]);
    else groupsByRoot.set(r, [events[i]]);
  }

  const result: ClipGroup[] = [];
  for (const members of groupsByRoot.values()) {
    const ordered = [...members].sort((a, b) => {
      const pa = CLIP_EVENT_PRIORITY[a.eventType] ?? 9;
      const pb = CLIP_EVENT_PRIORITY[b.eventType] ?? 9;
      if (pa !== pb) return pa - pb;
      if (a.timestampSec !== b.timestampSec) return a.timestampSec - b.timestampSec;
      return a.id.localeCompare(b.id);
    });
    result.push({
      id: ordered[0].id,
      primaryEvent: ordered[0],
      relatedEvents: ordered.slice(1),
      allEvents: ordered,
    });
  }

  return result.sort((a, b) => {
    if (a.primaryEvent.timestampSec !== b.primaryEvent.timestampSec) {
      return a.primaryEvent.timestampSec - b.primaryEvent.timestampSec;
    }
    return a.primaryEvent.id.localeCompare(b.primaryEvent.id);
  });
}

export interface PlayStatsRow {
  playName: string;
  evaluatedRuns: number;
  successRuns: number;
  failRuns: number;
  successRatePct: number | null;
  pts: number;
  ppp: number;
  fgm: number;
  fga: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  ast: number;
  tov: number;
  oreb: number;
  efgPct: number | null;
  tsa: number;
  ptsPerTsa: number | null;
  clipCount: number;
  firstGameId: string;
  firstTimestampSec: number;
}

export function computePlaybookStats(events: GameEvent[]): PlayStatsRow[] {
  interface MutablePlayAcc extends PlayStatsRow {
    lastFinishByKey: Map<
      string,
      { ts: number; kind: 'shot' | 'ft'; tripSucceeded: boolean }
    >;
    eventsForPlay: GameEvent[];
  }

  const map = new Map<string, MutablePlayAcc>();

  const sorted = [...events].sort((a, b) => {
    const gCmp = a.gameId.localeCompare(b.gameId);
    if (gCmp !== 0) return gCmp;
    return a.timestampSec - b.timestampSec;
  });

  for (const ev of sorted) {
    if (!ev.tags || ev.tags.length === 0) continue;

    const uniqueTags = Array.from(
      new Set(ev.tags.map((t) => t.trim()).filter(Boolean))
    );

    for (const playName of uniqueTags) {
      let acc = map.get(playName);
      if (!acc) {
        acc = {
          playName,
          evaluatedRuns: 0,
          successRuns: 0,
          failRuns: 0,
          successRatePct: null,
          pts: 0,
          ppp: 0,
          fgm: 0,
          fga: 0,
          fg2m: 0,
          fg2a: 0,
          fg3m: 0,
          fg3a: 0,
          ftm: 0,
          fta: 0,
          ast: 0,
          tov: 0,
          oreb: 0,
          efgPct: null,
          tsa: 0,
          ptsPerTsa: null,
          clipCount: 0,
          firstGameId: ev.gameId,
          firstTimestampSec: ev.timestampSec,
          lastFinishByKey: new Map(),
          eventsForPlay: [],
        };
        map.set(playName, acc);
      }

      acc.eventsForPlay.push(ev);
      const clusterKey = `${ev.gameId}__${ev.teamSide}`;
      const prevCluster = acc.lastFinishByKey.get(clusterKey);

      switch (ev.eventType) {
        case 'shot_made_2':
          acc.pts += 2;
          acc.fgm += 1;
          acc.fga += 1;
          acc.fg2m += 1;
          acc.fg2a += 1;
          acc.evaluatedRuns += 1;
          acc.successRuns += 1;
          acc.lastFinishByKey.set(clusterKey, {
            ts: ev.timestampSec,
            kind: 'shot',
            tripSucceeded: true,
          });
          break;
        case 'shot_miss_2':
          acc.fga += 1;
          acc.fg2a += 1;
          acc.evaluatedRuns += 1;
          acc.failRuns += 1;
          acc.lastFinishByKey.set(clusterKey, {
            ts: ev.timestampSec,
            kind: 'shot',
            tripSucceeded: false,
          });
          break;
        case 'shot_made_3':
          acc.pts += 3;
          acc.fgm += 1;
          acc.fga += 1;
          acc.fg3m += 1;
          acc.fg3a += 1;
          acc.evaluatedRuns += 1;
          acc.successRuns += 1;
          acc.lastFinishByKey.set(clusterKey, {
            ts: ev.timestampSec,
            kind: 'shot',
            tripSucceeded: true,
          });
          break;
        case 'shot_miss_3':
          acc.fga += 1;
          acc.fg3a += 1;
          acc.evaluatedRuns += 1;
          acc.failRuns += 1;
          acc.lastFinishByKey.set(clusterKey, {
            ts: ev.timestampSec,
            kind: 'shot',
            tripSucceeded: false,
          });
          break;
        case 'ft_made':
          acc.pts += 1;
          acc.ftm += 1;
          acc.fta += 1;
          if (prevCluster && Math.abs(ev.timestampSec - prevCluster.ts) <= 8) {
            // Part of the same And-1 or FT trip
            if (prevCluster.kind === 'ft' && !prevCluster.tripSucceeded) {
              acc.failRuns = Math.max(0, acc.failRuns - 1);
              acc.successRuns += 1;
              prevCluster.tripSucceeded = true;
            }
            prevCluster.ts = ev.timestampSec;
          } else {
            acc.evaluatedRuns += 1;
            acc.successRuns += 1;
            acc.lastFinishByKey.set(clusterKey, {
              ts: ev.timestampSec,
              kind: 'ft',
              tripSucceeded: true,
            });
          }
          break;
        case 'ft_miss':
          acc.fta += 1;
          if (prevCluster && Math.abs(ev.timestampSec - prevCluster.ts) <= 8) {
            prevCluster.ts = ev.timestampSec;
          } else {
            acc.evaluatedRuns += 1;
            acc.failRuns += 1;
            acc.lastFinishByKey.set(clusterKey, {
              ts: ev.timestampSec,
              kind: 'ft',
              tripSucceeded: false,
            });
          }
          break;
        case 'turnover':
          acc.tov += 1;
          acc.evaluatedRuns += 1;
          acc.failRuns += 1;
          break;
        case 'assist':
          acc.ast += 1;
          break;
        case 'rebound_off':
          acc.oreb += 1;
          break;
        default:
          if (ev.playOutcome === 'success') {
            acc.evaluatedRuns += 1;
            acc.successRuns += 1;
          } else if (ev.playOutcome === 'fail') {
            acc.evaluatedRuns += 1;
            acc.failRuns += 1;
          }
          break;
      }
    }
  }

  return Array.from(map.values())
    .map(({ lastFinishByKey: _ignored, eventsForPlay, ...row }) => {
      const clipCount = groupEventsIntoClips(eventsForPlay).length;
      const successRatePct =
        row.evaluatedRuns > 0
          ? Math.round((row.successRuns / row.evaluatedRuns) * 100)
          : null;
      const ppp =
        row.evaluatedRuns > 0
          ? Number((row.pts / row.evaluatedRuns).toFixed(2))
          : 0;
      const efgPct =
        row.fga > 0
          ? Math.round(((row.fgm + 0.5 * row.fg3m) / row.fga) * 100)
          : null;
      const tsa = computeTSA(row.fga, row.fta);
      const ptsPerTsa = computePtsPerTsa(row.pts, row.fga, row.fta);
      return {
        ...row,
        clipCount,
        successRatePct,
        ppp,
        efgPct,
        tsa,
        ptsPerTsa,
      };
    })
    .sort((a, b) => {
      if (b.evaluatedRuns !== a.evaluatedRuns) return b.evaluatedRuns - a.evaluatedRuns;
      if (b.clipCount !== a.clipCount) return b.clipCount - a.clipCount;
      return a.playName.localeCompare(b.playName, 'de');
    });
}

export interface GameTrendPoint {
  gameId: string;
  date: string;
  title: string;
  pts: number;
  oppPts: number;
  fgm: number;
  fga: number;
  fgPct: number;
  fg3m: number;
  fg3a: number;
  fg3Pct: number;
  ftm: number;
  fta: number;
  ftPct: number;
  reb: number;
  ast: number;
  tov: number;
  stl: number;
  blk: number;
  pf: number;
  fd: number;
  pir: number;
  tsa: number;
  ptsPerTsa: number | null;
}

export interface PlayerSeasonRow {
  playerId: string;
  name: string;
  jerseyNumber: string;
  position: string;
  gamesPlayed: number;
  minutesSecTotal: number;
  minutesSecAvg: number;
  minutesGames: number;
  plusMinusTotal: number;
  plusMinusAvg: number | null;
  ptsTotal: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  tpg: number;
  pfTotal: number;
  pfpg: number;
  fdTotal: number;
  fdpg: number;
  fgm: number;
  fga: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  pirAvg: number;
  tsaTotal: number;
  tsaPg: number;
  ptsPerTsa: number | null;
  advanced: AdvancedPctStats;
  customTotals: Record<string, number>;
}

export interface TeamSeasonTotalsAvg {
  gamesPlayed: number;
  wins: number;
  losses: number;
  ties: number;
  ptsTotal: number;
  ppg: number;
  fgmTotal: number;
  fgaTotal: number;
  fgmPg: number;
  fgaPg: number;
  fgPct: number;
  fg3mTotal: number;
  fg3aTotal: number;
  fg3mPg: number;
  fg3aPg: number;
  fg3Pct: number;
  ftmTotal: number;
  ftaTotal: number;
  ftmPg: number;
  ftaPg: number;
  ftPct: number;
  orebTotal: number;
  orebPg: number;
  drebTotal: number;
  drebPg: number;
  rebTotal: number;
  rebPg: number;
  astTotal: number;
  astPg: number;
  stlTotal: number;
  stlPg: number;
  blkTotal: number;
  blkPg: number;
  tovTotal: number;
  tovPg: number;
  pfTotal: number;
  pfPg: number;
  fdTotal: number;
  fdPg: number;
  pirTotal: number;
  pirPg: number;
  tsaTotal: number;
  tsaPg: number;
  ptsPerTsa: number | null;
  customTotals: Record<string, number>;
  customPg: Record<string, number>;
}

export interface GameBoxScoreSummary {
  game: Game;
  targetSide: 'home' | 'away';
  oppSide: 'home' | 'away';
  teamName: string;
  teamColor: string;
  teamTrackingMode: 'players' | 'team_only';
  teamRows: BoxScoreRow[];
  teamTotals: BoxScoreRow;
  oppTeamName: string;
  oppTeamColor: string;
  oppTrackingMode: 'players' | 'team_only';
  oppRows: BoxScoreRow[];
  oppTotals: BoxScoreRow;
}

function buildTeamSeasonAverages(
  rows: BoxScoreRow[],
  otherRows: BoxScoreRow[],
  customStats: CustomStat[]
): TeamSeasonTotalsAvg | null {
  const gp = rows.length;
  if (gp === 0) return null;

  let wins = 0;
  let losses = 0;
  let ties = 0;
  let ptsTotal = 0;
  let fgmTotal = 0;
  let fgaTotal = 0;
  let fg3mTotal = 0;
  let fg3aTotal = 0;
  let ftmTotal = 0;
  let ftaTotal = 0;
  let orebTotal = 0;
  let drebTotal = 0;
  let rebTotal = 0;
  let astTotal = 0;
  let stlTotal = 0;
  let blkTotal = 0;
  let tovTotal = 0;
  let pfTotal = 0;
  let fdTotal = 0;
  let pirTotal = 0;
  const customTotals: Record<string, number> = {};

  for (const cs of customStats) {
    customTotals[cs.id] = 0;
  }

  for (let i = 0; i < gp; i++) {
    const r = rows[i];
    const opp = otherRows[i];
    if (r.pts > opp.pts) wins += 1;
    else if (r.pts < opp.pts) losses += 1;
    else ties += 1;

    ptsTotal += r.pts;
    fgmTotal += r.fgm;
    fgaTotal += r.fga;
    fg3mTotal += r.fg3m;
    fg3aTotal += r.fg3a;
    ftmTotal += r.ftm;
    ftaTotal += r.fta;
    orebTotal += r.oreb;
    drebTotal += r.dreb;
    rebTotal += r.reb;
    astTotal += r.ast;
    stlTotal += r.stl;
    blkTotal += r.blk;
    tovTotal += r.tov;
    pfTotal += r.pf;
    fdTotal += r.fd;
    pirTotal += r.pir;

    for (const [csId, count] of Object.entries(r.customCounts)) {
      customTotals[csId] = (customTotals[csId] || 0) + count;
    }
  }

  const avg1 = (v: number) => Number((v / gp).toFixed(1));
  const customPg: Record<string, number> = {};
  for (const [csId, total] of Object.entries(customTotals)) {
    customPg[csId] = avg1(total);
  }

  const tsaTotal = computeTSA(fgaTotal, ftaTotal);
  const tsaPg = avg1(tsaTotal);
  const ptsPerTsa = computePtsPerTsa(ptsTotal, fgaTotal, ftaTotal);

  return {
    gamesPlayed: gp,
    wins,
    losses,
    ties,
    ptsTotal,
    ppg: avg1(ptsTotal),
    fgmTotal,
    fgaTotal,
    fgmPg: avg1(fgmTotal),
    fgaPg: avg1(fgaTotal),
    fgPct: fgaTotal > 0 ? Math.round((fgmTotal / fgaTotal) * 100) : 0,
    fg3mTotal,
    fg3aTotal,
    fg3mPg: avg1(fg3mTotal),
    fg3aPg: avg1(fg3aTotal),
    fg3Pct: fg3aTotal > 0 ? Math.round((fg3mTotal / fg3aTotal) * 100) : 0,
    ftmTotal,
    ftaTotal,
    ftmPg: avg1(ftmTotal),
    ftaPg: avg1(ftaTotal),
    ftPct: ftaTotal > 0 ? Math.round((ftmTotal / ftaTotal) * 100) : 0,
    orebTotal,
    orebPg: avg1(orebTotal),
    drebTotal,
    drebPg: avg1(drebTotal),
    rebTotal,
    rebPg: avg1(rebTotal),
    astTotal,
    astPg: avg1(astTotal),
    stlTotal,
    stlPg: avg1(stlTotal),
    blkTotal,
    blkPg: avg1(blkTotal),
    tovTotal,
    tovPg: avg1(tovTotal),
    pfTotal,
    pfPg: avg1(pfTotal),
    fdTotal,
    fdPg: avg1(fdTotal),
    pirTotal,
    pirPg: avg1(pirTotal),
    tsaTotal,
    tsaPg,
    ptsPerTsa,
    customTotals,
    customPg,
  };
}

export function computeMultiGameAnalytics(
  games: Game[],
  eventsByGame: Record<string, GameEvent[]>,
  playersById: Map<string, Player>,
  selectedTeamId: string,
  customStats: CustomStat[] = []
): {
  trendPoints: GameTrendPoint[];
  playerAverages: PlayerSeasonRow[];
  allShotEvents: GameEvent[];
  opponentShotEvents: GameEvent[];
  gameBoxScores: GameBoxScoreSummary[];
  teamAverages: TeamSeasonTotalsAvg | null;
  opponentAverages: TeamSeasonTotalsAvg | null;
} {
  if (!selectedTeamId) {
    return {
      trendPoints: [],
      playerAverages: [],
      allShotEvents: [],
      opponentShotEvents: [],
      gameBoxScores: [],
      teamAverages: null,
      opponentAverages: null,
    };
  }

  const sortedGames = [...games].sort((a, b) => a.date.localeCompare(b.date));
  const trendPoints: GameTrendPoint[] = [];
  const allShotEvents: GameEvent[] = [];
  const opponentShotEvents: GameEvent[] = [];
  const gameBoxScores: GameBoxScoreSummary[] = [];

  const playerAgg = new Map<
    string,
    {
      gamesSet: Set<string>;
      minutesSecTotal: number;
      minutesGames: number;
      plusMinusTotal: number;
      plusMinusGames: number;
      pts: number;
      oreb: number;
      dreb: number;
      reb: number;
      ast: number;
      stl: number;
      blk: number;
      tov: number;
      pf: number;
      fd: number;
      fgm: number;
      fga: number;
      fg3m: number;
      fg3a: number;
      ftm: number;
      fta: number;
      pir: number;
      customTotals: Record<string, number>;
      // Aggregated buckets for accurate multi-game Basketball-Reference advanced % rates
      advMinSec: number;
      advTmMinSec: number;
      advPFgm: number;
      advPFga: number;
      advPFta: number;
      advPAst: number;
      advPTov: number;
      advTmFgm: number;
      advTmFga: number;
      advTmFta: number;
      advTmTov: number;
      advOppMinSec: number;
      advOppTmMinSec: number;
      advPOreb: number;
      advPDreb: number;
      advPReb: number;
      advPStl: number;
      advPBlk: number;
      advTmOreb: number;
      advTmDreb: number;
      advTmReb: number;
      advOppOreb: number;
      advOppDreb: number;
      advOppReb: number;
      advOppFga: number;
      advOppFg3a: number;
      advOppPoss: number;
    }
  >();

  const ensurePlayerAgg = (pid: string) => {
    let agg = playerAgg.get(pid);
    if (!agg) {
      agg = {
        gamesSet: new Set<string>(),
        minutesSecTotal: 0,
        minutesGames: 0,
        plusMinusTotal: 0,
        plusMinusGames: 0,
        pts: 0,
        oreb: 0,
        dreb: 0,
        reb: 0,
        ast: 0,
        stl: 0,
        blk: 0,
        tov: 0,
        pf: 0,
        fd: 0,
        fgm: 0,
        fga: 0,
        fg3m: 0,
        fg3a: 0,
        ftm: 0,
        fta: 0,
        pir: 0,
        customTotals: {},
        advMinSec: 0,
        advTmMinSec: 0,
        advPFgm: 0,
        advPFga: 0,
        advPFta: 0,
        advPAst: 0,
        advPTov: 0,
        advTmFgm: 0,
        advTmFga: 0,
        advTmFta: 0,
        advTmTov: 0,
        advOppMinSec: 0,
        advOppTmMinSec: 0,
        advPOreb: 0,
        advPDreb: 0,
        advPReb: 0,
        advPStl: 0,
        advPBlk: 0,
        advTmOreb: 0,
        advTmDreb: 0,
        advTmReb: 0,
        advOppOreb: 0,
        advOppDreb: 0,
        advOppReb: 0,
        advOppFga: 0,
        advOppFg3a: 0,
        advOppPoss: 0,
      };
      playerAgg.set(pid, agg);
    }
    return agg;
  };

  for (const game of sortedGames) {
    const matchesTeam =
      game.homeTeamId === selectedTeamId ||
      game.awayTeamId === selectedTeamId;
    if (!matchesTeam) continue;

    const events = eventsByGame[game.id] || [];
    const targetSide: 'home' | 'away' =
      game.awayTeamId === selectedTeamId && game.homeTeamId !== selectedTeamId
        ? 'away'
        : 'home';
    const oppSide: 'home' | 'away' = targetSide === 'home' ? 'away' : 'home';
    const isSameTeamBothSides = game.homeTeamId === game.awayTeamId;

    const teamBox = computeBoxScore(events, targetSide, playersById, game, customStats);
    const oppBox = computeBoxScore(events, oppSide, playersById, game, customStats);

    gameBoxScores.push({
      game,
      targetSide,
      oppSide,
      teamName: targetSide === 'home' ? game.homeTeamName : game.awayTeamName,
      teamColor: targetSide === 'home' ? game.homeTeamColor : game.awayTeamColor,
      teamTrackingMode:
        targetSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode,
      teamRows: teamBox.rows,
      teamTotals: teamBox.totals,
      oppTeamName: oppSide === 'home' ? game.homeTeamName : game.awayTeamName,
      oppTeamColor: oppSide === 'home' ? game.homeTeamColor : game.awayTeamColor,
      oppTrackingMode:
        oppSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode,
      oppRows: oppBox.rows,
      oppTotals: oppBox.totals,
    });

    for (const ev of events) {
      const isTeamSideEvent =
        ev.teamSide === targetSide &&
        (!ev.teamId || ev.teamId === selectedTeamId);
      const isOppSideEvent =
        ev.teamSide === oppSide &&
        (isSameTeamBothSides || !ev.teamId || ev.teamId !== selectedTeamId);

      if (
        (ev.eventType === 'shot_made_2' ||
          ev.eventType === 'shot_miss_2' ||
          ev.eventType === 'shot_made_3' ||
          ev.eventType === 'shot_miss_3') &&
        ev.shotX >= 0 &&
        ev.shotY >= 0
      ) {
        if (isTeamSideEvent) {
          allShotEvents.push(ev);
        } else if (isOppSideEvent) {
          opponentShotEvents.push(ev);
        }
      }
    }

    const oppHasStats = hasAnyBoxScoreStat(oppBox.totals);
    const oppPossGame = oppHasStats
      ? estimateSidePossessions(oppBox.totals, teamBox.totals)
      : 0;

    for (const row of teamBox.rows) {
      if (row.isTeamRow || !row.playerId) continue;
      const hasStats = hasAnyBoxScoreStat(row);
      const hasMinutesOrPm = row.minutesSec > 0 || row.plusMinus !== 0;
      if (!hasStats && !hasMinutesOrPm) continue;

      const agg = ensurePlayerAgg(row.playerId);
      agg.gamesSet.add(game.id);
      if (row.minutesSec > 0) {
        agg.minutesSecTotal += row.minutesSec;
        agg.minutesGames += 1;
      }
      if (row.minutesSec > 0 || row.plusMinus !== 0) {
        agg.plusMinusTotal += row.plusMinus;
        agg.plusMinusGames += 1;
      }
      agg.pts += row.pts;
      agg.oreb += row.oreb;
      agg.dreb += row.dreb;
      agg.reb += row.reb;
      agg.ast += row.ast;
      agg.stl += row.stl;
      agg.blk += row.blk;
      agg.tov += row.tov;
      agg.pf += row.pf;
      agg.fd += row.fd;
      agg.fgm += row.fgm;
      agg.fga += row.fga;
      agg.fg3m += row.fg3m;
      agg.fg3a += row.fg3a;
      agg.ftm += row.ftm;
      agg.fta += row.fta;
      agg.pir += row.pir;
      for (const [csId, count] of Object.entries(row.customCounts)) {
        if (count > 0) {
          agg.customTotals[csId] = (agg.customTotals[csId] || 0) + count;
        }
      }

      if (row.minutesSec > 0 && teamBox.totals.minutesSec > 0) {
        agg.advMinSec += row.minutesSec;
        agg.advTmMinSec += teamBox.totals.minutesSec;
        agg.advPFgm += row.fgm;
        agg.advPFga += row.fga;
        agg.advPFta += row.fta;
        agg.advPAst += row.ast;
        agg.advPTov += row.tov;
        agg.advTmFgm += teamBox.totals.fgm;
        agg.advTmFga += teamBox.totals.fga;
        agg.advTmFta += teamBox.totals.fta;
        agg.advTmTov += teamBox.totals.tov;

        if (oppHasStats) {
          agg.advOppMinSec += row.minutesSec;
          agg.advOppTmMinSec += teamBox.totals.minutesSec;
          agg.advPOreb += row.oreb;
          agg.advPDreb += row.dreb;
          agg.advPReb += row.reb;
          agg.advPStl += row.stl;
          agg.advPBlk += row.blk;
          agg.advTmOreb += teamBox.totals.oreb;
          agg.advTmDreb += teamBox.totals.dreb;
          agg.advTmReb += teamBox.totals.reb;
          agg.advOppOreb += oppBox.totals.oreb;
          agg.advOppDreb += oppBox.totals.dreb;
          agg.advOppReb += oppBox.totals.reb;
          agg.advOppFga += oppBox.totals.fga;
          agg.advOppFg3a += oppBox.totals.fg3a;
          agg.advOppPoss += oppPossGame;
        }
      }
    }

    const t = teamBox.totals;
    trendPoints.push({
      gameId: game.id,
      date: game.date,
      title: game.title,
      pts: t.pts,
      oppPts: oppBox.totals.pts,
      fgm: t.fgm,
      fga: t.fga,
      fgPct: t.fga > 0 ? Math.round((t.fgm / t.fga) * 100) : 0,
      fg3m: t.fg3m,
      fg3a: t.fg3a,
      fg3Pct: t.fg3a > 0 ? Math.round((t.fg3m / t.fg3a) * 100) : 0,
      ftm: t.ftm,
      fta: t.fta,
      ftPct: t.fta > 0 ? Math.round((t.ftm / t.fta) * 100) : 0,
      reb: t.reb,
      ast: t.ast,
      tov: t.tov,
      stl: t.stl,
      blk: t.blk,
      pf: t.pf,
      fd: t.fd,
      pir: t.pir,
      tsa: t.tsa,
      ptsPerTsa: t.ptsPerTsa,
    });
  }

  const playerAverages: PlayerSeasonRow[] = Array.from(playerAgg.entries())
    .map(([playerId, agg]) => {
      const p = playersById.get(playerId);
      const gp = Math.max(1, agg.gamesSet.size);
      const tsaTotal = computeTSA(agg.fga, agg.fta);

      const mp = agg.advMinSec / 60;
      const tmMp = agg.advTmMinSec / 60;
      const oppMp = agg.advOppMinSec / 60;
      const oppTmMp = agg.advOppTmMinSec / 60;

      const threePAr = agg.fga > 0 ? (agg.fg3a / agg.fga) * 100 : null;
      const tovDenom = agg.fga + 0.44 * agg.fta + agg.tov;
      const tovPct = tovDenom > 0 ? (agg.tov / tovDenom) * 100 : null;

      let astPct: number | null = null;
      let usgPct: number | null = null;
      if (mp > 0 && tmMp > 0) {
        const tmSlotRatio = mp / (tmMp / 5);
        const astDenom = tmSlotRatio * agg.advTmFgm - agg.advPFgm;
        if (astDenom > 0) {
          astPct = (100 * agg.advPAst) / astDenom;
        }
        const tmUsgDenom = agg.advTmFga + 0.44 * agg.advTmFta + agg.advTmTov;
        const usgDenom = mp * tmUsgDenom;
        if (usgDenom > 0) {
          usgPct =
            (100 *
              ((agg.advPFga + 0.44 * agg.advPFta + agg.advPTov) * (tmMp / 5))) /
            usgDenom;
        }
      }

      let orbPct: number | null = null;
      let drbPct: number | null = null;
      let rebPct: number | null = null;
      let blkPct: number | null = null;
      let stlPct: number | null = null;
      if (oppMp > 0 && oppTmMp > 0) {
        const oppSlot = oppTmMp / 5;
        const orbDenom = oppMp * (agg.advTmOreb + agg.advOppDreb);
        if (orbDenom > 0) {
          orbPct = (100 * (agg.advPOreb * oppSlot)) / orbDenom;
        }
        const drbDenom = oppMp * (agg.advTmDreb + agg.advOppOreb);
        if (drbDenom > 0) {
          drbPct = (100 * (agg.advPDreb * oppSlot)) / drbDenom;
        }
        const rebDenom = oppMp * (agg.advTmReb + agg.advOppReb);
        if (rebDenom > 0) {
          rebPct = (100 * (agg.advPReb * oppSlot)) / rebDenom;
        }
        const opp2PA = Math.max(0, agg.advOppFga - agg.advOppFg3a);
        const blkDenom = oppMp * opp2PA;
        if (blkDenom > 0) {
          blkPct = (100 * (agg.advPBlk * oppSlot)) / blkDenom;
        }
        const stlDenom = oppMp * agg.advOppPoss;
        if (stlDenom > 0) {
          stlPct = (100 * (agg.advPStl * oppSlot)) / stlDenom;
        }
      }

      return {
        playerId,
        name: p?.name || 'Unbekannt',
        jerseyNumber: p?.jerseyNumber || '–',
        position: p?.position || '–',
        gamesPlayed: agg.gamesSet.size,
        minutesSecTotal: agg.minutesSecTotal,
        minutesSecAvg:
          agg.minutesGames > 0
            ? Math.round(agg.minutesSecTotal / agg.minutesGames)
            : 0,
        minutesGames: agg.minutesGames,
        plusMinusTotal: agg.plusMinusTotal,
        plusMinusAvg:
          agg.plusMinusGames > 0
            ? Number((agg.plusMinusTotal / agg.plusMinusGames).toFixed(1))
            : null,
        ptsTotal: agg.pts,
        ppg: Number((agg.pts / gp).toFixed(1)),
        rpg: Number((agg.reb / gp).toFixed(1)),
        apg: Number((agg.ast / gp).toFixed(1)),
        spg: Number((agg.stl / gp).toFixed(1)),
        bpg: Number((agg.blk / gp).toFixed(1)),
        tpg: Number((agg.tov / gp).toFixed(1)),
        pfTotal: agg.pf,
        pfpg: Number((agg.pf / gp).toFixed(1)),
        fdTotal: agg.fd,
        fdpg: Number((agg.fd / gp).toFixed(1)),
        fgm: agg.fgm,
        fga: agg.fga,
        fg3m: agg.fg3m,
        fg3a: agg.fg3a,
        ftm: agg.ftm,
        fta: agg.fta,
        pirAvg: Number((agg.pir / gp).toFixed(1)),
        tsaTotal,
        tsaPg: Number((tsaTotal / gp).toFixed(1)),
        ptsPerTsa: computePtsPerTsa(agg.pts, agg.fga, agg.fta),
        advanced: {
          threePAr,
          astPct,
          orbPct,
          drbPct,
          rebPct,
          blkPct,
          stlPct,
          tovPct,
          usgPct,
        },
        customTotals: agg.customTotals,
      };
    })
    .sort((a, b) => b.ppg - a.ppg);

  const teamTotalsList = gameBoxScores.map((g) => g.teamTotals);
  const oppTotalsList = gameBoxScores.map((g) => g.oppTotals);

  const teamAverages = buildTeamSeasonAverages(teamTotalsList, oppTotalsList, customStats);
  const opponentAverages = buildTeamSeasonAverages(oppTotalsList, teamTotalsList, customStats);

  return {
    trendPoints,
    playerAverages,
    allShotEvents,
    opponentShotEvents,
    gameBoxScores,
    teamAverages,
    opponentAverages,
  };
}

export interface PlayerGameLogRow {
  game: Game;
  side: 'home' | 'away';
  teamId: string;
  teamName: string;
  teamColor: string;
  oppTeamName: string;
  teamPts: number;
  oppPts: number;
  result: 'W' | 'L' | 'T';
  stats: BoxScoreRow;
  teamTotals: BoxScoreRow;
  oppTotals: BoxScoreRow;
  advanced: AdvancedPctStats;
  eventCount: number;
}

export interface PlayerQuarterSplit {
  quarter: Quarter;
  pts: number;
  fgm: number;
  fga: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  fd: number;
  pir: number;
  tsa: number;
  ptsPerTsa: number | null;
}

export interface PlayerProfileSummary {
  gamesPlayed: number;
  wins: number;
  losses: number;
  ties: number;
  minutesSecTotal: number;
  minutesSecAvg: number;
  minutesGames: number;
  plusMinusTotal: number;
  plusMinusAvg: number | null;
  ptsTotal: number;
  ppg: number;
  ptsHigh: number;
  fgm: number;
  fga: number;
  fgPct: number;
  fg2m: number;
  fg2a: number;
  fg2Pct: number;
  fg3m: number;
  fg3a: number;
  fg3Pct: number;
  ftm: number;
  fta: number;
  ftPct: number;
  efgPct: number;
  tsPct: number;
  tsaTotal: number;
  tsaPg: number;
  ptsPerTsa: number | null;
  orebTotal: number;
  orebPg: number;
  drebTotal: number;
  drebPg: number;
  rebTotal: number;
  rpg: number;
  rebHigh: number;
  astTotal: number;
  apg: number;
  astHigh: number;
  stlTotal: number;
  spg: number;
  blkTotal: number;
  bpg: number;
  tovTotal: number;
  tpg: number;
  pfTotal: number;
  pfpg: number;
  fdTotal: number;
  fdpg: number;
  pirTotal: number;
  pirAvg: number;
  pirHigh: number;
  advanced: AdvancedPctStats;
  customTotals: Record<string, number>;
  customPg: Record<string, number>;
}

export interface PlayerProfileAnalytics {
  summary: PlayerProfileSummary;
  gameLogs: PlayerGameLogRow[];
  playerEvents: GameEvent[];
  playerShotEvents: GameEvent[];
  quarterSplits: PlayerQuarterSplit[];
  teamOptions: { id: string; name: string; color: string; gamesCount: number }[];
}

export function computePlayerProfileAnalytics(
  playerId: string,
  games: Game[],
  eventsByGame: Record<string, GameEvent[]>,
  playersById: Map<string, Player>,
  customStats: CustomStat[] = [],
  teamFilterId = 'all'
): PlayerProfileAnalytics {
  const emptyCustom: Record<string, number> = {};
  for (const cs of customStats) emptyCustom[cs.id] = 0;

  const emptyAdvanced: AdvancedPctStats = {
    threePAr: null,
    astPct: null,
    orbPct: null,
    drbPct: null,
    rebPct: null,
    blkPct: null,
    stlPct: null,
    tovPct: null,
    usgPct: null,
  };

  const emptySummary: PlayerProfileSummary = {
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    ties: 0,
    minutesSecTotal: 0,
    minutesSecAvg: 0,
    minutesGames: 0,
    plusMinusTotal: 0,
    plusMinusAvg: null,
    ptsTotal: 0,
    ppg: 0,
    ptsHigh: 0,
    fgm: 0,
    fga: 0,
    fgPct: 0,
    fg2m: 0,
    fg2a: 0,
    fg2Pct: 0,
    fg3m: 0,
    fg3a: 0,
    fg3Pct: 0,
    ftm: 0,
    fta: 0,
    ftPct: 0,
    efgPct: 0,
    tsPct: 0,
    tsaTotal: 0,
    tsaPg: 0,
    ptsPerTsa: null,
    orebTotal: 0,
    orebPg: 0,
    drebTotal: 0,
    drebPg: 0,
    rebTotal: 0,
    rpg: 0,
    rebHigh: 0,
    astTotal: 0,
    apg: 0,
    astHigh: 0,
    stlTotal: 0,
    spg: 0,
    blkTotal: 0,
    bpg: 0,
    tovTotal: 0,
    tpg: 0,
    pfTotal: 0,
    pfpg: 0,
    fdTotal: 0,
    fdpg: 0,
    pirTotal: 0,
    pirAvg: 0,
    pirHigh: 0,
    advanced: emptyAdvanced,
    customTotals: { ...emptyCustom },
    customPg: { ...emptyCustom },
  };

  if (!playerId) {
    return {
      summary: emptySummary,
      gameLogs: [],
      playerEvents: [],
      playerShotEvents: [],
      quarterSplits: [],
      teamOptions: [],
    };
  }

  const player = playersById.get(playerId);
  const sortedGames = [...games].sort((a, b) => a.date.localeCompare(b.date));
  const teamOptionMap = new Map<string, { id: string; name: string; color: string; gamesCount: number }>();

  const gameLogs: PlayerGameLogRow[] = [];
  const playerEvents: GameEvent[] = [];
  const playerShotEvents: GameEvent[] = [];

  const quartersOrder: Quarter[] = ['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2'];
  const quarterMap = new Map<Quarter, PlayerQuarterSplit>();
  for (const q of quartersOrder) {
    quarterMap.set(q, {
      quarter: q,
      pts: 0,
      fgm: 0,
      fga: 0,
      fg3m: 0,
      fg3a: 0,
      ftm: 0,
      fta: 0,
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
    });
  }

  for (const game of sortedGames) {
    const events = eventsByGame[game.id] || [];
    const matchingEvents = events.filter(
      (ev) => ev.playerId === playerId && !ev.isTeamStat
    );

    let side: 'home' | 'away';
    if (game.manualBoxScore) {
      const homeEntry = (game.manualHomeBoxScore || []).find(
        (e) => !e.isTeamRow && e.playerId === playerId
      );
      const awayEntry = (game.manualAwayBoxScore || []).find(
        (e) => !e.isTeamRow && e.playerId === playerId
      );
      const homeRow = homeEntry ? manualEntryToBoxScoreRow(homeEntry, customStats) : null;
      const awayRow = awayEntry ? manualEntryToBoxScoreRow(awayEntry, customStats) : null;
      const homeHasStats = homeRow
        ? hasAnyBoxScoreStat(homeRow) || homeRow.minutesSec > 0 || homeRow.plusMinus !== 0
        : false;
      const awayHasStats = awayRow
        ? hasAnyBoxScoreStat(awayRow) || awayRow.minutesSec > 0 || awayRow.plusMinus !== 0
        : false;
      if (!homeHasStats && !awayHasStats) continue;
      side = awayHasStats && !homeHasStats ? 'away' : 'home';
    } else {
      const homeOfficial = game.timelineOfficialStats?.home?.[playerId];
      const awayOfficial = game.timelineOfficialStats?.away?.[playerId];
      const hasHomeOfficial = Boolean(
        homeOfficial && (homeOfficial.minutesSec > 0 || homeOfficial.plusMinus !== 0)
      );
      const hasAwayOfficial = Boolean(
        awayOfficial && (awayOfficial.minutesSec > 0 || awayOfficial.plusMinus !== 0)
      );

      if (matchingEvents.length === 0 && !hasHomeOfficial && !hasAwayOfficial) continue;

      // Determine which side/team the player played for in this game
      const homeCount = matchingEvents.filter((ev) => ev.teamSide === 'home').length;
      const awayCount = matchingEvents.filter((ev) => ev.teamSide === 'away').length;
      side =
        awayCount > homeCount
          ? 'away'
          : homeCount > 0
          ? 'home'
          : hasAwayOfficial && !hasHomeOfficial
          ? 'away'
          : hasHomeOfficial
          ? 'home'
          : game.awayPlayerIds.includes(playerId) && !game.homePlayerIds.includes(playerId)
          ? 'away'
          : 'home';
    }

    const teamId = side === 'home' ? game.homeTeamId : game.awayTeamId;
    const teamName = side === 'home' ? game.homeTeamName : game.awayTeamName;
    const teamColor = side === 'home' ? game.homeTeamColor : game.awayTeamColor;
    const oppTeamName = side === 'home' ? game.awayTeamName : game.homeTeamName;

    if (teamId) {
      const existingTeamOpt = teamOptionMap.get(teamId);
      if (existingTeamOpt) {
        existingTeamOpt.gamesCount += 1;
      } else {
        teamOptionMap.set(teamId, {
          id: teamId,
          name: teamName,
          color: teamColor,
          gamesCount: 1,
        });
      }
    }

    if (teamFilterId !== 'all' && teamId !== teamFilterId) {
      continue;
    }

    const teamBox = computeBoxScore(events, side, playersById, game, customStats);
    const oppSide: 'home' | 'away' = side === 'home' ? 'away' : 'home';
    const oppBox = computeBoxScore(events, oppSide, playersById, game, customStats);

    const row =
      teamBox.rows.find((r) => r.playerId === playerId) ||
      (() => {
        const fallback = createEmptyRow(
          playerId,
          playerId,
          player?.name || 'Unbekannt',
          player?.jerseyNumber || '–',
          player?.position || '–',
          false
        );
        const officialEntry = game.timelineOfficialStats?.[side]?.[playerId];
        if (officialEntry) {
          fallback.minutesSec = clampMinutesSec(officialEntry.minutesSec);
          fallback.plusMinus = clampPlusMinus(officialEntry.plusMinus);
        }
        for (const ev of matchingEvents) applyEventToRow(fallback, ev);
        return finalizeRow(fallback);
      })();

    const teamPts = teamBox.totals.pts;
    const oppPts = oppBox.totals.pts;
    const result: 'W' | 'L' | 'T' =
      teamPts > oppPts ? 'W' : teamPts < oppPts ? 'L' : 'T';

    gameLogs.push({
      game,
      side,
      teamId,
      teamName,
      teamColor,
      oppTeamName,
      teamPts,
      oppPts,
      result,
      stats: row,
      teamTotals: teamBox.totals,
      oppTotals: oppBox.totals,
      advanced: computePlayerAdvancedStats(row, teamBox.totals, oppBox.totals),
      eventCount: matchingEvents.length,
    });

    for (const ev of matchingEvents) {
      playerEvents.push(ev);

      if (
        (ev.eventType === 'shot_made_2' ||
          ev.eventType === 'shot_miss_2' ||
          ev.eventType === 'shot_made_3' ||
          ev.eventType === 'shot_miss_3') &&
        ev.shotX >= 0 &&
        ev.shotY >= 0
      ) {
        playerShotEvents.push(ev);
      }

      const qs = quarterMap.get(ev.quarter);
      if (qs) {
        if (ev.eventType === 'shot_made_2') {
          qs.pts += 2;
          qs.fgm += 1;
          qs.fga += 1;
          qs.pir += 2;
        } else if (ev.eventType === 'shot_miss_2') {
          qs.fga += 1;
          qs.pir -= 1;
        } else if (ev.eventType === 'shot_made_3') {
          qs.pts += 3;
          qs.fgm += 1;
          qs.fga += 1;
          qs.fg3m += 1;
          qs.fg3a += 1;
          qs.pir += 3;
        } else if (ev.eventType === 'shot_miss_3') {
          qs.fga += 1;
          qs.fg3a += 1;
          qs.pir -= 1;
        } else if (ev.eventType === 'ft_made') {
          qs.pts += 1;
          qs.ftm += 1;
          qs.fta += 1;
          qs.pir += 1;
        } else if (ev.eventType === 'ft_miss') {
          qs.fta += 1;
          qs.pir -= 1;
        } else if (ev.eventType === 'rebound_off' || ev.eventType === 'rebound_def') {
          qs.reb += 1;
          qs.pir += 1;
        } else if (ev.eventType === 'assist') {
          qs.ast += 1;
          qs.pir += 1;
        } else if (ev.eventType === 'steal') {
          qs.stl += 1;
          qs.pir += 1;
        } else if (ev.eventType === 'block') {
          qs.blk += 1;
          qs.pir += 1;
        } else if (ev.eventType === 'turnover') {
          qs.tov += 1;
          qs.pir -= 1;
        } else if (ev.eventType === 'foul' || ev.eventType === 'foul_offensive') {
          qs.pf += 1;
        } else if (ev.eventType === 'foul_drawn') {
          qs.fd += 1;
        }
      }
    }
  }

  const gp = gameLogs.length;
  if (gp === 0) {
    return {
      summary: emptySummary,
      gameLogs: [],
      playerEvents: [],
      playerShotEvents: [],
      quarterSplits: [],
      teamOptions: Array.from(teamOptionMap.values()),
    };
  }

  let wins = 0;
  let losses = 0;
  let ties = 0;
  let minutesSecTotal = 0;
  let minutesGames = 0;
  let plusMinusTotal = 0;
  let plusMinusGames = 0;
  let ptsTotal = 0;
  let ptsHigh = 0;
  let fgm = 0;
  let fga = 0;
  let fg2m = 0;
  let fg2a = 0;
  let fg3m = 0;
  let fg3a = 0;
  let ftm = 0;
  let fta = 0;
  let orebTotal = 0;
  let drebTotal = 0;
  let rebTotal = 0;
  let rebHigh = 0;
  let astTotal = 0;
  let astHigh = 0;
  let stlTotal = 0;
  let blkTotal = 0;
  let tovTotal = 0;
  let pfTotal = 0;
  let fdTotal = 0;
  let pirTotal = 0;
  let pirHigh = Number.NEGATIVE_INFINITY;
  const customTotals: Record<string, number> = { ...emptyCustom };

  let advMinSec = 0;
  let advTmMinSec = 0;
  let advPFgm = 0;
  let advPFga = 0;
  let advPFta = 0;
  let advPAst = 0;
  let advPTov = 0;
  let advTmFgm = 0;
  let advTmFga = 0;
  let advTmFta = 0;
  let advTmTov = 0;

  let advOppMinSec = 0;
  let advOppTmMinSec = 0;
  let advPOreb = 0;
  let advPDreb = 0;
  let advPReb = 0;
  let advPStl = 0;
  let advPBlk = 0;
  let advTmOreb = 0;
  let advTmDreb = 0;
  let advTmReb = 0;
  let advOppOreb = 0;
  let advOppDreb = 0;
  let advOppReb = 0;
  let advOppFga = 0;
  let advOppFg3a = 0;
  let advOppPoss = 0;

  for (const log of gameLogs) {
    if (log.result === 'W') wins += 1;
    else if (log.result === 'L') losses += 1;
    else ties += 1;

    const s = log.stats;
    if (s.minutesSec > 0) {
      minutesSecTotal += s.minutesSec;
      minutesGames += 1;
    }
    if (s.minutesSec > 0 || s.plusMinus !== 0) {
      plusMinusTotal += s.plusMinus;
      plusMinusGames += 1;
    }
    ptsTotal += s.pts;
    if (s.pts > ptsHigh) ptsHigh = s.pts;
    fgm += s.fgm;
    fga += s.fga;
    fg2m += s.fg2m;
    fg2a += s.fg2a;
    fg3m += s.fg3m;
    fg3a += s.fg3a;
    ftm += s.ftm;
    fta += s.fta;
    orebTotal += s.oreb;
    drebTotal += s.dreb;
    rebTotal += s.reb;
    if (s.reb > rebHigh) rebHigh = s.reb;
    astTotal += s.ast;
    if (s.ast > astHigh) astHigh = s.ast;
    stlTotal += s.stl;
    blkTotal += s.blk;
    tovTotal += s.tov;
    pfTotal += s.pf;
    fdTotal += s.fd;
    pirTotal += s.pir;
    if (s.pir > pirHigh) pirHigh = s.pir;

    for (const [csId, count] of Object.entries(s.customCounts)) {
      customTotals[csId] = (customTotals[csId] || 0) + count;
    }

    if (s.minutesSec > 0 && log.teamTotals.minutesSec > 0) {
      advMinSec += s.minutesSec;
      advTmMinSec += log.teamTotals.minutesSec;
      advPFgm += s.fgm;
      advPFga += s.fga;
      advPFta += s.fta;
      advPAst += s.ast;
      advPTov += s.tov;
      advTmFgm += log.teamTotals.fgm;
      advTmFga += log.teamTotals.fga;
      advTmFta += log.teamTotals.fta;
      advTmTov += log.teamTotals.tov;

      if (hasAnyBoxScoreStat(log.oppTotals)) {
        advOppMinSec += s.minutesSec;
        advOppTmMinSec += log.teamTotals.minutesSec;
        advPOreb += s.oreb;
        advPDreb += s.dreb;
        advPReb += s.reb;
        advPStl += s.stl;
        advPBlk += s.blk;
        advTmOreb += log.teamTotals.oreb;
        advTmDreb += log.teamTotals.dreb;
        advTmReb += log.teamTotals.reb;
        advOppOreb += log.oppTotals.oreb;
        advOppDreb += log.oppTotals.dreb;
        advOppReb += log.oppTotals.reb;
        advOppFga += log.oppTotals.fga;
        advOppFg3a += log.oppTotals.fg3a;
        advOppPoss += estimateSidePossessions(log.oppTotals, log.teamTotals);
      }
    }
  }

  const avg1 = (v: number) => Number((v / gp).toFixed(1));
  const customPg: Record<string, number> = {};
  for (const [csId, total] of Object.entries(customTotals)) {
    customPg[csId] = avg1(total);
  }

  const mp = advMinSec / 60;
  const tmMp = advTmMinSec / 60;
  const oppMp = advOppMinSec / 60;
  const oppTmMp = advOppTmMinSec / 60;

  const summaryThreePAr = fga > 0 ? (fg3a / fga) * 100 : null;
  const summaryTovDenom = fga + 0.44 * fta + tovTotal;
  const summaryTovPct = summaryTovDenom > 0 ? (tovTotal / summaryTovDenom) * 100 : null;

  let summaryAstPct: number | null = null;
  let summaryUsgPct: number | null = null;
  if (mp > 0 && tmMp > 0) {
    const astDenom = (mp / (tmMp / 5)) * advTmFgm - advPFgm;
    if (astDenom > 0) summaryAstPct = (100 * advPAst) / astDenom;
    const usgDenom = mp * (advTmFga + 0.44 * advTmFta + advTmTov);
    if (usgDenom > 0) {
      summaryUsgPct =
        (100 * ((advPFga + 0.44 * advPFta + advPTov) * (tmMp / 5))) / usgDenom;
    }
  }

  let summaryOrbPct: number | null = null;
  let summaryDrbPct: number | null = null;
  let summaryRebPct: number | null = null;
  let summaryBlkPct: number | null = null;
  let summaryStlPct: number | null = null;
  if (oppMp > 0 && oppTmMp > 0) {
    const oppSlot = oppTmMp / 5;
    const orbDenom = oppMp * (advTmOreb + advOppDreb);
    if (orbDenom > 0) summaryOrbPct = (100 * (advPOreb * oppSlot)) / orbDenom;
    const drbDenom = oppMp * (advTmDreb + advOppOreb);
    if (drbDenom > 0) summaryDrbPct = (100 * (advPDreb * oppSlot)) / drbDenom;
    const rebDenom = oppMp * (advTmReb + advOppReb);
    if (rebDenom > 0) summaryRebPct = (100 * (advPReb * oppSlot)) / rebDenom;
    const opp2PA = Math.max(0, advOppFga - advOppFg3a);
    const blkDenom = oppMp * opp2PA;
    if (blkDenom > 0) summaryBlkPct = (100 * (advPBlk * oppSlot)) / blkDenom;
    const stlDenom = oppMp * advOppPoss;
    if (stlDenom > 0) summaryStlPct = (100 * (advPStl * oppSlot)) / stlDenom;
  }

  const tsDenom = 2 * (fga + 0.44 * fta);
  const tsaTotal = computeTSA(fga, fta);
  const summary: PlayerProfileSummary = {
    gamesPlayed: gp,
    wins,
    losses,
    ties,
    minutesSecTotal,
    minutesSecAvg: minutesGames > 0 ? Math.round(minutesSecTotal / minutesGames) : 0,
    minutesGames,
    plusMinusTotal,
    plusMinusAvg:
      plusMinusGames > 0
        ? Number((plusMinusTotal / plusMinusGames).toFixed(1))
        : null,
    ptsTotal,
    ppg: avg1(ptsTotal),
    ptsHigh,
    fgm,
    fga,
    fgPct: fga > 0 ? Math.round((fgm / fga) * 100) : 0,
    fg2m,
    fg2a,
    fg2Pct: fg2a > 0 ? Math.round((fg2m / fg2a) * 100) : 0,
    fg3m,
    fg3a,
    fg3Pct: fg3a > 0 ? Math.round((fg3m / fg3a) * 100) : 0,
    ftm,
    fta,
    ftPct: fta > 0 ? Math.round((ftm / fta) * 100) : 0,
    efgPct: fga > 0 ? Math.round(((fgm + 0.5 * fg3m) / fga) * 100) : 0,
    tsPct: tsDenom > 0 ? Math.round((ptsTotal / tsDenom) * 100) : 0,
    tsaTotal,
    tsaPg: avg1(tsaTotal),
    ptsPerTsa: computePtsPerTsa(ptsTotal, fga, fta),
    orebTotal,
    orebPg: avg1(orebTotal),
    drebTotal,
    drebPg: avg1(drebTotal),
    rebTotal,
    rpg: avg1(rebTotal),
    rebHigh,
    astTotal,
    apg: avg1(astTotal),
    astHigh,
    stlTotal,
    spg: avg1(stlTotal),
    blkTotal,
    bpg: avg1(blkTotal),
    tovTotal,
    tpg: avg1(tovTotal),
    pfTotal,
    pfpg: avg1(pfTotal),
    fdTotal,
    fdpg: avg1(fdTotal),
    pirTotal,
    pirAvg: avg1(pirTotal),
    pirHigh: pirHigh === Number.NEGATIVE_INFINITY ? 0 : pirHigh,
    advanced: {
      threePAr: summaryThreePAr,
      astPct: summaryAstPct,
      orbPct: summaryOrbPct,
      drbPct: summaryDrbPct,
      rebPct: summaryRebPct,
      blkPct: summaryBlkPct,
      stlPct: summaryStlPct,
      tovPct: summaryTovPct,
      usgPct: summaryUsgPct,
    },
    customTotals,
    customPg,
  };

  const quarterSplits = quartersOrder
    .map((q) => {
      const qs = quarterMap.get(q)!;
      return {
        ...qs,
        tsa: computeTSA(qs.fga, qs.fta),
        ptsPerTsa: computePtsPerTsa(qs.pts, qs.fga, qs.fta),
      };
    })
    .filter(
      (qs) =>
        qs.pts > 0 ||
        qs.fga > 0 ||
        qs.fta > 0 ||
        qs.reb > 0 ||
        qs.ast > 0 ||
        qs.stl > 0 ||
        qs.blk > 0 ||
        qs.tov > 0 ||
        qs.pf > 0 ||
        qs.fd > 0 ||
        qs.quarter === 'Q1' ||
        qs.quarter === 'Q2' ||
        qs.quarter === 'Q3' ||
        qs.quarter === 'Q4'
    );

  return {
    summary,
    gameLogs,
    playerEvents,
    playerShotEvents,
    quarterSplits,
    teamOptions: Array.from(teamOptionMap.values()),
  };
}

export interface TeamFourFactors {
  efgPct: number | null; // (FG + 0.5 * 3P) / FGA * 100
  tovPct: number | null; // 100 * TOV / (FGA + 0.44 * FTA + TOV)
  orbPct: number | null; // 100 * ORB / (ORB + OppDRB)
  drbPct: number | null; // 100 * DRB / (OppORB + DRB)
  ftPerFga: number | null; // FTM / FGA
  possessions: number | null;
  offRating: number | null; // 100 * PTS / Possessions
  tsPct: number | null; // 100 * PTS / (2 * (FGA + 0.44 * FTA))
}

export interface GameOverviewMetrics {
  home: TeamFourFactors;
  away: TeamFourFactors;
  homeTotals: BoxScoreRow;
  awayTotals: BoxScoreRow;
  homeScore: number;
  awayScore: number;
  hasStats: boolean;
  pacePossessions: number | null;
}

function estimateSidePossessions(tm: BoxScoreRow, opp: BoxScoreRow): number {
  const rebPool = tm.oreb + opp.dreb;
  const orbFactor = rebPool > 0 ? tm.oreb / rebPool : 0;
  return Math.max(
    0,
    tm.fga +
      0.4 * tm.fta -
      1.07 * orbFactor * (tm.fga - tm.fgm) +
      tm.tov
  );
}

export function computeTeamFourFactors(
  tm: BoxScoreRow,
  opp: BoxScoreRow,
  sharedPossessions: number | null
): TeamFourFactors {
  const efgPct =
    tm.fga > 0 ? ((tm.fgm + 0.5 * tm.fg3m) / tm.fga) * 100 : null;
  const tovDenom = tm.fga + 0.44 * tm.fta + tm.tov;
  const tovPct = tovDenom > 0 ? (tm.tov / tovDenom) * 100 : null;
  const orbDenom = tm.oreb + opp.dreb;
  const orbPct = orbDenom > 0 ? (tm.oreb / orbDenom) * 100 : null;
  const drbDenom = tm.dreb + opp.oreb;
  const drbPct = drbDenom > 0 ? (tm.dreb / drbDenom) * 100 : null;
  const ftPerFga = tm.fga > 0 ? tm.ftm / tm.fga : null;
  const tsa = tm.fga + 0.44 * tm.fta;
  const tsPct = tsa > 0 ? (tm.pts / (2 * tsa)) * 100 : null;
  const offRating =
    sharedPossessions !== null && sharedPossessions > 0
      ? (tm.pts / sharedPossessions) * 100
      : null;

  return {
    efgPct,
    tovPct,
    orbPct,
    drbPct,
    ftPerFga,
    possessions: sharedPossessions,
    offRating,
    tsPct,
  };
}

export function computeGameOverviewMetrics(
  events: GameEvent[],
  playersById: Map<string, Player>,
  game: Game,
  customStats: CustomStat[]
): GameOverviewMetrics {
  const homeBox = computeBoxScore(events, 'home', playersById, game, customStats);
  const awayBox = computeBoxScore(events, 'away', playersById, game, customStats);
  const h = homeBox.totals;
  const a = awayBox.totals;

  const homeHasActivity = hasAnyBoxScoreStat(h);
  const awayHasActivity = hasAnyBoxScoreStat(a);
  const hasStats = homeHasActivity || awayHasActivity;

  let pacePossessions: number | null = null;
  if (hasStats) {
    const hPoss = estimateSidePossessions(h, a);
    const aPoss = estimateSidePossessions(a, h);
    if (homeHasActivity && awayHasActivity) {
      pacePossessions = 0.5 * (hPoss + aPoss);
    } else if (homeHasActivity) {
      pacePossessions = hPoss;
    } else {
      pacePossessions = aPoss;
    }
    if (pacePossessions <= 0) pacePossessions = null;
  }

  return {
    home: computeTeamFourFactors(h, a, pacePossessions),
    away: computeTeamFourFactors(a, h, pacePossessions),
    homeTotals: h,
    awayTotals: a,
    homeScore: homeBox.score,
    awayScore: awayBox.score,
    hasStats,
    pacePossessions,
  };
}

export function computePlayerAdvancedStats(
  row: BoxScoreRow,
  teamTotals: BoxScoreRow,
  oppTotals?: BoxScoreRow | null
): AdvancedPctStats {
  const threePAr = row.fga > 0 ? (row.fg3a / row.fga) * 100 : null;
  const tovDenom = row.fga + 0.44 * row.fta + row.tov;
  const tovPct = tovDenom > 0 ? (row.tov / tovDenom) * 100 : null;

  const mp = row.minutesSec / 60;
  const tmMp = teamTotals.minutesSec / 60;
  if (mp <= 0 || tmMp <= 0) {
    return {
      threePAr,
      astPct: null,
      orbPct: null,
      drbPct: null,
      rebPct: null,
      blkPct: null,
      stlPct: null,
      tovPct,
      usgPct: null,
    };
  }

  const slotScale = tmMp / 5;
  const astDenom = (mp / slotScale) * teamTotals.fgm - row.fgm;
  const astPct = astDenom > 0 ? (100 * row.ast) / astDenom : null;

  const tmUsgDenom = teamTotals.fga + 0.44 * teamTotals.fta + teamTotals.tov;
  const usgDenom = mp * tmUsgDenom;
  const usgPct =
    usgDenom > 0
      ? (100 * ((row.fga + 0.44 * row.fta + row.tov) * slotScale)) / usgDenom
      : null;

  const oppHasStats = oppTotals ? hasAnyBoxScoreStat(oppTotals) : false;
  if (!oppTotals || !oppHasStats) {
    return {
      threePAr,
      astPct,
      orbPct: null,
      drbPct: null,
      rebPct: null,
      blkPct: null,
      stlPct: null,
      tovPct,
      usgPct,
    };
  }

  const orbDenom = mp * (teamTotals.oreb + oppTotals.dreb);
  const orbPct = orbDenom > 0 ? (100 * (row.oreb * slotScale)) / orbDenom : null;

  const drbDenom = mp * (teamTotals.dreb + oppTotals.oreb);
  const drbPct = drbDenom > 0 ? (100 * (row.dreb * slotScale)) / drbDenom : null;

  const rebDenom = mp * (teamTotals.reb + oppTotals.reb);
  const rebPct = rebDenom > 0 ? (100 * (row.reb * slotScale)) / rebDenom : null;

  const opp2PA = Math.max(0, oppTotals.fga - oppTotals.fg3a);
  const blkDenom = mp * opp2PA;
  const blkPct = blkDenom > 0 ? (100 * (row.blk * slotScale)) / blkDenom : null;

  const oppPoss = estimateSidePossessions(oppTotals, teamTotals);
  const stlDenom = mp * oppPoss;
  const stlPct = stlDenom > 0 ? (100 * (row.stl * slotScale)) / stlDenom : null;

  return {
    threePAr,
    astPct,
    orbPct,
    drbPct,
    rebPct,
    blkPct,
    stlPct,
    tovPct,
    usgPct,
  };
}

export function computeTeamAdvancedStats(
  teamTotals: BoxScoreRow,
  oppTotals?: BoxScoreRow | null
): AdvancedPctStats {
  const threePAr =
    teamTotals.fga > 0 ? (teamTotals.fg3a / teamTotals.fga) * 100 : null;
  const tovDenom = teamTotals.fga + 0.44 * teamTotals.fta + teamTotals.tov;
  const tovPct = tovDenom > 0 ? (teamTotals.tov / tovDenom) * 100 : null;
  const astPct =
    teamTotals.fgm > 0 ? (teamTotals.ast / teamTotals.fgm) * 100 : null;

  const oppHasStats = oppTotals ? hasAnyBoxScoreStat(oppTotals) : false;
  if (!oppTotals || !oppHasStats) {
    return {
      threePAr,
      astPct,
      orbPct: null,
      drbPct: null,
      rebPct: null,
      blkPct: null,
      stlPct: null,
      tovPct,
      usgPct: null,
    };
  }

  const orbDenom = teamTotals.oreb + oppTotals.dreb;
  const orbPct = orbDenom > 0 ? (teamTotals.oreb / orbDenom) * 100 : null;

  const drbDenom = teamTotals.dreb + oppTotals.oreb;
  const drbPct = drbDenom > 0 ? (teamTotals.dreb / drbDenom) * 100 : null;

  const rebDenom = teamTotals.reb + oppTotals.reb;
  const rebPct = rebDenom > 0 ? (teamTotals.reb / rebDenom) * 100 : null;

  const opp2PA = Math.max(0, oppTotals.fga - oppTotals.fg3a);
  const blkPct = opp2PA > 0 ? (teamTotals.blk / opp2PA) * 100 : null;

  const oppPoss = estimateSidePossessions(oppTotals, teamTotals);
  const stlPct = oppPoss > 0 ? (teamTotals.stl / oppPoss) * 100 : null;

  return {
    threePAr,
    astPct,
    orbPct,
    drbPct,
    rebPct,
    blkPct,
    stlPct,
    tovPct,
    usgPct: null,
  };
}


