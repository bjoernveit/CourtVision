import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Crosshair,
  Plus,
  Tag,
  X,
  ArrowRight,
  Sparkles,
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
} from '../lib/validation';
import { ShotChart } from './ShotChart';

export interface FollowUpPrompt {
  kind: 'assist' | 'rebound' | 'steal' | 'foul_drawn';
  parentEvent: GameEvent;
  shooterSide: 'home' | 'away';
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
}

export const QuickTagger: React.FC<QuickTaggerProps> = React.memo(({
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
}) => {
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [selectedClassifications, setSelectedClassifications] = useState<string[]>([]);
  const [keepClassifications, setKeepClassifications] = useState(autoKeepShotClassifications);
  const [customTagInput, setCustomTagInput] = useState('');
  const [customReasonInput, setCustomReasonInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [shotModal, setShotModal] = useState<{
    eventType: 'shot_made_2' | 'shot_miss_2' | 'shot_made_3' | 'shot_miss_3';
    capturedTime: number;
  } | null>(null);
  const [detailsModal, setDetailsModal] = useState<{
    eventType: EventType;
    customStatId?: string;
    customStatLabel?: string;
    playOutcome?: PlayOutcome;
    coords: { x: number; y: number } | null;
    capturedTime: number;
    clearPendingShotOnSubmit: boolean;
    draftClassifications: string[];
    draftTags: string[];
    keepTagsAfterSave: boolean;
  } | null>(null);
  const [modalCustomTagInput, setModalCustomTagInput] = useState('');

  useEffect(() => {
    setKeepClassifications(autoKeepShotClassifications);
  }, [autoKeepShotClassifications]);

  useEffect(() => {
    if (!shotModal && !detailsModal && !followUp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (shotModal) {
          setShotModal(null);
        } else if (detailsModal) {
          setDetailsModal(null);
        } else if (followUp) {
          onDismissFollowUp();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shotModal, detailsModal, followUp, onDismissFollowUp]);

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
    extra?: {
      customStatId?: string;
      customStatLabel?: string;
      playOutcome?: PlayOutcome;
      overrideCoords?: { x: number; y: number } | null;
      overrideTimestampSec?: number;
      overrideTags?: string[];
      overrideClassifications?: string[];
      keepDraftTags?: boolean;
      clearPendingShot?: boolean;
    }
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      const effectiveSide: TeamSide =
        eventType === 'video_tag' && teamSide === 'neutral' ? 'neutral' : teamSide;
      const effectivePlayer = isTeamOnlySelected ? '' : selectedPlayerId;
      const isShotType =
        eventType === 'shot_made_2' ||
        eventType === 'shot_miss_2' ||
        eventType === 'shot_made_3' ||
        eventType === 'shot_miss_3';

      const coords =
        extra?.overrideCoords !== undefined
          ? extra.overrideCoords
          : pendingShot && isShotType
          ? { x: pendingShot.x, y: pendingShot.y }
          : null;

      const tagsToLog =
        extra?.overrideTags !== undefined ? extra.overrideTags : activeTags;
      const classificationsToLog = isShotType
        ? extra?.overrideClassifications !== undefined
          ? extra.overrideClassifications
          : selectedClassifications
        : [];

      await onLogEvent({
        teamSide: effectiveSide,
        playerId: effectivePlayer,
        isTeamStat: isTeamOnlySelected,
        eventType,
        customStatId: extra?.customStatId,
        customStatLabel: extra?.customStatLabel,
        shotX: coords ? coords.x : -1,
        shotY: coords ? coords.y : -1,
        tags: tagsToLog,
        shotClassifications: classificationsToLog,
        playOutcome: extra?.playOutcome,
        note: noteInput,
        timestampSec: extra?.overrideTimestampSec,
      });

      if (
        (extra?.clearPendingShot || (extra?.overrideCoords === undefined && pendingShot)) &&
        isShotType
      ) {
        onClearPendingShot();
      }
      if (isShotType) {
        if (keepClassifications) {
          if (extra?.overrideClassifications !== undefined) {
            setSelectedClassifications(extra.overrideClassifications);
          }
        } else {
          setSelectedClassifications([]);
        }
      }
      if (extra?.overrideTags !== undefined && extra.keepDraftTags) {
        setActiveTags(extra.overrideTags);
      }
      setNoteInput('');
    } finally {
      setBusy(false);
    }
  };

  const openDetailsOrSubmit = async (params: {
    eventType: EventType;
    customStatId?: string;
    customStatLabel?: string;
    playOutcome?: PlayOutcome;
    coords: { x: number; y: number } | null;
    capturedTime: number;
    clearPendingShotOnSubmit: boolean;
  }) => {
    const isShotType =
      params.eventType === 'shot_made_2' ||
      params.eventType === 'shot_miss_2' ||
      params.eventType === 'shot_made_3' ||
      params.eventType === 'shot_miss_3';
    const supportsPlayTagPrompt =
      params.eventType !== 'video_tag' &&
      params.eventType !== 'ft_made' &&
      params.eventType !== 'ft_miss';

    const needsShotClass = isShotType && selectedClassifications.length === 0;
    const needsPlayTag = supportsPlayTagPrompt && activeTags.length === 0;

    if (needsShotClass || needsPlayTag) {
      setModalCustomTagInput('');
      setDetailsModal({
        eventType: params.eventType,
        customStatId: params.customStatId,
        customStatLabel: params.customStatLabel,
        playOutcome: params.playOutcome,
        coords: params.coords,
        capturedTime: params.capturedTime,
        clearPendingShotOnSubmit: params.clearPendingShotOnSubmit,
        draftClassifications: [...selectedClassifications],
        draftTags: [...activeTags],
        keepTagsAfterSave: activeTags.length > 0,
      });
      return;
    }

    await submitEvent(params.eventType, {
      customStatId: params.customStatId,
      customStatLabel: params.customStatLabel,
      playOutcome: params.playOutcome,
      overrideCoords: params.coords,
      overrideTimestampSec: Math.max(0, Math.round(params.capturedTime)),
      clearPendingShot: params.clearPendingShotOnSubmit,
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
      setShotModal({
        eventType,
        capturedTime: currentTime,
      });
      return;
    }

    await openDetailsOrSubmit({
      eventType,
      customStatId: extra?.customStatId,
      customStatLabel: extra?.customStatLabel,
      playOutcome: extra?.playOutcome,
      coords: isShotType && pendingShot ? { x: pendingShot.x, y: pendingShot.y } : null,
      capturedTime: currentTime,
      clearPendingShotOnSubmit: Boolean(isShotType && pendingShot),
    });
  };

  const handleConfirmShotModal = async (coords: { x: number; y: number } | null) => {
    if (!shotModal || busy) return;
    const target = shotModal;
    setShotModal(null);
    await openDetailsOrSubmit({
      eventType: target.eventType,
      coords,
      capturedTime: target.capturedTime,
      clearPendingShotOnSubmit: false,
    });
  };

  const handleConfirmDetailsModal = async () => {
    if (!detailsModal || busy) return;
    const target = detailsModal;
    setDetailsModal(null);
    await submitEvent(target.eventType, {
      customStatId: target.customStatId,
      customStatLabel: target.customStatLabel,
      playOutcome: target.playOutcome,
      overrideCoords: target.coords,
      overrideTimestampSec: Math.max(0, Math.round(target.capturedTime)),
      overrideTags: target.draftTags,
      overrideClassifications: target.draftClassifications,
      keepDraftTags: target.keepTagsAfterSave,
      clearPendingShot: target.clearPendingShotOnSubmit,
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
        timestampOffsetSec: followUp.kind === 'rebound' ? 1 : 0,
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

  const handleSaveNewShotClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassLabel.trim()) return;
    const created = await onCreateShotClassification({
      group: newClassGroup.trim() || 'Wurfart',
      label: newClassLabel.trim(),
      color: newClassColor,
      sortOrder: (shotClassifications.length + 1) * 10,
    });
    if (created) {
      setSelectedClassifications((prev) =>
        prev.includes(created.label)
          ? prev
          : [...prev, created.label].slice(0, LIMITS.EVENT_SHOT_CLASS_MAX)
      );
      setNewClassLabel('');
      setShowNewShotClass(false);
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
          <div className="flex items-center gap-0.5 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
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
          </div>
        </div>

        {/* Team Side Toggle */}
        <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded-lg border border-slate-800">
          <button
            type="button"
            onClick={() => onTeamSideChange('home')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              teamSide === 'home'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span
              className="inline-block w-2 h-2 rounded-full mr-1.5"
              style={{ backgroundColor: game.homeTeamColor }}
            />
            {game.homeTeamName}
          </button>
          <button
            type="button"
            onClick={() => onTeamSideChange('away')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              teamSide === 'away'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span
              className="inline-block w-2 h-2 rounded-full mr-1.5"
              style={{ backgroundColor: game.awayTeamColor }}
            />
            {game.awayTeamName}
          </button>
          <button
            type="button"
            onClick={() => onTeamSideChange('neutral')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              teamSide === 'neutral'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Allgemein
          </button>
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

      {/* Player Selector */}
      {teamSide !== 'neutral' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              {activeTrackingMode === 'team_only'
                ? 'Teamerfassung aktiv (keine Einzelspieler für dieses Team)'
                : 'Spieler auswählen'}
            </span>
            {activeTrackingMode === 'players' && activePlayers.length === 0 && (
              <span className="text-amber-400">Keine Spieler im Kader hinterlegt</span>
            )}
          </div>
          {activeTrackingMode === 'players' && (
            <div className="flex flex-wrap gap-1.5">
              {activePlayers.map((p) => {
                const selected = selectedPlayerId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPlayerId(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 ${
                      selected
                        ? 'bg-orange-500 border-orange-400 text-white font-semibold'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span
                      className={`font-mono mr-1.5 ${
                        selected ? 'text-orange-100' : 'text-orange-400'
                      }`}
                    >
                      #{p.jerseyNumber || '–'}
                    </span>
                    <span>{p.name}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onSelectPlayerId('__team__')}
                className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 ${
                  selectedPlayerId === '__team__' || !selectedPlayerId
                    ? 'bg-slate-700 border-slate-500 text-white font-medium'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Team-Aktion
              </button>
            </div>
          )}
        </div>
      )}

      {/* Primary Basketball Stat Grid */}
      {teamSide !== 'neutral' && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('shot_made_2')}
              className="py-2 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              2PT +
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('shot_miss_2')}
              className="py-2 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              2PT -
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('shot_made_3')}
              className="py-2 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              3PT +
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('shot_miss_3')}
              className="py-2 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              3PT -
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('ft_made')}
              className="py-2 px-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              FT +
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('ft_miss')}
              className="py-2 px-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 text-xs font-medium transition-colors whitespace-nowrap"
            >
              FT -
            </button>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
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
      )}

      {/* Custom Stats Section */}
      {teamSide !== 'neutral' && (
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
      )}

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

      {/* Shot Chart Position Popup Modal (when 2PT+/2PT-/3PT+/3PT- pressed without pre-selected court location) */}
      {shotModal && (() => {
        const meta = EVENT_TYPE_LABELS[shotModal.eventType];
        const isMade =
          shotModal.eventType === 'shot_made_2' || shotModal.eventType === 'shot_made_3';
        const activePlayer =
          !isTeamOnlySelected && selectedPlayerId
            ? playersById.get(selectedPlayerId)
            : undefined;
        const actorLabel = activePlayer
          ? `#${activePlayer.jerseyNumber || '–'} ${activePlayer.name}`
          : teamSide === 'home'
          ? `${game.homeTeamName} (Team)`
          : `${game.awayTeamName} (Team)`;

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
                      {meta.short} · {meta.label}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-200 font-medium">{actorLabel}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums text-orange-400">
                      {quarter} @ {formatVideoTime(shotModal.capturedTime)}
                    </span>
                    {selectedClassifications.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-sky-300">
                          {selectedClassifications.join(' · ')}
                        </span>
                      </>
                    )}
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
                  Klicke auf das Spielfeld, um den Wurf direkt mit Position zu speichern.
                </p>
                <ShotChart
                  events={shotChartEvents}
                  playersById={playersById}
                  homeColor={game.homeTeamColor}
                  awayColor={game.awayTeamColor}
                  interactive
                  compact
                  onSelectCourtLocation={(x, y) => {
                    void handleConfirmShotModal({ x, y });
                  }}
                />
              </div>

              <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmShotModal(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                >
                  Ohne Position speichern
                </button>
                <button
                  type="button"
                  onClick={() => setShotModal(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Shot Classification & Play Tag Popup Modal (when nothing pre-selected) */}
      {detailsModal && !shotModal && (() => {
        const isShotType =
          detailsModal.eventType === 'shot_made_2' ||
          detailsModal.eventType === 'shot_miss_2' ||
          detailsModal.eventType === 'shot_made_3' ||
          detailsModal.eventType === 'shot_miss_3';
        const meta = EVENT_TYPE_LABELS[detailsModal.eventType];
        const activePlayer =
          !isTeamOnlySelected && selectedPlayerId
            ? playersById.get(selectedPlayerId)
            : undefined;
        const actorLabel = activePlayer
          ? `#${activePlayer.jerseyNumber || '–'} ${activePlayer.name}`
          : teamSide === 'home'
          ? `${game.homeTeamName} (Team)`
          : `${game.awayTeamName} (Team)`;
        const hasAnySelection =
          (isShotType && detailsModal.draftClassifications.length > 0) ||
          detailsModal.draftTags.length > 0;

        const toggleDraftClass = (label: string) => {
          setDetailsModal((prev) => {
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
          setDetailsModal((prev) => {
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
          setDetailsModal((prev) => {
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

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-5"
            onClick={() => setDetailsModal(null)}
          >
            <div
              className={`w-full ${
                isShotType ? 'max-w-2xl' : 'max-w-xl'
              } max-h-[90vh] bg-slate-900 border border-orange-500/50 rounded-2xl overflow-hidden flex flex-col`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-4 py-3.5 border-b border-slate-800 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold font-display text-orange-300">
                    <Tag className="w-4 h-4 shrink-0 text-orange-400" />
                    <span>
                      {isShotType
                        ? 'Wurf-Klassifizierung & Spielzug wählen'
                        : 'Spielzug auswählen'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-medium">
                      {detailsModal.customStatLabel || `${meta.short} · ${meta.label}`}
                    </span>
                    <span>·</span>
                    <span className="text-slate-200 font-medium">{actorLabel}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums text-orange-400">
                      {quarter} @ {formatVideoTime(detailsModal.capturedTime)}
                    </span>
                    {detailsModal.coords && (
                      <>
                        <span>·</span>
                        <span className="text-emerald-300">
                          {getShotZoneLabel(detailsModal.coords.x, detailsModal.coords.y)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsModal(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                  aria-label="Schließen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 overflow-y-auto space-y-4">
                {isShotType && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-sky-400">
                          Wurf-Klassifizierung (Mehrfachauswahl)
                        </span>
                        {detailsModal.draftClassifications.length > 0 && (
                          <span className="text-[11px] font-mono text-orange-400">
                            {detailsModal.draftClassifications.length} aktiv
                          </span>
                        )}
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={keepClassifications}
                          onChange={(e) => setKeepClassifications(e.target.checked)}
                          className="rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-0"
                        />
                        <span>Auswahl behalten</span>
                      </label>
                    </div>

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
                                const active = detailsModal.draftClassifications.includes(
                                  item.label
                                );
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => toggleDraftClass(item.label)}
                                    className={`px-2.5 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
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

                {/* Spielzug / Play Tags */}
                <div
                  className={`space-y-2.5 ${
                    isShotType ? 'pt-3 border-t border-slate-800' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-orange-400">
                        Spielzug / Video-Tag (Mehrfachauswahl)
                      </span>
                      {detailsModal.draftTags.length > 0 && (
                        <span className="text-[11px] font-mono text-orange-300">
                          {detailsModal.draftTags.length} aktiv
                        </span>
                      )}
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={detailsModal.keepTagsAfterSave}
                        onChange={(e) =>
                          setDetailsModal((prev) =>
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
                      const active = detailsModal.draftTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className={`px-3 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-orange-500/20 border-orange-500 text-orange-200 font-medium'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                    {detailsModal.draftTags
                      .filter((t) => !playTags.includes(t))
                      .map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className="px-3 py-1.5 rounded-lg text-xs border bg-orange-500/20 border-orange-500 text-orange-200 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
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
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 whitespace-nowrap shrink-0"
                    >
                      + Spielzug
                    </button>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmDetailsModal()}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    hasAnySelection
                      ? 'bg-orange-500 hover:bg-orange-600 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {hasAnySelection ? 'Speichern' : 'Ohne Angabe speichern'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailsModal(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Follow-Up Prompt Popup Modal (Assist / Rebound / Turnover Reason & Steal / Foul Drawn) */}
      {followUp && !shotModal && !detailsModal && (() => {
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
          followUp.kind === 'rebound'
            ? 'max-w-2xl'
            : followUp.kind === 'steal'
            ? 'max-w-xl'
            : 'max-w-lg';

        const promptTitle =
          followUp.kind === 'assist'
            ? 'Korberfolg! Wer war der Assistgeber?'
            : followUp.kind === 'rebound'
            ? 'Fehlwurf! Wer hat den Rebound geholt?'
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
                {followUp.kind === 'assist' && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-sky-400">
                      Assistgeber auswählen ({followUp.shooterSide === 'home' ? game.homeTeamName : game.awayTeamName})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(followUp.shooterSide === 'home' ? followUpHomePlayers : followUpAwayPlayers)
                        .filter((p) => p.id !== followUp.parentEvent.playerId)
                        .map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleFollowUpPick(followUp.shooterSide, p.id, false, 'assist')
                            }
                            className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-sky-500/20 hover:border-sky-500/60 border border-slate-700 text-xs sm:text-sm text-slate-100 transition-colors whitespace-nowrap shrink-0"
                          >
                            <span className="font-mono text-sky-400 mr-1.5">
                              #{p.jerseyNumber || '–'}
                            </span>
                            <span>{p.name}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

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
                            {oppMode === 'team_only' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleFollowUpPick(oppSide, '', true, 'steal')}
                                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-cyan-500/20 border border-slate-700 text-xs text-slate-100 whitespace-nowrap shrink-0"
                              >
                                Steal {oppName}
                              </button>
                            ) : (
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
                              ))
                            )}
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
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Auswahl speichert direkt (ESC zum Schließen)
                  </span>
                )}
                <button
                  type="button"
                  onClick={onDismissFollowUp}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap ml-auto"
                >
                  {followUp.kind === 'steal' ? 'Fertig / Schließen' : 'Überspringen'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
});

QuickTagger.displayName = 'QuickTagger';
