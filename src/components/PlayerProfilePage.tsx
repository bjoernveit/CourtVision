import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Play,
  Users,
} from 'lucide-react';
import type {
  CustomStat,
  EventType,
  Game,
  GameEvent,
  Player,
  ShotClassification,
  Team,
} from '../types/basketball';
import {
  computePlayerProfileAnalytics,
  computePlaybookStats,
  computePtsPerTsa,
  computeShotClassificationStats,
  computeTSA,
  formatAdvancedPct,
  formatPct,
  formatPtsPerTsa,
  formatTsa,
  getPtsPerTsaColor,
  groupEventsIntoClips,
  groupShotClassificationBreakdown,
  type PlayStatsRow,
} from '../lib/stats';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
  formatMinutesSec,
  formatPlusMinus,
} from '../lib/validation';
import { ShotChart } from './ShotChart';
import { PlaybookStatsPanel } from './PlaybookStatsPanel';
import {
  SeasonClipModal,
  type ClipEventUpdates,
  type SeasonClipItem,
} from './SeasonClipModal';

interface PlayerProfilePageProps {
  players: Player[];
  teams: Team[];
  games: Game[];
  eventsByGame: Record<string, GameEvent[]>;
  loadingAllEvents: boolean;
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  defaultPreRollSec?: number;
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
  selectedPlayerId: string;
  linkedPlayerId?: string;
  onSelectPlayerId: (id: string) => void;
  teamFilter: string;
  onTeamFilterChange: (teamId: string) => void;
  onBack?: () => void;
  backLabel?: string;
  onOpenRoster?: () => void;
  isAdmin?: boolean;
  playTags?: string[];
  turnoverReasons?: string[];
  onUpdateEvent?: (
    gameId: string,
    eventId: string,
    updates: ClipEventUpdates
  ) => Promise<void>;
  onDeleteEvent?: (gameId: string, eventId: string) => Promise<void>;
  onOpenGame: (
    gameId: string,
    focus?: { timestampSec?: number; eventId?: string }
  ) => void;
}

type PlayerTrendMetric =
  | 'pts'
  | 'ptsPerTsa'
  | 'tsa'
  | 'pir'
  | 'fgPct'
  | 'fg3Pct'
  | 'reb'
  | 'ast'
  | 'tov';

const TREND_OPTIONS: {
  key: PlayerTrendMetric;
  label: string;
  shortLabel: string;
  unit: string;
}[] = [
  { key: 'pts', label: 'Punkte (PTS)', shortLabel: 'PTS', unit: 'PTS' },
  { key: 'ptsPerTsa', label: 'Punkte pro TSA (PKT/TSA)', shortLabel: 'PKT/TSA', unit: 'PKT/TSA' },
  { key: 'tsa', label: 'True Shooting Attempts (TSA)', shortLabel: 'TSA', unit: 'TSA' },
  { key: 'pir', label: 'Effizienz (EFF)', shortLabel: 'EFF', unit: 'EFF' },
  { key: 'fgPct', label: 'Feldwurfquote (FG%)', shortLabel: 'FG%', unit: '%' },
  { key: 'fg3Pct', label: 'Dreierquote (3P%)', shortLabel: '3P%', unit: '%' },
  { key: 'reb', label: 'Rebounds (REB)', shortLabel: 'REB', unit: 'REB' },
  { key: 'ast', label: 'Assists (AST)', shortLabel: 'AST', unit: 'AST' },
  { key: 'tov', label: 'Turnovers (TOV)', shortLabel: 'TOV', unit: 'TOV' },
];

