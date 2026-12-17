import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Edit3, Users, Shield, BarChart2, Check, Crosshair, Sparkles, Sliders, KeyRound, UserCheck, Lock, Unlock } from 'lucide-react';
import type {
  CustomStat,
  CustomStatCategory,
  Player,
  PlayerAccessGrant,
  PlayerAccessStatus,
  PlayerPosition,
  ShotClassification,
  Team,
  WorkspaceRole,
} from '../types/basketball';
import {
  formatLoginIdentifierForDisplay,
  isQuizLocalEmail,
  normalizeQuizLoginIdentifier,
} from '../lib/firebase';

interface RosterManagerProps {
  players: Player[];
  teams: Team[];
  customStats: CustomStat[];
  shotClassifications: ShotClassification[];
  onSavePlayer: (input: {
    id?: string;
    name: string;
    jerseyNumber: string;
    position: PlayerPosition;
    heightCm: number;
    notes: string;
    isActive: boolean;
  }) => Promise<void>;
  onDeletePlayer: (id: string) => Promise<void>;
  onSaveTeam: (input: {
    id?: string;
    name: string;
    shortName: string;
    color: string;
    season: string;
    playerIds: string[];
  }) => Promise<void>;
  onDeleteTeam: (id: string) => Promise<void>;
  onSaveCustomStat: (input: {
    id?: string;
    code: string;
    label: string;
    category: CustomStatCategory;
    color: string;
    includeInBoxScore: boolean;
  }) => Promise<void>;
  onDeleteCustomStat: (id: string) => Promise<void>;
  onSaveShotClassification: (input: {
    id?: string;
    group: string;
    label: string;
    color: string;
    sortOrder?: number;
  }) => Promise<void>;
  onDeleteShotClassification: (id: string) => Promise<void>;
  onSeedDefaultShotClassifications: () => Promise<void>;
  currentUserRole: WorkspaceRole;
  assignedTeamIds: string[];
  playerAccessList: PlayerAccessGrant[];
  onSavePlayerAccess: (input: {
    id?: string;
    email: string;
    playerId: string;
    playerName: string;
    role: WorkspaceRole;
    teamIds: string[];
    canTrackStats: boolean;
    status?: PlayerAccessStatus;
  }) => Promise<void>;
  onTogglePlayerAccessStatus: (accessId: string, status: PlayerAccessStatus) => Promise<void>;
  onTogglePlayerStatPermission: (accessId: string, canTrackStats: boolean) => Promise<void>;
  onDeletePlayerAccess: (accessId: string) => Promise<void>;
  onOpenSettings?: () => void;
  onOpenPlayer?: (playerId: string) => void;
}

const POSITIONS: PlayerPosition[] = ['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', ''];

