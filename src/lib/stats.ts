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
      rowMap.set(
        pid,
        createEmptyRow(pid, pid, p.name, p.jerseyNumber || '–', p.position || '–', false)
      );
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

export interface ShotClassificationBreakdownGroup {
  group: string;
  rows: Array<
    ShotClassificationBreakdown & { color: string; sortOrder: number }
  >;
}

export function groupShotClassificationBreakdown(
  rows: ShotClassificationBreakdown[],
  classifications: ShotClassification[]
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

  const byGroup = new Map<
    string,
    Array<ShotClassificationBreakdown & { color: string; sortOrder: number }>
  >();

  for (const row of rows) {
    const meta = metaByLabel.get(row.label);
    const grp = meta?.group?.trim() || 'Allgemein';
    const enriched = {
      ...row,
      color: meta?.color || '#38bdf8',
      sortOrder: meta?.sortOrder ?? 9999,
    };
    const arr = byGroup.get(grp) || [];
    arr.push(enriched);
    byGroup.set(grp, arr);
  }

  return Array.from(byGroup.entries())
    .map(([group, groupRows]) => ({
      group,
      rows: [...groupRows].sort((a, b) => {
        if (b.fga !== a.fga) return b.fga - a.fga;
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.label.localeCompare(b.label, 'de');
      }),
    }))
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
      pts: number;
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
    }
  >();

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

      // Player aggregation (across selected team)
      const includeForPlayer =
        !game.manualBoxScore &&
        ev.playerId &&
        !ev.isTeamStat &&
        isTeamSideEvent;

      if (includeForPlayer) {
        let agg = playerAgg.get(ev.playerId);
        if (!agg) {
          agg = {
            gamesSet: new Set<string>(),
            pts: 0,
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
          };
          playerAgg.set(ev.playerId, agg);
        }
        agg.gamesSet.add(game.id);

        if (ev.eventType === 'shot_made_2') {
          agg.pts += 2;
          agg.fgm += 1;
          agg.fga += 1;
          agg.pir += 2;
        } else if (ev.eventType === 'shot_miss_2') {
          agg.fga += 1;
          agg.pir -= 1;
        } else if (ev.eventType === 'shot_made_3') {
          agg.pts += 3;
          agg.fgm += 1;
          agg.fga += 1;
          agg.fg3m += 1;
          agg.fg3a += 1;
          agg.pir += 3;
        } else if (ev.eventType === 'shot_miss_3') {
          agg.fga += 1;
          agg.fg3a += 1;
          agg.pir -= 1;
        } else if (ev.eventType === 'ft_made') {
          agg.pts += 1;
          agg.ftm += 1;
          agg.fta += 1;
          agg.pir += 1;
        } else if (ev.eventType === 'ft_miss') {
          agg.fta += 1;
          agg.pir -= 1;
        } else if (ev.eventType === 'rebound_off' || ev.eventType === 'rebound_def') {
          agg.reb += 1;
          agg.pir += 1;
        } else if (ev.eventType === 'assist') {
          agg.ast += 1;
          agg.pir += 1;
        } else if (ev.eventType === 'steal') {
          agg.stl += 1;
          agg.pir += 1;
        } else if (ev.eventType === 'block') {
          agg.blk += 1;
          agg.pir += 1;
        } else if (ev.eventType === 'turnover') {
          agg.tov += 1;
          agg.pir -= 1;
        } else if (ev.eventType === 'foul' || ev.eventType === 'foul_offensive') {
          agg.pf += 1;
        } else if (ev.eventType === 'foul_drawn') {
          agg.fd += 1;
        } else if (ev.eventType === 'custom_stat' && ev.customStatId) {
          agg.customTotals[ev.customStatId] = (agg.customTotals[ev.customStatId] || 0) + 1;
        }
      }
    }

    if (game.manualBoxScore) {
      for (const row of teamBox.rows) {
        if (row.isTeamRow || !row.playerId || !hasAnyBoxScoreStat(row)) continue;
        let agg = playerAgg.get(row.playerId);
        if (!agg) {
          agg = {
            gamesSet: new Set<string>(),
            pts: 0,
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
          };
          playerAgg.set(row.playerId, agg);
        }
        agg.gamesSet.add(game.id);
        agg.pts += row.pts;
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
      return {
        playerId,
        name: p?.name || 'Unbekannt',
        jerseyNumber: p?.jerseyNumber || '–',
        position: p?.position || '–',
        gamesPlayed: agg.gamesSet.size,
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

  const emptySummary: PlayerProfileSummary = {
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    ties: 0,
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
      const homeHasStats = homeEntry
        ? hasAnyBoxScoreStat(manualEntryToBoxScoreRow(homeEntry, customStats))
        : false;
      const awayHasStats = awayEntry
        ? hasAnyBoxScoreStat(manualEntryToBoxScoreRow(awayEntry, customStats))
        : false;
      if (!homeHasStats && !awayHasStats) continue;
      side = awayHasStats && !homeHasStats ? 'away' : 'home';
    } else {
      if (matchingEvents.length === 0) continue;

      // Determine which side/team the player played for in this game
      const homeCount = matchingEvents.filter((ev) => ev.teamSide === 'home').length;
      const awayCount = matchingEvents.filter((ev) => ev.teamSide === 'away').length;
      side =
        awayCount > homeCount
          ? 'away'
          : homeCount > 0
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

  for (const log of gameLogs) {
    if (log.result === 'W') wins += 1;
    else if (log.result === 'L') losses += 1;
    else ties += 1;

    const s = log.stats;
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
  }

  const avg1 = (v: number) => Number((v / gp).toFixed(1));
  const customPg: Record<string, number> = {};
  for (const [csId, total] of Object.entries(customTotals)) {
    customPg[csId] = avg1(total);
  }

  const tsDenom = 2 * (fga + 0.44 * fta);
  const tsaTotal = computeTSA(fga, fta);
  const summary: PlayerProfileSummary = {
    gamesPlayed: gp,
    wins,
    losses,
    ties,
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