export const PlayerProfilePage: React.FC<PlayerProfilePageProps> = ({
  players,
  teams,
  games,
  eventsByGame,
  loadingAllEvents,
  playersById,
  customStats,
  shotClassifications,
  defaultPreRollSec = 10,
  tsaThresholds = DEFAULT_PTS_PER_TSA_THRESHOLDS,
  tsaColors = DEFAULT_PTS_PER_TSA_COLORS,
  selectedPlayerId,
  linkedPlayerId,
  onSelectPlayerId,
  teamFilter,
  onTeamFilterChange,
  onBack,
  backLabel,
  onOpenRoster,
  isAdmin = false,
  playTags = [],
  turnoverReasons = [],
  onUpdateEvent,
  onDeleteEvent,
  onOpenGame,
}) => {
  const [metric, setMetric] = useState<PlayerTrendMetric>('pts');
  const [selectedPlayFilter, setSelectedPlayFilter] = useState<string>('');
  const [selectedClassFilters, setSelectedClassFilters] = useState<string[]>([]);
  const [logStatMode, setLogStatMode] = useState<'standard' | 'advanced'>('standard');
  const [logSort, setLogSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'date',
    dir: 'desc',
  });
  const [clipModal, setClipModal] = useState<{
    title: string;
    subtitle?: string;
    clips: SeasonClipItem[];
    initialIndex: number;
  } | null>(null);

  const defaultPlayerId = useMemo(() => {
    const withEvents = players.find((p) =>
      games.some((g) =>
        (eventsByGame[g.id] || []).some(
          (ev) => ev.playerId === p.id && !ev.isTeamStat
        )
      )
    );
    return withEvents?.id || players[0]?.id || '';
  }, [players, games, eventsByGame]);

  useEffect(() => {
    if (!selectedPlayerId || !players.some((p) => p.id === selectedPlayerId)) {
      if (defaultPlayerId) {
        onSelectPlayerId(defaultPlayerId);
      }
    }
  }, [selectedPlayerId, players, defaultPlayerId, onSelectPlayerId]);

  useEffect(() => {
    setSelectedPlayFilter('');
    setSelectedClassFilters([]);
  }, [selectedPlayerId, teamFilter]);

  const player = useMemo(
    () => playersById.get(selectedPlayerId) || null,
    [playersById, selectedPlayerId]
  );

  const assignedTeams = useMemo(
    () => teams.filter((t) => t.playerIds.includes(selectedPlayerId)),
    [teams, selectedPlayerId]
  );

  const gamesById = useMemo(() => {
    const map = new Map<string, Game>();
    for (const g of games) map.set(g.id, g);
    return map;
  }, [games]);

  const {
    summary,
    gameLogs,
    playerEvents,
    playerShotEvents,
    quarterSplits,
    teamOptions,
  } = useMemo(
    () =>
      computePlayerProfileAnalytics(
        selectedPlayerId,
        games,
        eventsByGame,
        playersById,
        customStats,
        teamFilter
      ),
    [selectedPlayerId, games, eventsByGame, playersById, customStats, teamFilter]
  );

  useEffect(() => {
    if (
      teamFilter !== 'all' &&
      teamOptions.length > 0 &&
      !teamOptions.some((t) => t.id === teamFilter)
    ) {
      onTeamFilterChange('all');
    }
  }, [teamFilter, teamOptions, onTeamFilterChange]);

  const availablePlayTags = useMemo(() => {
    const set = new Set<string>();
    for (const ev of playerEvents) {
      for (const t of ev.tags) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
  }, [playerEvents]);

  const allPlayerShotsForSplit = useMemo(() => {
    return playerEvents.filter((ev) => {
      const isShot =
        ev.eventType === 'shot_made_2' ||
        ev.eventType === 'shot_miss_2' ||
        ev.eventType === 'shot_made_3' ||
        ev.eventType === 'shot_miss_3';
      if (!isShot) return false;
      if (selectedPlayFilter && !ev.tags.includes(selectedPlayFilter)) return false;
      return true;
    });
  }, [playerEvents, selectedPlayFilter]);

  const classificationBreakdown = useMemo(
    () => computeShotClassificationStats(allPlayerShotsForSplit),
    [allPlayerShotsForSplit]
  );

  const groupedClassificationBreakdown = useMemo(
    () =>
      groupShotClassificationBreakdown(
        classificationBreakdown,
        shotClassifications,
        allPlayerShotsForSplit
      ),
    [classificationBreakdown, shotClassifications, allPlayerShotsForSplit]
  );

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
    return playerShotEvents.filter((ev) => {
      if (selectedPlayFilter && !ev.tags.includes(selectedPlayFilter)) return false;
      if (selectedClassFilters.length > 0) {
        const classes = ev.shotClassifications || [];
        if (!selectedClassFilters.every((c) => classes.includes(c))) return false;
      }
      return true;
    });
  }, [playerShotEvents, selectedPlayFilter, selectedClassFilters]);

  const playbookStats = useMemo(
    () => computePlaybookStats(playerEvents),
    [playerEvents]
  );

  const turnoverBreakdown = useMemo(() => {
    const turnovers = playerEvents.filter((ev) => ev.eventType === 'turnover');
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
  }, [playerEvents]);

  const playablePlayerEvents = useMemo(
    () =>
      playerEvents.filter((ev) =>
        Boolean(gamesById.get(ev.gameId)?.youtubeVideoId)
      ),
    [playerEvents, gamesById]
  );

  const allPlayerClipCount = useMemo(
    () => groupEventsIntoClips(playablePlayerEvents).length,
    [playablePlayerEvents]
  );

  const filteredShotClipCount = useMemo(
    () => groupEventsIntoClips(filteredShotEvents).length,
    [filteredShotEvents]
  );

  const openClipsForEvents = useCallback(
    (
      title: string,
      subtitle: string | ((clipCount: number) => string) | undefined,
      sourceEvents: GameEvent[],
      initialEventId?: string
    ) => {
      const playableEvents = sourceEvents.filter((ev) => {
        const g = gamesById.get(ev.gameId);
        return Boolean(g && g.youtubeVideoId);
      });
      if (playableEvents.length === 0) return;

      const groups = groupEventsIntoClips(playableEvents);
      const items: SeasonClipItem[] = [];
      for (const grp of groups) {
        const g = gamesById.get(grp.primaryEvent.gameId);
        if (!g || !g.youtubeVideoId) continue;
        items.push({
          game: g,
          event: grp.primaryEvent,
          relatedEvents: grp.relatedEvents,
        });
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
            items.findIndex(
              (c) =>
                c.event.id === initialEventId ||
                (c.relatedEvents || []).some((re) => re.id === initialEventId)
            )
          )
        : 0;
      const resolvedSubtitle =
        typeof subtitle === 'function' ? subtitle(items.length) : subtitle;
      setClipModal({
        title,
        subtitle: resolvedSubtitle,
        clips: items,
        initialIndex: idx,
      });
    },
    [gamesById]
  );

  const handleOpenShotClip = useCallback(
    (ev: GameEvent) => {
      openClipsForEvents(
        `${player ? `#${player.jerseyNumber || '–'} ${player.name}` : 'Spieler'} – Shot Chart`,
        (n) => (n === 1 ? '1 gefilterter Wurf-Clip' : `${n} gefilterte Würfe`),
        filteredShotEvents,
        ev.id
      );
    },
    [player, filteredShotEvents, openClipsForEvents]
  );

  const handleSelectPlay = (row: PlayStatsRow) => {
    setSelectedPlayFilter((prev) => (prev === row.playName ? '' : row.playName));
  };

  const handleOpenPlayClips = (row: PlayStatsRow) => {
    const matching = playerEvents.filter((ev) => ev.tags.includes(row.playName));
    openClipsForEvents(
      `${player?.name || 'Spieler'} · Spielzug: ${row.playName}`,
      (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'}`,
      matching
    );
  };

  const toggleClassFilter = (label: string) => {
    setSelectedClassFilters((prev) =>
      prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label]
    );
  };

  const openGamePlayerClips = useCallback(
    (
      game: Game,
      eventTypes?: EventType[],
      options?: { customStatId?: string; statLabel?: string }
    ) => {
      const matching = playerEvents.filter((ev) => {
        if (ev.gameId !== game.id) return false;
        if (eventTypes && eventTypes.length > 0 && !eventTypes.includes(ev.eventType)) {
          return false;
        }
        if (options?.customStatId && ev.customStatId !== options.customStatId) {
          return false;
        }
        return true;
      });
      if (matching.length === 0) return false;
      const actorTitle = player
        ? `#${player.jerseyNumber || '–'} ${player.name}`
        : 'Spieler';
      openClipsForEvents(
        options?.statLabel
          ? `${actorTitle} · ${options.statLabel} (${game.title})`
          : `${actorTitle} · ${game.title}`,
        (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'} am ${game.date}`,
        matching
      );
      return true;
    },
    [playerEvents, player, openClipsForEvents]
  );

  const openTrendPointClips = useCallback(
    (gameId: string) => {
      const game = gamesById.get(gameId);
      if (!game || !game.youtubeVideoId) {
        onOpenGame(gameId);
        return;
      }
      const metricEventTypes: Record<PlayerTrendMetric, EventType[] | undefined> = {
        pts: ['shot_made_2', 'shot_made_3', 'ft_made'],
        ptsPerTsa: [
          'shot_made_2',
          'shot_miss_2',
          'shot_made_3',
          'shot_miss_3',
          'ft_made',
          'ft_miss',
        ],
        tsa: [
          'shot_made_2',
          'shot_miss_2',
          'shot_made_3',
          'shot_miss_3',
          'ft_made',
          'ft_miss',
        ],
        pir: undefined,
        fgPct: ['shot_made_2', 'shot_miss_2', 'shot_made_3', 'shot_miss_3'],
        fg3Pct: ['shot_made_3', 'shot_miss_3'],
        reb: ['rebound_off', 'rebound_def'],
        ast: ['assist'],
        tov: ['turnover'],
      };
      const metricLabel =
        TREND_OPTIONS.find((m) => m.key === metric)?.shortLabel || 'Clips';
      const types = metricEventTypes[metric];
      const opened = openGamePlayerClips(game, types, { statLabel: metricLabel });
      if (!opened && types) {
        const fallbackOpened = openGamePlayerClips(game);
        if (!fallbackOpened) onOpenGame(gameId);
      } else if (!opened) {
        onOpenGame(gameId);
      }
    },
    [gamesById, metric, openGamePlayerClips, onOpenGame]
  );

  const trendSeries = useMemo(() => {
    return gameLogs.map((log) => {
      const s = log.stats;
      const fgPct = s.fga > 0 ? Math.round((s.fgm / s.fga) * 100) : 0;
      const fg3Pct = s.fg3a > 0 ? Math.round((s.fg3m / s.fg3a) * 100) : 0;
      return {
        gameId: log.game.id,
        date: log.game.date,
        oppTeamName: log.oppTeamName,
        pts: s.pts,
        tsa: s.tsa,
        ptsPerTsa: s.ptsPerTsa ?? 0,
        rawPtsPerTsa: s.ptsPerTsa,
        pir: s.pir,
        fgPct,
        fg3Pct,
        reb: s.reb,
        ast: s.ast,
        tov: s.tov,
      };
    });
  }, [gameLogs]);

  const chartGeom = useMemo(() => {
    const w = 720;
    const h = 230;
    const padL = 42;
    const padR = 20;
    const padT = 22;
    const padB = 34;

    const vals = trendSeries.map((p) => p[metric]);
    const isPct = metric === 'fgPct' || metric === 'fg3Pct';
    const isRatio = metric === 'ptsPerTsa';
    const isTsa = metric === 'tsa';
    const rawMin = vals.length > 0 ? Math.min(...vals) : 0;
    const minVal = isPct || isRatio || isTsa ? 0 : Math.min(0, Math.floor(rawMin * 1.1));
    const rawMax = Math.max(...vals, isPct ? 100 : isRatio ? 1.4 : 10);
    const maxVal = isPct
      ? 100
      : isRatio
      ? Math.max(1.2, Number((rawMax * 1.15).toFixed(2)))
      : Math.max(minVal + 5, Math.ceil(rawMax * 1.15));
    const span = Math.max(0.1, maxVal - minVal);

    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const yForVal = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;

    const points = trendSeries.map((tp, idx) => {
      const x =
        trendSeries.length === 1
          ? padL + plotW / 2
          : padL + (idx / (trendSeries.length - 1)) * plotW;
      const val = tp[metric];
      const y = yForVal(val);
      return { x, y, tp, val };
    });

    const linePath = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const baseY = yForVal(0);
    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${points[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
        : '';

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
      const rawTick = minVal + span * frac;
      return {
        y: padT + plotH * (1 - frac),
        label: isRatio
          ? rawTick.toFixed(2)
          : isTsa
          ? rawTick.toFixed(1)
          : String(Math.round(rawTick)),
      };
    });

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      plotH,
      minVal,
      maxVal,
      baseY,
      ticks,
      points,
      linePath,
      areaPath,
    };
  }, [trendSeries, metric]);

  const orderedGameLogs = useMemo(() => [...gameLogs].reverse(), [gameLogs]);

  const toggleLogSort = (key: string) => {
    setLogSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: 'desc' }
    );
  };

  const sortedGameLogs = useMemo(() => {
    const compareNullable = (
      a: number | null | undefined,
      b: number | null | undefined,
      dir: 'asc' | 'desc'
    ) => {
      const aOk = a !== null && a !== undefined && Number.isFinite(a);
      const bOk = b !== null && b !== undefined && Number.isFinite(b);
      if (!aOk && !bOk) return 0;
      if (!aOk) return 1;
      if (!bOk) return -1;
      return dir === 'asc' ? (a as number) - (b as number) : (b as number) - (a as number);
    };

    const getNumericVal = (log: (typeof orderedGameLogs)[number], key: string): number | null => {
      const r = log.stats;
      const adv = log.advanced;
      switch (key) {
        case 'result':
          return log.teamPts - log.oppPts;
        case 'minutesSec':
          return r.minutesSec > 0 ? r.minutesSec : null;
        case 'plusMinus':
          return r.minutesSec > 0 || r.plusMinus !== 0 ? r.plusMinus : null;
        case 'pts':
          return r.pts;
        case 'fgm':
          return r.fgm;
        case 'fgPct':
          return r.fga > 0 ? r.fgm / r.fga : null;
        case 'fg3m':
          return r.fg3m;
        case 'fg3Pct':
          return r.fg3a > 0 ? r.fg3m / r.fg3a : null;
        case 'ftm':
          return r.ftm;
        case 'ftPct':
          return r.fta > 0 ? r.ftm / r.fta : null;
        case 'tsa':
          return r.tsa;
        case 'ptsPerTsa':
          return r.ptsPerTsa;
        case 'oreb':
          return r.oreb;
        case 'dreb':
          return r.dreb;
        case 'reb':
          return r.reb;
        case 'ast':
          return r.ast;
        case 'stl':
          return r.stl;
        case 'blk':
          return r.blk;
        case 'tov':
          return r.tov;
        case 'pf':
          return r.pf;
        case 'fd':
          return r.fd;
        case 'pir':
          return r.pir;
        case 'threePAr':
          return adv.threePAr;
        case 'astPct':
          return adv.astPct;
        case 'orbPct':
          return adv.orbPct;
        case 'drbPct':
          return adv.drbPct;
        case 'rebPct':
          return adv.rebPct;
        case 'blkPct':
          return adv.blkPct;
        case 'stlPct':
          return adv.stlPct;
        case 'tovPct':
          return adv.tovPct;
        case 'usgPct':
          return adv.usgPct;
        default:
          if (key.startsWith('custom_')) {
            return r.customCounts[key.slice('custom_'.length)] || 0;
          }
          return null;
      }
    };

    return [...orderedGameLogs].sort((a, b) => {
      if (logSort.key === 'date') {
        const cmp = a.game.date.localeCompare(b.game.date);
        return logSort.dir === 'desc' ? -cmp : cmp;
      }
      const cmp = compareNullable(
        getNumericVal(a, logSort.key),
        getNumericVal(b, logSort.key),
        logSort.dir
      );
      if (cmp !== 0) return cmp;
      return b.game.date.localeCompare(a.game.date);
    });
  }, [orderedGameLogs, logSort]);

  const activeMetricMeta = TREND_OPTIONS.find((m) => m.key === metric)!;
  const visibleCustomStats = customStats.filter((c) => c.includeInBoxScore);

  const renderLogSortTh = (
    key: string,
    label: string,
    options?: { align?: 'left' | 'right'; title?: string; stickyLeft?: boolean }
  ) => {
    const isActive = logSort.key === key;
    const align = options?.align ?? 'right';
    return (
      <th
        key={key}
        title={options?.title ? `${options.title} (Klick zum Sortieren)` : 'Klick zum Sortieren'}
        className={`py-2.5 ${align === 'left' ? 'px-3 text-left' : 'px-2.5 text-right font-mono'} ${
          options?.stickyLeft ? 'sticky left-0 bg-slate-950/90 z-10' : ''
        } whitespace-nowrap select-none`}
      >
        <button
          type="button"
          onClick={() => toggleLogSort(key)}
          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
            align === 'right' ? 'justify-end w-full' : ''
          } ${isActive ? 'text-orange-400' : 'text-slate-400 hover:text-slate-100'}`}
        >
          <span>{label}</span>
          {isActive && (
            <span className="text-[9px] leading-none" aria-hidden="true">
              {logSort.dir === 'desc' ? '▼' : '▲'}
            </span>
          )}
        </button>
      </th>
    );
  };

  if (players.length === 0) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-4 max-w-xl mx-auto mt-8">
        <Users className="w-8 h-8 text-orange-400 mx-auto" />
        <div className="space-y-1">
          <h1 className="text-lg font-semibold font-display text-slate-100">
            Noch keine Spieler vorhanden
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Lege unter „Teams &amp; Kader“ zuerst Spieler an und erfasse Aktionen in deinen Spielen, um gezielte Spielerstatistiken auszuwerten.
          </p>
        </div>
        {onOpenRoster && (
          <button
            type="button"
            onClick={onOpenRoster}
            className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Zu Teams &amp; Kader
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Player Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors mb-1 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel || 'Zurück'}</span>
            </button>
          )}

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {player?.jerseyNumber && (
              <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-orange-400">
                #{player.jerseyNumber}
              </span>
            )}
            <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-100 leading-tight [text-wrap:balance]">
              {player?.name || 'Spielerseite'}
            </h1>
            {linkedPlayerId && player?.id === linkedPlayerId && (
              <span className="text-xs font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded">
                Dein Spielerprofil
              </span>
            )}
          </div>

          {player && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
              {player.heightCm > 0 && (
                <>
                  <span className="font-mono tabular-nums">{player.heightCm} cm</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>
                {assignedTeams.length > 0
                  ? assignedTeams.map((t) => t.name).join(', ')
                  : 'Kein Team zugewiesen'}
              </span>
              {!player.isActive && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-400">Inaktiv</span>
                </>
              )}
            </div>
          )}

          {player?.notes && (
            <p className="text-xs text-slate-400 max-w-2xl">{player.notes}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {loadingAllEvents && (
            <span className="text-xs text-slate-400">Lade Spieldaten...</span>
          )}

          {linkedPlayerId &&
            linkedPlayerId !== selectedPlayerId &&
            players.some((p) => p.id === linkedPlayerId) && (
              <button
                type="button"
                onClick={() => {
                  onSelectPlayerId(linkedPlayerId);
                  onTeamFilterChange('all');
                }}
                className="px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium whitespace-nowrap"
              >
                Zu meinem Profil
              </button>
            )}

          <select
            aria-label="Spieler auswählen"
            value={selectedPlayerId}
            onChange={(e) => {
              onSelectPlayerId(e.target.value);
              onTeamFilterChange('all');
            }}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
          >
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.jerseyNumber || '–'} {p.name}
              </option>
            ))}
          </select>

          {teamOptions.length > 1 && (
            <select
              aria-label="Team filtern"
              value={teamFilter}
              onChange={(e) => onTeamFilterChange(e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
            >
              <option value="all">Alle Teams</option>
              {teamOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.gamesCount})
                </option>
              ))}
            </select>
          )}

          {allPlayerClipCount > 0 && (
            <button
              type="button"
              onClick={() =>
                openClipsForEvents(
                  `${player ? `#${player.jerseyNumber || '–'} ${player.name}` : 'Spieler'} – Alle Clips`,
                  (n) =>
                    `${n} ${n === 1 ? 'Clip' : 'Clips'} in ${summary.gamesPlayed} ${
                      summary.gamesPlayed === 1 ? 'Spiel' : 'Spielen'
                    }`,
                  playablePlayerEvents
                )
              }
              className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Alle Clips ({allPlayerClipCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {[
          {
            label: 'Spiele',
            value: String(summary.gamesPlayed),
            sub:
              summary.gamesPlayed > 0
                ? `Bilanz: ${summary.wins}-${summary.losses}${
                    summary.ties > 0 ? `-${summary.ties}` : ''
                  }`
                : 'Noch keine Einsätze',
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Punkte',
            value: summary.ppg.toFixed(1),
            sub: `Gesamt: ${summary.ptsTotal} · Best: ${summary.ptsHigh}`,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'PKT / TSA',
            value: formatPtsPerTsa(summary.ptsPerTsa),
            sub: `TSA: ${formatTsa(summary.tsaTotal)} (Ø ${summary.tsaPg.toFixed(1)})`,
            valueColor: getPtsPerTsaColor(
              summary.ptsPerTsa,
              tsaThresholds,
              tsaColors
            ),
          },
          {
            label: 'Quoten (FG/3P/FT)',
            value: formatPct(summary.fgm, summary.fga),
            sub: `3P: ${formatPct(summary.fg3m, summary.fg3a)} · FT: ${formatPct(
              summary.ftm,
              summary.fta
            )}`,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Rebounds',
            value: summary.rpg.toFixed(1),
            sub: `OR: ${summary.orebPg.toFixed(1)} · DR: ${summary.drebPg.toFixed(1)}`,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Assists / TOV',
            value: summary.apg.toFixed(1),
            sub: `TOV: ${summary.tpg.toFixed(1)} · STL: ${summary.spg.toFixed(1)}`,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Effizienz (EFF)',
            value: summary.pirAvg.toFixed(1),
            sub: `Best: ${summary.pirHigh} · TS%: ${
              summary.fga + summary.fta > 0 ? `${summary.tsPct}%` : '–'
            }`,
            valueColor: undefined as string | undefined,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3"
            style={
              item.valueColor
                ? { borderTopColor: item.valueColor, borderTopWidth: '2px' }
                : undefined
            }
          >
            <div className="text-xs text-slate-400">{item.label}</div>
            <div
              className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-100"
              style={item.valueColor ? { color: item.valueColor } : undefined}
            >
              {item.value}
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
              {item.sub}
            </div>
          </div>
        ))}
      </div>

      {summary.gamesPlayed === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-2">
          <h2 className="text-sm font-semibold font-display text-slate-200">
            Für {player?.name || 'diesen Spieler'} wurden noch keine Spielaktionen erfasst
          </h2>
          <p className="text-xs text-slate-400 max-w-lg mx-auto">
            Öffne ein Spiel in der Video-Analyse und weise Würfe, Rebounds, Assists oder eigene Statistiken diesem Spieler zu. Alle Auswertungen erscheinen hier automatisch.
          </p>
        </div>
      ) : (
        <>
          {/* Trend Chart + Player Shot Chart */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold font-display text-slate-100">
                    Formkurve nach Spieltag
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {activeMetricMeta.label}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                  {TREND_OPTIONS.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      title={m.label}
                      onClick={() => setMetric(m.key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        metric === m.key
                          ? 'bg-orange-500 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartGeom.w} ${chartGeom.h}`}
                  className="w-full h-auto min-w-[460px]"
                  role="img"
                  aria-label="Spieler Formkurve"
                >
                  <defs>
                    <linearGradient id="playerTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#f97316" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="#f97316" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {chartGeom.ticks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={chartGeom.padL}
                        y1={tick.y}
                        x2={chartGeom.w - chartGeom.padR}
                        y2={tick.y}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={chartGeom.padL - 8}
                        y={tick.y + 3}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {tick.label}
                      </text>
                    </g>
                  ))}

                  {chartGeom.minVal < 0 && (
                    <line
                      x1={chartGeom.padL}
                      y1={chartGeom.baseY}
                      x2={chartGeom.w - chartGeom.padR}
                      y2={chartGeom.baseY}
                      stroke="#475569"
                      strokeWidth="1"
                    />
                  )}

                  {chartGeom.areaPath && (
                    <path d={chartGeom.areaPath} fill="url(#playerTrendGrad)" />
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

                  {chartGeom.points.map((pt) => {
                    const formattedVal =
                      metric === 'ptsPerTsa'
                        ? formatPtsPerTsa(pt.tp.rawPtsPerTsa)
                        : metric === 'tsa'
                        ? formatTsa(pt.val)
                        : `${pt.val}${activeMetricMeta.unit === '%' ? '%' : ''}`;
                    const ptColor =
                      metric === 'ptsPerTsa'
                        ? getPtsPerTsaColor(
                            pt.tp.rawPtsPerTsa,
                            tsaThresholds,
                            tsaColors
                          ) || '#f97316'
                        : '#f97316';
                    const textFill =
                      metric === 'ptsPerTsa' && pt.tp.rawPtsPerTsa !== null
                        ? ptColor
                        : '#f8fafc';

                    return (
                      <g
                        key={pt.tp.gameId}
                        onClick={() => openTrendPointClips(pt.tp.gameId)}
                        className="cursor-pointer group"
                      >
                        <title>{`${pt.tp.date} vs. ${pt.tp.oppTeamName}: ${formattedVal}${
                          activeMetricMeta.unit === '%' ? '' : ` ${activeMetricMeta.unit}`
                        } (Klick = Clips öffnen)`}</title>
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r="5"
                          fill="#0f172a"
                          stroke={ptColor}
                          strokeWidth="2.5"
                        />
                        <text
                          x={pt.x}
                          y={pt.y - 10}
                          textAnchor="middle"
                          fill={textFill}
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight="600"
                        >
                          {formattedVal}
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
                    );
                  })}
                </svg>
              </div>
              <p className="text-[11px] text-slate-500">
                Klick auf einen Datenpunkt öffnet die zugehörigen Video-Clips.
              </p>
            </div>

            {/* Player Shot Chart */}
            <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold font-display text-slate-100">
                  Spieler Shot Chart ({filteredShotEvents.length} Würfe)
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
                  {filteredShotEvents.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        openClipsForEvents(
                          `${player ? `#${player.jerseyNumber || '–'} ${player.name}` : 'Spieler'} – Würfe`,
                          (n) => (n === 1 ? '1 gefilterter Wurf-Clip' : `${n} gefilterte Würfe`),
                          filteredShotEvents
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Clips ({filteredShotClipCount})</span>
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

          {/* Shooting Splits + Quarter Splits */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Shooting Profile */}
            <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold font-display text-slate-100">
                  Wurf-Profil &amp; Effizienz
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  eFG%: {summary.fga > 0 ? `${summary.efgPct}%` : '–'} · TS%:{' '}
                  {summary.fga + summary.fta > 0 ? `${summary.tsPct}%` : '–'} · TSA:{' '}
                  {formatTsa(summary.tsaTotal)} · PKT/TSA:{' '}
                  <span
                    className="font-semibold"
                    style={
                      summary.ptsPerTsa !== null
                        ? {
                            color: getPtsPerTsaColor(
                              summary.ptsPerTsa,
                              tsaThresholds,
                              tsaColors
                            ),
                          }
                        : undefined
                    }
                  >
                    {formatPtsPerTsa(summary.ptsPerTsa)}
                  </span>
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                      <th className="py-2.5 px-3">Kategorie</th>
                      <th className="py-2.5 px-3 text-right font-mono">Treffer / Versuche</th>
                      <th className="py-2.5 px-3 text-right font-mono">Quote</th>
                      <th className="py-2.5 px-3 text-right font-mono">Punkte</th>
                      <th className="py-2.5 px-3 text-right font-mono">TSA</th>
                      <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        PKT/TSA
                      </th>
                      <th className="py-2.5 px-3 text-right">Clips</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-xs">
                    {[
                      {
                        label: '2-Punkte-Würfe (2PT)',
                        made: summary.fg2m,
                        att: summary.fg2a,
                        pts: summary.fg2m * 2,
                        isFt: false,
                        types: ['shot_made_2', 'shot_miss_2'] as EventType[],
                      },
                      {
                        label: '3-Punkte-Würfe (3PT)',
                        made: summary.fg3m,
                        att: summary.fg3a,
                        pts: summary.fg3m * 3,
                        isFt: false,
                        types: ['shot_made_3', 'shot_miss_3'] as EventType[],
                      },
                      {
                        label: 'Feldwürfe gesamt (FG)',
                        made: summary.fgm,
                        att: summary.fga,
                        pts: summary.fg2m * 2 + summary.fg3m * 3,
                        isFt: false,
                        types: [
                          'shot_made_2',
                          'shot_miss_2',
                          'shot_made_3',
                          'shot_miss_3',
                        ] as EventType[],
                      },
                      {
                        label: 'Freiwürfe (FT)',
                        made: summary.ftm,
                        att: summary.fta,
                        pts: summary.ftm,
                        isFt: true,
                        types: ['ft_made', 'ft_miss'] as EventType[],
                      },
                    ].map((row) => {
                      const pct = row.att > 0 ? Math.round((row.made / row.att) * 100) : 0;
                      const rowTsa = row.isFt
                        ? computeTSA(0, row.att)
                        : computeTSA(row.att, 0);
                      const rowPtsPerTsa = row.isFt
                        ? computePtsPerTsa(row.pts, 0, row.att)
                        : computePtsPerTsa(row.pts, row.att, 0);
                      const matchingClips = playerEvents.filter((ev) =>
                        row.types.includes(ev.eventType)
                      );
                      const hasPlayableClips = matchingClips.some((ev) =>
                        Boolean(gamesById.get(ev.gameId)?.youtubeVideoId)
                      );
                      const openRowClips = () => {
                        if (!hasPlayableClips) return;
                        openClipsForEvents(
                          `${player?.name || 'Spieler'} · ${row.label}`,
                          (n) => `${n} Aktionen`,
                          matchingClips
                        );
                      };
                      return (
                        <tr
                          key={row.label}
                          onClick={hasPlayableClips ? openRowClips : undefined}
                          className={`hover:bg-slate-800/35 ${
                            hasPlayableClips ? 'cursor-pointer' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 font-medium text-slate-100 whitespace-nowrap">
                            {row.label}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                            {row.made}/{row.att}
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
                                {formatPct(row.made, row.att)}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-100">
                            {row.pts}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                            {formatTsa(rowTsa)}
                          </td>
                          <td
                            className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-500"
                            style={
                              rowPtsPerTsa !== null
                                ? {
                                    color: getPtsPerTsaColor(
                                      rowPtsPerTsa,
                                      tsaThresholds,
                                      tsaColors
                                    ),
                                  }
                                : undefined
                            }
                          >
                            {formatPtsPerTsa(rowPtsPerTsa)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              disabled={!hasPlayableClips}
                              onClick={(e) => {
                                e.stopPropagation();
                                openRowClips();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap disabled:opacity-40"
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

          </div>

          {/* Playbook Evaluation for Player */}
          {playbookStats.length > 0 && (
            <PlaybookStatsPanel
              events={playerEvents}
              title={`Spielzüge von ${player?.name || 'Spieler'}`}
              subtitle="Klicke auf einen Spielzug, um den Spieler Shot Chart zu filtern, oder auf „Clips“, um die Szenen direkt abzuspielen."
              selectedPlayFilter={selectedPlayFilter}
              tsaThresholds={tsaThresholds}
              tsaColors={tsaColors}
              onSelectPlay={handleSelectPlay}
              onOpenPlayClips={handleOpenPlayClips}
            />
          )}

          {/* Shot Classification Breakdown + Turnover Breakdown */}
          {(classificationBreakdown.length > 0 || turnoverBreakdown.total > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {classificationBreakdown.length > 0 && (
                <div
                  className={`${
                    turnoverBreakdown.total > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
                  } bg-slate-900 border border-slate-800 rounded-xl overflow-hidden`}
                >
                  <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold font-display text-slate-100">
                      Wurf-Analyse nach Klassifizierung
                    </h2>
                    <span className="text-xs text-slate-400">
                      Gruppiert nach Klassifizierungs-Gruppe
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                          <th className="py-2.5 px-3">Merkmal</th>
                          <th className="py-2.5 px-3 text-right font-mono">Verteilung</th>
                          <th className="py-2.5 px-3 text-right font-mono">FG</th>
                          <th className="py-2.5 px-3 text-right font-mono">FG%</th>
                          <th className="py-2.5 px-3 text-right font-mono">2PT</th>
                          <th className="py-2.5 px-3 text-right font-mono">3PT</th>
                          <th className="py-2.5 px-3 text-right font-mono">PTS</th>
                          <th className="py-2.5 px-3 text-right font-mono">TSA</th>
                          <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            PKT/TSA
                          </th>
                          <th className="py-2.5 px-3 text-right">Clips</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-xs">
                        {groupedClassificationBreakdown.map((grp) => (
                          <React.Fragment key={grp.group}>
                            <tr className="bg-slate-950/80 border-t border-slate-800/90">
                              <td
                                colSpan={10}
                                className="py-2 px-3 text-xs font-semibold text-slate-200"
                              >
                                <span>{grp.group}</span>
                                <span className="text-slate-500 font-normal ml-2">
                                  · {grp.rows.length}{' '}
                                  {grp.rows.length === 1 ? 'Merkmal' : 'Merkmale'}
                                  {grp.totalFga > 0 && ` · ${grp.totalFga} ${grp.totalFga === 1 ? 'Wurf' : 'Würfe'}`}
                                </span>
                              </td>
                            </tr>
                            {grp.rows.map((row) => {
                              const pct =
                                row.fga > 0 ? Math.round((row.fgm / row.fga) * 100) : 0;
                              const openClassRowClips = () => {
                                const groupLabels = new Set<string>(
                                  shotClassifications
                                    .filter((sc) => (sc.group.trim() || 'Allgemein') === grp.group)
                                    .map((sc) => sc.label.trim())
                                );
                                grp.rows.forEach((r) => {
                                  if (!r.isUnclassified) groupLabels.add(r.label.trim());
                                });

                                const matching = row.isUnclassified
                                  ? allPlayerShotsForSplit.filter(
                                      (ev) =>
                                        !(ev.shotClassifications || []).some((l) =>
                                          groupLabels.has(l.trim())
                                        )
                                    )
                                  : allPlayerShotsForSplit.filter((ev) =>
                                      (ev.shotClassifications || []).includes(row.label)
                                    );
                                openClipsForEvents(
                                  row.isUnclassified
                                    ? `${player?.name || 'Spieler'} · ${grp.group}: Keine Angabe`
                                    : `${player?.name || 'Spieler'} · ${row.label}`,
                                  (n) =>
                                    `${n} ${
                                      n === 1 ? 'Wurf-Clip' : 'Wurf-Clips'
                                    }`,
                                  matching
                                );
                              };
                              return (
                                <tr
                                  key={row.label}
                                  onClick={openClassRowClips}
                                  className="hover:bg-slate-800/35 cursor-pointer"
                                >
                                  <td className="py-2.5 px-3 pl-5 whitespace-nowrap">
                                    <span
                                      className={`inline-flex items-center gap-2 ${
                                        row.isUnclassified
                                          ? 'italic text-slate-400 font-normal'
                                          : 'font-medium text-slate-100'
                                      }`}
                                    >
                                      <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: row.color,
                                        }}
                                      />
                                      {row.label}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                    <div className="inline-flex items-center gap-2 justify-end">
                                      <div className="w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                        <div
                                          className="h-full rounded-full transition-all"
                                          style={{
                                            width: `${Math.min(100, Math.max(0, Math.round(row.sharePct)))}%`,
                                            backgroundColor: row.color,
                                          }}
                                        />
                                      </div>
                                      <span className="font-semibold text-slate-200 w-12 text-right">
                                        {row.sharePct.toFixed(1)}%
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                                    {row.fgm}/{row.fga}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                    <div className="inline-flex items-center gap-2 justify-end">
                                      <div className="w-14 h-1.5 rounded-full bg-slate-800 overflow-hidden">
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
                                    {row.fg2a > 0
                                      ? `${row.fg2m}/${row.fg2a} (${formatPct(row.fg2m, row.fg2a)})`
                                      : '–'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                                    {row.fg3a > 0
                                      ? `${row.fg3m}/${row.fg3a} (${formatPct(row.fg3m, row.fg3a)})`
                                      : '–'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-100">
                                    {row.pts}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                                    {formatTsa(row.tsa)}
                                  </td>
                                  <td
                                    className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-500"
                                    style={
                                      row.ptsPerTsa !== null
                                        ? {
                                            color: getPtsPerTsaColor(
                                              row.ptsPerTsa,
                                              tsaThresholds,
                                              tsaColors
                                            ),
                                          }
                                        : undefined
                                    }
                                  >
                                    {formatPtsPerTsa(row.ptsPerTsa)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openClassRowClips();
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
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {turnoverBreakdown.total > 0 && (
                <div
                  className={`${
                    classificationBreakdown.length > 0
                      ? 'lg:col-span-5'
                      : 'lg:col-span-12'
                  } bg-slate-900 border border-slate-800 rounded-xl overflow-hidden`}
                >
                  <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold font-display text-slate-100">
                      Turnovers nach Grund ({turnoverBreakdown.total})
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                          <th className="py-2.5 px-3">Grund</th>
                          <th className="py-2.5 px-3 text-right font-mono">Anzahl</th>
                          <th className="py-2.5 px-3 text-right font-mono">Anteil</th>
                          <th className="py-2.5 px-3 text-right">Clips</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-xs">
                        {turnoverBreakdown.rows.map((row) => {
                          const openTovRowClips = () =>
                            openClipsForEvents(
                              `${player?.name || 'Spieler'} · Turnover: ${row.reason}`,
                              `${row.count} Turnovers`,
                              row.events
                            );
                          return (
                          <tr
                            key={row.reason}
                            onClick={openTovRowClips}
                            className="hover:bg-slate-800/35 cursor-pointer"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`font-medium ${
                                  row.reason === 'Ohne Grund'
                                    ? 'text-slate-400'
                                    : 'text-slate-100'
                                }`}
                              >
                                {row.reason}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-300">
                              {row.count}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                              {row.sharePct}%
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTovRowClips();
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
            </div>
          )}

          {/* Game-by-Game Box Score Log */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold font-display text-slate-100">
                  Spiel-für-Spiel Statistiken ({sortedGameLogs.length})
                </h2>
                <p className="text-xs text-slate-400">
                  {logStatMode === 'advanced'
                    ? 'Prozentuale Advanced-Raten pro Spiel & im Saisonschnitt (Klick auf Header zum Sortieren).'
                    : 'Einzelwerte je Partie (Klick auf Header zum Sortieren; Klick auf Aktionswerte spielt die Szenen ab).'}
                </p>
              </div>

              <div className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setLogStatMode('standard')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    logStatMode === 'standard'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() => setLogStatMode('advanced')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    logStatMode === 'advanced'
                      ? 'bg-orange-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Advanced (%)
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                    {renderLogSortTh('date', 'Datum / Spiel', {
                      align: 'left',
                      stickyLeft: true,
                    })}
                    {renderLogSortTh('result', 'Ergebnis', { title: 'Punktedifferenz Team vs. Gegner' })}
                    {logStatMode === 'advanced' ? (
                      <>
                        {renderLogSortTh('tsa', 'TSA', {
                          title: 'True Shooting Attempts (FGA + 0,44 × FTA)',
                        })}
                        {renderLogSortTh('ptsPerTsa', 'PKT/TSA', {
                          title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                        })}
                        {renderLogSortTh('threePAr', '3PAr', {
                          title: '3-Point Attempt Rate (3PA / FGA)',
                        })}
                        {renderLogSortTh('astPct', 'AST %', { title: 'Assist Percentage' })}
                        {renderLogSortTh('orbPct', 'ORB %', {
                          title: 'Offensive Rebound Percentage',
                        })}
                        {renderLogSortTh('drbPct', 'DRB %', {
                          title: 'Defensive Rebound Percentage',
                        })}
                        {renderLogSortTh('rebPct', 'REB %', { title: 'Total Rebound Percentage' })}
                        {renderLogSortTh('blkPct', 'BLK %', { title: 'Block Percentage' })}
                        {renderLogSortTh('stlPct', 'STL %', { title: 'Steal Percentage' })}
                        {renderLogSortTh('tovPct', 'TOV %', { title: 'Turnover Percentage' })}
                        {renderLogSortTh('usgPct', 'Usage %', { title: 'Usage Percentage' })}
                      </>
                    ) : (
                      <>
                        {renderLogSortTh('pts', 'PTS', { title: 'Punkte' })}
                        {renderLogSortTh('fgm', 'FG', { title: 'Feldwürfe' })}
                        {renderLogSortTh('fgPct', 'FG%', { title: 'Feldwurfquote' })}
                        {renderLogSortTh('fg3m', '3P', { title: '3-Punkte-Würfe' })}
                        {renderLogSortTh('fg3Pct', '3P%', { title: 'Dreierquote' })}
                        {renderLogSortTh('ftm', 'FT', { title: 'Freiwürfe' })}
                        {renderLogSortTh('ftPct', 'FT%', { title: 'Freiwurfquote' })}
                        {renderLogSortTh('tsa', 'TSA', {
                          title: 'True Shooting Attempts (FGA + 0,44 × FTA)',
                        })}
                        {renderLogSortTh('ptsPerTsa', 'PKT/TSA', {
                          title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                        })}
                        {renderLogSortTh('oreb', 'OR', { title: 'Offensiv-Rebounds' })}
                        {renderLogSortTh('dreb', 'DR', { title: 'Defensiv-Rebounds' })}
                        {renderLogSortTh('reb', 'REB', { title: 'Rebounds gesamt' })}
                        {renderLogSortTh('ast', 'AST', { title: 'Assists' })}
                        {renderLogSortTh('stl', 'STL', { title: 'Steals' })}
                        {renderLogSortTh('blk', 'BLK', { title: 'Blocks' })}
                        {renderLogSortTh('tov', 'TOV', { title: 'Turnovers' })}
                        {renderLogSortTh('pf', 'PF', { title: 'Begangene Fouls' })}
                        {renderLogSortTh('fd', 'FD', { title: 'Gezogene Fouls' })}
                        {renderLogSortTh('pir', 'EFF', { title: 'Effizienz (PIR)' })}
                        {visibleCustomStats.map((cs) =>
                          renderLogSortTh(`custom_${cs.id}`, cs.code, { title: cs.label })
                        )}
                      </>
                    )}
                    {renderLogSortTh('minutesSec', 'MIN', { title: 'Spielminuten' })}
                    {renderLogSortTh('plusMinus', '+/-', { title: 'Plus/Minus' })}
                    <th className="py-2.5 px-3 text-right">Aktionen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {sortedGameLogs.map((log) => {
                    const r = log.stats;
                    const adv = log.advanced;
                    const hasPm = r.minutesSec > 0 || r.plusMinus !== 0;
                    const pmTone = !hasPm
                      ? 'text-slate-500'
                      : r.plusMinus > 0
                      ? 'text-emerald-400'
                      : r.plusMinus < 0
                      ? 'text-rose-400'
                      : 'text-slate-300';
                    return (
                      <tr key={log.game.id} className="hover:bg-slate-800/35">
                        <td className="py-2.5 px-3 sticky left-0 bg-slate-900 whitespace-nowrap">
                          <div className="font-medium text-slate-100">
                            {log.side === 'home' ? 'vs.' : '@'} {log.oppTeamName}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {log.game.date} · {log.teamName}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              log.result === 'W'
                                ? 'text-emerald-400'
                                : log.result === 'L'
                                ? 'text-rose-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {log.result === 'W' ? 'S ' : log.result === 'L' ? 'N ' : ''}
                            {log.teamPts}:{log.oppPts}
                          </span>
                        </td>
                        {logStatMode === 'advanced' ? (
                          <>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga + r.fta === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                      'ft_made',
                                      'ft_miss',
                                    ],
                                    { statLabel: 'TSA' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga + r.fta > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatTsa(r.tsa)}
                              </button>
                            </td>
                            <td
                              className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-500"
                              style={
                                r.ptsPerTsa !== null
                                  ? {
                                      color: getPtsPerTsaColor(
                                        r.ptsPerTsa,
                                        tsaThresholds,
                                        tsaColors
                                      ),
                                    }
                                  : undefined
                              }
                            >
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga + r.fta === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                      'ft_made',
                                      'ft_miss',
                                    ],
                                    { statLabel: 'PKT/TSA' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga + r.fta > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatPtsPerTsa(r.ptsPerTsa)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    r.fg3a > 0
                                      ? ['shot_made_3', 'shot_miss_3']
                                      : ['shot_made_2', 'shot_miss_2', 'shot_made_3', 'shot_miss_3'],
                                    { statLabel: '3PAr' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.threePAr)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-sky-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.ast === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['assist'], {
                                    statLabel: 'Assists',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.ast > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.astPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.oreb === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['rebound_off'], {
                                    statLabel: 'Offensiv-Rebounds',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.oreb > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.orbPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-blue-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.dreb === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['rebound_def'], {
                                    statLabel: 'Defensiv-Rebounds',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.dreb > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.drbPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-slate-200">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.reb === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    ['rebound_off', 'rebound_def'],
                                    { statLabel: 'Rebounds' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.reb > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.rebPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-violet-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.blk === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['block'], {
                                    statLabel: 'Blocks',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.blk > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.blkPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-cyan-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.stl === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['steal'], {
                                    statLabel: 'Steals',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.stl > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.stlPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.tov === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['turnover'], {
                                    statLabel: 'Turnovers',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.tov > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.tovPct)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-emerald-300">
                              <button
                                type="button"
                                disabled={
                                  !log.game.youtubeVideoId || r.fga + r.fta + r.tov === 0
                                }
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                      'ft_made',
                                      'ft_miss',
                                      'turnover',
                                    ],
                                    { statLabel: 'Usage' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga + r.fta + r.tov > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatAdvancedPct(adv.usgPct)}
                              </button>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-bold text-orange-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.pts === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    ['shot_made_2', 'shot_made_3', 'ft_made'],
                                    { statLabel: 'Punkte' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.pts > 0
                                    ? 'hover:text-orange-300 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.pts}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                    ],
                                    { statLabel: 'Feldwürfe (FG)' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.fgm}-{r.fga}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                    ],
                                    { statLabel: 'Feldwürfe (FG)' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatPct(r.fgm, r.fga)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fg3a === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    ['shot_made_3', 'shot_miss_3'],
                                    { statLabel: '3-Punkte-Würfe' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fg3a > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.fg3m}-{r.fg3a}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fg3a === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    ['shot_made_3', 'shot_miss_3'],
                                    { statLabel: '3-Punkte-Würfe' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fg3a > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatPct(r.fg3m, r.fg3a)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fta === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['ft_made', 'ft_miss'], {
                                    statLabel: 'Freiwürfe (FT)',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.fta > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.ftm}-{r.fta}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fta === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['ft_made', 'ft_miss'], {
                                    statLabel: 'Freiwürfe (FT)',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.fta > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatPct(r.ftm, r.fta)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga + r.fta === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                      'ft_made',
                                      'ft_miss',
                                    ],
                                    { statLabel: 'TSA' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga + r.fta > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatTsa(r.tsa)}
                              </button>
                            </td>
                            <td
                              className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-500"
                              style={
                                r.ptsPerTsa !== null
                                  ? {
                                      color: getPtsPerTsaColor(
                                        r.ptsPerTsa,
                                        tsaThresholds,
                                        tsaColors
                                      ),
                                    }
                                  : undefined
                              }
                            >
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fga + r.fta === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    [
                                      'shot_made_2',
                                      'shot_miss_2',
                                      'shot_made_3',
                                      'shot_miss_3',
                                      'ft_made',
                                      'ft_miss',
                                    ],
                                    { statLabel: 'PKT/TSA' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.fga + r.fta > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {formatPtsPerTsa(r.ptsPerTsa)}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.oreb === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['rebound_off'], {
                                    statLabel: 'Offensiv-Rebounds',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.oreb > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.oreb}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.dreb === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['rebound_def'], {
                                    statLabel: 'Defensiv-Rebounds',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.dreb > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.dreb}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-slate-200">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.reb === 0}
                                onClick={() =>
                                  openGamePlayerClips(
                                    log.game,
                                    ['rebound_off', 'rebound_def'],
                                    { statLabel: 'Rebounds' }
                                  )
                                }
                                className={
                                  log.game.youtubeVideoId && r.reb > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.reb}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.ast === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['assist'], {
                                    statLabel: 'Assists',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.ast > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.ast}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.stl === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['steal'], {
                                    statLabel: 'Steals',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.stl > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.stl}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.blk === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['block'], {
                                    statLabel: 'Blocks',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.blk > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.blk}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.tov === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['turnover'], {
                                    statLabel: 'Turnovers',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.tov > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.tov}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.pf === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['foul', 'foul_offensive'], {
                                    statLabel: 'Fouls',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.pf > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.pf}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-300">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || r.fd === 0}
                                onClick={() =>
                                  openGamePlayerClips(log.game, ['foul_drawn'], {
                                    statLabel: 'Gezogene Fouls',
                                  })
                                }
                                className={
                                  log.game.youtubeVideoId && r.fd > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.fd}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-400">
                              <button
                                type="button"
                                disabled={!log.game.youtubeVideoId || log.eventCount === 0}
                                onClick={() => openGamePlayerClips(log.game)}
                                className={
                                  log.game.youtubeVideoId && log.eventCount > 0
                                    ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                    : ''
                                }
                              >
                                {r.pir}
                              </button>
                            </td>
                            {visibleCustomStats.map((cs) => {
                              const count = r.customCounts[cs.id] || 0;
                              return (
                                <td
                                  key={cs.id}
                                  className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
                                >
                                  <button
                                    type="button"
                                    disabled={!log.game.youtubeVideoId || count === 0}
                                    onClick={() =>
                                      openGamePlayerClips(log.game, ['custom_stat'], {
                                        customStatId: cs.id,
                                        statLabel: cs.label,
                                      })
                                    }
                                    className={
                                      log.game.youtubeVideoId && count > 0
                                        ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                        : ''
                                    }
                                  >
                                    {count}
                                  </button>
                                </td>
                              );
                            })}
                          </>
                        )}
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          {formatMinutesSec(r.minutesSec)}
                        </td>
                        <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-medium ${pmTone}`}>
                          {formatPlusMinus(r.plusMinus, hasPm)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={log.eventCount === 0 || !log.game.youtubeVideoId}
                              onClick={() => openGamePlayerClips(log.game)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap disabled:opacity-40"
                              title={
                                log.eventCount === 0 || !log.game.youtubeVideoId
                                  ? 'Keine Video-Clips für dieses Spiel vorhanden'
                                  : 'Clips dieses Spiels ansehen'
                              }
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Clips</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenGame(log.game.id)}
                              className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                              title="Spiel in Video-Analyse öffnen"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Season Average & Totals Footer Rows */}
                  <tr className="bg-slate-950/70 font-semibold text-slate-200 font-mono tabular-nums">
                    <td className="py-2.5 px-3 sticky left-0 bg-slate-950/90 font-sans text-slate-200 whitespace-nowrap">
                      Saison-Durchschnitt (Ø)
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-slate-400">
                      {summary.wins}-{summary.losses}
                    </td>
                    {logStatMode === 'advanced' ? (
                      <>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {summary.tsaPg.toFixed(1)}
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-semibold text-slate-500"
                          style={
                            summary.ptsPerTsa !== null
                              ? {
                                  color: getPtsPerTsaColor(
                                    summary.ptsPerTsa,
                                    tsaThresholds,
                                    tsaColors
                                  ),
                                }
                              : undefined
                          }
                        >
                          {formatPtsPerTsa(summary.ptsPerTsa)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {formatAdvancedPct(summary.advanced.threePAr)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-sky-300">
                          {formatAdvancedPct(summary.advanced.astPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-amber-300">
                          {formatAdvancedPct(summary.advanced.orbPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-blue-300">
                          {formatAdvancedPct(summary.advanced.drbPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {formatAdvancedPct(summary.advanced.rebPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-violet-300">
                          {formatAdvancedPct(summary.advanced.blkPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-cyan-300">
                          {formatAdvancedPct(summary.advanced.stlPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-rose-300">
                          {formatAdvancedPct(summary.advanced.tovPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-300">
                          {formatAdvancedPct(summary.advanced.usgPct)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2.5 px-2.5 text-right text-orange-400">
                          {summary.ppg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {(summary.fgm / summary.gamesPlayed).toFixed(1)}-
                          {(summary.fga / summary.gamesPlayed).toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {formatPct(summary.fgm, summary.fga)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {(summary.fg3m / summary.gamesPlayed).toFixed(1)}-
                          {(summary.fg3a / summary.gamesPlayed).toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {formatPct(summary.fg3m, summary.fg3a)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {(summary.ftm / summary.gamesPlayed).toFixed(1)}-
                          {(summary.fta / summary.gamesPlayed).toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {formatPct(summary.ftm, summary.fta)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {summary.tsaPg.toFixed(1)}
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-semibold text-slate-500"
                          style={
                            summary.ptsPerTsa !== null
                              ? {
                                  color: getPtsPerTsaColor(
                                    summary.ptsPerTsa,
                                    tsaThresholds,
                                    tsaColors
                                  ),
                                }
                              : undefined
                          }
                        >
                          {formatPtsPerTsa(summary.ptsPerTsa)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {summary.orebPg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {summary.drebPg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.rpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.apg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {summary.spg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {summary.bpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-rose-300">
                          {summary.tpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {summary.pfpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-300">
                          {summary.fdpg.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-400">
                          {summary.pirAvg.toFixed(1)}
                        </td>
                        {visibleCustomStats.map((cs) => (
                          <td key={cs.id} className="py-2.5 px-2.5 text-right text-slate-300">
                            {(summary.customPg[cs.id] || 0).toFixed(1)}
                          </td>
                        ))}
                      </>
                    )}
                    <td className="py-2.5 px-2.5 text-right text-slate-300">
                      {formatMinutesSec(summary.minutesSecAvg)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right ${
                        summary.plusMinusAvg === null
                          ? 'text-slate-500'
                          : summary.plusMinusAvg > 0
                          ? 'text-emerald-400'
                          : summary.plusMinusAvg < 0
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {summary.plusMinusAvg === null
                        ? '–'
                        : summary.plusMinusAvg > 0
                        ? `+${summary.plusMinusAvg.toFixed(1)}`
                        : summary.plusMinusAvg.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3" />
                  </tr>

                  <tr className="bg-slate-950 font-semibold text-slate-100 font-mono tabular-nums">
                    <td className="py-2.5 px-3 sticky left-0 bg-slate-950 font-sans text-slate-100 whitespace-nowrap">
                      Saison-Gesamt ({summary.gamesPlayed} Spiele)
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-slate-400">–</td>
                    {logStatMode === 'advanced' ? (
                      <>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {formatTsa(summary.tsaTotal)}
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-semibold text-slate-500"
                          style={
                            summary.ptsPerTsa !== null
                              ? {
                                  color: getPtsPerTsaColor(
                                    summary.ptsPerTsa,
                                    tsaThresholds,
                                    tsaColors
                                  ),
                                }
                              : undefined
                          }
                        >
                          {formatPtsPerTsa(summary.ptsPerTsa)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {formatAdvancedPct(summary.advanced.threePAr)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-sky-300">
                          {formatAdvancedPct(summary.advanced.astPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-amber-300">
                          {formatAdvancedPct(summary.advanced.orbPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-blue-300">
                          {formatAdvancedPct(summary.advanced.drbPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {formatAdvancedPct(summary.advanced.rebPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-violet-300">
                          {formatAdvancedPct(summary.advanced.blkPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-cyan-300">
                          {formatAdvancedPct(summary.advanced.stlPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-rose-300">
                          {formatAdvancedPct(summary.advanced.tovPct)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-300">
                          {formatAdvancedPct(summary.advanced.usgPct)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2.5 px-2.5 text-right text-orange-400">
                          {summary.ptsTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.fgm}-{summary.fga}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {formatPct(summary.fgm, summary.fga)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.fg3m}-{summary.fg3a}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {formatPct(summary.fg3m, summary.fg3a)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.ftm}-{summary.fta}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {formatPct(summary.ftm, summary.fta)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {formatTsa(summary.tsaTotal)}
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-semibold text-slate-500"
                          style={
                            summary.ptsPerTsa !== null
                              ? {
                                  color: getPtsPerTsaColor(
                                    summary.ptsPerTsa,
                                    tsaThresholds,
                                    tsaColors
                                  ),
                                }
                              : undefined
                          }
                        >
                          {formatPtsPerTsa(summary.ptsPerTsa)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {summary.orebTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-400">
                          {summary.drebTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-100">
                          {summary.rebTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-100">
                          {summary.astTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.stlTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-200">
                          {summary.blkTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-rose-300">
                          {summary.tovTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-300">
                          {summary.pfTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-300">
                          {summary.fdTotal}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-400">
                          {summary.pirTotal}
                        </td>
                        {visibleCustomStats.map((cs) => (
                          <td key={cs.id} className="py-2.5 px-2.5 text-right text-slate-200">
                            {summary.customTotals[cs.id] || 0}
                          </td>
                        ))}
                      </>
                    )}
                    <td className="py-2.5 px-2.5 text-right text-slate-200">
                      {formatMinutesSec(summary.minutesSecTotal)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right ${
                        summary.minutesGames === 0 && summary.plusMinusTotal === 0
                          ? 'text-slate-500'
                          : summary.plusMinusTotal > 0
                          ? 'text-emerald-400'
                          : summary.plusMinusTotal < 0
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {formatPlusMinus(
                        summary.plusMinusTotal,
                        summary.minutesGames > 0 || summary.plusMinusTotal !== 0
                      )}
                    </td>
                    <td className="py-2.5 px-3" />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <SeasonClipModal
        isOpen={Boolean(clipModal)}
        title={clipModal?.title || ''}
        subtitle={clipModal?.subtitle}
        clips={clipModal?.clips || []}
        initialIndex={clipModal?.initialIndex || 0}
        playersById={playersById}
        defaultPreRollSec={defaultPreRollSec}
        isAdmin={isAdmin}
        customStats={customStats}
        shotClassifications={shotClassifications}
        playTags={playTags}
        turnoverReasons={turnoverReasons}
        onUpdateEvent={
          onUpdateEvent
            ? async (gameId, eventId, updates) => {
                await onUpdateEvent(gameId, eventId, updates);
                setClipModal((prev) =>
                  prev
                    ? {
                        ...prev,
                        clips: prev.clips.map((c) => ({
                          ...c,
                          event:
                            c.event.id === eventId ? { ...c.event, ...updates } : c.event,
                          relatedEvents: c.relatedEvents?.map((r) =>
                            r.id === eventId ? { ...r, ...updates } : r
                          ),
                        })),
                      }
                    : null
                );
              }
            : undefined
        }
        onDeleteEvent={
          onDeleteEvent
            ? async (gameId, eventId) => {
                await onDeleteEvent(gameId, eventId);
                setClipModal((prev) => {
                  if (!prev) return null;
                  const nextClips = prev.clips
                    .filter((c) => c.event.id !== eventId)
                    .map((c) => ({
                      ...c,
                      relatedEvents: c.relatedEvents?.filter((r) => r.id !== eventId),
                    }));
                  return nextClips.length > 0 ? { ...prev, clips: nextClips } : null;
                });
              }
            : undefined
        }
        onClose={() => setClipModal(null)}
        onOpenInGame={(gameId, timestampSec, eventId) =>
          onOpenGame(gameId, { timestampSec, eventId })
        }
      />
    </div>
  );
};
