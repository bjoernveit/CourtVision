import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Clock, Edit3, Film, Lock, Settings2, Tag, Unlock } from 'lucide-react';
import type {
  CustomStat,
  CustomStatCategory,
  EventFilterState,
  EventType,
  Game,
  GameEvent,
  ManualBoxScoreEntry,
  Player,
  PlayOutcome,
  Quarter,
  QuarterEndMarkers,
  ShotClassification,
  TeamSide,
  TimelineOfficialStatsMap,
  UserSettings,
} from '../types/basketball';
import {
  computeBoxScore,
  computeQuarterScores,
  filterEvents,
  computeShotClassificationStats,
  groupShotClassificationBreakdown,
  formatPtsPerTsa,
  getPtsPerTsaColor,
  type PlayStatsRow,
} from '../lib/stats';
import {
  hasQuarterEndMarkers,
  resolveQuarterForTimestamp,
} from '../lib/validation';
import {
  YouTubePlayer,
  type LiveVideoScore,
  type YouTubePlayerHandle,
} from './YouTubePlayer';
import { InteractiveTimeline } from './InteractiveTimeline';
import {
  QuickTagger,
  type FollowUpPrompt,
  type QuickTaggerHandle,
} from './QuickTagger';
import { ShotChart } from './ShotChart';
import { EventTimelineList } from './EventTimelineList';
import { BoxScoreTable } from './BoxScoreTable';
import { ManualBoxScoreEditor } from './ManualBoxScoreEditor';
import { TimelineOfficialStatsEditor } from './TimelineOfficialStatsEditor';
import { PlaybookStatsPanel } from './PlaybookStatsPanel';
import { ScoringProgressionChart } from './ScoringProgressionChart';

interface GameWorkspaceProps {
  game: Game;
  events: GameEvent[];
  loadingEvents: boolean;
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  settings: UserSettings;
  initialFocus?: {
    gameId: string;
    timestampSec?: number;
    eventId?: string;
    nonce: number;
  } | null;
  isPlayerView?: boolean;
  canManageGame?: boolean;
  canTrackStats?: boolean;
  onBack: () => void;
  onEditGame: () => void;
  onToggleCompleted?: (completed: boolean) => Promise<void>;
  onCreateEvent: (input: {
    timestampSec: number;
    quarter: Quarter;
    teamSide: TeamSide;
    teamId: string;
    playerId: string;
    isTeamStat: boolean;
    eventType: EventType;
    customStatId?: string;
    customStatLabel?: string;
    shotX?: number;
    shotY?: number;
    linkedEventId?: string;
    tags?: string[];
    shotClassifications?: string[];
    turnoverReason?: string;
    playOutcome?: PlayOutcome;
    note?: string;
  }) => Promise<GameEvent>;
  onUpdateEvent: (
    eventId: string,
    updates: {
      note?: string;
      tags?: string[];
      shotClassifications?: string[];
      turnoverReason?: string;
      playOutcome?: PlayOutcome;
      timestampSec?: number;
      quarter?: Quarter;
      teamSide?: TeamSide;
      teamId?: string;
      playerId?: string;
      isTeamStat?: boolean;
    }
  ) => Promise<void>;
  onDeleteEvent: (eventId: string) => Promise<void>;
  onCreateCustomStat: (input: {
    code: string;
    label: string;
    category: CustomStatCategory;
    color: string;
    includeInBoxScore: boolean;
  }) => Promise<CustomStat | null>;
  onCreateShotClassification: (input: {
    group: string;
    label: string;
    color: string;
    sortOrder?: number;
  }) => Promise<ShotClassification | null>;
  onSeedDefaultShotClassifications: () => Promise<void>;
  onAddPlayTag?: (tag: string) => Promise<void>;
  onAddTurnoverReason?: (reason: string) => Promise<void>;
  onUpdateManualBoxScore?: (updates: {
    manualBoxScore?: boolean;
    manualHomeBoxScore?: ManualBoxScoreEntry[];
    manualAwayBoxScore?: ManualBoxScoreEntry[];
  }) => Promise<void>;
  onUpdateTimelineOfficialStats?: (stats: TimelineOfficialStatsMap) => Promise<void>;
  onUpdateQuarterEndMarkers?: (markers: QuarterEndMarkers) => Promise<void>;
}

const DEFAULT_FILTER: EventFilterState = {
  teamSide: 'all',
  playerId: 'all',
  eventTypes: [],
  quarter: 'all',
  tag: '',
  shotClassifications: [],
  customStatId: '',
  search: '',
};

