import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Play } from 'lucide-react';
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
  computeMultiGameAnalytics,
  computeShotClassificationStats,
  formatAdvancedPct,
  formatPct,
  formatPtsPerTsa,
  formatTsa,
  getPtsPerTsaColor,
  groupEventsIntoClips,
  groupShotClassificationBreakdown,
  type PlayStatsRow,
  type TeamSeasonTotalsAvg,
} from '../lib/stats';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
  formatMinutesSec,
} from '../lib/validation';
import { ShotChart } from './ShotChart';
import { PlaybookStatsPanel } from './PlaybookStatsPanel';
import {
  SeasonClipModal,
  type ClipEventUpdates,
  type SeasonClipItem,
} from './SeasonClipModal';
import { BoxScoreTable } from './BoxScoreTable';
import { TsaThresholdLegendBar } from './TsaThresholdControls';

interface SeasonAnalyticsProps {
  games: Game[];
  eventsByGame: Record<string, GameEvent[]>;
  loadingAllEvents: boolean;
  teams: Team[];
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  defaultPreRollSec?: number;
  tsaThresholds?: [number, number, number];
  tsaColors?: [string, string, string, string];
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
  onOpenPlayer?: (playerId: string, teamId?: string) => void;
}

type TrendMetric =
  | 'pts'
  | 'ptsPerTsa'
  | 'tsa'
  | 'fgPct'
  | 'fg3Pct'
  | 'reb'
  | 'ast'
  | 'pir';

const METRIC_OPTIONS: {
  key: TrendMetric;
  label: string;
  shortLabel: string;
  unit: string;
}[] = [
  { key: 'pts', label: 'Punkte (PTS)', shortLabel: 'PTS', unit: 'PTS' },
  { key: 'ptsPerTsa', label: 'Punkte pro TSA (PKT/TSA)', shortLabel: 'PKT/TSA', unit: 'PKT/TSA' },
  { key: 'tsa', label: 'True Shooting Attempts (TSA)', shortLabel: 'TSA', unit: 'TSA' },
  { key: 'fgPct', label: 'Feldwurfquote (FG%)', shortLabel: 'FG%', unit: '%' },
  { key: 'fg3Pct', label: 'Dreierquote (3P%)', shortLabel: '3P%', unit: '%' },
  { key: 'reb', label: 'Rebounds (REB)', shortLabel: 'REB', unit: 'REB' },
  { key: 'ast', label: 'Assists (AST)', shortLabel: 'AST', unit: 'AST' },
  { key: 'pir', label: 'Effizienz (EFF)', shortLabel: 'EFF', unit: 'EFF' },
];

