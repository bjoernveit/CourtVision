import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Crosshair,
  Plus,
  Tag,
  X,
  ArrowRight,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import type {
  CustomStat,
  CustomStatCategory,
  EventType,
  Game,
  GameEvent,
  Player,
  PlayOutcome,
  Quarter,
  ShotClassification,
  TeamSide,
} from '../types/basketball';
import {
  EVENT_TYPE_LABELS,
  formatVideoTime,
  getShotZoneLabel,
  LIMITS,
  QUARTERS,
  resolveQuarterForTimestamp,
} from '../lib/validation';
import { ShotChart } from './ShotChart';

export interface FollowUpPrompt {
  kind: 'assist' | 'rebound' | 'steal' | 'foul_drawn' | 'blocked_miss';
  parentEvent: GameEvent;
  shooterSide: 'home' | 'away';
}

export interface QuickTaggerHandle {
  triggerShot: (made: boolean) => void;
  triggerAction: (
    eventType: EventType,
    extra?: {
      customStatId?: string;
      customStatLabel?: string;
      playOutcome?: PlayOutcome;
    }
  ) => void;
}

interface QuickTaggerProps {
  game: Game;
  playersById: Map<string, Player>;
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  playTags: string[];
  turnoverReasons: string[];
  shotChartEvents?: GameEvent[];
  autoKeepShotClassifications: boolean;
  enableFollowUpPrompts: boolean;
  currentTime: number;
  quarter: Quarter;
  autoQuarterActive?: boolean;
  onQuarterChange: (q: Quarter) => void;
  teamSide: TeamSide;
  onTeamSideChange: (side: TeamSide) => void;
  selectedPlayerId: string;
  onSelectPlayerId: (id: string) => void;
  pendingShot: { x: number; y: number; isThree: boolean } | null;
  onClearPendingShot: () => void;
  followUp: FollowUpPrompt | null;
  onDismissFollowUp: () => void;
  onLogEvent: (params: {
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
  }) => Promise<GameEvent | null>;
  onSetTurnoverReason?: (eventId: string, reason: string) => Promise<void>;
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
  fullscreenContainer?: HTMLElement | null;
}