export const GameWorkspace: React.FC<GameWorkspaceProps> = ({
  game,
  events,
  loadingEvents,
  playersById,
  customStats,
  shotClassifications,
  settings,
  initialFocus,
  isPlayerView = false,
  canManageGame,
  canTrackStats,
  onBack,
  onEditGame,
  onToggleCompleted,
  onCreateEvent,
  onUpdateEvent,
  onDeleteEvent,
  onCreateCustomStat,
  onCreateShotClassification,
  onSeedDefaultShotClassifications,
  onAddPlayTag,
  onAddTurnoverReason,
  onUpdateManualBoxScore,
  onUpdateTimelineOfficialStats,
  onUpdateQuarterEndMarkers,
}) => {
  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const quickTaggerRef = useRef<QuickTaggerHandle | null>(null);
  const [fullscreenContainer, setFullscreenContainer] = useState<HTMLElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [quarter, setQuarter] = useState<Quarter>('Q1');
  const [teamSide, setTeamSide] = useState<TeamSide>('home');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(
    game.homePlayerIds[0] || '__team__'
  );
  const [preRollSec, setPreRollSec] = useState(settings.defaultPreRollSec);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [pendingShot, setPendingShot] = useState<{
    x: number;
    y: number;
    isThree: boolean;
  } | null>(null);
  const [followUp, setFollowUp] = useState<FollowUpPrompt | null>(null);
  const [filter, setFilter] = useState<EventFilterState>(DEFAULT_FILTER);
  const [rightTab, setRightTab] = useState<'both' | 'shotchart' | 'timeline' | 'scoreflow' | 'classifications'>('both');
  const [editingManualBoxScore, setEditingManualBoxScore] = useState<boolean>(() =>
    Boolean(
      game.manualBoxScore &&
        !(game.manualHomeBoxScore && game.manualHomeBoxScore.length > 0) &&
        !(game.manualAwayBoxScore && game.manualAwayBoxScore.length > 0)
    )
  );
  const [togglingManualMode, setTogglingManualMode] = useState(false);
  const [togglingCompleted, setTogglingCompleted] = useState(false);
  const [manualModeError, setManualModeError] = useState('');
  const [boxStatMode, setBoxStatMode] = useState<'standard' | 'advanced'>('standard');
  const [editingTimelineOfficialStats, setEditingTimelineOfficialStats] = useState(false);
  const [classificationTeamSide, setClassificationTeamSide] = useState<'home' | 'away'>('home');

  const effectiveCanManageGame =
    canManageGame !== undefined ? canManageGame : !isPlayerView;
  const effectiveCanTrackStats =
    canTrackStats !== undefined ? canTrackStats : !isPlayerView;
  const isReadOnly = Boolean(game.completed) || !effectiveCanTrackStats;

  useEffect(() => {
    if (isReadOnly) {
      setPendingShot(null);
      setFollowUp(null);
      setEditingManualBoxScore(false);
      setEditingTimelineOfficialStats(false);
    }
  }, [isReadOnly]);

  const preRollSecRef = useRef(preRollSec);
  preRollSecRef.current = preRollSec;
  const quarterRef = useRef(quarter);
  quarterRef.current = quarter;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const teamSideRef = useRef(teamSide);
  teamSideRef.current = teamSide;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const playersByIdRef = useRef(playersById);
  playersByIdRef.current = playersById;
  const gameRef = useRef(game);
  gameRef.current = game;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const onCreateEventRef = useRef(onCreateEvent);
  onCreateEventRef.current = onCreateEvent;
  const onUpdateEventRef = useRef(onUpdateEvent);
  onUpdateEventRef.current = onUpdateEvent;

  const hasAutoQuarters = useMemo(
    () => hasQuarterEndMarkers(game.quarterEndMarkers),
    [game.quarterEndMarkers]
  );

  const autoQuarterForCurrentTime = useMemo(
    () => resolveQuarterForTimestamp(currentTime, game.quarterEndMarkers),
    [currentTime, game.quarterEndMarkers]
  );

  useEffect(() => {
    if (autoQuarterForCurrentTime) {
      setQuarter(autoQuarterForCurrentTime);
    }
  }, [autoQuarterForCurrentTime]);

  useEffect(() => {
    setPreRollSec(settings.defaultPreRollSec);
  }, [settings.defaultPreRollSec]);

  const manualEditorInitForGameRef = useRef<string | null>(null);

  useEffect(() => {
    if (loadingEvents) return;
    if (manualEditorInitForGameRef.current === game.id) return;
    const hasRows =
      (game.manualHomeBoxScore && game.manualHomeBoxScore.length > 0) ||
      (game.manualAwayBoxScore && game.manualAwayBoxScore.length > 0);
    if (hasRows) {
      setEditingManualBoxScore(false);
      manualEditorInitForGameRef.current = game.id;
    } else if (game.manualBoxScore) {
      setEditingManualBoxScore(true);
      manualEditorInitForGameRef.current = game.id;
    } else {
      setEditingManualBoxScore(false);
      manualEditorInitForGameRef.current = game.id;
    }
  }, [
    loadingEvents,
    game.id,
    game.manualBoxScore,
    game.manualHomeBoxScore,
    game.manualAwayBoxScore,
  ]);

  useEffect(() => {
    if (!initialFocus || initialFocus.gameId !== game.id) return;
    if (initialFocus.eventId) {
      setActiveEventId(initialFocus.eventId);
    }
    if (initialFocus.timestampSec !== undefined) {
      const target = Math.max(0, initialFocus.timestampSec - preRollSecRef.current);
      playerRef.current?.seekTo(target, true);
    }
  }, [initialFocus, game.id]);

  // Keep selectedPlayerId valid when switching teamSide or game
  useEffect(() => {
    if (teamSide === 'home') {
      if (game.homeTrackingMode === 'team_only') {
        setSelectedPlayerId('__team__');
      } else if (!game.homePlayerIds.includes(selectedPlayerId)) {
        setSelectedPlayerId(game.homePlayerIds[0] || '__team__');
      }
    } else if (teamSide === 'away') {
      if (game.awayTrackingMode === 'team_only') {
        setSelectedPlayerId('__team__');
      } else if (!game.awayPlayerIds.includes(selectedPlayerId)) {
        setSelectedPlayerId(game.awayPlayerIds[0] || '__team__');
      }
    }
  }, [teamSide, game.id, game.homeTrackingMode, game.awayTrackingMode, game.homePlayerIds, game.awayPlayerIds, selectedPlayerId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        playerRef.current?.togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const t = playerRef.current?.getCurrentTime() ?? 0;
        playerRef.current?.seekTo(Math.max(0, t - settings.seekStepSec), true);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        const t = playerRef.current?.getCurrentTime() ?? 0;
        playerRef.current?.seekTo(t + settings.seekStepSec, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.seekStepSec]);

  const homeBox = useMemo(
    () => computeBoxScore(events, 'home', playersById, game, customStats),
    [events, playersById, game, customStats]
  );

  const awayBox = useMemo(
    () => computeBoxScore(events, 'away', playersById, game, customStats),
    [events, playersById, game, customStats]
  );

  const quarterScores = useMemo(() => computeQuarterScores(events), [events]);

  const hasQuarterScoringEvents = useMemo(
    () =>
      Object.values(quarterScores).some((q) => q.home > 0 || q.away > 0),
    [quarterScores]
  );

  const filteredEvents = useMemo(
    () => filterEvents(events, filter, playersById),
    [events, filter, playersById]
  );

  const classificationEvents = useMemo(() => {
    return events.filter((ev) => {
      if (ev.teamSide !== classificationTeamSide) return false;
      return (
        ev.eventType === 'shot_made_2' ||
        ev.eventType === 'shot_miss_2' ||
        ev.eventType === 'shot_made_3' ||
        ev.eventType === 'shot_miss_3'
      );
    });
  }, [events, classificationTeamSide]);

  const classificationBreakdown = useMemo(
    () => computeShotClassificationStats(classificationEvents),
    [classificationEvents]
  );

  const groupedClassificationBreakdown = useMemo(
    () =>
      groupShotClassificationBreakdown(
        classificationBreakdown,
        shotClassifications,
        classificationEvents
      ),
    [classificationBreakdown, shotClassifications, classificationEvents]
  );

  const liveVideoScore: LiveVideoScore | null = useMemo(() => {
    if (game.manualBoxScore) return null;
    const activeQuarter = autoQuarterForCurrentTime ?? quarter;
    let homeScore = 0;
    let awayScore = 0;
    let quarterHomeScore = 0;
    let quarterAwayScore = 0;

    for (const ev of events) {
      if (ev.timestampSec > currentTime) continue;
      if (ev.teamSide !== 'home' && ev.teamSide !== 'away') continue;
      let pts = 0;
      if (ev.eventType === 'shot_made_2') pts = 2;
      else if (ev.eventType === 'shot_made_3') pts = 3;
      else if (ev.eventType === 'ft_made') pts = 1;
      if (pts === 0) continue;

      if (ev.teamSide === 'home') homeScore += pts;
      else awayScore += pts;

      if (ev.quarter === activeQuarter) {
        if (ev.teamSide === 'home') quarterHomeScore += pts;
        else quarterAwayScore += pts;
      }
    }

    return {
      homeTeamName: game.homeTeamName,
      awayTeamName: game.awayTeamName,
      homeTeamColor: game.homeTeamColor,
      awayTeamColor: game.awayTeamColor,
      homeScore,
      awayScore,
      quarter: activeQuarter,
      quarterHomeScore,
      quarterAwayScore,
    };
  }, [
    game.manualBoxScore,
    game.homeTeamName,
    game.awayTeamName,
    game.homeTeamColor,
    game.awayTeamColor,
    events,
    currentTime,
    autoQuarterForCurrentTime,
    quarter,
  ]);

  const handleToggleManualBoxScore = async (enable: boolean) => {
    if (!onUpdateManualBoxScore || togglingManualMode) return;
    if (Boolean(game.manualBoxScore) === enable) {
      if (enable) setEditingManualBoxScore(true);
      return;
    }
    setManualModeError('');
    setTogglingManualMode(true);
    try {
      await onUpdateManualBoxScore({ manualBoxScore: enable });
      if (enable) {
        const hasSavedRows =
          (game.manualHomeBoxScore && game.manualHomeBoxScore.length > 0) ||
          (game.manualAwayBoxScore && game.manualAwayBoxScore.length > 0);
        setEditingManualBoxScore(!hasSavedRows);
      } else {
        setEditingManualBoxScore(false);
      }
    } catch (err) {
      setManualModeError(
        err instanceof Error
          ? err.message
          : 'Box-Score-Modus konnte nicht umgeschaltet werden.'
      );
    } finally {
      setTogglingManualMode(false);
    }
  };

  const handleSaveManualBoxScore = async (
    homeEntries: ManualBoxScoreEntry[],
    awayEntries: ManualBoxScoreEntry[]
  ) => {
    if (!onUpdateManualBoxScore) return;
    await onUpdateManualBoxScore({
      manualBoxScore: true,
      manualHomeBoxScore: homeEntries,
      manualAwayBoxScore: awayEntries,
    });
    setEditingManualBoxScore(false);
  };

  const handleSaveTimelineOfficialStats = async (stats: TimelineOfficialStatsMap) => {
    if (!onUpdateTimelineOfficialStats) return;
    await onUpdateTimelineOfficialStats(stats);
    setEditingTimelineOfficialStats(false);
  };

  const handleToggleCompleted = async () => {
    if (!effectiveCanManageGame || !onToggleCompleted || togglingCompleted) return;
    setManualModeError('');
    setTogglingCompleted(true);
    try {
      await onToggleCompleted(!game.completed);
    } catch (err) {
      setManualModeError(
        err instanceof Error
          ? err.message
          : 'Spielstatus konnte nicht aktualisiert werden.'
      );
    } finally {
      setTogglingCompleted(false);
    }
  };

  const handleTimeUpdate = useCallback((t: number, d: number) => {
    setCurrentTime(t);
    if (d > 0) {
      setDuration((prev) => (prev === d ? prev : d));
    }
  }, []);

  const handleSeek = useCallback((sec: number) => {
    playerRef.current?.seekTo(sec, true);
  }, []);

  const handleSelectEvent = useCallback((ev: GameEvent) => {
    setActiveEventId(ev.id);
    const targetSec = Math.max(0, ev.timestampSec - preRollSecRef.current);
    playerRef.current?.seekTo(targetSec, true);
  }, []);

  const handleLogEvent = useCallback(
    async (params: {
      teamSide: TeamSide;
      playerId: string;
      isTeamStat: boolean;
      eventType: EventType;
      customStatId?: string;
      customStatLabel?: string;
      shotX?: number;
      shotY?: number;
      linkedEventId?: string;
      tags?: string[];
      shotClassifications?: string[];
      turnoverReason?: string;
      playOutcome?: PlayOutcome;
      note?: string;
      timestampOffsetSec?: number;
      timestampSec?: number;
      quarter?: Quarter;
    }): Promise<GameEvent | null> => {
      const liveTime = playerRef.current?.getCurrentTime() ?? currentTimeRef.current;
      const ts =
        params.timestampSec !== undefined
          ? Math.max(0, Math.round(params.timestampSec))
          : Math.max(0, Math.round(liveTime + (params.timestampOffsetSec || 0)));
      const currentGame = gameRef.current;
      const effectiveQuarter =
        params.quarter ??
        resolveQuarterForTimestamp(ts, currentGame.quarterEndMarkers) ??
        quarterRef.current;
      const teamId =
        params.teamSide === 'home'
          ? currentGame.homeTeamId
          : params.teamSide === 'away'
          ? currentGame.awayTeamId
          : '';

      const created = await onCreateEventRef.current({
        timestampSec: ts,
        quarter: effectiveQuarter,
        teamSide: params.teamSide,
        teamId,
        playerId: params.playerId,
        isTeamStat: params.isTeamStat,
        eventType: params.eventType,
        customStatId: params.customStatId,
        customStatLabel: params.customStatLabel,
        shotX: params.shotX,
        shotY: params.shotY,
        linkedEventId: params.linkedEventId,
        tags: params.tags,
        shotClassifications: params.shotClassifications,
        turnoverReason: params.turnoverReason,
        playOutcome: params.playOutcome,
        note: params.note,
      });

      setActiveEventId(created.id);

      // Offensive Foul also creates a linked Turnover with the matching reason
      if (params.eventType === 'foul_offensive') {
        const offFoulReason =
          settingsRef.current.turnoverReasons.find((r) =>
            r.toLowerCase().includes('offensiv')
          ) || 'Offensiv-Foul';
        await onCreateEventRef.current({
          timestampSec: ts,
          quarter: effectiveQuarter,
          teamSide: params.teamSide,
          teamId,
          playerId: params.playerId,
          isTeamStat: params.isTeamStat,
          eventType: 'turnover',
          linkedEventId: created.id,
          tags: params.tags,
          turnoverReason: offFoulReason,
          note: params.note,
        });
      }

      // Always ask who drew the foul when a Foul or Offensive Foul is logged
      if (
        (params.eventType === 'foul' || params.eventType === 'foul_offensive') &&
        (params.teamSide === 'home' || params.teamSide === 'away')
      ) {
        setFollowUp({
          kind: 'foul_drawn',
          parentEvent: created,
          shooterSide: params.teamSide,
        });
        return created;
      }

      // Always ask for the Turnover reason when a Turnover is logged
      if (
        params.eventType === 'turnover' &&
        (params.teamSide === 'home' || params.teamSide === 'away')
      ) {
        setFollowUp({
          kind: 'steal',
          parentEvent: created,
          shooterSide: params.teamSide,
        });
        return created;
      }

      // Always open missed-shot follow-up dialog when a Block is logged
      if (
        params.eventType === 'block' &&
        (params.teamSide === 'home' || params.teamSide === 'away')
      ) {
        const shooterSide: 'home' | 'away' =
          params.teamSide === 'home' ? 'away' : 'home';
        setFollowUp({
          kind: 'blocked_miss',
          parentEvent: created,
          shooterSide,
        });
        return created;
      }

      // Intuitive Guided Follow-Up Prompts (Assist / Rebound)
      if (!settingsRef.current.enableFollowUpPrompts) {
        setFollowUp(null);
        return created;
      }
      if (
        (params.eventType === 'shot_made_2' || params.eventType === 'shot_made_3') &&
        (params.teamSide === 'home' || params.teamSide === 'away')
      ) {
        setFollowUp({
          kind: 'assist',
          parentEvent: created,
          shooterSide: params.teamSide,
        });
      } else if (
        (params.eventType === 'shot_miss_2' ||
          params.eventType === 'shot_miss_3' ||
          params.eventType === 'ft_miss') &&
        (params.teamSide === 'home' || params.teamSide === 'away')
      ) {
        setFollowUp({
          kind: 'rebound',
          parentEvent: created,
          shooterSide: params.teamSide,
        });
      }

      return created;
    },
    []
  );

  const handleSetTurnoverReason = useCallback(async (eventId: string, reason: string) => {
    await onUpdateEventRef.current(eventId, { turnoverReason: reason });
    if (!settingsRef.current.enableFollowUpPrompts) {
      setFollowUp(null);
      return;
    }
    setFollowUp((prev) =>
      prev && prev.parentEvent.id === eventId
        ? { ...prev, parentEvent: { ...prev.parentEvent, turnoverReason: reason } }
        : prev
    );
  }, []);

  const handleBoxScoreFilter = useCallback(
    (playerId: string | null, eventTypes?: EventType[]) => {
      const nextFilter: EventFilterState = {
        ...DEFAULT_FILTER,
        playerId: playerId || 'all',
        eventTypes: eventTypes || [],
      };
      setFilter(nextFilter);
      const matching = filterEvents(eventsRef.current, nextFilter, playersByIdRef.current);
      if (matching.length > 0) {
        handleSelectEvent(matching[0]);
      }
    },
    [handleSelectEvent]
  );

  const handleResetFilter = useCallback(() => {
    setFilter(DEFAULT_FILTER);
  }, []);

  const handleSelectCourtLocation = useCallback((x: number, y: number, isThree: boolean) => {
    if (gameRef.current.completed) return;
    if (teamSideRef.current === 'neutral') setTeamSide('home');
    setPendingShot({ x, y, isThree });
  }, []);

  const handleClearPendingShot = useCallback(() => setPendingShot(null), []);
  const handleDismissFollowUp = useCallback(() => setFollowUp(null), []);

  const handleSelectPlay = useCallback((row: PlayStatsRow) => {
    setFilter((prev) => ({
      ...DEFAULT_FILTER,
      tag: prev.tag === row.playName ? '' : row.playName,
    }));
    if (row.firstTimestampSec !== undefined) {
      const targetSec = Math.max(0, row.firstTimestampSec - preRollSecRef.current);
      playerRef.current?.seekTo(targetSec, true);
    }
  }, []);

  return (
    <div className="space-y-5">
      {/* Game Header & Live Scoreboard */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white transition-colors shrink-0"
            title="Zurück zur Spielübersicht"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold font-display text-slate-100 truncate">
                {game.title}
              </h1>
              {game.completed && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1 shrink-0">
                  <Lock className="w-3 h-3" />
                  <span>Abgeschlossen</span>
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
              <span className="font-mono tabular-nums">{game.date}</span>
              {game.competition && (
                <>
                  <span>·</span>
                  <span>{game.competition}</span>
                </>
              )}
              <span>·</span>
              <span className="font-mono tabular-nums">{events.length} Aktionen</span>
            </div>
          </div>
        </div>

        {/* Live Scoreboard & Quarter Splits */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 flex flex-wrap items-center gap-3 sm:gap-4">
            {/* Total Game Score */}
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="text-right min-w-0">
                <div className="text-xs text-slate-400 flex items-center justify-end gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: game.homeTeamColor }}
                  />
                  <span className="font-medium text-slate-200 truncate max-w-[120px] sm:max-w-[160px]">
                    {game.homeTeamName}
                  </span>
                </div>
              </div>
              <div className="font-mono tabular-nums text-2xl font-bold text-slate-100 px-1.5 whitespace-nowrap">
                {homeBox.score}
                <span className="text-slate-600 mx-1.5">:</span>
                {awayBox.score}
              </div>
              <div className="text-left min-w-0">
                <div className="text-xs text-slate-400 flex items-center gap-1.5">
                  <span className="font-medium text-slate-200 truncate max-w-[120px] sm:max-w-[160px]">
                    {game.awayTeamName}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: game.awayTeamColor }}
                  />
                </div>
              </div>
            </div>

            {/* Quarter Splits (always visible) */}
            <div
              className="flex items-center gap-2.5 sm:gap-3 pt-2 sm:pt-0 sm:pl-4 border-t sm:border-t-0 sm:border-l border-slate-800 w-full sm:w-auto justify-between sm:justify-start font-mono tabular-nums"
              title={
                game.manualBoxScore && !hasQuarterScoringEvents
                  ? 'Manueller Box Score ohne Viertel-Timeline-Daten'
                  : 'Punkte je Viertel (Heim:Gast)'
              }
            >
              {(
                [
                  'Q1',
                  'Q2',
                  'Q3',
                  'Q4',
                  ...(quarterScores.OT1.home > 0 ||
                  quarterScores.OT1.away > 0 ||
                  quarter === 'OT1'
                    ? (['OT1'] as Quarter[])
                    : []),
                  ...(quarterScores.OT2.home > 0 ||
                  quarterScores.OT2.away > 0 ||
                  quarter === 'OT2'
                    ? (['OT2'] as Quarter[])
                    : []),
                ] as Quarter[]
              ).map((q) => {
                const qs = quarterScores[q];
                const hasPoints = qs.home > 0 || qs.away > 0;
                const isActiveQuarter = quarter === q;
                return (
                  <div key={q} className="text-center px-1 whitespace-nowrap">
                    <div
                      className={`text-[10px] leading-tight ${
                        isActiveQuarter ? 'text-orange-400 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      {q}
                    </div>
                    <div
                      className={`text-xs font-semibold leading-tight mt-0.5 ${
                        game.manualBoxScore && !hasQuarterScoringEvents
                          ? 'text-slate-500'
                          : hasPoints
                          ? 'text-slate-100'
                          : 'text-slate-400'
                      }`}
                    >
                      {game.manualBoxScore && !hasQuarterScoringEvents
                        ? '–:–'
                        : `${qs.home}:${qs.away}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {effectiveCanManageGame && onToggleCompleted && (
            <button
              type="button"
              disabled={togglingCompleted}
              onClick={handleToggleCompleted}
              className={`px-3 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                game.completed
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
              title={
                game.completed
                  ? 'Bearbeitung und Stat-Erfassung wieder freigeben'
                  : 'Spiel abschließen und alle Eingaben ausblenden'
              }
            >
              {game.completed ? (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  <span>{togglingCompleted ? 'Speichere...' : 'Bearbeitung freigeben'}</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{togglingCompleted ? 'Speichere...' : 'Spiel abschließen'}</span>
                </>
              )}
            </button>
          )}

          {effectiveCanManageGame && !game.completed && (
            <button
              type="button"
              onClick={onEditGame}
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Spiel-Setup</span>
            </button>
          )}
        </div>
      </div>

      {/* Upper Workbench: Left (Video + Scrubber) | Right (Input Panel QuickTagger when editable) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className={`${isReadOnly ? 'lg:col-span-12' : 'lg:col-span-7'} space-y-3`}>
          {game.youtubeVideoId ? (
            <>
              <YouTubePlayer
                ref={playerRef}
                videoId={game.youtubeVideoId}
                youtubeUrl={game.youtubeUrl}
                initialStartSec={
                  initialFocus &&
                  initialFocus.gameId === game.id &&
                  initialFocus.timestampSec !== undefined
                    ? Math.max(0, initialFocus.timestampSec - settings.defaultPreRollSec)
                    : undefined
                }
                autoPlayOnReady={Boolean(
                  initialFocus &&
                    initialFocus.gameId === game.id &&
                    initialFocus.timestampSec !== undefined
                )}
                liveScore={liveVideoScore}
                onFullscreenElementChange={setFullscreenContainer}
                fullscreenStatBar={
                  isReadOnly ? undefined : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Wurf +/- */}
                    <div className="group relative grid grid-cols-2 h-8 w-28 rounded-lg border border-slate-700/90 hover:border-slate-500/90 bg-slate-900 overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => quickTaggerRef.current?.triggerShot(true)}
                        title="Wurf: Treffer (+)"
                        aria-label="Wurf: Treffer (+)"
                        className="flex items-center justify-start pl-2.5 bg-emerald-500/[0.12] hover:bg-emerald-500/35 text-emerald-400 hover:text-emerald-200 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-bold leading-none select-none">+</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => quickTaggerRef.current?.triggerShot(false)}
                        title="Wurf: Fehlwurf (−)"
                        aria-label="Wurf: Fehlwurf (−)"
                        className="flex items-center justify-end pr-2.5 bg-rose-500/[0.12] hover:bg-rose-500/35 text-rose-400 hover:text-rose-200 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-bold leading-none select-none">−</span>
                      </button>
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-slate-100 select-none">
                        Wurf
                      </span>
                    </div>

                    {/* Freiwurf +/- */}
                    <div className="group relative grid grid-cols-2 h-8 w-32 rounded-lg border border-slate-700/90 hover:border-slate-500/90 bg-slate-900 overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => quickTaggerRef.current?.triggerAction('ft_made')}
                        title="Freiwurf Treffer (FT +)"
                        aria-label="Freiwurf: Treffer (FT +)"
                        className="flex items-center justify-start pl-2.5 bg-emerald-500/[0.11] hover:bg-emerald-500/35 text-emerald-400 hover:text-emerald-200 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-bold leading-none select-none">+</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => quickTaggerRef.current?.triggerAction('ft_miss')}
                        title="Freiwurf Fehlwurf (FT −)"
                        aria-label="Freiwurf: Fehlwurf (FT −)"
                        className="flex items-center justify-end pr-2.5 bg-rose-500/[0.11] hover:bg-rose-500/35 text-rose-400 hover:text-rose-200 transition-colors cursor-pointer"
                      >
                        <span className="text-xs font-bold leading-none select-none">−</span>
                      </button>
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-slate-100 select-none">
                        Freiwurf
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('rebound_off')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      OREB
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('rebound_def')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      DREB
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('assist')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Assist
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('steal')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Steal
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('block')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-violet-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Block
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('turnover')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-rose-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Turnover
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('foul')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-orange-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Foul
                    </button>
                    <button
                      type="button"
                      onClick={() => quickTaggerRef.current?.triggerAction('foul_offensive')}
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-orange-500/35 text-orange-300 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Off. Foul
                    </button>

                    {customStats.map((cs) => (
                      <button
                        key={cs.id}
                        type="button"
                        onClick={() =>
                          quickTaggerRef.current?.triggerAction('custom_stat', {
                            customStatId: cs.id,
                            customStatLabel: cs.label,
                          })
                        }
                        style={{ borderColor: `${cs.color}55` }}
                        className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border text-[11px] text-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title={cs.label}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: cs.color }}
                        />
                        <span className="font-mono text-slate-300">{cs.code}</span>
                      </button>
                    ))}

                    <button
                      type="button"
                      onClick={() =>
                        quickTaggerRef.current?.triggerAction('video_tag', {
                          playOutcome: 'neutral',
                        })
                      }
                      className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ml-auto"
                    >
                      <Tag className="w-3 h-3 text-orange-400" />
                      <span>Spielzug / Tag</span>
                    </button>
                  </div>
                  )
                }
                onTimeUpdate={handleTimeUpdate}
              />

              <InteractiveTimeline
                events={events}
                filteredEvents={filteredEvents}
                playersById={playersById}
                currentTime={currentTime}
                duration={duration}
                activeEventId={activeEventId}
                preRollSec={preRollSec}
                quarterEndMarkers={game.quarterEndMarkers}
                readOnly={isReadOnly}
                onUpdateQuarterEndMarkers={isReadOnly ? undefined : onUpdateQuarterEndMarkers}
                onPreRollChange={setPreRollSec}
                onSeek={handleSeek}
                onSelectEvent={handleSelectEvent}
              />
            </>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-3">
              <Film className="w-9 h-9 text-orange-400/70 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold font-display text-slate-100">
                  Kein YouTube-Video hinterlegt
                </h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  {isReadOnly
                    ? 'Für dieses Spiel ist kein Video hinterlegt. Box Score und Statistiken können unten eingesehen werden.'
                    : 'Du kannst den Box Score dieses Spiels unten direkt pflegen oder jederzeit ein Video im Spiel-Setup ergänzen.'}
                </p>
              </div>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={onEditGame}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Video im Spiel-Setup hinterlegen</span>
                </button>
              )}
            </div>
          )}
        </div>

        {!isReadOnly && (
          <div className="lg:col-span-5">
            <QuickTagger
              ref={quickTaggerRef}
              game={game}
              playersById={playersById}
              customStats={customStats}
              shotClassifications={shotClassifications}
              playTags={settings.playTags}
              turnoverReasons={settings.turnoverReasons}
              shotChartEvents={filteredEvents}
              autoKeepShotClassifications={settings.autoKeepShotClassifications}
              enableFollowUpPrompts={settings.enableFollowUpPrompts}
              currentTime={currentTime}
              quarter={quarter}
              autoQuarterActive={hasAutoQuarters}
              onQuarterChange={setQuarter}
              teamSide={teamSide}
              onTeamSideChange={setTeamSide}
              selectedPlayerId={selectedPlayerId}
              onSelectPlayerId={setSelectedPlayerId}
              pendingShot={pendingShot}
              onClearPendingShot={handleClearPendingShot}
              followUp={followUp}
              onDismissFollowUp={handleDismissFollowUp}
              onLogEvent={handleLogEvent}
              onSetTurnoverReason={handleSetTurnoverReason}
              onCreateCustomStat={onCreateCustomStat}
              onCreateShotClassification={onCreateShotClassification}
              onSeedDefaultShotClassifications={onSeedDefaultShotClassifications}
              onAddPlayTag={onAddPlayTag}
              onAddTurnoverReason={onAddTurnoverReason}
              fullscreenContainer={fullscreenContainer}
            />
          </div>
        )}
      </div>

      {/* Lower Section: Zeitliste & Shot Chart unter dem Video */}
      <div className="space-y-4">
        {/* View Toggle for Shot Chart / Play-by-Play / Score Progression */}
        <div className="flex items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xl p-1.5">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setRightTab('both')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'both'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Kombi-Ansicht
            </button>
            <button
              type="button"
              onClick={() => setRightTab('shotchart')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'shotchart'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Shot Chart
            </button>
            <button
              type="button"
              onClick={() => setRightTab('timeline')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'timeline'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Nur Zeitliste
            </button>
            <button
              type="button"
              onClick={() => setRightTab('scoreflow')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'scoreflow'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Punkteverlauf
            </button>
            <button
              type="button"
              onClick={() => setRightTab('classifications')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                rightTab === 'classifications'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Wurf-Klassifizierung
            </button>
          </div>
          {loadingEvents && (
            <span className="text-xs text-slate-400 pr-2 whitespace-nowrap">Lade Aktionen...</span>
          )}
        </div>

        {rightTab === 'both' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold font-display text-slate-100">
                    {isReadOnly ? 'Shot Chart' : 'Shot Chart (interaktiv)'}
                  </h3>
                  <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                    {(['all', 'home', 'away'] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setFilter({ ...filter, teamSide: side })}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                          filter.teamSide === side
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {side === 'all'
                          ? 'Beide'
                          : side === 'home'
                          ? game.homeTeamName
                          : game.awayTeamName}
                      </button>
                    ))}
                  </div>
                </div>

                <ShotChart
                  events={filteredEvents}
                  playersById={playersById}
                  homeColor={game.homeTeamColor}
                  awayColor={game.awayTeamColor}
                  interactive={!isReadOnly}
                  pendingShot={isReadOnly ? null : pendingShot}
                  onSelectCourtLocation={isReadOnly ? undefined : handleSelectCourtLocation}
                  onSelectShotEvent={handleSelectEvent}
                  compact
                />
              </div>
            </div>

            <div className="lg:col-span-7">
              <EventTimelineList
                game={game}
                events={events}
                filteredEvents={filteredEvents}
                playersById={playersById}
                customStats={customStats}
                shotClassifications={shotClassifications}
                turnoverReasons={settings.turnoverReasons}
                filter={filter}
                activeEventId={activeEventId}
                currentTime={currentTime}
                hasVideo={Boolean(game.youtubeVideoId)}
                currentQuarter={autoQuarterForCurrentTime ?? quarter}
                readOnly={isReadOnly}
                onFilterChange={setFilter}
                onResetFilter={handleResetFilter}
                onSelectEvent={handleSelectEvent}
                onUpdateEvent={onUpdateEvent}
                onDeleteEvent={onDeleteEvent}
              />
            </div>
          </div>
        )}

        {rightTab === 'shotchart' && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold font-display text-slate-100">
                  {isReadOnly ? 'Shot Chart' : 'Shot Chart (interaktiv)'}
                </h3>
                <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                  {(['all', 'home', 'away'] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setFilter({ ...filter, teamSide: side })}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        filter.teamSide === side
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {side === 'all'
                        ? 'Beide'
                        : side === 'home'
                        ? game.homeTeamName
                        : game.awayTeamName}
                    </button>
                  ))}
                </div>
              </div>

              <ShotChart
                events={filteredEvents}
                playersById={playersById}
                homeColor={game.homeTeamColor}
                awayColor={game.awayTeamColor}
                interactive={!isReadOnly}
                pendingShot={isReadOnly ? null : pendingShot}
                onSelectCourtLocation={isReadOnly ? undefined : handleSelectCourtLocation}
                onSelectShotEvent={handleSelectEvent}
                compact={false}
              />
            </div>
          </div>
        )}

        {rightTab === 'timeline' && (
          <EventTimelineList
            game={game}
            events={events}
            filteredEvents={filteredEvents}
            playersById={playersById}
            customStats={customStats}
            shotClassifications={shotClassifications}
            turnoverReasons={settings.turnoverReasons}
            filter={filter}
            activeEventId={activeEventId}
            currentTime={currentTime}
            hasVideo={Boolean(game.youtubeVideoId)}
            currentQuarter={autoQuarterForCurrentTime ?? quarter}
            readOnly={isReadOnly}
            onFilterChange={setFilter}
            onResetFilter={handleResetFilter}
            onSelectEvent={handleSelectEvent}
            onUpdateEvent={onUpdateEvent}
            onDeleteEvent={onDeleteEvent}
          />
        )}

        {rightTab === 'scoreflow' && (
          <ScoringProgressionChart
            game={game}
            events={events}
            filteredEvents={filteredEvents}
            playersById={playersById}
            currentTime={currentTime}
            duration={duration}
            activeEventId={activeEventId}
            hasVideo={Boolean(game.youtubeVideoId)}
            onSelectEvent={handleSelectEvent}
          />
        )}

        {rightTab === 'classifications' && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Wurf-Analyse nach Klassifizierung
              </h2>
              <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                {(['home', 'away'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setClassificationTeamSide(side)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      classificationTeamSide === side
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {side === 'home' ? game.homeTeamName : game.awayTeamName}
                  </button>
                ))}
              </div>
            </div>
            {groupedClassificationBreakdown.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Keine Würfe mit Wurf-Klassifizierungen für die aktuellen Filter gefunden.
              </div>
            ) : (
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
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-xs">
                    {groupedClassificationBreakdown.map((grp) => (
                      <React.Fragment key={grp.group}>
                        <tr className="bg-slate-950/80 border-t border-slate-800/90">
                          <td
                            colSpan={9}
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
                          return (
                            <tr key={row.label} className="hover:bg-slate-800/35">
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
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                                {pct}%
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                                {row.fg2m}/{row.fg2a}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                                {row.fg3m}/{row.fg3a}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-white">
                                {row.pts}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                                {row.tsa.toFixed(1)}
                              </td>
                              <td
                                className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-500"
                                style={
                                  row.ptsPerTsa !== null
                                    ? {
                                        color: getPtsPerTsaColor(
                                          row.ptsPerTsa,
                                          settings.ptsPerTsaThresholds,
                                          settings.ptsPerTsaColors
                                        ),
                                      }
                                    : undefined
                                }
                              >
                                {formatPtsPerTsa(row.ptsPerTsa)}
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Box Score Section */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-semibold font-display text-slate-100">
              {game.manualBoxScore
                ? 'Box Score (Direkt gepflegt)'
                : 'Box Score (Klick auf Spieler oder Wert springt zu den Clips)'}
            </h2>
            {game.manualBoxScore && (
              <span className="px-2 py-0.5 rounded bg-orange-500/15 border border-orange-500/35 text-[11px] font-medium text-orange-300">
                Manueller Modus
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Standard / Advanced (%) Toggle */}
            <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => setBoxStatMode('standard')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  boxStatMode === 'standard'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Standard
              </button>
              <button
                type="button"
                onClick={() => setBoxStatMode('advanced')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  boxStatMode === 'advanced'
                    ? 'bg-orange-500 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Advanced (%)
              </button>
            </div>

            {!isReadOnly &&
              !game.manualBoxScore &&
              onUpdateTimelineOfficialStats &&
              !editingTimelineOfficialStats &&
              (homeBox.rows.some((r) => !r.isTeamRow) ||
                awayBox.rows.some((r) => !r.isTeamRow)) && (
                <button
                  type="button"
                  onClick={() => setEditingTimelineOfficialStats(true)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Clock className="w-3.5 h-3.5 text-orange-400" />
                  <span>MIN &amp; +/- eintragen</span>
                </button>
              )}

            {!isReadOnly && onUpdateManualBoxScore && (
              <>
                <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    disabled={togglingManualMode}
                    onClick={() => handleToggleManualBoxScore(false)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      !game.manualBoxScore
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Aus Zeitleiste
                  </button>
                  <button
                    type="button"
                    disabled={togglingManualMode}
                    onClick={() => handleToggleManualBoxScore(true)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      game.manualBoxScore
                        ? 'bg-orange-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Direkter Box Score
                  </button>
                </div>

                {game.manualBoxScore && !editingManualBoxScore && (
                  <button
                    type="button"
                    onClick={() => setEditingManualBoxScore(true)}
                    className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Box Score bearbeiten</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {manualModeError && (
          <div className="bg-rose-500/10 border border-rose-500/40 rounded-lg px-3.5 py-2.5 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-all">{manualModeError}</span>
          </div>
        )}

        {!isReadOnly && !game.manualBoxScore && editingTimelineOfficialStats && (
          <TimelineOfficialStatsEditor
            key={`${game.id}_official_stats`}
            game={game}
            homeRows={homeBox.rows}
            awayRows={awayBox.rows}
            onSave={handleSaveTimelineOfficialStats}
            onCancel={() => setEditingTimelineOfficialStats(false)}
          />
        )}

        {game.manualBoxScore &&
        loadingEvents &&
        !(game.manualHomeBoxScore && game.manualHomeBoxScore.length > 0) &&
        !(game.manualAwayBoxScore && game.manualAwayBoxScore.length > 0) ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-center text-xs text-slate-400">
            Lade Box Score...
          </div>
        ) : !isReadOnly && game.manualBoxScore && editingManualBoxScore ? (
          <ManualBoxScoreEditor
            key={`${game.id}_${game.manualHomeBoxScore?.length || 0}_${game.manualAwayBoxScore?.length || 0}`}
            game={game}
            events={events}
            playersById={playersById}
            customStats={customStats}
            tsaThresholds={settings.ptsPerTsaThresholds}
            tsaColors={settings.ptsPerTsaColors}
            onSave={handleSaveManualBoxScore}
            onCancel={() => setEditingManualBoxScore(false)}
          />
        ) : (
          <div className="space-y-4">
            <BoxScoreTable
              teamName={game.homeTeamName}
              teamColor={game.homeTeamColor}
              trackingMode={game.homeTrackingMode}
              rows={homeBox.rows}
              totals={homeBox.totals}
              opponentTotals={awayBox.totals}
              customStats={customStats}
              tsaThresholds={settings.ptsPerTsaThresholds}
              tsaColors={settings.ptsPerTsaColors}
              manualMode={Boolean(game.manualBoxScore)}
              statMode={boxStatMode}
              onFilterByPlayer={
                events.length > 0 ? handleBoxScoreFilter : undefined
              }
            />
            <BoxScoreTable
              teamName={game.awayTeamName}
              teamColor={game.awayTeamColor}
              trackingMode={game.awayTrackingMode}
              rows={awayBox.rows}
              totals={awayBox.totals}
              opponentTotals={homeBox.totals}
              customStats={customStats}
              tsaThresholds={settings.ptsPerTsaThresholds}
              tsaColors={settings.ptsPerTsaColors}
              manualMode={Boolean(game.manualBoxScore)}
              statMode={boxStatMode}
              onFilterByPlayer={
                events.length > 0 ? handleBoxScoreFilter : undefined
              }
            />
          </div>
        )}
      </div>

      {/* Playbook Evaluation Section */}
      <PlaybookStatsPanel
        events={events}
        showTeamToggle
        homeTeamName={game.homeTeamName}
        awayTeamName={game.awayTeamName}
        selectedPlayFilter={filter.tag}
        tsaThresholds={settings.ptsPerTsaThresholds}
        tsaColors={settings.ptsPerTsaColors}
        onSelectPlay={handleSelectPlay}
      />
    </div>
  );
};
