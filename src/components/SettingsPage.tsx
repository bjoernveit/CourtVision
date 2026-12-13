import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart2,
  Check,
  Crosshair,
  Download,
  Edit3,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomStat,
  CustomStatCategory,
  Game,
  Player,
  ShotClassification,
  Team,
  TrackingMode,
  UserSettings,
} from '../types/basketball';
import {
  DEFAULT_PLAY_TAGS,
  DEFAULT_TURNOVER_REASONS,
  LIMITS,
} from '../lib/validation';
import { TsaThresholdEditor } from './TsaThresholdControls';

interface SettingsPageProps {
  settings: UserSettings;
  shotClassifications: ShotClassification[];
  customStats: CustomStat[];
  players: Player[];
  teams: Team[];
  games: Game[];
  onSaveSettings: (next: Partial<UserSettings>) => Promise<void>;
  onSaveShotClassification: (input: {
    id?: string;
    group: string;
    label: string;
    color: string;
    sortOrder?: number;
  }) => Promise<void>;
  onDeleteShotClassification: (id: string) => Promise<void>;
  onSeedDefaultShotClassifications: () => Promise<void>;
  onSaveCustomStat: (input: {
    id?: string;
    code: string;
    label: string;
    category: CustomStatCategory;
    color: string;
    includeInBoxScore: boolean;
  }) => Promise<void>;
  onDeleteCustomStat: (id: string) => Promise<void>;
}

