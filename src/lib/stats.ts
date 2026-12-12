import type {
  BoxScoreRow,
  CustomStat,
  EventFilterState,
  Game,
  GameEvent,
  Player,
  Quarter,
} from '../types/basketball';
import { EVENT_TYPE_LABELS } from './validation';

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
  return row;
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

  return Array.from(map.values()).sort((a, b) => {
    if (b.fga !== a.fga) return b.fga - a.fga;
    return a.label.localeCompare(b.label, 'de');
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
          clipCount: 0,
          firstGameId: ev.gameId,
          firstTimestampSec: ev.timestampSec,
          lastFinishByKey: new Map(),
        };
        map.set(playName, acc);
      }

      acc.clipCount += 1;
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
    .map(({ lastFinishByKey: _ignored, ...row }) => {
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
      return {
        ...row,
        successRatePct,
        ppp,
        efgPct,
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
  customTotals: Record<string, number>;
}

export function computeMultiGameAnalytics(
  games: Game[],
  eventsByGame: Record<string, GameEvent[]>,
  playersById: Map<string, Player>,
  selectedTeamId: string
): {
  trendPoints: GameTrendPoint[];
  playerAverages: PlayerSeasonRow[];
  allShotEvents: GameEvent[];
} {
  const sortedGames = [...games].sort((a, b) => a.date.localeCompare(b.date));
  const trendPoints: GameTrendPoint[] = [];
  const allShotEvents: GameEvent[] = [];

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
    const events = eventsByGame[game.id] || [];
    const matchesTeam =
      selectedTeamId === 'all' ||
      game.homeTeamId === selectedTeamId ||
      game.awayTeamId === selectedTeamId;
    if (!matchesTeam) continue;

    // Determine which side represents the selected team (or home by default when 'all')
    const targetSide: 'home' | 'away' =
      selectedTeamId !== 'all' && game.awayTeamId === selectedTeamId ? 'away' : 'home';
    const oppSide: 'home' | 'away' = targetSide === 'home' ? 'away' : 'home';

    let pts = 0;
    let oppPts = 0;
    let fgm = 0;
    let fga = 0;
    let fg3m = 0;
    let fg3a = 0;
    let ftm = 0;
    let fta = 0;
    let reb = 0;
    let ast = 0;
    let tov = 0;
    let stl = 0;
    let blk = 0;
    let pf = 0;
    let fd = 0;

    for (const ev of events) {
      if (
        (ev.eventType === 'shot_made_2' ||
          ev.eventType === 'shot_miss_2' ||
          ev.eventType === 'shot_made_3' ||
          ev.eventType === 'shot_miss_3') &&
        ev.shotX >= 0 &&
        ev.shotY >= 0
      ) {
        if (selectedTeamId === 'all' || ev.teamSide === targetSide) {
          allShotEvents.push(ev);
        }
      }

      if (ev.teamSide === oppSide) {
        if (ev.eventType === 'shot_made_2') oppPts += 2;
        else if (ev.eventType === 'shot_made_3') oppPts += 3;
        else if (ev.eventType === 'ft_made') oppPts += 1;
      }

      const includeForTeamTrend =
        selectedTeamId === 'all' ? ev.teamSide === 'home' : ev.teamSide === targetSide;

      if (includeForTeamTrend) {
        if (ev.eventType === 'shot_made_2') {
          pts += 2;
          fgm += 1;
          fga += 1;
        } else if (ev.eventType === 'shot_miss_2') {
          fga += 1;
        } else if (ev.eventType === 'shot_made_3') {
          pts += 3;
          fgm += 1;
          fga += 1;
          fg3m += 1;
          fg3a += 1;
        } else if (ev.eventType === 'shot_miss_3') {
          fga += 1;
          fg3a += 1;
        } else if (ev.eventType === 'ft_made') {
          pts += 1;
          ftm += 1;
          fta += 1;
        } else if (ev.eventType === 'ft_miss') {
          fta += 1;
        } else if (ev.eventType === 'rebound_off' || ev.eventType === 'rebound_def') {
          reb += 1;
        } else if (ev.eventType === 'assist') {
          ast += 1;
        } else if (ev.eventType === 'turnover') {
          tov += 1;
        } else if (ev.eventType === 'steal') {
          stl += 1;
        } else if (ev.eventType === 'block') {
          blk += 1;
        } else if (ev.eventType === 'foul' || ev.eventType === 'foul_offensive') {
          pf += 1;
        } else if (ev.eventType === 'foul_drawn') {
          fd += 1;
        }
      }

      // Player aggregation (across selected team or all players)
      const includeForPlayer =
        ev.playerId &&
        !ev.isTeamStat &&
        (selectedTeamId === 'all' || ev.teamSide === targetSide);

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

    const pir = pts + reb + ast + stl + blk - ((fga - fgm) + (fta - ftm) + tov);
    trendPoints.push({
      gameId: game.id,
      date: game.date,
      title: game.title,
      pts,
      oppPts,
      fgm,
      fga,
      fgPct: fga > 0 ? Math.round((fgm / fga) * 100) : 0,
      fg3m,
      fg3a,
      fg3Pct: fg3a > 0 ? Math.round((fg3m / fg3a) * 100) : 0,
      ftm,
      fta,
      ftPct: fta > 0 ? Math.round((ftm / fta) * 100) : 0,
      reb,
      ast,
      tov,
      stl,
      blk,
      pf,
      fd,
      pir,
    });
  }

  const playerAverages: PlayerSeasonRow[] = Array.from(playerAgg.entries())
    .map(([playerId, agg]) => {
      const p = playersById.get(playerId);
      const gp = Math.max(1, agg.gamesSet.size);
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
        customTotals: agg.customTotals,
      };
    })
    .sort((a, b) => b.ppg - a.ppg);

  return { trendPoints, playerAverages, allShotEvents };
}