export const QuickTagger = React.memo(
  forwardRef<QuickTaggerHandle, QuickTaggerProps>(({
  game,
  playersById,
  customStats,
  shotClassifications,
  playTags,
  turnoverReasons,
  shotChartEvents = [],
  autoKeepShotClassifications,
  enableFollowUpPrompts,
  currentTime,
  quarter,
  autoQuarterActive = false,
  onQuarterChange,
  teamSide,
  onTeamSideChange,
  selectedPlayerId,
  onSelectPlayerId,
  pendingShot,
  onClearPendingShot,
  followUp,
  onDismissFollowUp,
  onLogEvent,
  onSetTurnoverReason,
  onCreateCustomStat,
  onCreateShotClassification,
  onSeedDefaultShotClassifications,
  onAddPlayTag,
  onAddTurnoverReason,
  fullscreenContainer = null,
}, ref) => {
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [selectedClassifications, setSelectedClassifications] = useState<string[]>([]);
  const [keepClassifications, setKeepClassifications] = useState(autoKeepShotClassifications);
  const [customTagInput, setCustomTagInput] = useState('');
  const [customReasonInput, setCustomReasonInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [shotModal, setShotModal] = useState<{
    made: boolean;
    capturedTime: number;
  } | null>(null);
  const [blockedMissDraft, setBlockedMissDraft] = useState<{
    shooterSide: 'home' | 'away';
    coords: { x: number; y: number } | null;
    isThree: boolean;
    playerId: string;
    isTeamStat: boolean;
    classifications: string[];
  }>({
    shooterSide: 'home',
    coords: null,
    isThree: false,
    playerId: '',
    isTeamStat: false,
    classifications: [],
  });
  const [actionModal, setActionModal] = useState<{
    eventType: EventType;
    customStatId?: string;
    customStatLabel?: string;
    playOutcome?: PlayOutcome;
    coords: { x: number; y: number } | null;
    capturedTime: number;
    clearPendingShotOnSubmit: boolean;
    assignedTeamSide: TeamSide;
    assignedPlayerId: string;
    isTeamStat: boolean;
    draftClassifications: string[];
    draftTags: string[];
    keepTagsAfterSave: boolean;
    note: string;
  } | null>(null);
  const [modalCustomTagInput, setModalCustomTagInput] = useState('');
  const [showModalShotClassCreator, setShowModalShotClassCreator] = useState(false);

  useEffect(() => {
    setKeepClassifications(autoKeepShotClassifications);
  }, [autoKeepShotClassifications]);

  useEffect(() => {
    if (followUp?.kind === 'blocked_miss') {
      const oppMode =
        followUp.shooterSide === 'home'
          ? game.homeTrackingMode
          : game.awayTrackingMode;
      setBlockedMissDraft({
        shooterSide: followUp.shooterSide,
        coords: null,
        isThree: false,
        playerId: '',
        isTeamStat: oppMode === 'team_only',
        classifications: keepClassifications ? [...selectedClassifications] : [],
      });
      setShowModalShotClassCreator(false);
    }
  }, [followUp, game.homeTrackingMode, game.awayTrackingMode]);

  useEffect(() => {
    if (!shotModal && !actionModal && !followUp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (shotModal) {
          setShotModal(null);
        } else if (actionModal) {
          setActionModal(null);
        } else if (followUp) {
          onDismissFollowUp();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shotModal, actionModal, followUp, onDismissFollowUp]);

  // Inline custom stat creator
  const [showNewStat, setShowNewStat] = useState(false);
  const [newStatCode, setNewStatCode] = useState('');
  const [newStatLabel, setNewStatLabel] = useState('');
  const [newStatCategory, setNewStatCategory] = useState<CustomStatCategory>('positive');
  const [newStatColor, setNewStatColor] = useState('#38bdf8');

  // Inline shot classification creator
  const [showNewShotClass, setShowNewShotClass] = useState(false);
  const [newClassGroup, setNewClassGroup] = useState('Wurfart');
  const [newClassLabel, setNewClassLabel] = useState('');
  const [newClassColor, setNewClassColor] = useState('#38bdf8');

  const homePlayers = useMemo(
    () =>
      game.homePlayerIds
        .map((id) => playersById.get(id))
        .filter((p): p is Player => Boolean(p))
        .sort((a, b) => (Number(a.jerseyNumber) || 999) - (Number(b.jerseyNumber) || 999)),
    [game.homePlayerIds, playersById]
  );

  const awayPlayers = useMemo(
    () =>
      game.awayPlayerIds
        .map((id) => playersById.get(id))
        .filter((p): p is Player => Boolean(p))
        .sort((a, b) => (Number(a.jerseyNumber) || 999) - (Number(b.jerseyNumber) || 999)),
    [game.awayPlayerIds, playersById]
  );

  const activeTrackingMode =
    teamSide === 'home'
      ? game.homeTrackingMode
      : teamSide === 'away'
      ? game.awayTrackingMode
      : 'team_only';

  const activePlayers =
    teamSide === 'home' ? homePlayers : teamSide === 'away' ? awayPlayers : [];

  const isTeamOnlySelected =
    teamSide === 'neutral' ||
    activeTrackingMode === 'team_only' ||
    selectedPlayerId === '__team__' ||
    !selectedPlayerId;

  const groupedShotClassifications = useMemo(() => {
    const map = new Map<string, ShotClassification[]>();
    for (const sc of shotClassifications) {
      const grp = sc.group.trim() || 'Allgemein';
      const arr = map.get(grp) || [];
      arr.push(sc);
      map.set(grp, arr);
    }
    return Array.from(map.entries());
  }, [shotClassifications]);

  const toggleClassification = (label: string) => {
    setSelectedClassifications((prev) =>
      prev.includes(label)
        ? prev.filter((item) => item !== label)
        : [...prev, label].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX)
    );
  };

  const toggleTag = (tag: string) => {
    setActiveTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 10)
    );
  };

  const addCustomTag = () => {
    const clean = customTagInput.trim().slice(0, LIMITS.PLAY_TAG_LENGTH_MAX);
    if (!clean) return;
    if (!activeTags.includes(clean)) {
      setActiveTags((prev) => [...prev, clean].slice(0, 10));
    }
    if (!playTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      void onAddPlayTag?.(clean);
    }
    setCustomTagInput('');
  };

  const submitEvent = async (
    eventType: EventType,
    params: {
      teamSide: TeamSide;
      playerId: string;
      isTeamStat: boolean;
      customStatId?: string;
      customStatLabel?: string;
      playOutcome?: PlayOutcome;
      overrideCoords?: { x: number; y: number } | null;
      overrideTimestampSec?: number;
      overrideTags?: string[];
      overrideClassifications?: string[];
      keepDraftTags?: boolean;
      clearPendingShot?: boolean;
      note?: string;
    }
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      const isShotType =
        eventType === 'shot_made_2' ||
        eventType === 'shot_miss_2' ||
        eventType === 'shot_made_3' ||
        eventType === 'shot_miss_3';

      const coords =
        params.overrideCoords !== undefined
          ? params.overrideCoords
          : pendingShot && isShotType
          ? { x: pendingShot.x, y: pendingShot.y }
          : null;

      const tagsToLog =
        params.overrideTags !== undefined ? params.overrideTags : activeTags;
      const classificationsToLog = isShotType
        ? params.overrideClassifications !== undefined
          ? params.overrideClassifications
          : selectedClassifications
        : [];

      await onLogEvent({
        teamSide: params.teamSide,
        playerId: params.isTeamStat ? '' : params.playerId,
        isTeamStat: params.isTeamStat,
        eventType,
        customStatId: params.customStatId,
        customStatLabel: params.customStatLabel,
        shotX: coords ? coords.x : -1,
        shotY: coords ? coords.y : -1,
        tags: tagsToLog,
        shotClassifications: classificationsToLog,
        playOutcome: params.playOutcome,
        note: params.note !== undefined ? params.note : noteInput,
        timestampSec: params.overrideTimestampSec,
      });

      if (params.teamSide !== 'neutral') {
        onTeamSideChange(params.teamSide);
      }
      if (params.playerId) {
        onSelectPlayerId(params.playerId);
      }

      if (
        (params.clearPendingShot || (params.overrideCoords === undefined && pendingShot)) &&
        isShotType
      ) {
        onClearPendingShot();
      }
      if (isShotType) {
        if (keepClassifications) {
          if (params.overrideClassifications !== undefined) {
            setSelectedClassifications(params.overrideClassifications);
          }
        } else {
          setSelectedClassifications([]);
        }
      }
      if (params.overrideTags !== undefined && params.keepDraftTags) {
        setActiveTags(params.overrideTags);
      }
      setNoteInput('');
    } finally {
      setBusy(false);
    }
  };

  const openActionModal = (params: {
    eventType: EventType;
    customStatId?: string;
    customStatLabel?: string;
    playOutcome?: PlayOutcome;
    coords: { x: number; y: number } | null;
    capturedTime: number;
    clearPendingShotOnSubmit: boolean;
  }) => {
    setModalCustomTagInput('');
    setShowModalShotClassCreator(false);

    setActionModal({
      eventType: params.eventType,
      customStatId: params.customStatId,
      customStatLabel: params.customStatLabel,
      playOutcome: params.playOutcome,
      coords: params.coords,
      capturedTime: params.capturedTime,
      clearPendingShotOnSubmit: params.clearPendingShotOnSubmit,
      assignedTeamSide: params.eventType === 'video_tag' ? 'neutral' : 'home',
      assignedPlayerId: '',
      isTeamStat: params.eventType === 'video_tag',
      draftClassifications: [...selectedClassifications],
      draftTags: [...activeTags],
      keepTagsAfterSave: activeTags.length > 0,
      note: noteInput,
    });
  };

  const handleShotStart = async (made: boolean) => {
    if (busy) return;
    if (pendingShot) {
      const type: EventType = pendingShot.isThree
        ? made
          ? 'shot_made_3'
          : 'shot_miss_3'
        : made
        ? 'shot_made_2'
        : 'shot_miss_2';
      await handleAction(type);
      return;
    }
    setShotModal({
      made,
      capturedTime: currentTime,
    });
  };

  const handleAction = async (
    eventType: EventType,
    extra?: {
      customStatId?: string;
      customStatLabel?: string;
      playOutcome?: PlayOutcome;
    }
  ) => {
    if (busy) return;
    const isShotType =
      eventType === 'shot_made_2' ||
      eventType === 'shot_miss_2' ||
      eventType === 'shot_made_3' ||
      eventType === 'shot_miss_3';

    if (isShotType && !pendingShot) {
      const made = eventType === 'shot_made_2' || eventType === 'shot_made_3';
      setShotModal({
        made,
        capturedTime: currentTime,
      });
      return;
    }

    openActionModal({
      eventType,
      customStatId: extra?.customStatId,
      customStatLabel: extra?.customStatLabel,
      playOutcome: extra?.playOutcome,
      coords: isShotType && pendingShot ? { x: pendingShot.x, y: pendingShot.y } : null,
      capturedTime: currentTime,
      clearPendingShotOnSubmit: Boolean(isShotType && pendingShot),
    });
  };

  const handleConfirmShotModal = (
    coords: { x: number; y: number } | null,
    isThree: boolean
  ) => {
    if (!shotModal || busy) return;
    const target = shotModal;
    setShotModal(null);
    const eventType: EventType = target.made
      ? isThree
        ? 'shot_made_3'
        : 'shot_made_2'
      : isThree
      ? 'shot_miss_3'
      : 'shot_miss_2';
    openActionModal({
      eventType,
      coords,
      capturedTime: target.capturedTime,
      clearPendingShotOnSubmit: false,
    });
  };

  const handleConfirmActionModal = async () => {
    if (!actionModal || busy) return;
    const target = actionModal;
    setActionModal(null);
    await submitEvent(target.eventType, {
      teamSide: target.assignedTeamSide,
      playerId: target.assignedPlayerId,
      isTeamStat: target.isTeamStat,
      customStatId: target.customStatId,
      customStatLabel: target.customStatLabel,
      playOutcome: target.playOutcome,
      overrideCoords: target.coords,
      overrideTimestampSec: Math.max(0, Math.round(target.capturedTime)),
      overrideTags: target.draftTags,
      overrideClassifications: target.draftClassifications,
      keepDraftTags: target.keepTagsAfterSave,
      clearPendingShot: target.clearPendingShotOnSubmit,
      note: target.note,
    });
  };

  const handlePendingShotOutcome = async (made: boolean) => {
    if (!pendingShot || busy) return;
    const type: EventType = pendingShot.isThree
      ? made
        ? 'shot_made_3'
        : 'shot_miss_3'
      : made
      ? 'shot_made_2'
      : 'shot_miss_2';
    await handleAction(type);
  };

  const triggerShotRef = useRef(handleShotStart);
  triggerShotRef.current = handleShotStart;
  const triggerActionRef = useRef(handleAction);
  triggerActionRef.current = handleAction;

  useImperativeHandle(
    ref,
    () => ({
      triggerShot: (made: boolean) => {
        void triggerShotRef.current(made);
      },
      triggerAction: (eventType, extra) => {
        void triggerActionRef.current(eventType, extra);
      },
    }),
    []
  );

  const handleConfirmBlockedMiss = async () => {
    if (!followUp || followUp.kind !== 'blocked_miss' || busy) return;
    if (!blockedMissDraft.isTeamStat && !blockedMissDraft.playerId) return;
    setBusy(true);
    try {
      await onLogEvent({
        teamSide: blockedMissDraft.shooterSide,
        playerId: blockedMissDraft.isTeamStat ? '' : blockedMissDraft.playerId,
        isTeamStat: blockedMissDraft.isTeamStat,
        eventType: blockedMissDraft.isThree ? 'shot_miss_3' : 'shot_miss_2',
        shotX: blockedMissDraft.coords ? blockedMissDraft.coords.x : -1,
        shotY: blockedMissDraft.coords ? blockedMissDraft.coords.y : -1,
        linkedEventId: followUp.parentEvent.id,
        tags: followUp.parentEvent.tags,
        shotClassifications: blockedMissDraft.classifications,
        note: '',
        timestampSec: followUp.parentEvent.timestampSec,
        quarter: followUp.parentEvent.quarter,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFollowUpPick = async (
    side: 'home' | 'away',
    playerId: string,
    isTeamStat: boolean,
    eventType: EventType
  ) => {
    if (!followUp || busy) return;
    setBusy(true);
    try {
      await onLogEvent({
        teamSide: side,
        playerId,
        isTeamStat,
        eventType,
        linkedEventId: followUp.parentEvent.id,
        tags: followUp.parentEvent.tags,
        note: '',
        timestampSec: followUp.parentEvent.timestampSec,
        quarter: followUp.parentEvent.quarter,
      });
      onDismissFollowUp();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNewStat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStatLabel.trim()) return;
    const created = await onCreateCustomStat({
      code: newStatCode.trim() || newStatLabel.trim().slice(0, 5),
      label: newStatLabel.trim(),
      category: newStatCategory,
      color: newStatColor,
      includeInBoxScore: true,
    });
    if (created) {
      setNewStatCode('');
      setNewStatLabel('');
      setShowNewStat(false);
    }
  };

  const handleSaveNewShotClass = async (
    e: React.FormEvent,
    targetMode: 'panel' | 'actionModal' | 'blockedMiss' = 'panel'
  ) => {
    e.preventDefault();
    if (!newClassLabel.trim()) return;
    const created = await onCreateShotClassification({
      group: newClassGroup.trim() || 'Wurfart',
      label: newClassLabel.trim(),
      color: newClassColor,
      sortOrder: (shotClassifications.length + 1) * 10,
    });
    if (created) {
      if (targetMode === 'actionModal') {
        setActionModal((prev) =>
          prev && !prev.draftClassifications.includes(created.label)
            ? {
                ...prev,
                draftClassifications: [
                  ...prev.draftClassifications,
                  created.label,
                ].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX),
              }
            : prev
        );
        setShowModalShotClassCreator(false);
      } else if (targetMode === 'blockedMiss') {
        setBlockedMissDraft((prev) =>
          prev.classifications.includes(created.label)
            ? prev
            : {
                ...prev,
                classifications: [...prev.classifications, created.label].slice(
                  0,
                  LIMITS.EVENT_SHOT_CLASS_MAX
                ),
              }
        );
        setShowModalShotClassCreator(false);
      } else {
        setSelectedClassifications((prev) =>
          prev.includes(created.label)
            ? prev
            : [...prev, created.label].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX)
        );
        setShowNewShotClass(false);
      }
      setNewClassLabel('');
    }
  };

  // Helper data for follow-up UI
  const followUpHomePlayers = homePlayers;
  const followUpAwayPlayers = awayPlayers;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
      {/* Top Bar: Time + Quarter + Team Side */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono tabular-nums text-xs font-semibold text-orange-400 bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-lg">
            @ {formatVideoTime(currentTime)}
          </span>
          <div
            className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800"
            title={
              autoQuarterActive
                ? 'Viertel wird automatisch aus den Zeitleisten-Markierungen berechnet'
                : 'Aktives Viertel auswählen'
            }
          >
            {QUARTERS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onQuarterChange(q)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                  quarter === q
                    ? 'bg-orange-500 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {q}
              </button>
            ))}
            {autoQuarterActive && (
              <span className="px-1.5 text-[10px] font-mono text-amber-300/90 whitespace-nowrap">
                Auto
              </span>
            )}
          </div>
        </div>


      </div>

      {/* Pending Shot Chart Click Confirmation */}
      {pendingShot && (
        <div className="bg-slate-950 border border-emerald-500/50 rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs">
                <Crosshair className="w-4 h-4 text-orange-400 shrink-0" />
                <span className="font-medium text-slate-100">
                  Wurfposition: {getShotZoneLabel(pendingShot.x, pendingShot.y)} (
                  {pendingShot.isThree ? '3-Punkte' : '2-Punkte'})
                </span>
              </div>
              {selectedClassifications.length > 0 && (
                <div className="text-[11px] text-sky-300 pl-6">
                  Klassifizierung: {selectedClassifications.join(' · ')}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePendingShotOutcome(true)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{pendingShot.isThree ? '3PT Treffer' : '2PT Treffer'}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePendingShotOutcome(false)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>{pendingShot.isThree ? '3PT Fehlwurf' : '2PT Fehlwurf'}</span>
              </button>
              <button
                type="button"
                onClick={onClearPendingShot}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                title="Wurfposition verwerfen"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Primary Basketball Stat Grid */}
      <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {/* Unified Wurf Split-Button (Left = Treffer +, Right = Fehlwurf -) */}
            <div
              className={`group relative grid grid-cols-2 h-11 rounded-lg border border-slate-700/90 hover:border-slate-500/90 bg-slate-900 overflow-hidden transition-colors duration-150 ${
                busy ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => handleShotStart(true)}
                title="Treffer (+)"
                aria-label="Wurf: Treffer (+)"
                className="relative flex items-center justify-start pl-3 bg-emerald-500/[0.11] group-hover:bg-emerald-500/[0.18] hover:!bg-emerald-500/35 text-emerald-400 hover:text-emerald-200 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
              >
                <span className="text-sm font-bold leading-none select-none">+</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleShotStart(false)}
                title="Fehlwurf (−)"
                aria-label="Wurf: Fehlwurf (−)"
                className="relative flex items-center justify-end pr-3 bg-rose-500/[0.11] group-hover:bg-rose-500/[0.18] hover:!bg-rose-500/35 text-rose-400 hover:text-rose-200 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-400"
              >
                <span className="text-sm font-bold leading-none select-none">−</span>
              </button>
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-semibold tracking-wide text-slate-100 drop-shadow-[0_1px_2px_rgba(2,6,23,0.9)] whitespace-nowrap select-none">
                Wurf
              </span>
            </div>

            {/* Unified Freiwurf Split-Button (Left = FT +, Right = FT -) */}
            <div
              className={`group relative grid grid-cols-2 h-11 rounded-lg border border-slate-700/90 hover:border-slate-500/90 bg-slate-900 overflow-hidden transition-colors duration-150 ${
                busy ? 'opacity-50 pointer-events-none' : ''
              }`}
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('ft_made')}
                title="Freiwurf Treffer (FT +)"
                aria-label="Freiwurf: Treffer (FT +)"
                className="relative flex items-center justify-start pl-3 bg-emerald-500/[0.10] group-hover:bg-emerald-500/[0.17] hover:!bg-emerald-500/35 text-emerald-400 hover:text-emerald-200 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400"
              >
                <span className="text-sm font-bold leading-none select-none">+</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction('ft_miss')}
                title="Freiwurf Fehlwurf (FT −)"
                aria-label="Freiwurf: Fehlwurf (FT −)"
                className="relative flex items-center justify-end pr-3 bg-rose-500/[0.10] group-hover:bg-rose-500/[0.17] hover:!bg-rose-500/35 text-rose-400 hover:text-rose-200 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-400"
              >
                <span className="text-sm font-bold leading-none select-none">−</span>
              </button>
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-semibold tracking-wide text-slate-100 drop-shadow-[0_1px_2px_rgba(2,6,23,0.9)] whitespace-nowrap select-none">
                Freiwurf
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-8 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-8 gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('rebound_off')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              OREB
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('rebound_def')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              DREB
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('assist')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Assist
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('steal')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Steal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('block')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-violet-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Block
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('turnover')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-rose-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Turnover
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('foul')}
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-orange-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Foul
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('foul_offensive')}
              title="Offensiv-Foul (erstellt direkt ein Turnover mit Grund Offensiv-Foul)"
              className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-orange-500/35 text-orange-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              Off. Foul
            </button>
          </div>

          {/* Multi-Select Shot Classifications */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-400">
                  Wurf-Klassifizierung (Mehrfachauswahl)
                </span>
                {selectedClassifications.length > 0 && (
                  <span className="text-[11px] font-mono text-orange-400">
                    {selectedClassifications.length} aktiv
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keepClassifications}
                    onChange={(e) => setKeepClassifications(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-0"
                  />
                  <span>Auswahl behalten</span>
                </label>
                {selectedClassifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedClassifications([])}
                    className="text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    Zurücksetzen
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowNewShotClass((v) => !v)}
                  className="text-xs text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Merkmal</span>
                </button>
              </div>
            </div>

            {showNewShotClass && (
              <form
                onSubmit={handleSaveNewShotClass}
                className="bg-slate-950 border border-slate-800 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
              >
                <div className="sm:col-span-4">
                  <label className="block text-[11px] text-slate-400 mb-1">Gruppe</label>
                  <input
                    type="text"
                    value={newClassGroup}
                    onChange={(e) => setNewClassGroup(e.target.value)}
                    placeholder="z.B. Wurfart"
                    maxLength={40}
                    className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] text-slate-400 mb-1">Merkmal</label>
                  <input
                    type="text"
                    required
                    value={newClassLabel}
                    onChange={(e) => setNewClassLabel(e.target.value)}
                    placeholder="z.B. Stepback / Fadeaway"
                    maxLength={50}
                    className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div className="sm:col-span-3 flex items-center gap-1.5">
                  <input
                    type="color"
                    value={newClassColor}
                    onChange={(e) => setNewClassColor(e.target.value)}
                    className="w-8 h-8 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                    title="Farbe wählen"
                  />
                  <button
                    type="submit"
                    className="flex-1 py-1.5 px-2.5 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium whitespace-nowrap"
                  >
                    Speichern
                  </button>
                </div>
              </form>
            )}

            {groupedShotClassifications.length > 0 ? (
              <div className="space-y-2">
                {groupedShotClassifications.map(([groupName, items]) => (
                  <div key={groupName} className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 w-24 shrink-0 truncate">
                      {groupName}:
                    </span>
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {items.map((item) => {
                        const active = selectedClassifications.includes(item.label);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleClassification(item.label)}
                            className={`px-2 py-1 rounded-md text-[11px] border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                            }`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Noch keine Wurf-Merkmale konfiguriert (z.B. Catch &amp; Shoot, Offen, Contested).
                </span>
                <button
                  type="button"
                  onClick={() => onSeedDefaultShotClassifications()}
                  className="text-orange-400 hover:text-orange-300 font-medium whitespace-nowrap"
                >
                  Standard-Vorlagen laden
                </button>
              </div>
            )}
          </div>
        </div>

      {/* Custom Stats Section */}
      <div className="pt-2 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Eigene Statistiken</span>
            <button
              type="button"
              onClick={() => setShowNewStat((v) => !v)}
              className="text-xs text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Eigene Stat definieren</span>
            </button>
          </div>

          {showNewStat && (
            <form
              onSubmit={handleSaveNewStat}
              className="bg-slate-950 border border-slate-800 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
            >
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">Kürzel</label>
                <input
                  type="text"
                  value={newStatCode}
                  onChange={(e) => setNewStatCode(e.target.value)}
                  placeholder="z.B. BOX"
                  maxLength={12}
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 font-mono uppercase focus:outline-none focus:border-orange-500"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] text-slate-400 mb-1">Bezeichnung</label>
                <input
                  type="text"
                  required
                  value={newStatLabel}
                  onChange={(e) => setNewStatLabel(e.target.value)}
                  placeholder="z.B. Box Out / Hustle"
                  maxLength={60}
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">Kategorie</label>
                <select
                  value={newStatCategory}
                  onChange={(e) => setNewStatCategory(e.target.value as CustomStatCategory)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                >
                  <option value="positive">Positiv</option>
                  <option value="tactical">Taktisch</option>
                  <option value="negative">Negativ</option>
                </select>
              </div>
              <div className="sm:col-span-2 flex items-center gap-1.5">
                <input
                  type="color"
                  value={newStatColor}
                  onChange={(e) => setNewStatColor(e.target.value)}
                  className="w-8 h-8 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                  title="Farbe wählen"
                />
                <button
                  type="submit"
                  className="flex-1 py-1.5 px-2.5 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium whitespace-nowrap"
                >
                  Speichern
                </button>
              </div>
            </form>
          )}

          {customStats.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {customStats.map((cs) => (
                <button
                  key={cs.id}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    handleAction('custom_stat', {
                      customStatId: cs.id,
                      customStatLabel: cs.label,
                    })
                  }
                  style={{ borderColor: `${cs.color}55` }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border text-xs text-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: cs.color }}
                  />
                  <span className="font-mono text-[11px] text-slate-400">{cs.code}</span>
                  <span>{cs.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Noch keine eigenen Statistiken definiert (z.B. Box Out, Deflection, Screen Assist).
            </p>
          )}
        </div>

      {/* Tags, Play Tracking & Video Timestamp Note */}
      <div className="pt-2 border-t border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400">
              Spielzug-Tracker &amp; Video-Tags
            </span>
            {activeTags.length > 0 && (
              <span className="text-[11px] font-medium text-orange-400">
                · Aktiv: {activeTags.join(' · ')}
              </span>
            )}
          </div>
          {activeTags.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTags([])}
              className="text-[11px] text-slate-400 hover:text-slate-200"
            >
              Auswahl leeren
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {playTags.map((tag) => {
            const active = activeTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`px-2 py-1 rounded-md text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-orange-500/20 border-orange-500 text-orange-300 font-medium'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {tag}
              </button>
            );
          })}
          {activeTags
            .filter((t) => !playTags.includes(t))
            .map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className="px-2 py-1 rounded-md text-[11px] border bg-orange-500/20 border-orange-500 text-orange-300 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>{tag}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-5 flex gap-1">
            <input
              type="text"
              value={customTagInput}
              onChange={(e) => setCustomTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomTag();
                }
              }}
              placeholder="Neuer Spielzug / Tag..."
              maxLength={LIMITS.PLAY_TAG_LENGTH_MAX}
              className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
            />
            <button
              type="button"
              onClick={addCustomTag}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap shrink-0"
            >
              + Spielzug
            </button>
          </div>
          <div className="sm:col-span-7">
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Notiz zum Spielzug / Zeitstempel (optional)..."
              maxLength={240}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || activeTags.length === 0}
            onClick={() => handleAction('video_tag', { playOutcome: 'success' })}
            title={
              activeTags.length === 0
                ? 'Wähle zuerst einen Spielzug aus'
                : 'Spielzug als erfolgreich markieren (ohne separaten Wurf)'
            }
            className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Spielzug Erfolg</span>
          </button>
          <button
            type="button"
            disabled={busy || activeTags.length === 0}
            onClick={() => handleAction('video_tag', { playOutcome: 'fail' })}
            title={
              activeTags.length === 0
                ? 'Wähle zuerst einen Spielzug aus'
                : 'Spielzug als nicht erfolgreich markieren (z.B. abgebrochen / gestoppt)'
            }
            className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 border border-rose-500/35 text-rose-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Spielzug Kein Erfolg</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleAction('video_tag', { playOutcome: 'neutral' })}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ml-auto"
          >
            <Tag className="w-3.5 h-3.5 text-orange-400" />
            <span>Nur Zeitstempel</span>
          </button>
        </div>
      </div>

      {/* Subtle shortcut hint */}
      {enableFollowUpPrompts && (
        <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
          <Sparkles className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>
            Tipp: Gewählte Spielzüge werden automatisch an alle folgenden Würfe, Assists &amp; Turnovers angehängt.
          </span>
        </div>
      )}

      {/* Popups (portaled into fullscreen container when active so all assignments & classifications work in fullscreen) */}
      {(() => {
        const modalsNode = (
          <>
      {/* Shot Chart Position Popup Modal (when Treffer/Fehlwurf pressed without pre-selected court location) */}
      {shotModal && (() => {
        const isMade = shotModal.made;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
            onClick={() => setShotModal(null)}
          >
            <div
              className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Crosshair className="w-4 h-4 text-orange-400 shrink-0" />
                    <h3 className="text-sm font-semibold font-display text-slate-100 truncate">
                      Wurfposition wählen
                    </h3>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                        isMade
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {isMade ? 'Treffer' : 'Fehlwurf'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono tabular-nums text-orange-400">
                      {resolveQuarterForTimestamp(shotModal.capturedTime, game.quarterEndMarkers) ?? quarter} @ {formatVideoTime(shotModal.capturedTime)}
                    </span>
                    <span>·</span>
                    <span className="text-slate-300">
                      Schritt 1/2: Position wählen (2PT / 3PT automatisch über Shot Chart)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShotModal(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                  aria-label="Schließen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <p className="text-xs text-slate-400">
                  Klicke auf das Spielfeld – Position &amp; 2PT/3PT-Wertung werden automatisch bestimmt.
                </p>
                <ShotChart
                  events={shotChartEvents}
                  playersById={playersById}
                  homeColor={game.homeTeamColor}
                  awayColor={game.awayTeamColor}
                  interactive
                  compact
                  onSelectCourtLocation={(x, y, isThree) => {
                    handleConfirmShotModal({ x, y }, isThree);
                  }}
                />
              </div>

              <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleConfirmShotModal(null, false)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Ohne Position (2PT)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleConfirmShotModal(null, true)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Ohne Position (3PT)
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShotModal(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Action Assignment Popup Modal (Team & Player Selection, Shot Classification, Play Tag, Note) */}
      {actionModal && !shotModal && (() => {
        const isShotType =
          actionModal.eventType === 'shot_made_2' ||
          actionModal.eventType === 'shot_miss_2' ||
          actionModal.eventType === 'shot_made_3' ||
          actionModal.eventType === 'shot_miss_3';
        const meta = EVENT_TYPE_LABELS[actionModal.eventType];

        const activeTeamSide = actionModal.assignedTeamSide;
        const isHome = activeTeamSide === 'home';
        const isAway = activeTeamSide === 'away';
        const isNeutral = activeTeamSide === 'neutral';

        const currentTeamName = isHome
          ? game.homeTeamName
          : isAway
          ? game.awayTeamName
          : 'Allgemein';

        const selectedPlayer =
          !actionModal.isTeamStat && actionModal.assignedPlayerId
            ? playersById.get(actionModal.assignedPlayerId)
            : undefined;

        const canSave =
          isNeutral ||
          actionModal.isTeamStat ||
          Boolean(actionModal.assignedPlayerId);

        const toggleDraftClass = (label: string) => {
          setActionModal((prev) => {
            if (!prev) return prev;
            const exists = prev.draftClassifications.includes(label);
            return {
              ...prev,
              draftClassifications: exists
                ? prev.draftClassifications.filter((item) => item !== label)
                : [...prev.draftClassifications, label].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX),
            };
          });
        };

        const toggleDraftTag = (tag: string) => {
          setActionModal((prev) => {
            if (!prev) return prev;
            const exists = prev.draftTags.includes(tag);
            return {
              ...prev,
              draftTags: exists
                ? prev.draftTags.filter((t) => t !== tag)
                : [...prev.draftTags, tag].slice(0, LIMITS.EVENT_TAGS_MAX),
            };
          });
        };

        const addModalCustomTag = () => {
          const clean = modalCustomTagInput.trim().slice(0, LIMITS.PLAY_TAG_LENGTH_MAX);
          if (!clean) return;
          setActionModal((prev) => {
            if (!prev) return prev;
            if (prev.draftTags.includes(clean)) return prev;
            return {
              ...prev,
              draftTags: [...prev.draftTags, clean].slice(0, LIMITS.EVENT_TAGS_MAX),
            };
          });
          if (!playTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
            void onAddPlayTag?.(clean);
          }
          setModalCustomTagInput('');
        };

        const renderTeamPlayerGroup = (
          side: 'home' | 'away',
          teamName: string,
          teamColor: string,
          trackingMode: Game['homeTrackingMode'],
          players: Player[]
        ) => {
          const isTeamActive = actionModal.assignedTeamSide === side && actionModal.isTeamStat;
          return (
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800/80">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                    style={{ backgroundColor: teamColor }}
                  />
                  <span className="text-xs font-semibold text-slate-200 truncate">
                    {teamName}
                  </span>
                  <span className="text-[10px] text-slate-500 uppercase tracking-wider shrink-0">
                    {side === 'home' ? 'Heim' : 'Gast'}
                  </span>
                </div>
              </div>

              {trackingMode === 'team_only' ? (
                <button
                  type="button"
                  onClick={() => {
                    setActionModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            assignedTeamSide: side,
                            assignedPlayerId: '',
                            isTeamStat: true,
                          }
                        : prev
                    );
                  }}
                  className={`w-full px-3 py-2 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer ${
                    isTeamActive
                      ? 'bg-sky-600 border-sky-400 text-white font-semibold ring-2 ring-sky-400/50 shadow-md'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span className="text-xs truncate flex-1">Team-Aktion: {teamName}</span>
                  {isTeamActive && <Check className="w-3.5 h-3.5 shrink-0 ml-auto" />}
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {players.map((p) => {
                    const isSelected =
                      actionModal.assignedTeamSide === side &&
                      !actionModal.isTeamStat &&
                      actionModal.assignedPlayerId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setActionModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  assignedTeamSide: side,
                                  assignedPlayerId: p.id,
                                  isTeamStat: false,
                                }
                              : prev
                          );
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-orange-500 border-orange-400 text-white font-semibold ring-2 ring-orange-400/50 shadow-md'
                            : 'bg-slate-900 border-slate-800 text-slate-200 hover:text-white hover:border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        <span
                          className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                            isSelected
                              ? 'bg-black/30 text-white'
                              : 'bg-slate-800 text-orange-400'
                          }`}
                        >
                          #{p.jerseyNumber || '–'}
                        </span>
                        <span className="text-xs truncate flex-1">{p.name}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 shrink-0 ml-auto" />}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      setActionModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              assignedTeamSide: side,
                              assignedPlayerId: '',
                              isTeamStat: true,
                            }
                          : prev
                      );
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer ${
                      isTeamActive
                        ? 'bg-sky-600 border-sky-400 text-white font-semibold ring-2 ring-sky-400/50 shadow-md'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-xs truncate flex-1">Team-Aktion</span>
                    {isTeamActive && <Check className="w-3.5 h-3.5 shrink-0 ml-auto" />}
                  </button>
                </div>
              )}
            </div>
          );
        };

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
            onClick={() => setActionModal(null)}
          >
            <div
              className="w-full max-w-3xl max-h-[92vh] bg-slate-900 border border-orange-500/50 rounded-2xl overflow-hidden flex flex-col shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-4 py-3.5 border-b border-slate-800 flex items-start justify-between gap-3 bg-slate-950/40">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                        actionModal.eventType.includes('made')
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : actionModal.eventType.includes('miss')
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          : actionModal.eventType === 'turnover'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          : actionModal.eventType.includes('foul')
                          ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                          : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                      }`}
                    >
                      {actionModal.customStatLabel || `${meta.short} · ${meta.label}`}
                    </span>
                    {isShotType && (
                      <div className="inline-flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-md border border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            setActionModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    eventType: prev.eventType.includes('made')
                                      ? 'shot_made_2'
                                      : 'shot_miss_2',
                                  }
                                : prev
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                            actionModal.eventType === 'shot_made_2' ||
                            actionModal.eventType === 'shot_miss_2'
                              ? 'bg-orange-500 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          2PT
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActionModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    eventType: prev.eventType.includes('made')
                                      ? 'shot_made_3'
                                      : 'shot_miss_3',
                                  }
                                : prev
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                            actionModal.eventType === 'shot_made_3' ||
                            actionModal.eventType === 'shot_miss_3'
                              ? 'bg-orange-500 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          3PT
                        </button>
                      </div>
                    )}
                    <h3 className="text-sm font-semibold font-display text-slate-100 truncate">
                      Aktion zuweisen &amp; erfassen
                    </h3>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-orange-400">
                      {resolveQuarterForTimestamp(actionModal.capturedTime, game.quarterEndMarkers) ?? quarter} @ {formatVideoTime(actionModal.capturedTime)}
                    </span>
                    {actionModal.coords && (
                      <>
                        <span>·</span>
                        <span className="text-emerald-300 font-medium">
                          Position: {getShotZoneLabel(actionModal.coords.x, actionModal.coords.y)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActionModal(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                  aria-label="Schließen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 overflow-y-auto space-y-4">
                {/* 1. Einheitliche Spieler- & Team-Auswahl */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-200">
                      1. Spieler oder Team auswählen:
                    </span>
                    {isNeutral ? (
                      <span className="text-[11px] font-semibold text-slate-300 bg-slate-800 border border-slate-700 px-2 py-0.5 rounded-md">
                        Allgemeines Video-Tag (Neutral)
                      </span>
                    ) : actionModal.isTeamStat ? (
                      <span className="text-[11px] font-semibold text-sky-300 bg-sky-500/20 border border-sky-500/40 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        <span>Team-Aktion ({currentTeamName})</span>
                      </span>
                    ) : selectedPlayer ? (
                      <span className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/20 border border-emerald-500/40 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                        <User className="w-3 h-3" />
                        <span>
                          #{selectedPlayer.jerseyNumber || '–'} {selectedPlayer.name} ({currentTeamName})
                        </span>
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-amber-400 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md">
                        Bitte Spieler oder Team-Aktion wählen
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {renderTeamPlayerGroup(
                      'home',
                      game.homeTeamName,
                      game.homeTeamColor,
                      game.homeTrackingMode,
                      homePlayers
                    )}
                    {renderTeamPlayerGroup(
                      'away',
                      game.awayTeamName,
                      game.awayTeamColor,
                      game.awayTrackingMode,
                      awayPlayers
                    )}
                  </div>

                  {actionModal.eventType === 'video_tag' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                assignedTeamSide: 'neutral',
                                isTeamStat: true,
                                assignedPlayerId: '',
                              }
                            : prev
                        );
                      }}
                      className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                        isNeutral
                          ? 'bg-orange-500 border-orange-400 text-white shadow-md ring-2 ring-orange-400/40'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      Allgemeines Video-Tag (Neutral / Kein Team)
                    </button>
                  )}
                </div>

                {/* 2. Wurf-Klassifizierung (nur bei Würfen) */}
                {isShotType && (
                  <div className="space-y-2 pt-3 border-t border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-sky-400">
                          2. Wurf-Klassifizierung (optional):
                        </span>
                        {actionModal.draftClassifications.length > 0 && (
                          <span className="text-[11px] font-mono text-orange-400">
                            {actionModal.draftClassifications.length} aktiv
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={keepClassifications}
                            onChange={(e) => setKeepClassifications(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-0"
                          />
                          <span>Auswahl behalten</span>
                        </label>
                        {actionModal.draftClassifications.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setActionModal((prev) =>
                                prev ? { ...prev, draftClassifications: [] } : prev
                              )
                            }
                            className="text-[11px] text-slate-400 hover:text-slate-200"
                          >
                            Zurücksetzen
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowModalShotClassCreator((v) => !v)}
                          className="text-xs text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Merkmal</span>
                        </button>
                      </div>
                    </div>

                    {showModalShotClassCreator && (
                      <form
                        onSubmit={(e) => void handleSaveNewShotClass(e, 'actionModal')}
                        className="bg-slate-950 border border-slate-800 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                      >
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] text-slate-400 mb-1">Gruppe</label>
                          <input
                            type="text"
                            value={newClassGroup}
                            onChange={(e) => setNewClassGroup(e.target.value)}
                            placeholder="z.B. Wurfart"
                            maxLength={40}
                            className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] text-slate-400 mb-1">Merkmal</label>
                          <input
                            type="text"
                            required
                            value={newClassLabel}
                            onChange={(e) => setNewClassLabel(e.target.value)}
                            placeholder="z.B. Stepback / Fadeaway"
                            maxLength={50}
                            className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                          />
                        </div>
                        <div className="sm:col-span-3 flex items-center gap-1.5">
                          <input
                            type="color"
                            value={newClassColor}
                            onChange={(e) => setNewClassColor(e.target.value)}
                            className="w-8 h-8 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                            title="Farbe wählen"
                          />
                          <button
                            type="submit"
                            className="flex-1 py-1.5 px-2.5 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium whitespace-nowrap"
                          >
                            Speichern
                          </button>
                        </div>
                      </form>
                    )}

                    {groupedShotClassifications.length > 0 ? (
                      <div className="space-y-2 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                        {groupedShotClassifications.map(([groupName, items]) => (
                          <div
                            key={groupName}
                            className="flex flex-wrap items-center gap-1.5"
                          >
                            <span className="text-[11px] text-slate-500 w-24 shrink-0 truncate">
                              {groupName}:
                            </span>
                            <div className="flex flex-wrap gap-1.5 flex-1">
                              {items.map((item) => {
                                const active = actionModal.draftClassifications.includes(
                                  item.label
                                );
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => toggleDraftClass(item.label)}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                      active
                                        ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                                    }`}
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: item.color }}
                                    />
                                    <span>{item.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                        <span>Noch keine Wurf-Merkmale konfiguriert.</span>
                        <button
                          type="button"
                          onClick={() => onSeedDefaultShotClassifications()}
                          className="text-orange-400 hover:text-orange-300 font-medium whitespace-nowrap"
                        >
                          Standard-Vorlagen laden
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {actionModal.eventType === 'video_tag' && (
                  <div className="space-y-2 pt-3 border-t border-slate-800">
                    <span className="text-xs font-bold text-slate-300">
                      Spielzug-Ergebnis:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { val: 'neutral', label: 'Neutral / Zeitstempel', cls: 'bg-slate-800 border-slate-600 text-slate-100' },
                          { val: 'success', label: 'Spielzug Erfolg', cls: 'bg-emerald-500/20 border-emerald-500 text-emerald-300' },
                          { val: 'fail', label: 'Spielzug Kein Erfolg', cls: 'bg-rose-500/20 border-rose-500 text-rose-300' },
                        ] as const
                      ).map((opt) => {
                        const active = (actionModal.playOutcome ?? 'neutral') === opt.val;
                        return (
                          <button
                            key={opt.val}
                            type="button"
                            onClick={() =>
                              setActionModal((prev) =>
                                prev ? { ...prev, playOutcome: opt.val } : prev
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              active
                                ? `${opt.cls} font-semibold`
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 4. Spielzug / Play Tags */}
                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-orange-400">
                        {isShotType ? '3.' : '2.'} Spielzug / Tag (optional):
                      </span>
                      {actionModal.draftTags.length > 0 && (
                        <span className="text-[11px] font-mono text-orange-300">
                          {actionModal.draftTags.length} aktiv
                        </span>
                      )}
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={actionModal.keepTagsAfterSave}
                        onChange={(e) =>
                          setActionModal((prev) =>
                            prev ? { ...prev, keepTagsAfterSave: e.target.checked } : prev
                          )
                        }
                        className="rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-0"
                      />
                      <span>Für folgende Aktionen aktiv lassen</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {playTags.map((tag) => {
                      const active = actionModal.draftTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className={`px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-orange-500/20 border-orange-500 text-orange-200 font-medium'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                    {actionModal.draftTags
                      .filter((t) => !playTags.includes(t))
                      .map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className="px-3 py-1.5 rounded-lg text-xs border bg-orange-500/20 border-orange-500 text-orange-200 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>{tag}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                  </div>

                  <div className="flex gap-1.5 pt-0.5 max-w-sm">
                    <input
                      type="text"
                      value={modalCustomTagInput}
                      onChange={(e) => setModalCustomTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addModalCustomTag();
                        }
                      }}
                      placeholder="Neuer Spielzug / Tag..."
                      maxLength={LIMITS.PLAY_TAG_LENGTH_MAX}
                      className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="button"
                      disabled={!modalCustomTagInput.trim()}
                      onClick={addModalCustomTag}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      + Spielzug
                    </button>
                  </div>
                </div>

                {/* Notiz */}
                <div className="space-y-1.5 pt-3 border-t border-slate-800">
                  <span className="text-xs font-bold text-slate-300">
                    {isShotType ? '4.' : '3.'} Notiz (optional):
                  </span>
                  <input
                    type="text"
                    value={actionModal.note}
                    onChange={(e) =>
                      setActionModal((prev) =>
                        prev ? { ...prev, note: e.target.value } : prev
                      )
                    }
                    placeholder="Notiz zu diesem Ereignis..."
                    maxLength={240}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/80 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-400 truncate max-w-xs sm:max-w-sm">
                  {isNeutral ? (
                    <span className="text-slate-300">Allgemeines Video-Tag</span>
                  ) : actionModal.isTeamStat ? (
                    <span className="text-sky-300 font-medium">
                      Zuordnung: Team-Aktion ({currentTeamName})
                    </span>
                  ) : selectedPlayer ? (
                    <span className="text-emerald-300 font-medium">
                      Zuordnung: #{selectedPlayer.jerseyNumber || '–'} {selectedPlayer.name} ({currentTeamName})
                    </span>
                  ) : (
                    <span className="text-amber-400 font-medium">
                      Kein Spieler ausgewählt
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActionModal(null)}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canSave}
                    onClick={() => void handleConfirmActionModal()}
                    className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                      canSave
                        ? 'bg-orange-500 hover:bg-orange-600 text-white shadow-lg shadow-orange-500/20'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>Aktion speichern</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Follow-Up Prompt Popup Modal (Assist / Rebound / Turnover Reason & Steal / Foul Drawn) */}
      {followUp && !shotModal && !actionModal && (() => {
        const parentMeta = EVENT_TYPE_LABELS[followUp.parentEvent.eventType];
        const parentPlayer =
          !followUp.parentEvent.isTeamStat && followUp.parentEvent.playerId
            ? playersById.get(followUp.parentEvent.playerId)
            : undefined;
        const parentTeamName =
          followUp.parentEvent.teamSide === 'home'
            ? game.homeTeamName
            : followUp.parentEvent.teamSide === 'away'
            ? game.awayTeamName
            : 'Allgemein';
        const parentActorLabel = parentPlayer
          ? `#${parentPlayer.jerseyNumber || '–'} ${parentPlayer.name}`
          : `${parentTeamName} (Team)`;

        const dialogMaxWidth =
          followUp.kind === 'blocked_miss'
            ? 'max-w-3xl'
            : followUp.kind === 'rebound'
            ? 'max-w-2xl'
            : followUp.kind === 'steal'
            ? 'max-w-xl'
            : 'max-w-lg';

        const promptTitle =
          followUp.kind === 'assist'
            ? 'Korberfolg! Wer war der Assistgeber?'
            : followUp.kind === 'rebound'
            ? 'Fehlwurf! Wer hat den Rebound geholt?'
            : followUp.kind === 'blocked_miss'
            ? 'Block! Fehlwurf des Gegners erfassen'
            : followUp.kind === 'steal'
            ? 'Turnover! Wie ist er zustande gekommen?'
            : followUp.parentEvent.eventType === 'foul_offensive'
            ? 'Offensiv-Foul (+ Turnover erfasst)! Wer hat das Foul gezogen?'
            : 'Foul! Wer hat das Foul gezogen?';

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
            onClick={onDismissFollowUp}
          >
            <div
              className={`w-full ${dialogMaxWidth} max-h-[90vh] bg-slate-900 border border-orange-500/50 rounded-2xl overflow-hidden flex flex-col`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-4 py-3.5 border-b border-slate-800 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold font-display text-orange-300">
                    <ArrowRight className="w-4 h-4 shrink-0 text-orange-400" />
                    <span>{promptTitle}</span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-medium">
                      {parentMeta.short} · {parentMeta.label}
                    </span>
                    <span>·</span>
                    <span className="text-slate-200 font-medium">{parentActorLabel}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums text-orange-400">
                      {followUp.parentEvent.quarter} @ {formatVideoTime(followUp.parentEvent.timestampSec)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDismissFollowUp}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                  aria-label="Schließen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 overflow-y-auto space-y-4">
                {followUp.kind === 'blocked_miss' && (() => {
                  const shooterSide = blockedMissDraft.shooterSide;
                  const shooterTeamName =
                    shooterSide === 'home' ? game.homeTeamName : game.awayTeamName;
                  const shooterMode =
                    shooterSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
                  const shooterPlayers =
                    shooterSide === 'home' ? followUpHomePlayers : followUpAwayPlayers;
                  const selectedShooter =
                    !blockedMissDraft.isTeamStat && blockedMissDraft.playerId
                      ? playersById.get(blockedMissDraft.playerId)
                      : undefined;

                  const toggleBlockedClassification = (label: string) => {
                    setBlockedMissDraft((prev) => {
                      const exists = prev.classifications.includes(label);
                      return {
                        ...prev,
                        classifications: exists
                          ? prev.classifications.filter((item) => item !== label)
                          : [...prev.classifications, label].slice(
                              0,
                              LIMITS.EVENT_SHOT_CLASS_MAX
                            ),
                      };
                    });
                  };

                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-rose-300">
                              1. Wurfposition (optional)
                            </span>
                            <div className="inline-flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-md border border-slate-800">
                              <button
                                type="button"
                                onClick={() =>
                                  setBlockedMissDraft((prev) => ({
                                    ...prev,
                                    isThree: false,
                                  }))
                                }
                                className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                                  !blockedMissDraft.isThree
                                    ? 'bg-rose-500 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                2PT-
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setBlockedMissDraft((prev) => ({
                                    ...prev,
                                    isThree: true,
                                  }))
                                }
                                className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                                  blockedMissDraft.isThree
                                    ? 'bg-rose-500 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                3PT-
                              </button>
                            </div>
                          </div>

                          <ShotChart
                            events={shotChartEvents}
                            playersById={playersById}
                            homeColor={game.homeTeamColor}
                            awayColor={game.awayTeamColor}
                            interactive
                            compact
                            pendingShot={blockedMissDraft.coords}
                            onSelectCourtLocation={(x, y, isThree) =>
                              setBlockedMissDraft((prev) => ({
                                ...prev,
                                coords: { x, y },
                                isThree,
                              }))
                            }
                          />
                          {blockedMissDraft.coords && (
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                              <span>
                                Position: {getShotZoneLabel(blockedMissDraft.coords.x, blockedMissDraft.coords.y)} ({blockedMissDraft.isThree ? '3PT' : '2PT'})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setBlockedMissDraft((prev) => ({ ...prev, coords: null }))
                                }
                                className="text-slate-400 hover:text-slate-200"
                              >
                                Zurücksetzen
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-rose-300">
                              2. Wer hat geworfen?
                            </span>
                            <div className="inline-flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-md border border-slate-800">
                              {(['home', 'away'] as const).map((s) => {
                                const name = s === 'home' ? game.homeTeamName : game.awayTeamName;
                                const mode = s === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
                                const active = shooterSide === s;
                                return (
                                  <button
                                    key={s}
                                    type="button"
                                    onClick={() =>
                                      setBlockedMissDraft((prev) => ({
                                        ...prev,
                                        shooterSide: s,
                                        playerId: '',
                                        isTeamStat: mode === 'team_only',
                                      }))
                                    }
                                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer truncate max-w-[110px] ${
                                      active
                                        ? 'bg-orange-500 text-white'
                                        : 'text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {name}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            {blockedMissDraft.isTeamStat ? (
                              <span className="text-[11px] text-sky-300 font-medium">
                                Zugeordnet: Team-Aktion ({shooterTeamName})
                              </span>
                            ) : selectedShooter ? (
                              <span className="text-[11px] text-emerald-300 font-medium">
                                Zugeordnet: #{selectedShooter.jerseyNumber || '–'} {selectedShooter.name} ({shooterTeamName})
                              </span>
                            ) : (
                              <span className="text-[11px] text-amber-400">
                                Bitte Werfer oder Team wählen
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {shooterMode !== 'team_only' &&
                              shooterPlayers.map((p) => {
                                const active =
                                  !blockedMissDraft.isTeamStat &&
                                  blockedMissDraft.playerId === p.id;
                                return (
                                  <button
                                    key={p.id}
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      setBlockedMissDraft((prev) => ({
                                        ...prev,
                                        playerId: p.id,
                                        isTeamStat: false,
                                      }))
                                    }
                                    className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-orange-500 border-orange-400 text-white font-semibold'
                                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
                                    }`}
                                  >
                                    <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-black/25 text-orange-300 shrink-0">
                                      #{p.jerseyNumber || '–'}
                                    </span>
                                    <span className="text-xs truncate flex-1">{p.name}</span>
                                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                                  </button>
                                );
                              })}

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                setBlockedMissDraft((prev) => ({
                                  ...prev,
                                  playerId: '',
                                  isTeamStat: true,
                                }))
                              }
                              className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                                blockedMissDraft.isTeamStat
                                  ? 'bg-sky-600 border-sky-400 text-white font-semibold'
                                  : 'bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-200'
                              }`}
                            >
                              <Users className="w-3.5 h-3.5 shrink-0" />
                              <span className="text-xs truncate flex-1">
                                {shooterMode === 'team_only' || shooterPlayers.length === 0
                                  ? `Fehlwurf: ${shooterTeamName}`
                                  : `Team ${shooterTeamName}`}
                              </span>
                              {blockedMissDraft.isTeamStat && (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* 3. Wurf-Klassifizierung im Block-Popup */}
                      <div className="space-y-2 pt-3 border-t border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-sky-400">
                              3. Wurf-Klassifizierung (optional):
                            </span>
                            {blockedMissDraft.classifications.length > 0 && (
                              <span className="text-[11px] font-mono text-orange-400">
                                {blockedMissDraft.classifications.length} aktiv
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            {blockedMissDraft.classifications.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setBlockedMissDraft((prev) => ({
                                    ...prev,
                                    classifications: [],
                                  }))
                                }
                                className="text-[11px] text-slate-400 hover:text-slate-200"
                              >
                                Zurücksetzen
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setShowModalShotClassCreator((v) => !v)}
                              className="text-xs text-orange-400 hover:text-orange-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Merkmal</span>
                            </button>
                          </div>
                        </div>

                        {showModalShotClassCreator && (
                          <form
                            onSubmit={(e) => void handleSaveNewShotClass(e, 'blockedMiss')}
                            className="bg-slate-950 border border-slate-800 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                          >
                            <div className="sm:col-span-4">
                              <label className="block text-[11px] text-slate-400 mb-1">Gruppe</label>
                              <input
                                type="text"
                                value={newClassGroup}
                                onChange={(e) => setNewClassGroup(e.target.value)}
                                placeholder="z.B. Wurfart"
                                maxLength={40}
                                className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                              />
                            </div>
                            <div className="sm:col-span-5">
                              <label className="block text-[11px] text-slate-400 mb-1">Merkmal</label>
                              <input
                                type="text"
                                required
                                value={newClassLabel}
                                onChange={(e) => setNewClassLabel(e.target.value)}
                                placeholder="z.B. Geblockt / Contested"
                                maxLength={50}
                                className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                              />
                            </div>
                            <div className="sm:col-span-3 flex items-center gap-1.5">
                              <input
                                type="color"
                                value={newClassColor}
                                onChange={(e) => setNewClassColor(e.target.value)}
                                className="w-8 h-8 rounded bg-transparent border border-slate-700 cursor-pointer shrink-0"
                                title="Farbe wählen"
                              />
                              <button
                                type="submit"
                                className="flex-1 py-1.5 px-2.5 rounded-md bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium whitespace-nowrap"
                              >
                                Speichern
                              </button>
                            </div>
                          </form>
                        )}

                        {groupedShotClassifications.length > 0 ? (
                          <div className="space-y-2 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                            {groupedShotClassifications.map(([groupName, items]) => (
                              <div
                                key={groupName}
                                className="flex flex-wrap items-center gap-1.5"
                              >
                                <span className="text-[11px] text-slate-500 w-24 shrink-0 truncate">
                                  {groupName}:
                                </span>
                                <div className="flex flex-wrap gap-1.5 flex-1">
                                  {items.map((item) => {
                                    const active = blockedMissDraft.classifications.includes(
                                      item.label
                                    );
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => toggleBlockedClassification(item.label)}
                                        className={`px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                          active
                                            ? 'bg-sky-500/20 border-sky-400 text-sky-200 font-medium'
                                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                                        }`}
                                      >
                                        <span
                                          className="w-1.5 h-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: item.color }}
                                        />
                                        <span>{item.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                            <span>Noch keine Wurf-Merkmale konfiguriert.</span>
                            <button
                              type="button"
                              onClick={() => onSeedDefaultShotClassifications()}
                              className="text-orange-400 hover:text-orange-300 font-medium whitespace-nowrap"
                            >
                              Standard-Vorlagen laden
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {followUp.kind === 'assist' && (() => {
                  const shooterTeamName =
                    followUp.shooterSide === 'home' ? game.homeTeamName : game.awayTeamName;
                  const shooterMode =
                    followUp.shooterSide === 'home'
                      ? game.homeTrackingMode
                      : game.awayTrackingMode;
                  const assistCandidates = (
                    followUp.shooterSide === 'home' ? followUpHomePlayers : followUpAwayPlayers
                  ).filter((p) => p.id !== followUp.parentEvent.playerId);

                  return (
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-sky-400">
                        Assistgeber auswählen ({shooterTeamName})
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {shooterMode !== 'team_only' &&
                          assistCandidates.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleFollowUpPick(followUp.shooterSide, p.id, false, 'assist')
                              }
                              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-sky-500/20 hover:border-sky-500/60 border border-slate-700 text-xs sm:text-sm text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span className="font-mono text-sky-400 mr-1.5">
                                #{p.jerseyNumber || '–'}
                              </span>
                              <span>{p.name}</span>
                            </button>
                          ))}

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleFollowUpPick(followUp.shooterSide, '', true, 'assist')
                          }
                          className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-sky-500/20 hover:border-sky-500/60 border border-slate-700 text-xs sm:text-sm text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span>
                            {shooterMode === 'team_only' || assistCandidates.length === 0
                              ? `Assist: ${shooterTeamName}`
                              : `Team ${shooterTeamName}`}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {followUp.kind === 'rebound' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Offensive Rebound (Shooter's team) */}
                    <div className="space-y-2 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                      <div className="text-xs font-medium text-amber-400">
                        Offensiv-Rebound (
                        {followUp.shooterSide === 'home' ? game.homeTeamName : game.awayTeamName})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(followUp.shooterSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode) ===
                        'team_only' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleFollowUpPick(followUp.shooterSide, '', true, 'rebound_off')
                            }
                            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-amber-500/20 border border-slate-700 text-xs text-slate-100 whitespace-nowrap shrink-0"
                          >
                            Team Offensiv-Rebound
                          </button>
                        ) : (
                          <>
                            {(followUp.shooterSide === 'home'
                              ? followUpHomePlayers
                              : followUpAwayPlayers
                            ).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleFollowUpPick(
                                    followUp.shooterSide,
                                    p.id,
                                    false,
                                    'rebound_off'
                                  )
                                }
                                className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-amber-500/20 border border-slate-700 text-xs text-slate-100 whitespace-nowrap shrink-0"
                              >
                                <span className="font-mono text-amber-400 mr-1">
                                  #{p.jerseyNumber || '–'}
                                </span>
                                {p.name.split(' ')[0]}
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleFollowUpPick(followUp.shooterSide, '', true, 'rebound_off')
                              }
                              className="px-2.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 whitespace-nowrap shrink-0"
                            >
                              Team OREB
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Defensive Rebound (Opponent team) */}
                    {(() => {
                      const oppSide: 'home' | 'away' =
                        followUp.shooterSide === 'home' ? 'away' : 'home';
                      const oppMode =
                        oppSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
                      const oppPlayers =
                        oppSide === 'home' ? followUpHomePlayers : followUpAwayPlayers;
                      const oppName = oppSide === 'home' ? game.homeTeamName : game.awayTeamName;

                      return (
                        <div className="space-y-2 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                          <div className="text-xs font-medium text-sky-400">
                            Defensiv-Rebound ({oppName})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {oppMode === 'team_only' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleFollowUpPick(oppSide, '', true, 'rebound_def')
                                }
                                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-sky-500/20 border border-slate-700 text-xs text-slate-100 whitespace-nowrap shrink-0"
                              >
                                {oppName} Defensiv-Rebound
                              </button>
                            ) : (
                              <>
                                {oppPlayers.map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      handleFollowUpPick(oppSide, p.id, false, 'rebound_def')
                                    }
                                    className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-sky-500/20 border border-slate-700 text-xs text-slate-100 whitespace-nowrap shrink-0"
                                  >
                                    <span className="font-mono text-sky-400 mr-1">
                                      #{p.jerseyNumber || '–'}
                                    </span>
                                    {p.name.split(' ')[0]}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    handleFollowUpPick(oppSide, '', true, 'rebound_def')
                                  }
                                  className="px-2.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 whitespace-nowrap shrink-0"
                                >
                                  Team DREB
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {followUp.kind === 'steal' && (() => {
                  const oppSide: 'home' | 'away' =
                    followUp.shooterSide === 'home' ? 'away' : 'home';
                  const oppMode =
                    oppSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
                  const oppPlayers =
                    oppSide === 'home' ? followUpHomePlayers : followUpAwayPlayers;
                  const oppName = oppSide === 'home' ? game.homeTeamName : game.awayTeamName;
                  const selectedReason = followUp.parentEvent.turnoverReason || '';
                  const reasonList =
                    selectedReason && !turnoverReasons.includes(selectedReason)
                      ? [...turnoverReasons, selectedReason]
                      : turnoverReasons;

                  const handlePickReason = async (reason: string) => {
                    if (busy || !onSetTurnoverReason) return;
                    setBusy(true);
                    try {
                      await onSetTurnoverReason(followUp.parentEvent.id, reason);
                    } finally {
                      setBusy(false);
                    }
                  };

                  const handleAddInlineReason = async () => {
                    const clean = customReasonInput
                      .trim()
                      .slice(0, LIMITS.TURNOVER_REASON_LENGTH_MAX);
                    if (!clean || busy) return;
                    setBusy(true);
                    try {
                      if (
                        !turnoverReasons.some(
                          (r) => r.toLowerCase() === clean.toLowerCase()
                        )
                      ) {
                        await onAddTurnoverReason?.(clean);
                      }
                      await onSetTurnoverReason?.(followUp.parentEvent.id, clean);
                      setCustomReasonInput('');
                    } finally {
                      setBusy(false);
                    }
                  };

                  return (
                    <div className="space-y-4">
                      {/* Turnover Reason Picker */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-rose-300">
                            Grund für den Turnover auswählen
                          </span>
                          {selectedReason && (
                            <span className="text-emerald-400 font-medium">
                              Ausgewählt: {selectedReason}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {reasonList.map((reason) => {
                            const active = selectedReason === reason;
                            return (
                              <button
                                key={reason}
                                type="button"
                                disabled={busy}
                                onClick={() => handlePickReason(reason)}
                                className={`px-3 py-2 rounded-lg border text-xs transition-colors whitespace-nowrap shrink-0 ${
                                  active
                                    ? 'bg-rose-500/20 border-rose-400 text-rose-200 font-semibold'
                                    : 'bg-slate-800 hover:bg-rose-500/15 hover:border-rose-500/40 border-slate-700 text-slate-100'
                                }`}
                              >
                                {reason}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex gap-1.5 pt-1 max-w-sm">
                          <input
                            type="text"
                            value={customReasonInput}
                            onChange={(e) => setCustomReasonInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleAddInlineReason();
                              }
                            }}
                            placeholder="Neuer Turnover-Grund..."
                            maxLength={LIMITS.TURNOVER_REASON_LENGTH_MAX}
                            className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                          />
                          <button
                            type="button"
                            disabled={busy || !customReasonInput.trim()}
                            onClick={() => void handleAddInlineReason()}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 whitespace-nowrap shrink-0"
                          >
                            + Grund
                          </button>
                        </div>
                      </div>

                      {/* Optional Steal Prompt */}
                      {enableFollowUpPrompts && (
                        <div className="pt-3 border-t border-slate-800 space-y-2">
                          <div className="text-xs font-medium text-cyan-400">
                            Gab es einen Steal? ({oppName})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {oppMode !== 'team_only' &&
                              oppPlayers.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleFollowUpPick(oppSide, p.id, false, 'steal')}
                                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-cyan-500/20 border border-slate-700 text-xs text-slate-100 whitespace-nowrap shrink-0"
                                >
                                  <span className="font-mono text-cyan-400 mr-1">
                                    #{p.jerseyNumber || '–'}
                                  </span>
                                  {p.name}
                                </button>
                              ))}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleFollowUpPick(oppSide, '', true, 'steal')}
                              className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-cyan-500/20 border border-slate-700 text-xs text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Users className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              <span>
                                {oppMode === 'team_only' || oppPlayers.length === 0
                                  ? `Steal: ${oppName}`
                                  : `Team ${oppName}`}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {followUp.kind === 'foul_drawn' && (() => {
                  const oppSide: 'home' | 'away' =
                    followUp.shooterSide === 'home' ? 'away' : 'home';
                  const oppMode =
                    oppSide === 'home' ? game.homeTrackingMode : game.awayTrackingMode;
                  const oppPlayers =
                    oppSide === 'home' ? followUpHomePlayers : followUpAwayPlayers;
                  const oppName = oppSide === 'home' ? game.homeTeamName : game.awayTeamName;

                  return (
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-emerald-400">
                        Foul gezogen ({oppName})
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {oppMode === 'team_only' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleFollowUpPick(oppSide, '', true, 'foul_drawn')}
                            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-emerald-500/20 border border-slate-700 text-xs sm:text-sm text-slate-100 whitespace-nowrap shrink-0"
                          >
                            Foul gezogen: {oppName}
                          </button>
                        ) : (
                          <>
                            {oppPlayers.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleFollowUpPick(oppSide, p.id, false, 'foul_drawn')
                                }
                                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-emerald-500/20 border border-slate-700 text-xs sm:text-sm text-slate-100 whitespace-nowrap shrink-0"
                              >
                                <span className="font-mono text-emerald-400 mr-1.5">
                                  #{p.jerseyNumber || '–'}
                                </span>
                                {p.name}
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleFollowUpPick(oppSide, '', true, 'foul_drawn')}
                              className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs sm:text-sm text-slate-300 whitespace-nowrap shrink-0"
                            >
                              Team {oppName}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Modal Footer */}
              <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                {followUp.kind === 'assist' ? (
                  <button
                    type="button"
                    onClick={onDismissFollowUp}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                  >
                    Kein Assist (Unassisted)
                  </button>
                ) : followUp.kind === 'blocked_miss' ? (
                  <span className="text-[11px] text-slate-500">
                    Speichert den geblockten Wurf als {blockedMissDraft.isThree ? '3PT' : '2PT'}-Fehlwurf
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Auswahl speichert direkt (ESC zum Schließen)
                  </span>
                )}
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={onDismissFollowUp}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {followUp.kind === 'steal' ? 'Fertig / Schließen' : 'Überspringen'}
                  </button>
                  {followUp.kind === 'blocked_miss' && (
                    <button
                      type="button"
                      disabled={
                        busy ||
                        (!blockedMissDraft.isTeamStat && !blockedMissDraft.playerId)
                      }
                      onClick={() => void handleConfirmBlockedMiss()}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {blockedMissDraft.isThree ? '3PT Fehlwurf speichern' : '2PT Fehlwurf speichern'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
          </>
        );
        return fullscreenContainer
          ? createPortal(modalsNode, fullscreenContainer)
          : modalsNode;
      })()}
    </div>
  );
  })
);

QuickTagger.displayName = 'QuickTagger';