type SettingsTab = 'shot_class' | 'tags' | 'turnover_reasons' | 'custom_stats' | 'preferences';

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  shotClassifications,
  customStats,
  players,
  teams,
  games,
  onSaveSettings,
  onSaveShotClassification,
  onDeleteShotClassification,
  onSeedDefaultShotClassifications,
  onSaveCustomStat,
  onDeleteCustomStat,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('shot_class');

  // --- Shot Classification form state ---
  const [editingClassId, setEditingClassId] = useState<string | undefined>(undefined);
  const [cGroup, setCGroup] = useState('Wurfart');
  const [cLabel, setCLabel] = useState('');
  const [cColor, setCColor] = useState('#38bdf8');
  const [cSortOrder, setCSortOrder] = useState('100');
  const [seedingDefaults, setSeedingDefaults] = useState(false);

  // --- Play Tags state ---
  const [newTag, setNewTag] = useState('');
  const [editingTagIdx, setEditingTagIdx] = useState<number | null>(null);
  const [editingTagVal, setEditingTagVal] = useState('');
  const [savingTags, setSavingTags] = useState(false);

  // --- Turnover Reasons state ---
  const [newReason, setNewReason] = useState('');
  const [editingReasonIdx, setEditingReasonIdx] = useState<number | null>(null);
  const [editingReasonVal, setEditingReasonVal] = useState('');
  const [savingReasons, setSavingReasons] = useState(false);

  // --- Custom Stat form state ---
  const [editingStatId, setEditingStatId] = useState<string | undefined>(undefined);
  const [sCode, setSCode] = useState('');
  const [sLabel, setSLabel] = useState('');
  const [sCategory, setSCategory] = useState<CustomStatCategory>('positive');
  const [sColor, setSColor] = useState('#38bdf8');
  const [sInBox, setSInBox] = useState(true);

  // --- Video & Workflow Preferences state ---
  const [preRollSec, setPreRollSec] = useState(settings.defaultPreRollSec);
  const [seekStepSec, setSeekStepSec] = useState(settings.seekStepSec);
  const [enableFollowUps, setEnableFollowUps] = useState(settings.enableFollowUpPrompts);
  const [autoKeepClasses, setAutoKeepClasses] = useState(settings.autoKeepShotClassifications);
  const [defaultHomeMode, setDefaultHomeMode] = useState<TrackingMode>(
    settings.defaultHomeTrackingMode
  );
  const [defaultAwayMode, setDefaultAwayMode] = useState<TrackingMode>(
    settings.defaultAwayTrackingMode
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSavedNotice, setPrefsSavedNotice] = useState(false);
  const [tsaSavedNotice, setTsaSavedNotice] = useState(false);

  useEffect(() => {
    setPreRollSec(settings.defaultPreRollSec);
    setSeekStepSec(settings.seekStepSec);
    setEnableFollowUps(settings.enableFollowUpPrompts);
    setAutoKeepClasses(settings.autoKeepShotClassifications);
    setDefaultHomeMode(settings.defaultHomeTrackingMode);
    setDefaultAwayMode(settings.defaultAwayTrackingMode);
  }, [settings]);

  const groupedClassifications = useMemo(() => {
    const map = new Map<string, ShotClassification[]>();
    for (const item of shotClassifications) {
      const grp = item.group.trim() || 'Allgemein';
      const arr = map.get(grp) || [];
      arr.push(item);
      map.set(grp, arr);
    }
    return Array.from(map.entries());
  }, [shotClassifications]);

  const groupSuggestions = useMemo(() => {
    const set = new Set<string>(['Wurfart', 'Verteidigung', 'Entstehung', 'Wurfsituation']);
    for (const item of shotClassifications) {
      if (item.group.trim()) set.add(item.group.trim());
    }
    return Array.from(set);
  }, [shotClassifications]);

  // Shot Classification handlers
  const resetClassForm = () => {
    setEditingClassId(undefined);
    setCLabel('');
    setCSortOrder('100');
  };

  const handleClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cLabel.trim()) return;
    await onSaveShotClassification({
      id: editingClassId,
      group: cGroup.trim() || 'Allgemein',
      label: cLabel.trim(),
      color: cColor,
      sortOrder: Number(cSortOrder) || 100,
    });
    resetClassForm();
  };

  // Play Tag handlers
  const persistTags = async (nextTags: string[]) => {
    setSavingTags(true);
    try {
      await onSaveSettings({ playTags: nextTags });
    } finally {
      setSavingTags(false);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTag.trim().slice(0, LIMITS.PLAY_TAG_LENGTH_MAX);
    if (!clean) return;
    if (settings.playTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setNewTag('');
      return;
    }
    const next = [...settings.playTags, clean].slice(0, LIMITS.PLAY_TAGS_MAX);
    setNewTag('');
    await persistTags(next);
  };

  const handleSaveEditedTag = async (idx: number) => {
    const clean = editingTagVal.trim().slice(0, LIMITS.PLAY_TAG_LENGTH_MAX);
    if (!clean) return;
    const duplicate = settings.playTags.some(
      (t, i) => i !== idx && t.toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) return;
    const next = settings.playTags.map((t, i) => (i === idx ? clean : t));
    setEditingTagIdx(null);
    setEditingTagVal('');
    await persistTags(next);
  };

  const handleMoveTag = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= settings.playTags.length) return;
    const next = [...settings.playTags];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    await persistTags(next);
  };

  const handleDeleteTag = async (idx: number) => {
    const next = settings.playTags.filter((_, i) => i !== idx);
    if (editingTagIdx === idx) {
      setEditingTagIdx(null);
    }
    await persistTags(next);
  };

  const handleMergeDefaultTags = async () => {
    const existing = new Set(settings.playTags.map((t) => t.toLowerCase()));
    const additions = DEFAULT_PLAY_TAGS.filter((t) => !existing.has(t.toLowerCase()));
    if (additions.length === 0) return;
    await persistTags([...settings.playTags, ...additions].slice(0, LIMITS.PLAY_TAGS_MAX));
  };

  // Turnover Reason handlers
  const persistReasons = async (nextReasons: string[]) => {
    setSavingReasons(true);
    try {
      await onSaveSettings({ turnoverReasons: nextReasons });
    } finally {
      setSavingReasons(false);
    }
  };

  const handleAddReason = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newReason.trim().slice(0, LIMITS.TURNOVER_REASON_LENGTH_MAX);
    if (!clean) return;
    if (settings.turnoverReasons.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      setNewReason('');
      return;
    }
    const next = [...settings.turnoverReasons, clean].slice(0, LIMITS.TURNOVER_REASONS_MAX);
    setNewReason('');
    await persistReasons(next);
  };

  const handleSaveEditedReason = async (idx: number) => {
    const clean = editingReasonVal.trim().slice(0, LIMITS.TURNOVER_REASON_LENGTH_MAX);
    if (!clean) return;
    const duplicate = settings.turnoverReasons.some(
      (r, i) => i !== idx && r.toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) return;
    const next = settings.turnoverReasons.map((r, i) => (i === idx ? clean : r));
    setEditingReasonIdx(null);
    setEditingReasonVal('');
    await persistReasons(next);
  };

  const handleMoveReason = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= settings.turnoverReasons.length) return;
    const next = [...settings.turnoverReasons];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    await persistReasons(next);
  };

  const handleDeleteReason = async (idx: number) => {
    const next = settings.turnoverReasons.filter((_, i) => i !== idx);
    if (editingReasonIdx === idx) {
      setEditingReasonIdx(null);
    }
    await persistReasons(next);
  };

  const handleMergeDefaultReasons = async () => {
    const existing = new Set(settings.turnoverReasons.map((r) => r.toLowerCase()));
    const additions = DEFAULT_TURNOVER_REASONS.filter((r) => !existing.has(r.toLowerCase()));
    if (additions.length === 0) return;
    await persistReasons(
      [...settings.turnoverReasons, ...additions].slice(0, LIMITS.TURNOVER_REASONS_MAX)
    );
  };

  // Custom Stat handlers
  const resetStatForm = () => {
    setEditingStatId(undefined);
    setSCode('');
    setSLabel('');
    setSCategory('positive');
    setSColor('#38bdf8');
    setSInBox(true);
  };

  const handleStatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sLabel.trim()) return;
    await onSaveCustomStat({
      id: editingStatId,
      code: sCode.trim() || sLabel.trim().slice(0, 5),
      label: sLabel.trim(),
      category: sCategory,
      color: sColor,
      includeInBoxScore: sInBox,
    });
    resetStatForm();
  };

  // Preferences handler
  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefsSavedNotice(false);
    try {
      await onSaveSettings({
        defaultPreRollSec: preRollSec,
        seekStepSec,
        enableFollowUpPrompts: enableFollowUps,
        autoKeepShotClassifications: autoKeepClasses,
        defaultHomeTrackingMode: defaultHomeMode,
        defaultAwayTrackingMode: defaultAwayMode,
      });
      setPrefsSavedNotice(true);
      window.setTimeout(() => setPrefsSavedNotice(false), 2500);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleExportWorkspaceBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings,
      shotClassifications,
      customStats,
      players,
      teams,
      games,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `courtlens-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-100">
            Einstellungen
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Konfiguriere Wurf-Klassifizierungen, Spielzug-Tags, PKT/TSA-Schwellwerte, eigene Statistiken und Video-Voreinstellungen zentral.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab('shot_class')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'shot_class'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Klassifizierungen ({shotClassifications.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tags')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'tags'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Spielzug-Tags ({settings.playTags.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('turnover_reasons')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'turnover_reasons'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Turnover-Gründe ({settings.turnoverReasons.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('custom_stats')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'custom_stats'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span>Eigene Statistiken ({customStats.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preferences')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'preferences'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Video, Effizienz &amp; Workflow</span>
          </button>
        </div>
      </div>

      {/* TAB 1: SHOT CLASSIFICATIONS */}
      {activeTab === 'shot_class' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleClassSubmit}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold font-display text-slate-100">
              {editingClassId ? 'Wurf-Merkmal bearbeiten' : 'Neues Wurf-Merkmal anlegen'}
            </h2>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Gruppe / Dimension</label>
              <input
                type="text"
                list="settings-shot-class-groups"
                value={cGroup}
                onChange={(e) => setCGroup(e.target.value)}
                placeholder="z.B. Wurfart, Verteidigung, Entstehung"
                maxLength={40}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
              <datalist id="settings-shot-class-groups">
                {groupSuggestions.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Bezeichnung *</label>
              <input
                type="text"
                required
                value={cLabel}
                onChange={(e) => setCLabel(e.target.value)}
                placeholder="z.B. Catch & Shoot, Contested, Fadeaway"
                maxLength={50}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Reihenfolge</label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={cSortOrder}
                  onChange={(e) => setCSortOrder(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Farbe</label>
                <input
                  type="color"
                  value={cColor}
                  onChange={(e) => setCColor(e.target.value)}
                  className="w-full h-9 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer p-1"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingClassId ? 'Aktualisieren' : 'Merkmal speichern'}</span>
              </button>
              {editingClassId && (
                <button
                  type="button"
                  onClick={resetClassForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs whitespace-nowrap"
                >
                  Abbrechen
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={seedingDefaults}
                onClick={async () => {
                  setSeedingDefaults(true);
                  try {
                    await onSeedDefaultShotClassifications();
                  } finally {
                    setSeedingDefaults(false);
                  }
                }}
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                <span>
                  {seedingDefaults ? 'Lade Vorlagen...' : 'Standard-Vorlagen hinzufügen'}
                </span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {groupedClassifications.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
                Noch keine Wurf-Klassifizierungen definiert. Lege links eigene Merkmale an oder lade die Standard-Vorlagen.
              </div>
            ) : (
              groupedClassifications.map(([groupName, items]) => (
                <div
                  key={groupName}
                  className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-semibold font-display text-slate-200">
                      {groupName}
                    </h3>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {items.length} Merkmale
                    </span>
                  </div>
                  <div className="divide-y divide-slate-800/70">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="text-slate-100 font-medium truncate">
                            {item.label}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500">
                            #{item.sortOrder}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingClassId(item.id);
                              setCGroup(item.group);
                              setCLabel(item.label);
                              setCColor(item.color);
                              setCSortOrder(String(item.sortOrder));
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                            title="Bearbeiten"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteShotClassification(item.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                            title="Löschen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PLAY & VIDEO TAGS */}
      {activeTab === 'tags' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleAddTag}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Spielzug- &amp; Video-Tag anlegen
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {settings.playTags.length}/{LIMITS.PLAY_TAGS_MAX}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Tag-Bezeichnung *</label>
              <input
                type="text"
                required
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="z.B. Horns, Spain PnR, Closeout-Fehler"
                maxLength={LIMITS.PLAY_TAG_LENGTH_MAX}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>

            <button
              type="submit"
              disabled={savingTags || settings.playTags.length >= LIMITS.PLAY_TAGS_MAX}
              className="w-full py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tag hinzufügen</span>
            </button>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <button
                type="button"
                disabled={savingTags}
                onClick={handleMergeDefaultTags}
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                <span>Standard-Tags ergänzen</span>
              </button>
              <button
                type="button"
                disabled={savingTags}
                onClick={() => persistTags([...DEFAULT_PLAY_TAGS])}
                className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 text-xs inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Auf Standard zurücksetzen</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold font-display text-slate-200">
                Schnellauswahl-Tags im Video-Tagger
              </h3>
              <span className="text-[11px] text-slate-500">
                Reihenfolge gilt direkt für die Live-Analyse
              </span>
            </div>

            {settings.playTags.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Keine Schnellauswahl-Tags hinterlegt. Füge links neue Tags hinzu oder ergänze die Standard-Tags.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {settings.playTags.map((tag, idx) => {
                  const isEditing = editingTagIdx === idx;
                  return (
                    <div
                      key={`${tag}_${idx}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      {isEditing ? (
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={editingTagVal}
                            onChange={(e) => setEditingTagVal(e.target.value)}
                            maxLength={LIMITS.PLAY_TAG_LENGTH_MAX}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveEditedTag(idx);
                              } else if (e.key === 'Escape') {
                                setEditingTagIdx(null);
                              }
                            }}
                            className="flex-1 bg-slate-950 border border-orange-500 rounded-md px-2.5 py-1 text-xs text-slate-100 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedTag(idx)}
                            className="p-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white"
                            title="Speichern"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTagIdx(null)}
                            className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300"
                            title="Abbrechen"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono tabular-nums text-[11px] text-slate-500 w-5">
                              {idx + 1}.
                            </span>
                            <span className="text-slate-100 font-medium truncate">{tag}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0 || savingTags}
                              onClick={() => handleMoveTag(idx, -1)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
                              title="Nach oben"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === settings.playTags.length - 1 || savingTags}
                              onClick={() => handleMoveTag(idx, 1)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
                              title="Nach unten"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTagIdx(idx);
                                setEditingTagVal(tag);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                              title="Umbenennen"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={savingTags}
                              onClick={() => handleDeleteTag(idx)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                              title="Entfernen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2B: TURNOVER REASONS */}
      {activeTab === 'turnover_reasons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleAddReason}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Turnover-Grund anlegen
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {settings.turnoverReasons.length}/{LIMITS.TURNOVER_REASONS_MAX}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Bezeichnung *</label>
              <input
                type="text"
                required
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                placeholder="z.B. Fehlpass, Schrittfehler, Offensiv-Foul"
                maxLength={LIMITS.TURNOVER_REASON_LENGTH_MAX}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>

            <button
              type="submit"
              disabled={
                savingReasons || settings.turnoverReasons.length >= LIMITS.TURNOVER_REASONS_MAX
              }
              className="w-full py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Grund hinzufügen</span>
            </button>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <button
                type="button"
                disabled={savingReasons}
                onClick={handleMergeDefaultReasons}
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                <span>Standard-Gründe ergänzen</span>
              </button>
              <button
                type="button"
                disabled={savingReasons}
                onClick={() => persistReasons([...DEFAULT_TURNOVER_REASONS])}
                className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 text-xs inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Auf Standard zurücksetzen</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold font-display text-slate-200">
                Abgefragte Turnover-Gründe bei Erfassung
              </h3>
              <span className="text-[11px] text-slate-500">
                Wird nach jedem Turnover direkt abgefragt
              </span>
            </div>

            {settings.turnoverReasons.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Keine Turnover-Gründe hinterlegt. Füge links neue Gründe hinzu oder ergänze die Standard-Gründe.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {settings.turnoverReasons.map((reason, idx) => {
                  const isEditing = editingReasonIdx === idx;
                  return (
                    <div
                      key={`${reason}_${idx}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      {isEditing ? (
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={editingReasonVal}
                            onChange={(e) => setEditingReasonVal(e.target.value)}
                            maxLength={LIMITS.TURNOVER_REASON_LENGTH_MAX}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveEditedReason(idx);
                              } else if (e.key === 'Escape') {
                                setEditingReasonIdx(null);
                              }
                            }}
                            className="flex-1 bg-slate-950 border border-orange-500 rounded-md px-2.5 py-1 text-xs text-slate-100 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedReason(idx)}
                            className="p-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white"
                            title="Speichern"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingReasonIdx(null)}
                            className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300"
                            title="Abbrechen"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono tabular-nums text-[11px] text-slate-500 w-5">
                              {idx + 1}.
                            </span>
                            <span className="text-slate-100 font-medium truncate">{reason}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0 || savingReasons}
                              onClick={() => handleMoveReason(idx, -1)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
                              title="Nach oben"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={
                                idx === settings.turnoverReasons.length - 1 || savingReasons
                              }
                              onClick={() => handleMoveReason(idx, 1)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-30"
                              title="Nach unten"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingReasonIdx(idx);
                                setEditingReasonVal(reason);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                              title="Umbenennen"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={savingReasons}
                              onClick={() => handleDeleteReason(idx)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                              title="Entfernen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOM STATS */}
      {activeTab === 'custom_stats' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleStatSubmit}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold font-display text-slate-100">
              {editingStatId ? 'Statistik bearbeiten' : 'Eigene Statistik definieren'}
            </h2>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Kürzel *</label>
                <input
                  type="text"
                  required
                  value={sCode}
                  onChange={(e) => setSCode(e.target.value)}
                  placeholder="DEFL"
                  maxLength={12}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono uppercase text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Bezeichnung *</label>
                <input
                  type="text"
                  required
                  value={sLabel}
                  onChange={(e) => setSLabel(e.target.value)}
                  placeholder="z.B. Deflection / Screen Assist"
                  maxLength={60}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 items-end">
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Kategorie</label>
                <select
                  value={sCategory}
                  onChange={(e) => setSCategory(e.target.value as CustomStatCategory)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                >
                  <option value="positive">Positiv</option>
                  <option value="tactical">Taktisch</option>
                  <option value="negative">Negativ</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Farbe</label>
                <input
                  type="color"
                  value={sColor}
                  onChange={(e) => setSColor(e.target.value)}
                  className="w-full h-9 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer p-1"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sInBox}
                onChange={(e) => setSInBox(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-0"
              />
              <span>Als Spalte im Box Score anzeigen</span>
            </label>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingStatId ? 'Aktualisieren' : 'Statistik speichern'}</span>
              </button>
              {editingStatId && (
                <button
                  type="button"
                  onClick={resetStatForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs whitespace-nowrap"
                >
                  Abbrechen
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800/70">
            {customStats.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Noch keine eigenen Statistiken definiert (z.B. Box Out, Hustle Play, Charge Drawn, Screen Assist).
              </div>
            ) : (
              customStats.map((cs) => (
                <div
                  key={cs.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cs.color }}
                    />
                    <span className="font-mono font-semibold text-slate-200 w-16">
                      {cs.code}
                    </span>
                    <span className="text-slate-100 font-medium truncate">{cs.label}</span>
                    <span className="text-slate-500">
                      · {cs.category === 'positive' ? 'Positiv' : cs.category === 'negative' ? 'Negativ' : 'Taktisch'}
                      {cs.includeInBoxScore ? ' · Box Score' : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStatId(cs.id);
                        setSCode(cs.code);
                        setSLabel(cs.label);
                        setSCategory(cs.category);
                        setSColor(cs.color);
                        setSInBox(cs.includeInBoxScore);
                      }}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                      title="Bearbeiten"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomStat(cs.id)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                      title="Löschen"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: VIDEO, WORKFLOW & EXPORT */}
      {activeTab === 'preferences' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 space-y-5">
            <form
              onSubmit={handleSavePreferences}
              className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5"
            >
            <div className="space-y-4">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Video-Steuerung &amp; Zeitleiste
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs text-slate-300 font-medium">
                    Standard Pre-Roll bei Clip-Sprung
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Wie viele Sekunden vor dem markierten Ereignis soll das Video starten?
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {[0, 2, 5, 10, 15].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setPreRollSec(sec)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-mono transition-colors ${
                          preRollSec === sec
                            ? 'bg-orange-500 text-white font-semibold'
                            : 'bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                    <input
                      type="number"
                      min={0}
                      max={15}
                      value={preRollSec}
                      onChange={(e) => setPreRollSec(Math.max(0, Math.min(15, Number(e.target.value) || 0)))}
                      className="w-16 bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs text-slate-300 font-medium">
                    Pfeiltasten-Sprungschritt (← / →)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Sekundenschritt beim Vor- und Zurückspulen per Tastatur.
                  </p>
                  <div className="flex items-center gap-2">
                    {[2, 5, 10, 15].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setSeekStepSec(sec)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-mono transition-colors ${
                          seekStepSec === sec
                            ? 'bg-orange-500 text-white font-semibold'
                            : 'bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={seekStepSec}
                      onChange={(e) => setSeekStepSec(Math.max(1, Math.min(30, Number(e.target.value) || 5)))}
                      className="w-16 bg-slate-950 border border-slate-800 rounded-md px-2 py-1.5 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-3">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Erfassungs-Workflow
              </h2>

              <label className="flex items-start gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableFollowUps}
                  onChange={(e) => setEnableFollowUps(e.target.checked)}
                  className="mt-0.5 rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-slate-100">
                    Geführte Nachfrage-Assistenten aktivieren
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Fragt nach einem Korberfolg automatisch nach dem Assistgeber, nach einem Fehlwurf nach dem Rebound und nach einem Turnover nach dem Steal.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoKeepClasses}
                  onChange={(e) => setAutoKeepClasses(e.target.checked)}
                  className="mt-0.5 rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-slate-100">
                    Wurf-Klassifizierung nach dem Wurf standardmäßig beibehalten
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Aktiviert beim Öffnen eines Spiels automatisch &bdquo;Auswahl behalten&ldquo; für aufeinanderfolgende Würfe derselben Kategorie.
                  </div>
                </div>
              </label>
            </div>

            <div className="pt-4 border-t border-slate-800 space-y-3">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Standard-Erfassungsmodus für neue Spiele
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">
                    Heimteam Standard
                  </label>
                  <select
                    value={defaultHomeMode}
                    onChange={(e) => setDefaultHomeMode(e.target.value as TrackingMode)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                  >
                    <option value="players">Einzelspieler erfassen</option>
                    <option value="team_only">Nur als Team erfassen</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">
                    Auswärtsteam Standard
                  </label>
                  <select
                    value={defaultAwayMode}
                    onChange={(e) => setDefaultAwayMode(e.target.value as TrackingMode)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                  >
                    <option value="players">Einzelspieler erfassen</option>
                    <option value="team_only">Nur als Team erfassen</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-emerald-400">
                {prefsSavedNotice && 'Einstellungen gespeichert.'}
              </div>
              <button
                type="submit"
                disabled={savingPrefs}
                className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{savingPrefs ? 'Speichere...' : 'Einstellungen speichern'}</span>
              </button>
            </div>
            </form>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold font-display text-slate-100">
                    PKT/TSA Effizienz-Stufen &amp; Farbschwellen
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Lege fest, ab welchen Werten für Punkte pro TSA (PTS / (FGA + 0,44 × FTA)) welche der 4 Farben in Boxscores, Saison-Statistik und Spielerseite verwendet wird.
                  </p>
                </div>
                {tsaSavedNotice && (
                  <span className="text-xs text-emerald-400">
                    Schwellwerte gespeichert.
                  </span>
                )}
              </div>

              <TsaThresholdEditor
                thresholds={settings.ptsPerTsaThresholds}
                colors={settings.ptsPerTsaColors}
                onSave={async (ptsPerTsaThresholds, ptsPerTsaColors) => {
                  await onSaveSettings({ ptsPerTsaThresholds, ptsPerTsaColors });
                  setTsaSavedNotice(true);
                  window.setTimeout(() => setTsaSavedNotice(false), 2500);
                }}
              />
            </div>
          </div>

          <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Datensicherung &amp; Export
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Lade deine Stammdaten, Teams, Spiele, Klassifizierungen, Tags und Einstellungen als JSON-Backup herunter.
              </p>
            </div>

            <div className="text-xs text-slate-400 space-y-1 font-mono tabular-nums border-t border-b border-slate-800 py-3">
              <div className="flex justify-between">
                <span>Spiele</span>
                <span className="text-slate-200">{games.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Spieler</span>
                <span className="text-slate-200">{players.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Teams</span>
                <span className="text-slate-200">{teams.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Klassifizierungen</span>
                <span className="text-slate-200">{shotClassifications.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Spielzug-Tags</span>
                <span className="text-slate-200">{settings.playTags.length}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportWorkspaceBackup}
              className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-orange-400" />
              <span>Workspace-Backup exportieren</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