export const SeasonAnalytics: React.FC<SeasonAnalyticsProps> = ({
  games,
  eventsByGame,
  loadingAllEvents,
  teams,
  playersById,
  customStats,
  shotClassifications,
  defaultPreRollSec = 10,
  tsaThresholds = DEFAULT_PTS_PER_TSA_THRESHOLDS,
  tsaColors = DEFAULT_PTS_PER_TSA_COLORS,
  isAdmin = false,
  playTags = [],
  turnoverReasons = [],
  onUpdateEvent,
  onDeleteEvent,
  onOpenGame,
  onOpenPlayer,
}) => {
  const defaultTeamId = useMemo(() => {
    const teamWithGames = teams.find((t) =>
      games.some((g) => g.homeTeamId === t.id || g.awayTeamId === t.id)
    );
    return teamWithGames?.id || teams[0]?.id || '';
  }, [teams, games]);

  const [selectedTeamId, setSelectedTeamId] = useState<string>(defaultTeamId);
  const [metric, setMetric] = useState<TrendMetric>('pts');
  const [shotChartScope, setShotChartScope] = useState<'team' | 'opponent'>('team');
  const [selectedPlayerFilter, setSelectedPlayerFilter] = useState<string>('all');
  const [selectedOppPlayerFilter, setSelectedOppPlayerFilter] = useState<string>('all');
  const [selectedClassFilters, setSelectedClassFilters] = useState<string[]>([]);
  const [selectedPlayFilter, setSelectedPlayFilter] = useState<string>('');
  const [showOpponentBoxScores, setShowOpponentBoxScores] = useState<boolean>(true);
  const [boxScoreStatMode, setBoxScoreStatMode] = useState<'standard' | 'advanced'>('standard');
  const [playerStatMode, setPlayerStatMode] = useState<'standard' | 'advanced'>('standard');
  const [playerSort, setPlayerSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'ptsTotal',
    dir: 'desc',
  });
  const [classSort, setClassSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'fgm',
    dir: 'desc',
  });
  const [turnoverSort, setTurnoverSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'count',
    dir: 'desc',
  });
  const [collapsedGameIds, setCollapsedGameIds] = useState<Record<string, boolean>>({});
  const [clipModal, setClipModal] = useState<{
    title: string;
    subtitle?: string;
    clips: SeasonClipItem[];
    initialIndex: number;
  } | null>(null);

  useEffect(() => {
    if (!selectedTeamId || !teams.some((t) => t.id === selectedTeamId)) {
      setSelectedTeamId(defaultTeamId);
    }
  }, [selectedTeamId, teams, defaultTeamId]);

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) || null,
    [teams, selectedTeamId]
  );

  const gamesById = useMemo(() => {
    const map = new Map<string, Game>();
    for (const g of games) map.set(g.id, g);
    return map;
  }, [games]);

  const {
    trendPoints,
    playerAverages,
    allShotEvents,
    opponentShotEvents,
    gameBoxScores,
    teamAverages,
    opponentAverages,
  } = useMemo(
    () =>
      computeMultiGameAnalytics(
        games,
        eventsByGame,
        playersById,
        selectedTeamId,
        customStats
      ),
    [games, eventsByGame, playersById, selectedTeamId, customStats]
  );

  // Events strictly scoped to the selected team vs opponents across matched games
  const { allRelevantEvents, allOpponentEvents } = useMemo(() => {
    if (!selectedTeamId) return { allRelevantEvents: [] as GameEvent[], allOpponentEvents: [] as GameEvent[] };
    const teamOut: GameEvent[] = [];
    const oppOut: GameEvent[] = [];
    for (const game of games) {
      const matchesTeam =
        game.homeTeamId === selectedTeamId || game.awayTeamId === selectedTeamId;
      if (!matchesTeam) continue;
      const targetSide: 'home' | 'away' =
        game.awayTeamId === selectedTeamId && game.homeTeamId !== selectedTeamId
          ? 'away'
          : 'home';
      const oppSide: 'home' | 'away' = targetSide === 'home' ? 'away' : 'home';
      const isSameTeamBothSides = game.homeTeamId === game.awayTeamId;
      const events = eventsByGame[game.id] || [];
      for (const ev of events) {
        if (ev.teamSide === targetSide && (!ev.teamId || ev.teamId === selectedTeamId)) {
          teamOut.push(ev);
        } else if (
          ev.teamSide === oppSide &&
          (isSameTeamBothSides || !ev.teamId || ev.teamId !== selectedTeamId)
        ) {
          oppOut.push(ev);
        }
      }
    }
    return { allRelevantEvents: teamOut, allOpponentEvents: oppOut };
  }, [games, eventsByGame, selectedTeamId]);

  const availablePlayTags = useMemo(() => {
    const set = new Set<string>();
    for (const ev of allRelevantEvents) {
      for (const t of ev.tags) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
  }, [allRelevantEvents]);

  const opponentPlayTags = useMemo(() => {
    const set = new Set<string>();
    for (const ev of allOpponentEvents) {
      for (const t of ev.tags) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
  }, [allOpponentEvents]);

  const opponentPlayerOptions = useMemo(() => {
    const map = new Map<string, { playerId: string; name: string; jerseyNumber: string }>();
    for (const ev of opponentShotEvents) {
      if (!ev.playerId || ev.isTeamStat || map.has(ev.playerId)) continue;
      const p = playersById.get(ev.playerId);
      map.set(ev.playerId, {
        playerId: ev.playerId,
        name: p?.name || 'Spieler',
        jerseyNumber: p?.jerseyNumber || '–',
      });
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        (Number(a.jerseyNumber) || 999) - (Number(b.jerseyNumber) || 999) ||
        a.name.localeCompare(b.name, 'de')
    );
  }, [opponentShotEvents, playersById]);

  // Collect all shot events (including shots without court coordinates) for classification splits
  const allRelevantShotEvents = useMemo(() => {
    return allRelevantEvents.filter((ev) => {
      const isShot =
        ev.eventType === 'shot_made_2' ||
        ev.eventType === 'shot_miss_2' ||
        ev.eventType === 'shot_made_3' ||
        ev.eventType === 'shot_miss_3';
      if (!isShot) return false;
      if (selectedPlayerFilter !== 'all' && ev.playerId !== selectedPlayerFilter) return false;
      if (selectedPlayFilter && !ev.tags.includes(selectedPlayFilter)) return false;
      return true;
    });
  }, [allRelevantEvents, selectedPlayerFilter, selectedPlayFilter]);

  const classificationBreakdown = useMemo(
    () => computeShotClassificationStats(allRelevantShotEvents),
    [allRelevantShotEvents]
  );

  const turnoverBreakdown = useMemo(() => {
    const turnovers = allRelevantEvents.filter((ev) => {
      if (ev.eventType !== 'turnover') return false;
      if (selectedPlayerFilter !== 'all' && ev.playerId !== selectedPlayerFilter) return false;
      if (selectedPlayFilter && !ev.tags.includes(selectedPlayFilter)) return false;
      return true;
    });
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
  }, [allRelevantEvents, selectedPlayerFilter, selectedPlayFilter]);

  const groupedClassificationBreakdown = useMemo(
    () =>
      groupShotClassificationBreakdown(
        classificationBreakdown,
        shotClassifications,
        allRelevantShotEvents
      ),
    [classificationBreakdown, shotClassifications, allRelevantShotEvents]
  );

  const shotChartBaseEvents =
    shotChartScope === 'team' ? allShotEvents : opponentShotEvents;
  const shotChartPlayTags =
    shotChartScope === 'team' ? availablePlayTags : opponentPlayTags;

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
    for (const ev of shotChartBaseEvents) {
      for (const label of ev.shotClassifications || []) {
        if (!map.has(label)) {
          map.set(label, { label, color: '#38bdf8' });
        }
      }
    }
    return Array.from(map.values());
  }, [shotClassifications, classificationBreakdown, shotChartBaseEvents]);

  const filteredShotEvents = useMemo(() => {
    return shotChartBaseEvents.filter((e) => {
      if (shotChartScope === 'team') {
        if (selectedPlayerFilter !== 'all' && e.playerId !== selectedPlayerFilter) {
          return false;
        }
      } else {
        if (selectedOppPlayerFilter !== 'all' && e.playerId !== selectedOppPlayerFilter) {
          return false;
        }
      }
      if (selectedPlayFilter && !e.tags.includes(selectedPlayFilter)) {
        return false;
      }
      if (selectedClassFilters.length > 0) {
        const classes = e.shotClassifications || [];
        if (!selectedClassFilters.every((c) => classes.includes(c))) {
          return false;
        }
      }
      return true;
    });
  }, [
    shotChartBaseEvents,
    shotChartScope,
    selectedPlayerFilter,
    selectedOppPlayerFilter,
    selectedPlayFilter,
    selectedClassFilters,
  ]);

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

  const handleSelectPlay = (row: PlayStatsRow) => {
    setShotChartScope('team');
    setSelectedOppPlayerFilter('all');
    setSelectedPlayFilter((prev) => (prev === row.playName ? '' : row.playName));
  };

  const handleShotChartScopeChange = (nextScope: 'team' | 'opponent') => {
    if (nextScope === shotChartScope) return;
    setShotChartScope(nextScope);
    setSelectedPlayFilter('');
    setSelectedClassFilters([]);
    setSelectedOppPlayerFilter('all');
  };

  const handleOpenPlayClips = (row: PlayStatsRow) => {
    const matching = allRelevantEvents.filter((ev) => ev.tags.includes(row.playName));
    openClipsForEvents(
      `Spielzug: ${row.playName}`,
      (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'} über alle Spiele`,
      matching
    );
  };

  const shotChartModalTitle =
    shotChartScope === 'team'
      ? `Saison Shot Chart – ${selectedTeam?.name || 'Team'}`
      : 'Saison Shot Chart – Gegner';

  const handleOpenShotClip = useCallback(
    (ev: GameEvent) => {
      openClipsForEvents(
        shotChartModalTitle,
        (n) => (n === 1 ? '1 gefilterter Wurf-Clip' : `${n} gefilterte Würfe`),
        filteredShotEvents,
        ev.id
      );
    },
    [shotChartModalTitle, filteredShotEvents, openClipsForEvents]
  );

  const toggleClassFilter = (label: string) => {
    setSelectedClassFilters((prev) =>
      prev.includes(label) ? prev.filter((c) => c !== label) : [...prev, label]
    );
  };

  const kpis = useMemo(() => {
    const n = trendPoints.length;
    if (n === 0) {
      return { gp: 0, ppg: '0.0', fgPct: '–', fg3Pct: '–', rpg: '0.0', apg: '0.0' };
    }
    const sumPts = trendPoints.reduce((s, p) => s + p.pts, 0);
    const sumFgm = trendPoints.reduce((s, p) => s + p.fgm, 0);
    const sumFga = trendPoints.reduce((s, p) => s + p.fga, 0);
    const sum3m = trendPoints.reduce((s, p) => s + p.fg3m, 0);
    const sum3a = trendPoints.reduce((s, p) => s + p.fg3a, 0);
    const sumReb = trendPoints.reduce((s, p) => s + p.reb, 0);
    const sumAst = trendPoints.reduce((s, p) => s + p.ast, 0);

    return {
      gp: n,
      ppg: (sumPts / n).toFixed(1),
      fgPct: formatPct(sumFgm, sumFga),
      fg3Pct: formatPct(sum3m, sum3a),
      rpg: (sumReb / n).toFixed(1),
      apg: (sumAst / n).toFixed(1),
    };
  }, [trendPoints]);

  // SVG Trend Chart Geometry
  const chartGeom = useMemo(() => {
    const w = 720;
    const h = 230;
    const padL = 42;
    const padR = 20;
    const padT = 20;
    const padB = 34;

    const isPct = metric === 'fgPct' || metric === 'fg3Pct';
    const isRatio = metric === 'ptsPerTsa';
    const isTsa = metric === 'tsa';
    const vals = trendPoints.map((p) => (p[metric] ?? 0) as number);
    const maxRaw = Math.max(...vals, isPct ? 100 : isRatio ? 1.4 : 10);
    const maxVal = isPct
      ? 100
      : isRatio
      ? Math.max(1.2, Number((maxRaw * 1.15).toFixed(2)))
      : Math.ceil(maxRaw * 1.15);

    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const points = trendPoints.map((tp, idx) => {
      const x =
        trendPoints.length === 1
          ? padL + plotW / 2
          : padL + (idx / (trendPoints.length - 1)) * plotW;
      const val = (tp[metric] ?? 0) as number;
      const y = padT + plotH - (val / Math.max(0.1, maxVal)) * plotH;
      return { x, y, tp, val };
    });

    const linePath = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${padT + plotH} L ${points[0].x.toFixed(1)} ${padT + plotH} Z`
        : '';

    return { w, h, padL, padR, padT, padB, plotH, maxVal, isRatio, isTsa, points, linePath, areaPath };
  }, [trendPoints, metric]);

  const orderedGameBoxScores = useMemo(
    () => [...gameBoxScores].reverse(),
    [gameBoxScores]
  );

  const allCollapsed =
    orderedGameBoxScores.length > 0 &&
    orderedGameBoxScores.every((gbs) => Boolean(collapsedGameIds[gbs.game.id]));

  const toggleAllBoxScores = () => {
    if (allCollapsed) {
      setCollapsedGameIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const gbs of orderedGameBoxScores) {
        next[gbs.game.id] = true;
      }
      setCollapsedGameIds(next);
    }
  };

  const openGameBoxScoreClips = useCallback(
    (
      game: Game,
      side: 'home' | 'away',
      teamLabel: string,
      playerId: string | null,
      eventTypes?: EventType[],
      options?: { teamSide?: 'home' | 'away'; customStatId?: string }
    ) => {
      const effectiveSide = options?.teamSide ?? side;
      const effectiveLabel =
        effectiveSide === 'home' ? game.homeTeamName : game.awayTeamName;
      const gameEvents = (eventsByGame[game.id] || []).filter((ev) => {
        if (ev.teamSide !== effectiveSide) return false;
        if (playerId === '__team__') {
          if (!ev.isTeamStat && ev.playerId) return false;
        } else if (playerId && ev.playerId !== playerId) {
          return false;
        }
        if (eventTypes && eventTypes.length > 0 && !eventTypes.includes(ev.eventType)) {
          return false;
        }
        if (options?.customStatId && ev.customStatId !== options.customStatId) {
          return false;
        }
        return true;
      });
      if (gameEvents.length === 0) return;
      const playerObj =
        playerId && playerId !== '__team__' ? playersById.get(playerId) : undefined;
      const actorTitle = playerObj
        ? `#${playerObj.jerseyNumber || '–'} ${playerObj.name}`
        : playerId === '__team__'
        ? `${effectiveLabel || teamLabel} (Team)`
        : effectiveLabel || teamLabel;
      openClipsForEvents(
        `${actorTitle} · ${game.title}`,
        (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'} am ${game.date}`,
        gameEvents
      );
    },
    [eventsByGame, playersById, openClipsForEvents]
  );

  const openTrendPointClips = useCallback(
    (gameId: string, fallbackTitle: string) => {
      const game = gamesById.get(gameId);
      if (!game) return;
      if (!game.youtubeVideoId) {
        onOpenGame(gameId);
        return;
      }
      const metricEventTypes: Record<TrendMetric, EventType[] | undefined> = {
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
        fgPct: ['shot_made_2', 'shot_miss_2', 'shot_made_3', 'shot_miss_3'],
        fg3Pct: ['shot_made_3', 'shot_miss_3'],
        reb: ['rebound_off', 'rebound_def'],
        ast: ['assist'],
        pir: undefined,
      };
      const types = metricEventTypes[metric];
      const gameTeamEvents = allRelevantEvents.filter(
        (ev) =>
          ev.gameId === gameId &&
          (!types || types.length === 0 || types.includes(ev.eventType))
      );
      const source =
        gameTeamEvents.length > 0
          ? gameTeamEvents
          : allRelevantEvents.filter((ev) => ev.gameId === gameId);
      if (source.length === 0) {
        onOpenGame(gameId);
        return;
      }
      const metricTitle =
        METRIC_OPTIONS.find((m) => m.key === metric)?.shortLabel || 'Clips';
      const titleLabel = game.title || fallbackTitle;
      openClipsForEvents(
        `${titleLabel} · ${metricTitle}`,
        (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'} am ${game.date}`,
        source
      );
    },
    [gamesById, metric, allRelevantEvents, openClipsForEvents, onOpenGame]
  );

  const openPlayerSeasonClips = useCallback(
    (
      row: { playerId: string; jerseyNumber: string; name: string; gamesPlayed: number },
      statLabel?: string,
      eventTypes?: EventType[],
      customStatId?: string
    ) => {
      const matching = allRelevantEvents.filter((ev) => {
        if (ev.playerId !== row.playerId) return false;
        if (eventTypes && eventTypes.length > 0 && !eventTypes.includes(ev.eventType)) {
          return false;
        }
        if (customStatId && ev.customStatId !== customStatId) return false;
        return true;
      });
      if (matching.length === 0) return;
      openClipsForEvents(
        statLabel
          ? `#${row.jerseyNumber} ${row.name} · ${statLabel}`
          : `#${row.jerseyNumber} ${row.name}`,
        (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'} in ${row.gamesPlayed} Spielen`,
        matching
      );
    },
    [allRelevantEvents, openClipsForEvents]
  );

  const activeMetricMeta = METRIC_OPTIONS.find((m) => m.key === metric)!;
  const visibleCustomStats = customStats.filter((c) => c.includeInBoxScore);

  const togglePlayerSort = (key: string) => {
    setPlayerSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' }
    );
  };

  const toggleClassSort = (key: string) => {
    setClassSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'label' ? 'asc' : 'desc' }
    );
  };

  const toggleTurnoverSort = (key: string) => {
    setTurnoverSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'reason' ? 'asc' : 'desc' }
    );
  };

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

  const sortedPlayerAverages = useMemo(() => {
    const getVal = (row: (typeof playerAverages)[number], key: string): number | null => {
      switch (key) {
        case 'gamesPlayed':
          return row.gamesPlayed;
        case 'minutesSecAvg':
          return row.minutesGames > 0 ? row.minutesSecAvg : null;
        case 'plusMinusAvg':
          return row.plusMinusAvg;
        case 'ptsTotal':
          return row.ptsTotal;
        case 'ppg':
          return row.ppg;
        case 'rpg':
          return row.rpg;
        case 'apg':
          return row.apg;
        case 'spg':
          return row.spg;
        case 'bpg':
          return row.bpg;
        case 'tpg':
          return row.tpg;
        case 'fdpg':
          return row.fdpg;
        case 'fgPct':
          return row.fga > 0 ? row.fgm / row.fga : null;
        case 'fg3Pct':
          return row.fg3a > 0 ? row.fg3m / row.fg3a : null;
        case 'ftPct':
          return row.fta > 0 ? row.ftm / row.fta : null;
        case 'tsaPg':
          return row.tsaPg;
        case 'ptsPerTsa':
          return row.ptsPerTsa;
        case 'pirAvg':
          return row.pirAvg;
        case 'threePAr':
          return row.advanced.threePAr;
        case 'astPct':
          return row.advanced.astPct;
        case 'orbPct':
          return row.advanced.orbPct;
        case 'drbPct':
          return row.advanced.drbPct;
        case 'rebPct':
          return row.advanced.rebPct;
        case 'blkPct':
          return row.advanced.blkPct;
        case 'stlPct':
          return row.advanced.stlPct;
        case 'tovPct':
          return row.advanced.tovPct;
        case 'usgPct':
          return row.advanced.usgPct;
        default:
          if (key.startsWith('custom_')) {
            return row.customTotals[key.slice('custom_'.length)] || 0;
          }
          return row.ptsTotal;
      }
    };

    return [...playerAverages].sort((a, b) => {
      let cmp = 0;
      if (playerSort.key === 'name') {
        cmp = a.name.localeCompare(b.name, 'de');
        if (playerSort.dir === 'desc') cmp = -cmp;
      } else {
        cmp = compareNullable(
          getVal(a, playerSort.key),
          getVal(b, playerSort.key),
          playerSort.dir
        );
      }
      if (cmp !== 0) return cmp;
      if (b.ptsTotal !== a.ptsTotal) return b.ptsTotal - a.ptsTotal;
      return a.name.localeCompare(b.name, 'de');
    });
  }, [playerAverages, playerSort]);

  const sortedClassificationGroups = useMemo(() => {
    const getVal = (
      row: (typeof groupedClassificationBreakdown)[number]['rows'][number],
      key: string
    ): number | null => {
      switch (key) {
        case 'sharePct':
          return row.sharePct;
        case 'fgm':
          return row.fgm;
        case 'fgPct':
          return row.fga > 0 ? row.fgm / row.fga : null;
        case 'fg2Pct':
          return row.fg2a > 0 ? row.fg2m / row.fg2a : null;
        case 'fg3Pct':
          return row.fg3a > 0 ? row.fg3m / row.fg3a : null;
        case 'pts':
          return row.pts;
        case 'tsa':
          return row.tsa;
        case 'ptsPerTsa':
          return row.ptsPerTsa;
        default:
          return row.fgm;
      }
    };

    return groupedClassificationBreakdown.map((grp) => ({
      ...grp,
      rows: [...grp.rows].sort((a, b) => {
        let cmp = 0;
        if (classSort.key === 'label') {
          cmp = a.label.localeCompare(b.label, 'de');
          if (classSort.dir === 'desc') cmp = -cmp;
        } else {
          cmp = compareNullable(
            getVal(a, classSort.key),
            getVal(b, classSort.key),
            classSort.dir
          );
        }
        return cmp !== 0 ? cmp : a.label.localeCompare(b.label, 'de');
      }),
    }));
  }, [groupedClassificationBreakdown, classSort]);

  const sortedTurnoverRows = useMemo(() => {
    return [...turnoverBreakdown.rows].sort((a, b) => {
      let cmp = 0;
      if (turnoverSort.key === 'reason') {
        cmp = a.reason.localeCompare(b.reason, 'de');
        if (turnoverSort.dir === 'desc') cmp = -cmp;
      } else if (turnoverSort.key === 'sharePct') {
        cmp = compareNullable(a.sharePct, b.sharePct, turnoverSort.dir);
      } else {
        cmp = compareNullable(a.count, b.count, turnoverSort.dir);
      }
      return cmp !== 0 ? cmp : a.reason.localeCompare(b.reason, 'de');
    });
  }, [turnoverBreakdown.rows, turnoverSort]);

  const formatSignedDiff = (val: number) => {
    const rounded = Number(val.toFixed(1));
    if (rounded > 0) return `+${rounded.toFixed(1)}`;
    return rounded.toFixed(1);
  };

  const renderSortTh = (
    activeSort: { key: string; dir: 'asc' | 'desc' },
    onToggle: (key: string) => void,
    key: string,
    label: string,
    options?: { align?: 'left' | 'right'; title?: string; stickyLeft?: boolean }
  ) => {
    const isActive = activeSort.key === key;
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
          onClick={() => onToggle(key)}
          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
            align === 'right' ? 'justify-end w-full' : ''
          } ${isActive ? 'text-orange-400' : 'text-slate-400 hover:text-slate-100'}`}
        >
          <span>{label}</span>
          {isActive && (
            <span className="text-[9px] leading-none" aria-hidden="true">
              {activeSort.dir === 'desc' ? '▼' : '▲'}
            </span>
          )}
        </button>
      </th>
    );
  };

  const renderAvgRow = (
    label: string,
    subLabel: string,
    avg: TeamSeasonTotalsAvg,
    accentClass: string,
    dotColor?: string
  ) => (
    <tr className="hover:bg-slate-800/35 text-xs">
      <td className="py-2.5 px-3 sticky left-0 bg-slate-900 whitespace-nowrap">
        <div className="flex items-center gap-2">
          {dotColor && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: dotColor }}
            />
          )}
          <div>
            <div className={`font-semibold ${accentClass}`}>{label}</div>
            <div className="text-[11px] text-slate-500">{subLabel}</div>
          </div>
        </div>
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {avg.gamesPlayed}
      </td>
      <td className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-bold ${accentClass}`}>
        {avg.ppg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
        {avg.fgmPg.toFixed(1)}-{avg.fgaPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {formatPct(avg.fgmTotal, avg.fgaTotal)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
        {avg.fg3mPg.toFixed(1)}-{avg.fg3aPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {formatPct(avg.fg3mTotal, avg.fg3aTotal)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
        {avg.ftmPg.toFixed(1)}-{avg.ftaPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {formatPct(avg.ftmTotal, avg.ftaTotal)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {avg.tsaPg.toFixed(1)}
      </td>
      <td
        className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-500"
        style={
          avg.ptsPerTsa !== null
            ? { color: getPtsPerTsaColor(avg.ptsPerTsa, tsaThresholds, tsaColors) }
            : undefined
        }
      >
        {formatPtsPerTsa(avg.ptsPerTsa)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
        {avg.orebPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
        {avg.drebPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-slate-200">
        {avg.rebPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
        {avg.astPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {avg.stlPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
        {avg.blkPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
        {avg.tovPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400">
        {avg.pfPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-300">
        {avg.fdPg.toFixed(1)}
      </td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-400">
        {avg.pirPg.toFixed(1)}
      </td>
      {visibleCustomStats.map((cs) => (
        <td
          key={cs.id}
          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
        >
          {(avg.customPg[cs.id] || 0).toFixed(1)}
        </td>
      ))}
    </tr>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-100">
            Leistungsanalyse über die Zeit
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Entwicklung von Punkten, Wurfquoten, Gegner-Durchschnitten und Spiel-Boxscores für das gewählte Team.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {loadingAllEvents && (
            <span className="text-xs text-slate-400">Lade Spieldaten...</span>
          )}
          <select
            value={selectedTeamId}
            onChange={(e) => {
              setSelectedTeamId(e.target.value);
              setShotChartScope('team');
              setSelectedPlayerFilter('all');
              setSelectedOppPlayerFilter('all');
              setSelectedPlayFilter('');
              setSelectedClassFilters([]);
            }}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
          >
            {teams.length === 0 ? (
              <option value="">Kein Team angelegt</option>
            ) : (
              teams.map((t) => (
                <option key={t.id} value={t.id}>
                  Team: {t.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {[
          {
            label: 'Spiele',
            value: String(kpis.gp),
            sub: teamAverages
              ? `Bilanz: ${teamAverages.wins}-${teamAverages.losses}${
                  teamAverages.ties > 0 ? `-${teamAverages.ties}` : ''
                }`
              : undefined,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Punkte',
            value: kpis.ppg,
            sub: opponentAverages
              ? `Gegner: Ø ${opponentAverages.ppg.toFixed(1)}`
              : undefined,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'PKT / TSA',
            value: formatPtsPerTsa(teamAverages?.ptsPerTsa ?? null),
            sub: opponentAverages
              ? `TSA Ø ${teamAverages?.tsaPg.toFixed(1) ?? '0.0'} · Geg: ${formatPtsPerTsa(
                  opponentAverages.ptsPerTsa
                )}`
              : teamAverages
              ? `TSA: ${formatTsa(teamAverages.tsaTotal)}`
              : undefined,
            valueColor: getPtsPerTsaColor(
              teamAverages?.ptsPerTsa ?? null,
              tsaThresholds,
              tsaColors
            ),
          },
          {
            label: 'Feldwurf %',
            value: kpis.fgPct,
            sub: opponentAverages
              ? `Gegner: ${formatPct(
                  opponentAverages.fgmTotal,
                  opponentAverages.fgaTotal
                )}`
              : undefined,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Dreier %',
            value: kpis.fg3Pct,
            sub: opponentAverages
              ? `Gegner: ${formatPct(
                  opponentAverages.fg3mTotal,
                  opponentAverages.fg3aTotal
                )}`
              : undefined,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Rebounds',
            value: kpis.rpg,
            sub: opponentAverages
              ? `Gegner: Ø ${opponentAverages.rebPg.toFixed(1)}`
              : undefined,
            valueColor: undefined as string | undefined,
          },
          {
            label: 'Ø Assists',
            value: kpis.apg,
            sub: opponentAverages
              ? `Gegner: Ø ${opponentAverages.astPg.toFixed(1)}`
              : undefined,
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
            {item.sub && (
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                {item.sub}
              </div>
            )}
          </div>
        ))}
      </div>


      {/* Team vs Opponent Season Averages */}
      {teamAverages && opponentAverages && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Team- &amp; Gegner-Durchschnitt (pro Spiel)
              </h2>
              <p className="text-xs text-slate-400">
                Direktvergleich zwischen {selectedTeam?.name || 'Team'} und dem Durchschnitt aller Gegner über {teamAverages.gamesPlayed} {teamAverages.gamesPlayed === 1 ? 'Spiel' : 'Spiele'}.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 px-3 sticky left-0 bg-slate-950/90 whitespace-nowrap">
                    Team / Vergleich
                  </th>
                  <th className="py-2.5 px-2.5 text-right font-mono">GP</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">PTS</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">FG</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">FG%</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">3P</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">3P%</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">FT</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">FT%</th>
                  <th
                    className="py-2.5 px-2.5 text-right font-mono"
                    title="True Shooting Attempts (FGA + 0,44 × FTA)"
                  >
                    TSA
                  </th>
                  <th
                    className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap"
                    title="Punkte pro True Shooting Attempt (PTS / TSA)"
                  >
                    PKT/TSA
                  </th>
                  <th className="py-2.5 px-2.5 text-right font-mono">OR</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">DR</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">REB</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">AST</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">STL</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">BLK</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">TOV</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">PF</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">FD</th>
                  <th className="py-2.5 px-2.5 text-right font-mono">EFF</th>
                  {visibleCustomStats.map((cs) => (
                    <th
                      key={cs.id}
                      title={cs.label}
                      className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap"
                    >
                      {cs.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {renderAvgRow(
                  selectedTeam?.name || 'Team',
                  `${teamAverages.ptsTotal} Punkte gesamt`,
                  teamAverages,
                  'text-orange-400',
                  selectedTeam?.color || '#f97316'
                )}
                {renderAvgRow(
                  'Gegner-Durchschnitt',
                  `${opponentAverages.ptsTotal} Gegenpunkte gesamt`,
                  opponentAverages,
                  'text-sky-400',
                  '#38bdf8'
                )}
                <tr className="bg-slate-950/60 text-xs font-mono tabular-nums">
                  <td className="py-2 px-3 sticky left-0 bg-slate-950/90 text-[11px] font-sans font-medium text-slate-400 whitespace-nowrap">
                    Differenz (Team vs. Gegner)
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-500">–</td>
                  <td
                    className={`py-2 px-2.5 text-right font-semibold ${
                      teamAverages.ppg - opponentAverages.ppg >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatSignedDiff(teamAverages.ppg - opponentAverages.ppg)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-500">–</td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.fgPct - opponentAverages.fgPct >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {teamAverages.fgaTotal > 0 && opponentAverages.fgaTotal > 0
                      ? `${teamAverages.fgPct - opponentAverages.fgPct >= 0 ? '+' : ''}${
                          teamAverages.fgPct - opponentAverages.fgPct
                        }%`
                      : '–'}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-500">–</td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.fg3Pct - opponentAverages.fg3Pct >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {teamAverages.fg3aTotal > 0 && opponentAverages.fg3aTotal > 0
                      ? `${teamAverages.fg3Pct - opponentAverages.fg3Pct >= 0 ? '+' : ''}${
                          teamAverages.fg3Pct - opponentAverages.fg3Pct
                        }%`
                      : '–'}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-500">–</td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.ftPct - opponentAverages.ftPct >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {teamAverages.ftaTotal > 0 && opponentAverages.ftaTotal > 0
                      ? `${teamAverages.ftPct - opponentAverages.ftPct >= 0 ? '+' : ''}${
                          teamAverages.ftPct - opponentAverages.ftPct
                        }%`
                      : '–'}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-400">
                    {formatSignedDiff(teamAverages.tsaPg - opponentAverages.tsaPg)}
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right font-semibold ${
                      teamAverages.ptsPerTsa !== null && opponentAverages.ptsPerTsa !== null
                        ? teamAverages.ptsPerTsa - opponentAverages.ptsPerTsa >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {teamAverages.ptsPerTsa !== null && opponentAverages.ptsPerTsa !== null
                      ? `${
                          teamAverages.ptsPerTsa - opponentAverages.ptsPerTsa >= 0 ? '+' : ''
                        }${(teamAverages.ptsPerTsa - opponentAverages.ptsPerTsa).toFixed(2)}`
                      : '–'}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-400">
                    {formatSignedDiff(teamAverages.orebPg - opponentAverages.orebPg)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-400">
                    {formatSignedDiff(teamAverages.drebPg - opponentAverages.drebPg)}
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.rebPg - opponentAverages.rebPg >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatSignedDiff(teamAverages.rebPg - opponentAverages.rebPg)}
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.astPg - opponentAverages.astPg >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatSignedDiff(teamAverages.astPg - opponentAverages.astPg)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-300">
                    {formatSignedDiff(teamAverages.stlPg - opponentAverages.stlPg)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-300">
                    {formatSignedDiff(teamAverages.blkPg - opponentAverages.blkPg)}
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.tovPg - opponentAverages.tovPg <= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatSignedDiff(teamAverages.tovPg - opponentAverages.tovPg)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-400">
                    {formatSignedDiff(teamAverages.pfPg - opponentAverages.pfPg)}
                  </td>
                  <td className="py-2 px-2.5 text-right text-slate-300">
                    {formatSignedDiff(teamAverages.fdPg - opponentAverages.fdPg)}
                  </td>
                  <td
                    className={`py-2 px-2.5 text-right ${
                      teamAverages.pirPg - opponentAverages.pirPg >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {formatSignedDiff(teamAverages.pirPg - opponentAverages.pirPg)}
                  </td>
                  {visibleCustomStats.map((cs) => (
                    <td key={cs.id} className="py-2 px-2.5 text-right text-slate-400">
                      {formatSignedDiff(
                        (teamAverages.customPg[cs.id] || 0) -
                          (opponentAverages.customPg[cs.id] || 0)
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Trend Chart + Aggregated Shot Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Trendverlauf nach Spieltag
              </h2>
              <p className="text-[11px] text-slate-400">
                {activeMetricMeta.label}
              </p>
            </div>
            <div className="flex flex-wrap gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              {METRIC_OPTIONS.map((m) => (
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

          {trendPoints.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-500">
              Keine Spiele für diese Auswahl vorhanden.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartGeom.w} ${chartGeom.h}`}
                className="w-full h-auto min-w-[460px]"
                role="img"
                aria-label="Trendverlauf"
              >
                <defs>
                  <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f97316" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#f97316" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = chartGeom.padT + chartGeom.plotH * (1 - frac);
                  const rawTick = chartGeom.maxVal * frac;
                  const valLabel = chartGeom.isRatio
                    ? rawTick.toFixed(2)
                    : chartGeom.isTsa
                    ? rawTick.toFixed(1)
                    : String(Math.round(rawTick));
                  return (
                    <g key={frac}>
                      <line
                        x1={chartGeom.padL}
                        y1={y}
                        x2={chartGeom.w - chartGeom.padR}
                        y2={y}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={chartGeom.padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {valLabel}
                      </text>
                    </g>
                  );
                })}

                {chartGeom.areaPath && (
                  <path d={chartGeom.areaPath} fill="url(#trendGrad)" />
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
                      ? formatPtsPerTsa(pt.tp.ptsPerTsa)
                      : metric === 'tsa'
                      ? formatTsa(pt.val)
                      : `${pt.val}${activeMetricMeta.unit === '%' ? '%' : ''}`;
                  const ptColor =
                    metric === 'ptsPerTsa'
                      ? getPtsPerTsaColor(
                          pt.tp.ptsPerTsa,
                          tsaThresholds,
                          tsaColors
                        ) || '#f97316'
                      : '#f97316';
                  const textFill =
                    metric === 'ptsPerTsa' && pt.tp.ptsPerTsa !== null
                      ? ptColor
                      : '#f8fafc';
                  return (
                    <g
                      key={pt.tp.gameId}
                      onClick={() => openTrendPointClips(pt.tp.gameId, pt.tp.title)}
                      className="cursor-pointer group"
                    >
                      <title>{`${pt.tp.date} · ${pt.tp.title}: ${formattedVal} (Klick = Clips öffnen)`}</title>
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
          )}
        </div>

        {/* Multi-Game Shot Chart */}
        <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Saison Shot Chart ({filteredShotEvents.length} Würfe)
              </h2>
              <p className="text-[11px] text-slate-400">
                {shotChartScope === 'team'
                  ? `Nur Würfe von ${selectedTeam?.name || 'diesem Team'}`
                  : `Würfe aller Gegner gegen ${selectedTeam?.name || 'dieses Team'}`}
              </p>
            </div>

            <div className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => handleShotChartScopeChange('team')}
                title={selectedTeam?.name || 'Team'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 max-w-[140px] truncate ${
                  shotChartScope === 'team'
                    ? 'bg-orange-500 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {selectedTeam?.name || 'Team'}
              </button>
              <button
                type="button"
                onClick={() => handleShotChartScopeChange('opponent')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  shotChartScope === 'opponent'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Gegner
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {shotChartPlayTags.length > 0 && (
              <select
                value={selectedPlayFilter}
                onChange={(e) => setSelectedPlayFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="">Alle Spielzüge</option>
                {shotChartPlayTags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            )}
            {shotChartScope === 'team' ? (
              <select
                value={selectedPlayerFilter}
                onChange={(e) => setSelectedPlayerFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="all">Alle Spieler</option>
                {playerAverages.map((row) => (
                  <option key={row.playerId} value={row.playerId}>
                    #{row.jerseyNumber} {row.name}
                  </option>
                ))}
              </select>
            ) : (
              opponentPlayerOptions.length > 0 && (
                <select
                  value={selectedOppPlayerFilter}
                  onChange={(e) => setSelectedOppPlayerFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="all">Alle Gegner-Spieler</option>
                  {opponentPlayerOptions.map((p) => (
                    <option key={p.playerId} value={p.playerId}>
                      #{p.jerseyNumber} {p.name}
                    </option>
                  ))}
                </select>
              )
            )}
            {filteredShotEvents.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  openClipsForEvents(
                    shotChartModalTitle,
                    (n) => (n === 1 ? '1 gefilterter Wurf-Clip' : `${n} gefilterte Würfe`),
                    filteredShotEvents
                  )
                }
                className="ml-auto px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                title="Alle gefilterten Würfe als Video-Playlist abspielen"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Clips ({filteredShotClipCount})</span>
              </button>
            )}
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
            homeColor={
              shotChartScope === 'team' ? selectedTeam?.color || '#f97316' : '#38bdf8'
            }
            awayColor={
              shotChartScope === 'team' ? selectedTeam?.color || '#f97316' : '#38bdf8'
            }
            onSelectShotEvent={handleOpenShotClip}
          />
          {filteredShotEvents.length > 0 ? (
            <p className="text-[11px] text-slate-500">
              Klick auf einen Wurfmarker oder auf „Clips“ öffnet die Videoszene direkt.
            </p>
          ) : (
            <p className="text-[11px] text-slate-500">
              {shotChartScope === 'team'
                ? 'Keine Würfe mit Court-Position für dieses Team vorhanden.'
                : 'Keine Gegner-Würfe mit Court-Position vorhanden.'}
            </p>
          )}
        </div>
      </div>

      {/* Playbook / Spielzug Evaluation Across Games */}
      <PlaybookStatsPanel
        events={allRelevantEvents}
        title="Spielzug-Auswertung über alle Spiele"
        subtitle="Klicke auf einen Spielzug, um den Saison Shot Chart zu filtern, oder auf „Clips“, um die Szenen direkt abzuspielen."
        selectedPlayFilter={selectedPlayFilter}
        tsaThresholds={tsaThresholds}
        tsaColors={tsaColors}
        onSelectPlay={handleSelectPlay}
        onOpenPlayClips={handleOpenPlayClips}
      />

      {/* Shot Classification Breakdown */}
      {groupedClassificationBreakdown.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Wurf-Analyse nach Klassifizierung
            </h2>
            <span className="text-xs text-slate-400">
              Gruppiert nach Klassifizierungs-Gruppe (Mehrfachzuordnung berücksichtigt)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  {renderSortTh(classSort, toggleClassSort, 'label', 'Merkmal', { align: 'left' })}
                  {renderSortTh(classSort, toggleClassSort, 'sharePct', 'Verteilung')}
                  {renderSortTh(classSort, toggleClassSort, 'fgm', 'FG')}
                  {renderSortTh(classSort, toggleClassSort, 'fgPct', 'FG%')}
                  {renderSortTh(classSort, toggleClassSort, 'fg2Pct', '2PT')}
                  {renderSortTh(classSort, toggleClassSort, 'fg3Pct', '3PT')}
                  {renderSortTh(classSort, toggleClassSort, 'pts', 'PTS')}
                  {renderSortTh(classSort, toggleClassSort, 'tsa', 'TSA')}
                  {renderSortTh(classSort, toggleClassSort, 'ptsPerTsa', 'PKT/TSA')}
                  <th className="py-2.5 px-3 text-right">Clips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sortedClassificationGroups.map((grp) => (
                  <React.Fragment key={grp.group}>
                    <tr className="bg-slate-950/80 border-t border-slate-800/90">
                      <td colSpan={10} className="py-2 px-3 text-xs font-semibold text-slate-200">
                        <span>{grp.group}</span>
                        <span className="text-slate-500 font-normal ml-2">
                          · {grp.rows.length}{' '}
                          {grp.rows.length === 1 ? 'Merkmal' : 'Merkmale'}
                          {grp.totalFga > 0 && ` · ${grp.totalFga} ${grp.totalFga === 1 ? 'Wurf' : 'Würfe'}`}
                        </span>
                      </td>
                    </tr>
                    {grp.rows.map((row) => {
                      const pct = row.fga > 0 ? Math.round((row.fgm / row.fga) * 100) : 0;
                      const handleOpenClassClips = () => {
                        const groupLabels = new Set<string>(
                          shotClassifications
                            .filter((sc) => (sc.group.trim() || 'Allgemein') === grp.group)
                            .map((sc) => sc.label.trim())
                        );
                        grp.rows.forEach((r) => {
                          if (!r.isUnclassified) groupLabels.add(r.label.trim());
                        });

                        const matching = row.isUnclassified
                          ? allRelevantShotEvents.filter(
                              (ev) =>
                                !(ev.shotClassifications || []).some((l) =>
                                  groupLabels.has(l.trim())
                                )
                            )
                          : allRelevantShotEvents.filter((ev) =>
                              (ev.shotClassifications || []).includes(row.label)
                            );
                        openClipsForEvents(
                          row.isUnclassified
                            ? `${grp.group}: Keine Angabe`
                            : `Wurf-Klassifizierung: ${row.label}`,
                          (n) =>
                            `${n} ${
                              n === 1 ? 'Wurf-Clip' : 'Wurf-Clips'
                            } über alle Spiele`,
                          matching
                        );
                      };
                      return (
                        <tr
                          key={row.label}
                          onClick={handleOpenClassClips}
                          className="hover:bg-slate-800/35 text-xs cursor-pointer"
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
                                style={{ backgroundColor: row.color }}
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
                              <div className="w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden">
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
                            {row.fg2a > 0 ? `${row.fg2m}/${row.fg2a} (${formatPct(row.fg2m, row.fg2a)})` : '–'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                            {row.fg3a > 0 ? `${row.fg3m}/${row.fg3a} (${formatPct(row.fg3m, row.fg3a)})` : '–'}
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
                                handleOpenClassClips();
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

      {/* Turnover Breakdown by Reason */}
      {turnoverBreakdown.total > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Turnover-Analyse nach Grund ({turnoverBreakdown.total})
            </h2>
            <span className="text-xs text-slate-400">
              Ursachen und Häufigkeit über alle Spiele
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                  {renderSortTh(turnoverSort, toggleTurnoverSort, 'reason', 'Turnover-Grund', {
                    align: 'left',
                  })}
                  {renderSortTh(turnoverSort, toggleTurnoverSort, 'count', 'Anzahl')}
                  {renderSortTh(turnoverSort, toggleTurnoverSort, 'sharePct', 'Anteil')}
                  <th className="py-2.5 px-3 text-right">Clips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sortedTurnoverRows.map((row) => {
                  const openTovClips = () =>
                    openClipsForEvents(
                      `Turnover-Grund: ${row.reason}`,
                      `${row.count} Turnovers über alle Spiele`,
                      row.events
                    );
                  return (
                  <tr
                    key={row.reason}
                    onClick={openTovClips}
                    className="hover:bg-slate-800/35 text-xs cursor-pointer"
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          row.reason === 'Ohne Grund' ? 'text-slate-400' : 'text-slate-100'
                        }`}
                      >
                        {row.reason}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-rose-300">
                      {row.count}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-rose-500"
                            style={{ width: `${row.sharePct}%` }}
                          />
                        </div>
                        <span className="font-semibold text-slate-200 w-9 text-right">
                          {row.sharePct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openTovClips();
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

      {/* Player Season Averages Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Spieler-Statistiken über alle Spiele
            </h2>
            <span className="text-xs text-slate-400">
              {playerStatMode === 'advanced'
                ? 'Prozentuale Advanced-Raten über alle Spiele (Klick auf Header zum Sortieren)'
                : 'Durchschnitte pro Spiel (GP) · Klick auf Header zum Sortieren'}
            </span>
          </div>

          <div className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setPlayerStatMode('standard')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                playerStatMode === 'standard'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Standard
            </button>
            <button
              type="button"
              onClick={() => setPlayerStatMode('advanced')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                playerStatMode === 'advanced'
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
                {renderSortTh(playerSort, togglePlayerSort, 'name', 'Spieler', {
                  align: 'left',
                  stickyLeft: true,
                })}
                {renderSortTh(playerSort, togglePlayerSort, 'gamesPlayed', 'GP', {
                  title: 'Spiele gespielt',
                })}
                {playerStatMode === 'advanced' ? (
                  <>
                    {renderSortTh(playerSort, togglePlayerSort, 'tsaPg', 'TSA/G', {
                      title: 'True Shooting Attempts pro Spiel (FGA + 0,44 × FTA)',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'ptsPerTsa', 'PKT/TSA', {
                      title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'threePAr', '3PAr', {
                      title: '3-Point Attempt Rate (3PA / FGA)',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'astPct', 'AST %', {
                      title: 'Assist Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'orbPct', 'ORB %', {
                      title: 'Offensive Rebound Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'drbPct', 'DRB %', {
                      title: 'Defensive Rebound Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'rebPct', 'REB %', {
                      title: 'Total Rebound Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'blkPct', 'BLK %', {
                      title: 'Block Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'stlPct', 'STL %', {
                      title: 'Steal Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'tovPct', 'TOV %', {
                      title: 'Turnover Percentage',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'usgPct', 'Usage %', {
                      title: 'Usage Percentage',
                    })}
                  </>
                ) : (
                  <>
                    {renderSortTh(playerSort, togglePlayerSort, 'ptsTotal', 'PTS', {
                      title: 'Punkte gesamt',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'ppg', 'PPG', {
                      title: 'Punkte pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'rpg', 'RPG', {
                      title: 'Rebounds pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'apg', 'APG', {
                      title: 'Assists pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'spg', 'SPG', {
                      title: 'Steals pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'bpg', 'BPG', {
                      title: 'Blocks pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'tpg', 'TPG', {
                      title: 'Turnovers pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'fdpg', 'FDPG', {
                      title: 'Gezogene Fouls pro Spiel',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'fgPct', 'FG%', {
                      title: 'Feldwurfquote',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'fg3Pct', '3P%', {
                      title: 'Dreierquote',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'ftPct', 'FT%', {
                      title: 'Freiwurfquote',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'tsaPg', 'TSA/G', {
                      title: 'True Shooting Attempts pro Spiel (FGA + 0,44 × FTA)',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'ptsPerTsa', 'PKT/TSA', {
                      title: 'Punkte pro True Shooting Attempt (PTS / TSA)',
                    })}
                    {renderSortTh(playerSort, togglePlayerSort, 'pirAvg', 'EFF', {
                      title: 'Effizienz (PIR) pro Spiel',
                    })}
                    {visibleCustomStats.map((cs) =>
                      renderSortTh(playerSort, togglePlayerSort, `custom_${cs.id}`, cs.code, {
                        title: cs.label,
                      })
                    )}
                  </>
                )}
                {renderSortTh(playerSort, togglePlayerSort, 'minutesSecAvg', 'MIN/G', {
                  title: 'Durchschnittliche Spielzeit pro Spiel (erfasste Spiele)',
                })}
                {renderSortTh(playerSort, togglePlayerSort, 'plusMinusAvg', '+/-', {
                  title: 'Durchschnittliches Plus/Minus pro Spiel',
                })}
                <th className="py-2.5 px-3 text-right">Clips</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sortedPlayerAverages.length === 0 ? (
                <tr>
                  <td
                    colSpan={
                      playerStatMode === 'advanced' ? 16 : 19 + visibleCustomStats.length
                    }
                    className="py-10 text-center text-xs text-slate-500"
                  >
                    Noch keine Spielerstatistiken über Spiele hinweg erfasst.
                  </td>
                </tr>
              ) : (
                sortedPlayerAverages.map((row) => (
                  <tr key={row.playerId} className="hover:bg-slate-800/35 text-xs">
                    <td className="py-2.5 px-3 sticky left-0 bg-slate-900 whitespace-nowrap">
                      {onOpenPlayer ? (
                        <button
                          type="button"
                          onClick={() => onOpenPlayer(row.playerId, selectedTeamId)}
                          className="text-left inline-flex items-center hover:text-orange-400 transition-colors cursor-pointer group"
                          title="Spielerseite öffnen"
                        >
                          <span className="font-mono text-orange-400 mr-2">
                            #{row.jerseyNumber}
                          </span>
                          <span className="font-medium text-slate-100 group-hover:text-orange-400 underline-offset-2 group-hover:underline">
                            {row.name}
                          </span>
                        </button>
                      ) : (
                        <>
                          <span className="font-mono text-orange-400 mr-2">
                            #{row.jerseyNumber}
                          </span>
                          <span className="font-medium text-slate-100">{row.name}</span>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                      {row.gamesPlayed}
                    </td>

                    {playerStatMode === 'advanced' ? (
                      <>
                        <td
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
                          title={`TSA gesamt: ${formatTsa(row.tsaTotal)}`}
                        >
                          <button
                            type="button"
                            disabled={row.fga + row.fta === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'TSA', [
                                'shot_made_2',
                                'shot_miss_2',
                                'shot_made_3',
                                'shot_miss_3',
                                'ft_made',
                                'ft_miss',
                              ])
                            }
                            className={
                              row.fga + row.fta > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.tsaPg.toFixed(1)}
                          </button>
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-500"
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
                          <button
                            type="button"
                            disabled={row.fga + row.fta === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'PKT/TSA', [
                                'shot_made_2',
                                'shot_miss_2',
                                'shot_made_3',
                                'shot_miss_3',
                                'ft_made',
                                'ft_miss',
                              ])
                            }
                            className={
                              row.fga + row.fta > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatPtsPerTsa(row.ptsPerTsa)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.fga === 0}
                            onClick={() =>
                              openPlayerSeasonClips(
                                row,
                                '3PAr',
                                row.fg3a > 0
                                  ? ['shot_made_3', 'shot_miss_3']
                                  : ['shot_made_2', 'shot_miss_2', 'shot_made_3', 'shot_miss_3']
                              )
                            }
                            className={
                              row.fga > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.threePAr)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-sky-300">
                          <button
                            type="button"
                            disabled={row.apg === 0}
                            onClick={() => openPlayerSeasonClips(row, 'Assists', ['assist'])}
                            className={
                              row.apg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.astPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-300">
                          <button
                            type="button"
                            disabled={(row.advanced.orbPct ?? 0) === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Offensiv-Rebounds', ['rebound_off'])
                            }
                            className={
                              (row.advanced.orbPct ?? 0) > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.orbPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-blue-300">
                          <button
                            type="button"
                            disabled={(row.advanced.drbPct ?? 0) === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Defensiv-Rebounds', ['rebound_def'])
                            }
                            className={
                              (row.advanced.drbPct ?? 0) > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.drbPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-slate-200">
                          <button
                            type="button"
                            disabled={row.rpg === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Rebounds', [
                                'rebound_off',
                                'rebound_def',
                              ])
                            }
                            className={
                              row.rpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.rebPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-violet-300">
                          <button
                            type="button"
                            disabled={row.bpg === 0}
                            onClick={() => openPlayerSeasonClips(row, 'Blocks', ['block'])}
                            className={
                              row.bpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.blkPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-cyan-300">
                          <button
                            type="button"
                            disabled={row.spg === 0}
                            onClick={() => openPlayerSeasonClips(row, 'Steals', ['steal'])}
                            className={
                              row.spg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.stlPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
                          <button
                            type="button"
                            disabled={row.tpg === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Turnovers', ['turnover'])
                            }
                            className={
                              row.tpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.tovPct)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-emerald-300">
                          <button
                            type="button"
                            disabled={row.fga + row.fta + row.tpg === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Usage-Aktionen', [
                                'shot_made_2',
                                'shot_miss_2',
                                'shot_made_3',
                                'shot_miss_3',
                                'ft_made',
                                'ft_miss',
                                'turnover',
                              ])
                            }
                            className={
                              row.fga + row.fta + row.tpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatAdvancedPct(row.advanced.usgPct)}
                          </button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.ptsTotal === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Punkte', [
                                'shot_made_2',
                                'shot_made_3',
                                'ft_made',
                              ])
                            }
                            className={
                              row.ptsTotal > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.ptsTotal}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-orange-400">
                          <button
                            type="button"
                            disabled={row.ptsTotal === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Punkte', [
                                'shot_made_2',
                                'shot_made_3',
                                'ft_made',
                              ])
                            }
                            className={
                              row.ptsTotal > 0
                                ? 'hover:text-orange-300 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.ppg}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                          <button
                            type="button"
                            disabled={row.rpg === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Rebounds', [
                                'rebound_off',
                                'rebound_def',
                              ])
                            }
                            className={
                              row.rpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.rpg}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-200">
                          <button
                            type="button"
                            disabled={row.apg === 0}
                            onClick={() => openPlayerSeasonClips(row, 'Assists', ['assist'])}
                            className={
                              row.apg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.apg}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.spg === 0}
                            onClick={() => openPlayerSeasonClips(row, 'Steals', ['steal'])}
                            className={
                              row.spg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.spg}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.bpg === 0}
                            onClick={() => openPlayerSeasonClips(row, 'Blocks', ['block'])}
                            className={
                              row.bpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.bpg}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-rose-300">
                          <button
                            type="button"
                            disabled={row.tpg === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Turnovers', ['turnover'])
                            }
                            className={
                              row.tpg > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.tpg}
                          </button>
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-300"
                          title={`${row.fdTotal} gezogene Fouls gesamt`}
                        >
                          <button
                            type="button"
                            disabled={row.fdTotal === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Gezogene Fouls', ['foul_drawn'])
                            }
                            className={
                              row.fdTotal > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.fdpg}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.fga === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Feldwürfe (FG)', [
                                'shot_made_2',
                                'shot_miss_2',
                                'shot_made_3',
                                'shot_miss_3',
                              ])
                            }
                            className={
                              row.fga > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatPct(row.fgm, row.fga)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.fg3a === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, '3-Punkte-Würfe', [
                                'shot_made_3',
                                'shot_miss_3',
                              ])
                            }
                            className={
                              row.fg3a > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatPct(row.fg3m, row.fg3a)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300">
                          <button
                            type="button"
                            disabled={row.fta === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'Freiwürfe (FT)', [
                                'ft_made',
                                'ft_miss',
                              ])
                            }
                            className={
                              row.fta > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatPct(row.ftm, row.fta)}
                          </button>
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
                          title={`TSA gesamt: ${formatTsa(row.tsaTotal)}`}
                        >
                          <button
                            type="button"
                            disabled={row.fga + row.fta === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'TSA', [
                                'shot_made_2',
                                'shot_miss_2',
                                'shot_made_3',
                                'shot_miss_3',
                                'ft_made',
                                'ft_miss',
                              ])
                            }
                            className={
                              row.fga + row.fta > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {row.tsaPg.toFixed(1)}
                          </button>
                        </td>
                        <td
                          className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-500"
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
                          <button
                            type="button"
                            disabled={row.fga + row.fta === 0}
                            onClick={() =>
                              openPlayerSeasonClips(row, 'PKT/TSA', [
                                'shot_made_2',
                                'shot_miss_2',
                                'shot_made_3',
                                'shot_miss_3',
                                'ft_made',
                                'ft_miss',
                              ])
                            }
                            className={
                              row.fga + row.fta > 0
                                ? 'hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer'
                                : ''
                            }
                          >
                            {formatPtsPerTsa(row.ptsPerTsa)}
                          </button>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-400">
                          <button
                            type="button"
                            onClick={() => openPlayerSeasonClips(row)}
                            className="hover:text-orange-400 underline-offset-2 hover:underline cursor-pointer"
                          >
                            {row.pirAvg}
                          </button>
                        </td>
                        {visibleCustomStats.map((cs) => {
                          const count = row.customTotals[cs.id] || 0;
                          return (
                            <td
                              key={cs.id}
                              className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
                            >
                              <button
                                type="button"
                                disabled={count === 0}
                                onClick={() =>
                                  openPlayerSeasonClips(
                                    row,
                                    cs.label,
                                    ['custom_stat'],
                                    cs.id
                                  )
                                }
                                className={
                                  count > 0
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
                    <td
                      className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-300"
                      title={
                        row.minutesSecTotal > 0
                          ? `Gesamt: ${formatMinutesSec(row.minutesSecTotal)} (${row.minutesGames} Spiele)`
                          : undefined
                      }
                    >
                      {formatMinutesSec(row.minutesSecAvg)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-medium ${
                        row.plusMinusAvg === null
                          ? 'text-slate-500'
                          : row.plusMinusAvg > 0
                          ? 'text-emerald-400'
                          : row.plusMinusAvg < 0
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                      title={
                        row.plusMinusAvg !== null
                          ? `Gesamt: ${row.plusMinusTotal > 0 ? '+' : ''}${row.plusMinusTotal}`
                          : undefined
                      }
                    >
                      {row.plusMinusAvg === null
                        ? '–'
                        : row.plusMinusAvg > 0
                        ? `+${row.plusMinusAvg.toFixed(1)}`
                        : row.plusMinusAvg.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          const matching = allRelevantEvents.filter(
                            (ev) => ev.playerId === row.playerId
                          );
                          openClipsForEvents(
                            `#${row.jerseyNumber} ${row.name}`,
                            (n) => `${n} ${n === 1 ? 'Clip' : 'Clips'} in ${row.gamesPlayed} Spielen`,
                            matching
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[11px] font-medium text-orange-300 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Clips</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Game-by-Game Box Score Listing */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-100">
              Boxscores aus den Spielen ({orderedGameBoxScores.length})
            </h2>
            <p className="text-xs text-slate-400">
              Einzelspieler- und Team-Boxscores aller Spiele von {selectedTeam?.name || 'diesem Team'}. Klick auf Spieler oder Werte öffnet die Video-Clips.
            </p>
          </div>

          {orderedGameBoxScores.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setBoxScoreStatMode('standard')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    boxScoreStatMode === 'standard'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() => setBoxScoreStatMode('advanced')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    boxScoreStatMode === 'advanced'
                      ? 'bg-orange-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Advanced (%)
                </button>
              </div>

              <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowOpponentBoxScores(true)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    showOpponentBoxScores
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Team &amp; Gegner
                </button>
                <button
                  type="button"
                  onClick={() => setShowOpponentBoxScores(false)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    !showOpponentBoxScores
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Nur {selectedTeam?.name || 'Team'}
                </button>
              </div>

              <button
                type="button"
                onClick={toggleAllBoxScores}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-colors whitespace-nowrap"
              >
                {allCollapsed ? 'Alle ausklappen' : 'Alle einklappen'}
              </button>
            </div>
          )}
        </div>

        {orderedGameBoxScores.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
            Für {selectedTeam?.name || 'dieses Team'} liegen noch keine Spiele vor.
          </div>
        ) : (
          <div className="space-y-4">
            {orderedGameBoxScores.map((gbs) => {
              const isCollapsed = Boolean(collapsedGameIds[gbs.game.id]);
              const isWin = gbs.teamTotals.pts > gbs.oppTotals.pts;
              const isLoss = gbs.teamTotals.pts < gbs.oppTotals.pts;

              return (
                <div
                  key={gbs.game.id}
                  className="bg-slate-900/50 border border-slate-800 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-3 bg-slate-900 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGameIds((prev) => ({
                          ...prev,
                          [gbs.game.id]: !prev[gbs.game.id],
                        }))
                      }
                      className="flex-1 min-w-0 flex flex-wrap items-center gap-2.5 text-left cursor-pointer group"
                    >
                      <span className="text-slate-400 group-hover:text-slate-200 shrink-0">
                        {isCollapsed ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronUp className="w-4 h-4" />
                        )}
                      </span>
                      <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                        {gbs.game.date}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 shrink-0">
                        {gbs.targetSide === 'home' ? 'Heim' : 'Auswärts'}
                      </span>
                      {gbs.game.manualBoxScore && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-orange-500/15 border border-orange-500/35 text-orange-300 shrink-0">
                          Manueller Box Score
                        </span>
                      )}
                      <span className="text-sm font-semibold font-display text-slate-100 truncate">
                        {gbs.targetSide === 'home' ? 'vs.' : '@'} {gbs.oppTeamName}
                      </span>
                      {gbs.game.competition && (
                        <span className="text-xs text-slate-500 truncate hidden sm:inline">
                          · {gbs.game.competition}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-lg font-mono tabular-nums text-xs font-bold border ${
                          isWin
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            : isLoss
                            ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300'
                        }`}
                      >
                        {isWin ? 'S ' : isLoss ? 'N ' : ''}
                        {gbs.teamTotals.pts} : {gbs.oppTotals.pts}
                      </span>

                      <button
                        type="button"
                        onClick={() => onOpenGame(gbs.game.id)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Spiel öffnen</span>
                      </button>
                    </div>
                  </div>

                  {!isCollapsed && (() => {
                    const oppHasPlayers = gbs.oppRows.some((r) => !r.isTeamRow);
                    const combineOpponentInTable = showOpponentBoxScores && !oppHasPlayers;
                    return (
                      <div className="p-3 sm:p-4 space-y-3 border-t border-slate-800/80">
                        <BoxScoreTable
                          teamName={gbs.teamName}
                          teamColor={gbs.teamColor}
                          teamSide={gbs.targetSide}
                          trackingMode={gbs.teamTrackingMode}
                          rows={gbs.teamRows}
                          totals={gbs.teamTotals}
                          opponentTotals={gbs.oppTotals}
                          opponentComparison={
                            combineOpponentInTable
                              ? {
                                  teamName: gbs.oppTeamName,
                                  teamColor: gbs.oppTeamColor,
                                  teamSide: gbs.oppSide,
                                  totals: gbs.oppTotals,
                                }
                              : undefined
                          }
                          customStats={customStats}
                          tsaThresholds={tsaThresholds}
                          tsaColors={tsaColors}
                          manualMode={Boolean(gbs.game.manualBoxScore)}
                          statMode={boxScoreStatMode}
                          onFilterByPlayer={(playerId, eventTypes, options) =>
                            openGameBoxScoreClips(
                              gbs.game,
                              gbs.targetSide,
                              gbs.teamName,
                              playerId,
                              eventTypes,
                              options
                            )
                          }
                        />

                        {showOpponentBoxScores && oppHasPlayers && (
                          <BoxScoreTable
                            teamName={`${gbs.oppTeamName} (Gegner)`}
                            teamColor={gbs.oppTeamColor}
                            teamSide={gbs.oppSide}
                            trackingMode={gbs.oppTrackingMode}
                            rows={gbs.oppRows}
                            totals={gbs.oppTotals}
                            opponentTotals={gbs.teamTotals}
                            customStats={customStats}
                            tsaThresholds={tsaThresholds}
                            tsaColors={tsaColors}
                            manualMode={Boolean(gbs.game.manualBoxScore)}
                            statMode={boxScoreStatMode}
                            onFilterByPlayer={(playerId, eventTypes, options) =>
                              openGameBoxScoreClips(
                                gbs.game,
                                gbs.oppSide,
                                gbs.oppTeamName,
                                playerId,
                                eventTypes,
                                options
                              )
                            }
                          />
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        )}
      </div>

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