export const RosterManager: React.FC<RosterManagerProps> = ({
  players,
  teams,
  customStats,
  shotClassifications,
  onSavePlayer,
  onDeletePlayer,
  onSaveTeam,
  onDeleteTeam,
  onSaveCustomStat,
  onDeleteCustomStat,
  onSaveShotClassification,
  onDeleteShotClassification,
  onSeedDefaultShotClassifications,
  currentUserRole,
  assignedTeamIds,
  playerAccessList,
  onSavePlayerAccess,
  onTogglePlayerAccessStatus,
  onTogglePlayerStatPermission,
  onDeletePlayerAccess,
  onOpenSettings,
  onOpenPlayer,
}) => {
  const isAdmin = currentUserRole === 'admin';
  const [subTab, setSubTab] = useState<'players' | 'teams' | 'custom_stats' | 'shot_class' | 'access'>('players');

  // Player form state
  const [editingPlayerId, setEditingPlayerId] = useState<string | undefined>(undefined);
  const [pName, setPName] = useState('');
  const [pJersey, setPJersey] = useState('');
  const [pPos, setPPos] = useState<PlayerPosition>('PG');
  const [pHeight, setPHeight] = useState<string>('');
  const [pNotes, setPNotes] = useState('');
  const [pActive, setPActive] = useState(true);

  // Team form state
  const [editingTeamId, setEditingTeamId] = useState<string | undefined>(undefined);
  const [tName, setTName] = useState('');
  const [tShort, setTShort] = useState('');
  const [tColor, setTColor] = useState('#f97316');
  const [tSeason, setTSeason] = useState('2026/27');
  const [tPlayerIds, setTPlayerIds] = useState<string[]>([]);

  // Custom Stat form state
  const [editingStatId, setEditingStatId] = useState<string | undefined>(undefined);
  const [sCode, setSCode] = useState('');
  const [sLabel, setSLabel] = useState('');
  const [sCategory, setSCategory] = useState<CustomStatCategory>('positive');
  const [sColor, setSColor] = useState('#38bdf8');
  const [sInBox, setSInBox] = useState(true);

  // Shot Classification form state
  const [editingClassId, setEditingClassId] = useState<string | undefined>(undefined);
  const [cGroup, setCGroup] = useState('Wurfart');
  const [cLabel, setCLabel] = useState('');
  const [cColor, setCColor] = useState('#38bdf8');
  const [cSortOrder, setCSortOrder] = useState('100');
  const [seedingDefaults, setSeedingDefaults] = useState(false);

  // User & Role Access form state
  const [editingAccessId, setEditingAccessId] = useState<string | undefined>(undefined);
  const [aEmail, setAEmail] = useState('');
  const [aRole, setARole] = useState<WorkspaceRole>('player');
  const [aTeamIds, setATeamIds] = useState<string[]>(() =>
    !isAdmin && assignedTeamIds.length > 0 ? [assignedTeamIds[0]] : []
  );
  const [aPlayerId, setAPlayerId] = useState('');
  const [aCanTrackStats, setACanTrackStats] = useState(false);
  const [aStatus, setAStatus] = useState<PlayerAccessStatus>('active');
  const [aError, setAError] = useState<string | null>(null);
  const [aSaving, setASaving] = useState(false);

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

  const resetPlayerForm = () => {
    setEditingPlayerId(undefined);
    setPName('');
    setPJersey('');
    setPPos('PG');
    setPHeight('');
    setPNotes('');
    setPActive(true);
  };

  const resetTeamForm = () => {
    setEditingTeamId(undefined);
    setTName('');
    setTShort('');
    setTColor('#f97316');
    setTSeason('2026/27');
    setTPlayerIds([]);
  };

  const resetStatForm = () => {
    setEditingStatId(undefined);
    setSCode('');
    setSLabel('');
    setSCategory('positive');
    setSColor('#38bdf8');
    setSInBox(true);
  };

  const resetClassForm = () => {
    setEditingClassId(undefined);
    setCLabel('');
    setCSortOrder('100');
  };

  const resetAccessForm = () => {
    setEditingAccessId(undefined);
    setAEmail('');
    setARole('player');
    setATeamIds(!isAdmin && assignedTeamIds.length > 0 ? [assignedTeamIds[0]] : []);
    setAPlayerId('');
    setACanTrackStats(false);
    setAStatus('active');
    setAError(null);
  };

  const handlePlayerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    await onSavePlayer({
      id: editingPlayerId,
      name: pName.trim(),
      jerseyNumber: pJersey.trim(),
      position: pPos,
      heightCm: Number(pHeight) || 0,
      notes: pNotes.trim(),
      isActive: pActive,
    });
    resetPlayerForm();
  };

  const handleTeamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tName.trim()) return;
    await onSaveTeam({
      id: editingTeamId,
      name: tName.trim(),
      shortName: tShort.trim() || tName.trim().slice(0, 3).toUpperCase(),
      color: tColor,
      season: tSeason.trim(),
      playerIds: tPlayerIds,
    });
    resetTeamForm();
  };

  const handleStatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sLabel.trim()) return;
    await onSaveCustomStat({
      id: editingStatId,
      code: sCode.trim() || sLabel.trim().slice(0, 5).toUpperCase(),
      label: sLabel.trim(),
      category: sCategory,
      color: sColor,
      includeInBoxScore: sInBox,
    });
    resetStatForm();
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

  const handleAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAError(null);
    const normalizedEmail = normalizeQuizLoginIdentifier(aEmail);
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setAError('Bitte gib einen gültigen Quiz-App Benutzernamen oder eine gültige E-Mail-Adresse ein.');
      return;
    }
    const effectiveRole: WorkspaceRole = isAdmin ? aRole : 'player';
    if (effectiveRole === 'coach' && aTeamIds.length === 0) {
      setAError('Bitte weise dem Coach mindestens ein Team zu.');
      return;
    }
    const scopedTeamIds = isAdmin
      ? aTeamIds
      : aTeamIds.filter((id) => assignedTeamIds.includes(id));

    const linkedPlayer = players.find((p) => p.id === aPlayerId);
    setASaving(true);
    try {
      await onSavePlayerAccess({
        id: editingAccessId,
        email: normalizedEmail,
        playerId: linkedPlayer ? linkedPlayer.id : '',
        playerName: linkedPlayer ? linkedPlayer.name : '',
        role: effectiveRole,
        teamIds: effectiveRole === 'admin' ? [] : scopedTeamIds,
        canTrackStats: effectiveRole === 'player' ? aCanTrackStats : true,
        status: aStatus,
      });
      resetAccessForm();
    } catch (err) {
      setAError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setASaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-100">
            Zentrale Spieler-, Team- & Statistikverwaltung
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Verwalte deinen Spielerpool zentral, weise Spieler beliebig vielen Teams zu und definiere eigene Statistiken.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('players')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'players'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Spieler ({players.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('teams')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'teams'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Teams ({teams.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('custom_stats')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'custom_stats'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span>Eigene Statistiken ({customStats.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('shot_class')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'shot_class'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Wurf-Klassifizierung ({shotClassifications.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('access')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subTab === 'access'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Benutzer &amp; Rollen ({playerAccessList.filter((a) => a.status === 'active').length})</span>
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
              title="Alle Einstellungen (Tags, Klassifizierungen, Video)"
            >
              <Sliders className="w-3.5 h-3.5 text-orange-400" />
              <span>Einstellungen</span>
            </button>
          )}
        </div>
      </div>

      {/* PLAYERS TAB */}
      {subTab === 'players' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handlePlayerSubmit}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold font-display text-slate-100">
              {editingPlayerId ? 'Spieler bearbeiten' : 'Neuen Spieler anlegen'}
            </h2>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Name *</label>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="z.B. Lukas Weber"
                maxLength={80}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Trikot-Nr.</label>
                <input
                  type="text"
                  value={pJersey}
                  onChange={(e) => setPJersey(e.target.value)}
                  placeholder="23"
                  maxLength={6}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Position</label>
                <select
                  value={pPos}
                  onChange={(e) => setPPos(e.target.value as PlayerPosition)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                >
                  {POSITIONS.map((pos) => (
                    <option key={pos || 'none'} value={pos}>
                      {pos || '–'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Größe (cm)</label>
                <input
                  type="number"
                  min={0}
                  max={260}
                  value={pHeight}
                  onChange={(e) => setPHeight(e.target.value)}
                  placeholder="192"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Scouting-Notiz</label>
              <textarea
                rows={2}
                value={pNotes}
                onChange={(e) => setPNotes(e.target.value)}
                maxLength={300}
                placeholder="Stärken, Rolle, Hinweise..."
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={pActive}
                onChange={(e) => setPActive(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-orange-500 focus:ring-0"
              />
              <span>Spieler ist aktiv</span>
            </label>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingPlayerId ? 'Aktualisieren' : 'Spieler speichern'}</span>
              </button>
              {editingPlayerId && (
                <button
                  type="button"
                  onClick={resetPlayerForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                >
                  Abbrechen
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] text-slate-400">
                    <th className="py-2.5 px-3 font-mono">#</th>
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3">Pos</th>
                    <th className="py-2.5 px-3 text-right font-mono">Größe</th>
                    <th className="py-2.5 px-3">Teams</th>
                    <th className="py-2.5 px-3 text-right">Aktionen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {players.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                        Noch keine Spieler erfasst. Lege links deinen ersten Spieler an.
                      </td>
                    </tr>
                  ) : (
                    players.map((p) => {
                      const assignedTeams = teams.filter((t) => t.playerIds.includes(p.id));
                      return (
                        <tr key={p.id} className="hover:bg-slate-800/35 text-xs">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-orange-400 font-semibold">
                            {p.jerseyNumber || '–'}
                          </td>
                          <td className="py-2.5 px-3">
                            {onOpenPlayer ? (
                              <button
                                type="button"
                                onClick={() => onOpenPlayer(p.id)}
                                className="text-left group cursor-pointer"
                                title="Spielerseite & Statistiken öffnen"
                              >
                                <div className="font-medium text-slate-100 group-hover:text-orange-400 underline-offset-2 group-hover:underline">
                                  {p.name}
                                </div>
                                {p.notes && (
                                  <div className="text-[11px] text-slate-400 truncate max-w-xs">
                                    {p.notes}
                                  </div>
                                )}
                              </button>
                            ) : (
                              <>
                                <div className="font-medium text-slate-100">{p.name}</div>
                                {p.notes && (
                                  <div className="text-[11px] text-slate-400 truncate max-w-xs">
                                    {p.notes}
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-300">
                            {p.position || '–'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                            {p.heightCm > 0 ? `${p.heightCm} cm` : '–'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400">
                            {assignedTeams.length > 0
                              ? assignedTeams.map((t) => t.shortName).join(' · ')
                              : 'Nicht zugewiesen'}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {onOpenPlayer && (
                              <button
                                type="button"
                                onClick={() => onOpenPlayer(p.id)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-orange-400 hover:bg-slate-800"
                                title="Spielerseite öffnen"
                              >
                                <BarChart2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPlayerId(p.id);
                                setPName(p.name);
                                setPJersey(p.jerseyNumber);
                                setPPos(p.position);
                                setPHeight(p.heightCm ? String(p.heightCm) : '');
                                setPNotes(p.notes);
                                setPActive(p.isActive);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                              title="Bearbeiten"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => onDeletePlayer(p.id)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                                title="Löschen"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TEAMS TAB */}
      {subTab === 'teams' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {isAdmin || editingTeamId ? (
          <form
            onSubmit={handleTeamSubmit}
            className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold font-display text-slate-100">
              {editingTeamId ? 'Team bearbeiten' : 'Neues Team anlegen'}
            </h2>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Teamname *</label>
                <input
                  type="text"
                  required
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  placeholder="z.B. TSV Eagles Herren 1"
                  maxLength={80}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Kürzel</label>
                <input
                  type="text"
                  value={tShort}
                  onChange={(e) => setTShort(e.target.value)}
                  placeholder="EAG"
                  maxLength={8}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs font-mono uppercase text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 items-end">
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Saison / Liga</label>
                <input
                  type="text"
                  value={tSeason}
                  onChange={(e) => setTSeason(e.target.value)}
                  placeholder="2026/27"
                  maxLength={40}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Farbe</label>
                <input
                  type="color"
                  value={tColor}
                  onChange={(e) => setTColor(e.target.value)}
                  className="w-full h-9 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer p-1"
                />
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Spieler zuweisen ({tPlayerIds.length}/30)</span>
              </div>
              <div className="max-h-52 overflow-y-auto bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-1.5">
                {players.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Lege zuerst Spieler im Tab &bdquo;Spieler&ldquo; an.
                  </p>
                ) : (
                  players.map((p) => {
                    const checked = tPlayerIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer hover:bg-slate-900 px-2 py-1 rounded"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setTPlayerIds((prev) =>
                                prev.includes(p.id)
                                  ? prev.filter((id) => id !== p.id)
                                  : [...prev, p.id].slice(0, 30)
                              )
                            }
                            className="rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                          />
                          <span className="font-mono text-orange-400 w-6">
                            #{p.jerseyNumber || '–'}
                          </span>
                          <span className="truncate">{p.name}</span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          {p.position}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{editingTeamId ? 'Team aktualisieren' : 'Team speichern'}</span>
              </button>
              {editingTeamId && (
                <button
                  type="button"
                  onClick={resetTeamForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                >
                  Abbrechen
                </button>
              )}
            </div>
          </form>
          ) : (
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Team-Kader verwalten
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Neue Teams können nur von einem globalen Admin angelegt werden. Wähle rechts eines deiner zugewiesenen Teams, um den Kader anzupassen.
              </p>
            </div>
          )}

          <div className="lg:col-span-7 space-y-3">
            {teams.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
                Noch keine Teams erstellt.
              </div>
            ) : (
              teams.map((t) => {
                const roster = t.playerIds
                  .map((id) => players.find((p) => p.id === id))
                  .filter((p): p is Player => Boolean(p));

                return (
                  <div
                    key={t.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        <h3 className="text-sm font-semibold font-display text-slate-100">
                          {t.name}
                        </h3>
                        <span className="font-mono text-xs text-slate-400">
                          {t.shortName}
                        </span>
                        {t.season && (
                          <span className="text-xs text-slate-500">· {t.season}</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {(isAdmin || assignedTeamIds.includes(t.id)) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTeamId(t.id);
                              setTName(t.name);
                              setTShort(t.shortName);
                              setTColor(t.color);
                              setTSeason(t.season);
                              setTPlayerIds(t.playerIds);
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                            title="Team & Kader bearbeiten"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onDeleteTeam(t.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                            title="Team löschen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-400">
                      {roster.length === 0
                        ? 'Keine Spieler zugewiesen.'
                        : roster
                            .map((p) => `#${p.jerseyNumber || '–'} ${p.name}`)
                            .join(' · ')}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* CUSTOM STATS TAB */}
      {subTab === 'custom_stats' && (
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
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingStatId ? 'Aktualisieren' : 'Statistik speichern'}</span>
              </button>
              {editingStatId && (
                <button
                  type="button"
                  onClick={resetStatForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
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
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCustomStat(cs.id)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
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

      {/* SHOT CLASSIFICATIONS TAB */}
      {subTab === 'shot_class' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleClassSubmit}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold font-display text-slate-100">
                {editingClassId ? 'Merkmal bearbeiten' : 'Wurf-Merkmal anlegen'}
              </h2>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Gruppe / Dimension</label>
              <input
                type="text"
                list="shot-class-groups"
                value={cGroup}
                onChange={(e) => setCGroup(e.target.value)}
                placeholder="z.B. Wurfart, Verteidigung, Entstehung"
                maxLength={40}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
              <datalist id="shot-class-groups">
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
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingClassId ? 'Aktualisieren' : 'Merkmal speichern'}</span>
              </button>
              {editingClassId && (
                <button
                  type="button"
                  onClick={resetClassForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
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
                className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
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
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 space-y-2">
                <p>
                  Noch keine Wurf-Klassifizierungen definiert. Lege links eigene Merkmale an (z.B. Catch &amp; Shoot, Offen, Contested, Transition) oder lade die Standard-Vorlagen.
                </p>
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
                    <span className="text-[11px] font-mono text-slate-500">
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
                          <span className="text-[11px] font-mono text-slate-500">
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

      {/* USER & ROLE ACCESS TAB */}
      {subTab === 'access' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleAccessSubmit}
            className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-orange-400 shrink-0" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                {editingAccessId ? 'Zugang & Rolle bearbeiten' : 'Zugang freischalten (Quiz-App Login)'}
              </h2>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              CourtLens und die Quiz-App nutzen denselben Login. Hinterlege den Quiz-App Benutzernamen (oder eine E-Mail-Adresse), weise Rolle, Teams sowie optional ein Spielerprofil zu.
            </p>

            {aError && (
              <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                {aError}
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Quiz-App Benutzername oder E-Mail *
              </label>
              <input
                type="text"
                required
                value={aEmail}
                onChange={(e) => setAEmail(e.target.value)}
                placeholder="z.B. lukas oder spieler@verein.de"
                maxLength={150}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Bei Benutzernamen ohne @ wird automatisch @hoopiq.local ergänzt.
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Rolle</label>
              {isAdmin ? (
                <select
                  value={aRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as WorkspaceRole;
                    setARole(nextRole);
                    if (nextRole !== 'player') setACanTrackStats(true);
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                >
                  <option value="player">Spieler (Statistiken einsehen)</option>
                  <option value="coach">Coach (Team-Administrator)</option>
                  <option value="admin">Admin (Global: Teams &amp; alle Rollen)</option>
                </select>
              ) : (
                <div className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-300">
                  Spieler (Team-Mitglied)
                </div>
              )}
            </div>

            {(isAdmin ? aRole !== 'admin' : true) && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  {aRole === 'coach'
                    ? 'Zugewiesene Teams (Coach-Bereich) *'
                    : 'Team-Zuordnung (optional)'}
                </label>
                <div className="max-h-36 overflow-y-auto bg-slate-950 border border-slate-800 rounded-lg p-2 space-y-1">
                  {(isAdmin
                    ? teams
                    : teams.filter((t) => assignedTeamIds.includes(t.id))
                  ).length === 0 ? (
                    <div className="text-[11px] text-slate-500 px-1 py-1">
                      Keine Teams verfügbar.
                    </div>
                  ) : (
                    (isAdmin
                      ? teams
                      : teams.filter((t) => assignedTeamIds.includes(t.id))
                    ).map((t) => {
                      const checked = aTeamIds.includes(t.id);
                      return (
                        <label
                          key={t.id}
                          className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer hover:bg-slate-900 px-2 py-1 rounded"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setATeamIds((prev) =>
                                prev.includes(t.id)
                                  ? prev.filter((id) => id !== t.id)
                                  : [...prev, t.id].slice(0, 20)
                              )
                            }
                            className="rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                          />
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: t.color }}
                          />
                          <span className="truncate">{t.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Persönliches Spielerprofil verknüpfen
              </label>
              <select
                value={aPlayerId}
                onChange={(e) => setAPlayerId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              >
                <option value="">Kein festes Spielerprofil</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.jerseyNumber || '–'} {p.name}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-500 mt-1">
                Öffnet auf der Spielerseite automatisch das persönliche Profil dieses Spielers.
              </p>
            </div>

            {(isAdmin ? aRole === 'player' : true) && (
              <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                <input
                  type="checkbox"
                  checked={aCanTrackStats}
                  onChange={(e) => setACanTrackStats(e.target.checked)}
                  className="mt-0.5 rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                />
                <span>
                  <span className="font-medium block">Tags &amp; Statistiken erfassen erlauben</span>
                  <span className="text-[11px] text-slate-400">
                    Ohne Haken hat der Spieler nur Lesezugriff auf alle Statistiken und Videos.
                  </span>
                </span>
              </label>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={aSaving}
                className="flex-1 py-2 px-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {aSaving
                    ? 'Speichere...'
                    : editingAccessId
                    ? 'Zugang aktualisieren'
                    : 'Zugang freischalten'}
                </span>
              </button>
              {editingAccessId && (
                <button
                  type="button"
                  onClick={resetAccessForm}
                  className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs"
                >
                  Abbrechen
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] text-slate-400">
                    <th className="py-2.5 px-3">Benutzer / E-Mail</th>
                    <th className="py-2.5 px-3">Rolle</th>
                    <th className="py-2.5 px-3">Teams</th>
                    <th className="py-2.5 px-3">Spielerprofil</th>
                    <th className="py-2.5 px-3">Stat-Recht</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Aktionen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {playerAccessList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                        Noch keine weiteren Benutzer oder Spieler freigeschaltet.
                      </td>
                    </tr>
                  ) : (
                    playerAccessList.map((grant) => {
                      const role: WorkspaceRole = grant.role || 'player';
                      const grantTeams = (grant.teamIds || [])
                        .map((tid) => teams.find((t) => t.id === tid))
                        .filter((t): t is Team => Boolean(t));
                      const linkedPlayer = grant.playerId
                        ? players.find((p) => p.id === grant.playerId)
                        : undefined;
                      const coachCanEditGrant =
                        isAdmin ||
                        (role === 'player' &&
                          ((grant.teamIds || []).length === 0 ||
                            (grant.teamIds || []).some((tid) => assignedTeamIds.includes(tid))));

                      return (
                        <tr key={grant.id} className="hover:bg-slate-800/35 text-xs">
                          <td className="py-2.5 px-3 font-mono text-slate-200">
                            <div>{formatLoginIdentifierForDisplay(grant.email)}</div>
                            {isQuizLocalEmail(grant.email) && (
                              <div className="text-[10px] text-slate-500">Quiz-User</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                                role === 'admin'
                                  ? 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                                  : role === 'coach'
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                  : 'bg-slate-800 text-slate-300 border border-slate-700'
                              }`}
                            >
                              {role === 'admin' ? 'Admin' : role === 'coach' ? 'Coach' : 'Spieler'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-400">
                            {role === 'admin'
                              ? 'Alle Teams'
                              : grantTeams.length > 0
                              ? grantTeams.map((t) => t.shortName).join(' · ')
                              : '–'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300">
                            {linkedPlayer ? (
                              <span>
                                <span className="font-mono text-orange-400 mr-1">
                                  #{linkedPlayer.jerseyNumber || '–'}
                                </span>
                                {linkedPlayer.name}
                              </span>
                            ) : grant.playerName ? (
                              grant.playerName
                            ) : (
                              <span className="text-slate-500">–</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {role !== 'player' ? (
                              <span className="text-[11px] text-slate-400">Immer aktiv</span>
                            ) : coachCanEditGrant ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onTogglePlayerStatPermission(grant.id, !grant.canTrackStats)
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                                  grant.canTrackStats
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                                }`}
                                title="Stat- & Tag-Erfassung für diesen Spieler umschalten"
                              >
                                {grant.canTrackStats ? 'Erlaubt' : 'Nur Lesen'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {grant.canTrackStats ? 'Erlaubt' : 'Nur Lesen'}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                                grant.status === 'active'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {grant.status === 'active' ? 'Aktiv' : 'Gesperrt'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {coachCanEditGrant && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAccessId(grant.id);
                                    setAEmail(formatLoginIdentifierForDisplay(grant.email));
                                    setARole(role);
                                    setATeamIds(grant.teamIds || []);
                                    setAPlayerId(grant.playerId || '');
                                    setACanTrackStats(Boolean(grant.canTrackStats));
                                    setAStatus(grant.status);
                                    setAError(null);
                                  }}
                                  className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                                  title="Bearbeiten"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onTogglePlayerAccessStatus(
                                      grant.id,
                                      grant.status === 'active' ? 'revoked' : 'active'
                                    )
                                  }
                                  className="p-1.5 rounded-md text-slate-400 hover:text-amber-300 hover:bg-slate-800"
                                  title={
                                    grant.status === 'active'
                                      ? 'Zugang sperren'
                                      : 'Zugang reaktivieren'
                                  }
                                >
                                  {grant.status === 'active' ? (
                                    <Lock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Unlock className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeletePlayerAccess(grant.id)}
                                  className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                                  title="Zugang entfernen"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
