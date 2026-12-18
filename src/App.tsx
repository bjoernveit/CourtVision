import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  LogOut,
  Play,
  Plus,
  Trash2,
  Edit3,
  Film,
  Sparkles,
  Lock,
  Mail,
  RefreshCw,
  ChevronDown,
  Eye,
} from 'lucide-react';
import {
  auth,
  formatLoginIdentifierForDisplay,
  isAccountAccessVerified,
  isBootstrappedAdminEmail,
  reloadCurrentUser,
  sendVerificationEmailToCurrentUser,
  signInWithQuizCredentials,
  signOutUser,
  syncUserProfile,
} from './lib/firebase';
import {
  createGameEvent,
  deleteCustomStatDoc,
  deleteGameDoc,
  deleteGameEvent,
  deletePlayerAccessGrant,
  deletePlayerDoc,
  deleteShotClassificationDoc,
  deleteTeamDoc,
  fetchCoachPlayerAccessList,
  fetchCustomStats,
  fetchGameEvents,
  fetchGames,
  fetchManualBoxEntries,
  fetchPlayers,
  fetchShotClassifications,
  fetchTeams,
  fetchTimelineOfficialStats,
  fetchUserSettings,
  resolvePlayerWorkspaceAccess,
  saveCustomStat,
  saveGame,
  savePlayer,
  savePlayerAccessGrant,
  saveShotClassification,
  saveTeam,
  saveTimelineOfficialStats,
  saveUserSettings,
  seedDefaultShotClassifications,
  seedSampleWorkspace,
  togglePlayerAccessStatus,
  togglePlayerStatTrackingPermission,
  updateGameCompleted,
  updateGameEvent,
  updateGameManualBoxScore,
  updateGameQuarterEndMarkers,
} from './lib/firestoreService';
import {
  applyQuarterEndMarkersToEvents,
  DEFAULT_USER_SETTINGS,
  LIMITS,
} from './lib/validation';
import {
  computeGameOverviewMetrics,
  computeQuarterScores,
  formatPtsPerTsa,
  getPtsPerTsaColor,
} from './lib/stats';
import type {
  CustomStat,
  CustomStatCategory,
  EventType,
  Game,
  GameEvent,
  ManualBoxScoreEntry,
  Player,
  PlayerAccessGrant,
  PlayerAccessStatus,
  PlayerWorkspaceLink,
  PlayOutcome,
  Quarter,
  QuarterEndMarkers,
  ShotClassification,
  Team,
  TeamSide,
  TimelineOfficialStatsMap,
  TrackingMode,
  UserSettings,
  WorkspaceRole,
} from './types/basketball';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GameModal } from './components/GameModal';
import { GameWorkspace } from './components/GameWorkspace';
import { RosterManager } from './components/RosterManager';
import { SeasonAnalytics } from './components/SeasonAnalytics';
import { PlayerProfilePage } from './components/PlayerProfilePage';
import { SettingsPage } from './components/SettingsPage';
import { AppUpdateBanner } from './components/AppUpdateBanner';

type NavView = 'games' | 'analyze' | 'roster' | 'analytics' | 'player' | 'settings';
type AdminPreviewMode = 'admin' | 'coach' | 'player_stats' | 'player_readonly';

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [signingInEmail, setSigningInEmail] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);

  const [view, setView] = useState<NavView>('games');
  const [selectedProfilePlayerId, setSelectedProfilePlayerId] = useState<string>('');
  const [playerTeamFilter, setPlayerTeamFilter] = useState<string>('all');
  const [playerBackView, setPlayerBackView] = useState<NavView | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [playerAccessList, setPlayerAccessList] = useState<PlayerAccessGrant[]>([]);
  const [playerLink, setPlayerLink] = useState<PlayerWorkspaceLink | null>(null);
  const [availableGrants, setAvailableGrants] = useState<PlayerAccessGrant[]>([]);
  const [preferredCoachId, setPreferredCoachId] = useState<string | undefined>(undefined);
  const [workspaceChecked, setWorkspaceChecked] = useState(false);

  const [players, setPlayers] = useState<Player[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [customStats, setCustomStats] = useState<CustomStat[]>([]);
  const [shotClassifications, setShotClassifications] = useState<ShotClassification[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [games, setGames] = useState<Game[]>([]);

  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [gameJumpTarget, setGameJumpTarget] = useState<{
    gameId: string;
    timestampSec?: number;
    eventId?: string;
    nonce: number;
  } | null>(null);
  const [eventsByGame, setEventsByGame] = useState<Record<string, GameEvent[]>>({});
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [loadingAllEvents, setLoadingAllEvents] = useState(false);

  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [editingGame, setEditingGame] = useState<Game | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [adminPreviewMode, setAdminPreviewMode] = useState<AdminPreviewMode>('admin');
  const [previewTeamId, setPreviewTeamId] = useState<string>('');
  const [previewPlayerId, setPreviewPlayerId] = useState<string>('');
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);

  const isVerifiedAccount = isAccountAccessVerified(user);
  const isBootstrappedAdmin = isBootstrappedAdminEmail(user?.email);
  const actualUserRole: WorkspaceRole = isBootstrappedAdmin
    ? 'admin'
    : playerLink?.role === 'admin' || playerLink?.role === 'coach'
    ? playerLink.role
    : 'player';
  const isRealAdmin = actualUserRole === 'admin';
  const currentUserRole: WorkspaceRole = isRealAdmin
    ? adminPreviewMode === 'coach'
      ? 'coach'
      : adminPreviewMode === 'player_stats' || adminPreviewMode === 'player_readonly'
      ? 'player'
      : 'admin'
    : actualUserRole;
  const hasWorkspaceAccess = isBootstrappedAdmin || Boolean(playerLink);
  const workspaceOwnerId = isBootstrappedAdmin
    ? playerLink?.coachId || user?.uid || ''
    : playerLink?.coachId || '';
  const effectivePreviewCoachTeamIds = useMemo(() => {
    if (teams.length === 0) return [];
    if (previewTeamId === '__all__') return teams.map((t) => t.id);
    if (previewTeamId && teams.some((t) => t.id === previewTeamId)) {
      return [previewTeamId];
    }
    return [teams[0].id];
  }, [teams, previewTeamId]);
  const assignedTeamIds = useMemo(() => {
    if (isRealAdmin) {
      if (adminPreviewMode === 'coach') return effectivePreviewCoachTeamIds;
      return [];
    }
    return playerLink?.teamIds || [];
  }, [isRealAdmin, adminPreviewMode, effectivePreviewCoachTeamIds, playerLink?.teamIds]);
  const linkedPlayerId = useMemo(() => {
    if (
      isRealAdmin &&
      (adminPreviewMode === 'player_stats' || adminPreviewMode === 'player_readonly')
    ) {
      return previewPlayerId || playerLink?.playerId || '';
    }
    return playerLink?.playerId || '';
  }, [isRealAdmin, adminPreviewMode, previewPlayerId, playerLink?.playerId]);
  const canManageRoster = currentUserRole === 'admin' || currentUserRole === 'coach';
  const canTrackPlayerStats =
    isRealAdmin && adminPreviewMode !== 'admin'
      ? adminPreviewMode === 'coach' || adminPreviewMode === 'player_stats'
      : currentUserRole !== 'player' || Boolean(playerLink?.canTrackStats);

  const canManageGame = useCallback(
    (g: Game): boolean => {
      if (currentUserRole === 'admin') return true;
      if (currentUserRole === 'coach') {
        return (
          (Boolean(g.homeTeamId) && assignedTeamIds.includes(g.homeTeamId)) ||
          (Boolean(g.awayTeamId) && assignedTeamIds.includes(g.awayTeamId))
        );
      }
      return false;
    },
    [currentUserRole, assignedTeamIds]
  );

  const canTrackGame = useCallback(
    (g: Game): boolean => {
      if (currentUserRole === 'admin') return true;
      if (currentUserRole === 'coach') return canManageGame(g);
      if (!canTrackPlayerStats) return false;
      if (assignedTeamIds.length === 0) return true;
      return (
        (Boolean(g.homeTeamId) && assignedTeamIds.includes(g.homeTeamId)) ||
        (Boolean(g.awayTeamId) && assignedTeamIds.includes(g.awayTeamId))
      );
    },
    [currentUserRole, canManageGame, canTrackPlayerStats, assignedTeamIds]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        if (isAccountAccessVerified(nextUser)) {
          void syncUserProfile(nextUser);
        }
      } else {
        setPlayers([]);
        setTeams([]);
        setCustomStats([]);
        setShotClassifications([]);
        setSettings(DEFAULT_USER_SETTINGS);
        setGames([]);
        setEventsByGame({});
        setSelectedGameId(null);
        setPlayerAccessList([]);
        setPlayerLink(null);
        setAvailableGrants([]);
        setPreferredCoachId(undefined);
        setWorkspaceChecked(false);
        setAdminPreviewMode('admin');
        setPreviewTeamId('');
        setPreviewPlayerId('');
        setRoleMenuOpen(false);
      }
    });
    return unsub;
  }, []);

  const loadWorkspace = useCallback(
    async (ownerUid: string, viewerUid: string, loadAccessList: boolean) => {
      setLoadingWorkspace(true);
      try {
        const [p, t, cs, sc, usrSettings, g, accessList] = await Promise.all([
          fetchPlayers(ownerUid),
          fetchTeams(ownerUid),
          fetchCustomStats(ownerUid),
          fetchShotClassifications(ownerUid),
          fetchUserSettings(viewerUid),
          fetchGames(ownerUid),
          loadAccessList ? fetchCoachPlayerAccessList(ownerUid) : Promise.resolve([]),
        ]);
        setPlayers(p);
        setTeams(t);
        setCustomStats(cs);
        setShotClassifications(sc);
        setSettings(usrSettings);
        setGames(g);
        setPlayerAccessList(accessList);
      } finally {
        setLoadingWorkspace(false);
      }
    },
    []
  );

  const bootstrapSessionWorkspace = useCallback(
    async (currentUser: User, chosenCoachId?: string) => {
      if (!currentUser.uid || !isAccountAccessVerified(currentUser)) return;
      setLoadingWorkspace(true);
      setWorkspaceChecked(false);
      try {
        const isBootstrap = isBootstrappedAdminEmail(currentUser.email);
        const { activeLink, availableGrants: grants } =
          await resolvePlayerWorkspaceAccess(
            currentUser.uid,
            currentUser.email,
            currentUser.emailVerified,
            chosenCoachId
          );
        setPlayerLink(activeLink);
        setAvailableGrants(grants);

        const resolvedRole: WorkspaceRole = isBootstrap
          ? 'admin'
          : activeLink?.role === 'admin' || activeLink?.role === 'coach'
          ? activeLink.role
          : 'player';

        if (!isBootstrap && !activeLink) {
          setPlayers([]);
          setTeams([]);
          setCustomStats([]);
          setShotClassifications([]);
          setGames([]);
          setPlayerAccessList([]);
          return;
        }

        const targetOwnerId = isBootstrap
          ? activeLink?.coachId || currentUser.uid
          : activeLink!.coachId;

        if (activeLink?.playerId) {
          setSelectedProfilePlayerId(activeLink.playerId);
        }

        setEventsByGame({});
        setSelectedGameId(null);
        await loadWorkspace(
          targetOwnerId,
          currentUser.uid,
          resolvedRole === 'admin' || resolvedRole === 'coach'
        );
      } finally {
        setWorkspaceChecked(true);
        setLoadingWorkspace(false);
      }
    },
    [loadWorkspace]
  );

  useEffect(() => {
    if (authReady && user?.uid && isVerifiedAccount) {
      void bootstrapSessionWorkspace(user, preferredCoachId);
    }
  }, [authReady, user?.uid, isVerifiedAccount, preferredCoachId, bootstrapSessionWorkspace, user]);

  useEffect(() => {
    if (
      hasWorkspaceAccess &&
      !canManageRoster &&
      (view === 'roster' || view === 'settings')
    ) {
      setView('games');
    }
  }, [hasWorkspaceAccess, canManageRoster, view]);

  useEffect(() => {
    if (!roleMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRoleMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [roleMenuOpen]);

  const loadEventsForGame = useCallback(
    async (gameId: string) => {
      if (!workspaceOwnerId) return;
      setLoadingEvents(true);
      try {
        const [list, manualRes, timelineOfficial] = await Promise.all([
          fetchGameEvents(workspaceOwnerId, gameId),
          fetchManualBoxEntries(workspaceOwnerId, gameId),
          fetchTimelineOfficialStats(workspaceOwnerId, gameId),
        ]);
        setEventsByGame((prev) => ({ ...prev, [gameId]: list }));
        if (manualRes.hasEntries || timelineOfficial) {
          setGames((prev) =>
            prev.map((g) =>
              g.id === gameId
                ? {
                    ...g,
                    ...(manualRes.hasEntries
                      ? {
                          manualBoxScore: g.manualBoxScore ?? true,
                          manualHomeBoxScore: manualRes.home,
                          manualAwayBoxScore: manualRes.away,
                        }
                      : {}),
                    ...(timelineOfficial
                      ? { timelineOfficialStats: timelineOfficial }
                      : {}),
                  }
                : g
            )
          );
        }
      } finally {
        setLoadingEvents(false);
      }
    },
    [workspaceOwnerId]
  );

  // Load events when opening a game
  useEffect(() => {
    if (workspaceOwnerId && selectedGameId && !eventsByGame[selectedGameId]) {
      void loadEventsForGame(selectedGameId);
    }
  }, [workspaceOwnerId, selectedGameId, eventsByGame, loadEventsForGame]);

  // Load events for all games when opening Games Overview, Season Analytics, or Player Profile
  useEffect(() => {
    if (
      (view !== 'games' && view !== 'analytics' && view !== 'player') ||
      !workspaceOwnerId ||
      games.length === 0
    ) {
      return;
    }
    const missing = games.filter((g) => !eventsByGame[g.id]).slice(0, 25);
    if (missing.length === 0) return;

    let cancelled = false;
    setLoadingAllEvents(true);
    void Promise.all(
      missing.map(async (g) => {
        const [events, manualRes, timelineOfficial] = await Promise.all([
          fetchGameEvents(workspaceOwnerId, g.id),
          fetchManualBoxEntries(workspaceOwnerId, g.id),
          fetchTimelineOfficialStats(workspaceOwnerId, g.id),
        ]);
        return {
          gameId: g.id,
          events,
          manualRes,
          timelineOfficial,
        };
      })
    )
      .then((results) => {
        if (cancelled) return;
        setEventsByGame((prev) => {
          const next = { ...prev };
          for (const item of results) {
            next[item.gameId] = item.events;
          }
          return next;
        });
        const manualMap = new Map(
          results
            .filter((r) => r.manualRes.hasEntries || r.timelineOfficial)
            .map((r) => [r.gameId, r])
        );
        if (manualMap.size > 0) {
          setGames((prev) =>
            prev.map((g) => {
              const item = manualMap.get(g.id);
              if (!item) return g;
              return {
                ...g,
                ...(item.manualRes.hasEntries
                  ? {
                      manualBoxScore: g.manualBoxScore ?? true,
                      manualHomeBoxScore: item.manualRes.home,
                      manualAwayBoxScore: item.manualRes.away,
                    }
                  : {}),
                ...(item.timelineOfficial
                  ? { timelineOfficialStats: item.timelineOfficial }
                  : {}),
              };
            })
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAllEvents(false);
      });

    return () => {
      cancelled = true;
    };
  }, [view, workspaceOwnerId, games, eventsByGame]);

  const playersById = useMemo(() => {
    const map = new Map<string, Player>();
    for (const p of players) map.set(p.id, p);
    return map;
  }, [players]);

  const teamsById = useMemo(() => {
    const map = new Map<string, Team>();
    for (const t of teams) map.set(t.id, t);
    return map;
  }, [teams]);

  const effectiveEventsByGame = useMemo(() => {
    const result: Record<string, GameEvent[]> = {};
    const gameMap = new Map(games.map((g) => [g.id, g]));
    for (const [gameId, list] of Object.entries(eventsByGame)) {
      const g = gameMap.get(gameId);
      result[gameId] = g?.quarterEndMarkers
        ? applyQuarterEndMarkersToEvents(list, g.quarterEndMarkers)
        : list;
    }
    return result;
  }, [eventsByGame, games]);

  const activeGame = useMemo(
    () => games.find((g) => g.id === selectedGameId) || games[0] || null,
    [games, selectedGameId]
  );

  const handleQuizLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!loginEmail.trim() || !loginPassword) {
      setAuthError('Bitte Quiz-App Benutzernamen (oder E-Mail) und Passwort eingeben.');
      return;
    }
    setSigningInEmail(true);
    try {
      await signInWithQuizCredentials(loginEmail, loginPassword);
      setLoginPassword('');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.'
      );
    } finally {
      setSigningInEmail(false);
    }
  };

  const handleSendVerificationEmail = async () => {
    setVerificationMessage(null);
    setVerificationBusy(true);
    try {
      await sendVerificationEmailToCurrentUser();
      setVerificationMessage(
        'Bestätigungs-E-Mail wurde gesendet. Bitte prüfe dein Postfach und klicke dann auf „Status prüfen“.'
      );
    } catch (err) {
      setVerificationMessage(
        err instanceof Error ? err.message : 'Versand fehlgeschlagen.'
      );
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleReloadVerification = async () => {
    setVerificationMessage(null);
    setVerificationBusy(true);
    try {
      const refreshed = await reloadCurrentUser();
      if (isAccountAccessVerified(refreshed) && refreshed) {
        await syncUserProfile(refreshed);
        await bootstrapSessionWorkspace(refreshed, preferredCoachId);
      } else {
        setVerificationMessage(
          'Deine E-Mail-Adresse ist noch nicht bestätigt. Bitte klicke auf den Link in deiner E-Mail.'
        );
      }
    } catch (err) {
      setVerificationMessage(
        err instanceof Error ? err.message : 'Prüfung fehlgeschlagen.'
      );
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleOpenGame = (
    gameId: string,
    focus?: { timestampSec?: number; eventId?: string }
  ) => {
    setSelectedGameId(gameId);
    if (focus && (focus.timestampSec !== undefined || focus.eventId)) {
      setGameJumpTarget({
        gameId,
        timestampSec: focus.timestampSec,
        eventId: focus.eventId,
        nonce: Date.now(),
      });
    } else {
      setGameJumpTarget(null);
    }
    setView('analyze');
  };

  const handleOpenPlayer = (
    playerId: string,
    teamId?: string,
    fromView?: NavView
  ) => {
    setSelectedProfilePlayerId(playerId);
    setPlayerTeamFilter(teamId || 'all');
    setPlayerBackView(fromView || null);
    setView('player');
  };

  const handleSaveGame = async (data: {
    id?: string;
    title: string;
    date: string;
    competition: string;
    youtubeUrl: string;
    homeTeamId: string;
    homeTeamName: string;
    homeTeamColor: string;
    homeTrackingMode: TrackingMode;
    homePlayerIds: string[];
    awayTeamId: string;
    awayTeamName: string;
    awayTeamColor: string;
    awayTrackingMode: TrackingMode;
    awayPlayerIds: string[];
    notes: string;
    completed?: boolean;
    manualBoxScore?: boolean;
  }) => {
    if (!workspaceOwnerId) return;
    const saved = await saveGame(workspaceOwnerId, data);
    setGames((prev) => {
      const exists = prev.some((g) => g.id === saved.id);
      const next = exists
        ? prev.map((g) => (g.id === saved.id ? saved : g))
        : [saved, ...prev];
      return next.sort((a, b) => b.date.localeCompare(a.date));
    });
    setSelectedGameId(saved.id);
    setView('analyze');
  };

  const handleToggleGameCompleted = async (
    gameId: string,
    completed: boolean
  ) => {
    const currentGame = games.find((g) => g.id === gameId);
    const savedVal = await updateGameCompleted(
      gameId,
      completed,
      currentGame?.ownerId || workspaceOwnerId || undefined
    );
    setGames((prev) =>
      prev.map((g) => (g.id === gameId ? { ...g, completed: savedVal } : g))
    );
  };

  const handleUpdateManualBoxScore = async (
    gameId: string,
    updates: {
      manualBoxScore?: boolean;
      manualHomeBoxScore?: ManualBoxScoreEntry[];
      manualAwayBoxScore?: ManualBoxScoreEntry[];
    }
  ) => {
    const currentGame = games.find((g) => g.id === gameId);
    const saved = await updateGameManualBoxScore(gameId, updates, {
      uid: workspaceOwnerId,
      currentManualBoxScore: currentGame?.manualBoxScore,
    });
    setGames((prev) =>
      prev.map((g) =>
        g.id === gameId
          ? {
              ...g,
              ...(saved.manualBoxScore !== undefined
                ? { manualBoxScore: saved.manualBoxScore }
                : {}),
              ...(saved.manualHomeBoxScore !== undefined
                ? { manualHomeBoxScore: saved.manualHomeBoxScore }
                : {}),
              ...(saved.manualAwayBoxScore !== undefined
                ? { manualAwayBoxScore: saved.manualAwayBoxScore }
                : {}),
            }
          : g
      )
    );
  };

  const handleUpdateQuarterEndMarkers = async (
    gameId: string,
    markers: QuarterEndMarkers
  ) => {
    const saved = await updateGameQuarterEndMarkers(gameId, markers);
    setGames((prev) =>
      prev.map((g) =>
        g.id === gameId ? { ...g, quarterEndMarkers: saved } : g
      )
    );
  };

  const handleUpdateTimelineOfficialStats = async (
    gameId: string,
    stats: TimelineOfficialStatsMap
  ) => {
    if (!workspaceOwnerId) return;
    const saved = await saveTimelineOfficialStats(workspaceOwnerId, gameId, stats);
    setGames((prev) =>
      prev.map((g) =>
        g.id === gameId ? { ...g, timelineOfficialStats: saved } : g
      )
    );
  };

  const handleDeleteGame = async (gameId: string) => {
    await deleteGameDoc(gameId);
    setGames((prev) => prev.filter((g) => g.id !== gameId));
    if (selectedGameId === gameId) {
      setSelectedGameId(null);
      if (view === 'analyze') setView('games');
    }
  };

  const handleSavePlayer = async (input: {
    id?: string;
    name: string;
    jerseyNumber: string;
    heightCm: number;
    notes: string;
    isActive: boolean;
  }) => {
    if (!workspaceOwnerId) return;
    const saved = await savePlayer(workspaceOwnerId, { ...input, position: '' });
    setPlayers((prev) => {
      const exists = prev.some((p) => p.id === saved.id);
      const next = exists
        ? prev.map((p) => (p.id === saved.id ? saved : p))
        : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    });
  };

  const handleDeletePlayer = async (id: string) => {
    await deletePlayerDoc(id);
    setPlayers((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSaveTeam = async (input: {
    id?: string;
    name: string;
    shortName: string;
    color: string;
    season: string;
    playerIds: string[];
  }) => {
    if (!workspaceOwnerId) return;
    const saved = await saveTeam(workspaceOwnerId, input);
    setTeams((prev) => {
      const exists = prev.some((t) => t.id === saved.id);
      const next = exists
        ? prev.map((t) => (t.id === saved.id ? saved : t))
        : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    });
  };

  const handleDeleteTeam = async (id: string) => {
    await deleteTeamDoc(id);
    setTeams((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSaveCustomStat = async (input: {
    id?: string;
    code: string;
    label: string;
    category: CustomStatCategory;
    color: string;
    includeInBoxScore: boolean;
  }): Promise<CustomStat | null> => {
    if (!workspaceOwnerId) return null;
    const saved = await saveCustomStat(workspaceOwnerId, input);
    setCustomStats((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      const next = exists
        ? prev.map((c) => (c.id === saved.id ? saved : c))
        : [...prev, saved];
      return next.sort((a, b) => a.label.localeCompare(b.label, 'de'));
    });
    return saved;
  };

  const handleDeleteCustomStat = async (id: string) => {
    await deleteCustomStatDoc(id);
    setCustomStats((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSaveShotClassification = async (input: {
    id?: string;
    group: string;
    label: string;
    color: string;
    sortOrder?: number;
  }): Promise<ShotClassification | null> => {
    if (!workspaceOwnerId) return null;
    const saved = await saveShotClassification(workspaceOwnerId, input);
    setShotClassifications((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      const next = exists
        ? prev.map((c) => (c.id === saved.id ? saved : c))
        : [...prev, saved];
      return next.sort(
        (a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'de')
      );
    });
    return saved;
  };

  const handleDeleteShotClassification = async (id: string) => {
    await deleteShotClassificationDoc(id);
    setShotClassifications((prev) => prev.filter((c) => c.id !== id));
  };

  const handleSeedDefaultShotClassifications = async () => {
    if (!workspaceOwnerId) return;
    const existingLabels = shotClassifications.map((s) => s.label);
    const created = await seedDefaultShotClassifications(workspaceOwnerId, existingLabels);
    if (created.length > 0) {
      setShotClassifications((prev) =>
        [...prev, ...created].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'de')
        )
      );
    }
  };

  const handleSavePlayerAccess = async (input: {
    id?: string;
    email: string;
    playerId: string;
    playerName: string;
    role: WorkspaceRole;
    teamIds: string[];
    canTrackStats: boolean;
    status?: PlayerAccessStatus;
  }) => {
    if (!workspaceOwnerId || !user) return;
    const saved = await savePlayerAccessGrant(
      workspaceOwnerId,
      user.displayName || user.email || 'Admin',
      input
    );
    setPlayerAccessList((prev) => {
      const exists = prev.some((a) => a.id === saved.id);
      const next = exists
        ? prev.map((a) => (a.id === saved.id ? saved : a))
        : [...prev, saved];
      return next.sort((a, b) => a.email.localeCompare(b.email, 'de'));
    });
  };

  const handleTogglePlayerAccessStatus = async (
    accessId: string,
    status: PlayerAccessStatus
  ) => {
    await togglePlayerAccessStatus(accessId, status);
    setPlayerAccessList((prev) =>
      prev.map((a) => (a.id === accessId ? { ...a, status } : a))
    );
  };

  const handleTogglePlayerStatPermission = async (
    accessId: string,
    canTrackStats: boolean
  ) => {
    await togglePlayerStatTrackingPermission(accessId, canTrackStats);
    setPlayerAccessList((prev) =>
      prev.map((a) => (a.id === accessId ? { ...a, canTrackStats } : a))
    );
  };

  const handleDeletePlayerAccess = async (accessId: string) => {
    await deletePlayerAccessGrant(accessId);
    setPlayerAccessList((prev) => prev.filter((a) => a.id !== accessId));
  };

  const handleSaveSettings = async (next: Partial<UserSettings>) => {
    if (!user?.uid) return;
    const saved = await saveUserSettings(user.uid, next);
    setSettings(saved);
  };

  const handleAddPlayTag = useCallback(
    async (tag: string) => {
      if (!user?.uid) return;
      const trimmed = tag.trim();
      if (!trimmed) return;
      const exists = settings.playTags.some(
        (t) => t.toLowerCase() === trimmed.toLowerCase()
      );
      if (exists || settings.playTags.length >= LIMITS.PLAY_TAGS_MAX) return;
      const nextTags = [...settings.playTags, trimmed].slice(0, LIMITS.PLAY_TAGS_MAX);
      const saved = await saveUserSettings(user.uid, { playTags: nextTags });
      setSettings(saved);
    },
    [user?.uid, settings.playTags]
  );

  const handleAddTurnoverReason = useCallback(
    async (reason: string) => {
      if (!user?.uid) return;
      const trimmed = reason.trim().slice(0, LIMITS.TURNOVER_REASON_LENGTH_MAX);
      if (!trimmed) return;
      const exists = settings.turnoverReasons.some(
        (r) => r.toLowerCase() === trimmed.toLowerCase()
      );
      if (exists || settings.turnoverReasons.length >= LIMITS.TURNOVER_REASONS_MAX) return;
      const nextReasons = [...settings.turnoverReasons, trimmed].slice(
        0,
        LIMITS.TURNOVER_REASONS_MAX
      );
      const saved = await saveUserSettings(user.uid, { turnoverReasons: nextReasons });
      setSettings(saved);
    },
    [user?.uid, settings.turnoverReasons]
  );

  const handleCreateEvent = async (
    gameId: string,
    input: {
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
    }
  ): Promise<GameEvent> => {
    if (!workspaceOwnerId) throw new Error('Nicht angemeldet.');
    const created = await createGameEvent(workspaceOwnerId, gameId, input);
    setEventsByGame((prev) => {
      const list = [...(prev[gameId] || []), created].sort(
        (a, b) => a.timestampSec - b.timestampSec
      );
      return { ...prev, [gameId]: list };
    });
    return created;
  };

  const handleUpdateEvent = async (
    gameId: string,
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
      eventType?: GameEvent['eventType'];
      customStatId?: string;
      customStatLabel?: string;
    }
  ) => {
    await updateGameEvent(gameId, eventId, updates);
    setEventsByGame((prev) => {
      const list = (prev[gameId] || [])
        .map((ev) => (ev.id === eventId ? { ...ev, ...updates } : ev))
        .sort((a, b) => a.timestampSec - b.timestampSec);
      return { ...prev, [gameId]: list };
    });
  };

  const handleDeleteEvent = async (gameId: string, eventId: string) => {
    await deleteGameEvent(gameId, eventId);
    setEventsByGame((prev) => ({
      ...prev,
      [gameId]: (prev[gameId] || []).filter((ev) => ev.id !== eventId),
    }));
  };

  const handleSeedSample = async () => {
    if (!workspaceOwnerId || !user?.uid || seeding) return;
    setSeeding(true);
    try {
      const gameId = await seedSampleWorkspace(workspaceOwnerId);
      await loadWorkspace(workspaceOwnerId, user.uid, canManageRoster);
      await loadEventsForGame(gameId);
      setSelectedGameId(gameId);
      setView('analyze');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Initialisiere Anwendung...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-12 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden items-stretch">
          <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xl font-bold font-display tracking-tight text-white">
                CourtLens
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-slate-100 leading-tight [text-wrap:balance]">
                Basketball-Videoanalyse mit synchronisierter Zeitleiste
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed max-w-md">
                Verknüpfe aufgezeichnete YouTube-Spiele direkt mit interaktiven Shot Charts, Box Scores, eigenen Statistiken und Langzeit-Trends.
              </p>
            </div>

            <div className="space-y-4">
              {authError && (
                <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                  {authError}
                </div>
              )}
              <form onSubmit={handleQuizLogin} className="space-y-3">
                <input
                  type="text"
                  autoComplete="username"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Quiz-App Benutzername oder E-Mail"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-orange-500"
                />
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Quiz-App Passwort"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-orange-500"
                />
                <button
                  type="submit"
                  disabled={signingInEmail}
                  className="w-full px-5 py-3 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {signingInEmail ? 'Melde an...' : 'Mit Quiz-App Login anmelden'}
                  </span>
                </button>
              </form>

              <p className="text-xs text-slate-500">
                Für Spieler, Coaches und Admins gilt derselbe Login wie in der Quiz-App (Benutzername oder E-Mail).
              </p>
            </div>
          </div>

          <div className="md:col-span-5 bg-slate-950 border-t md:border-t-0 md:border-l border-slate-800 p-8 flex items-center justify-center">
            <svg
              viewBox="0 0 150 140"
              className="w-full max-w-[260px] h-auto"
              aria-hidden="true"
            >
              <rect x="1" y="1" width="148" height="138" fill="#0f172a" stroke="#334155" strokeWidth="1" rx="4" />
              <rect x="50.5" y="1" width="49" height="58" fill="#1e293b" fillOpacity="0.6" stroke="#475569" strokeWidth="0.9" />
              <circle cx="75" cy="58" r="18" fill="none" stroke="#475569" strokeWidth="0.9" />
              <line x1="9" y1="1" x2="9" y2="29.9" stroke="#64748b" strokeWidth="1" />
              <line x1="141" y1="1" x2="141" y2="29.9" stroke="#64748b" strokeWidth="1" />
              <path d="M 9 29.9 A 67.5 67.5 0 0 0 141 29.9" fill="none" stroke="#64748b" strokeWidth="1" />
              <circle cx="75" cy="15.75" r="2.5" fill="none" stroke="#f97316" strokeWidth="1.4" />
              <circle cx="24" cy="40" r="2.6" fill="#10b981" />
              <circle cx="75" cy="24" r="2.6" fill="#10b981" />
              <circle cx="118" cy="48" r="2.6" fill="#10b981" />
              <line x1="42" y1="68" x2="46" y2="72" stroke="#f43f5e" strokeWidth="1.4" />
              <line x1="46" y1="68" x2="42" y2="72" stroke="#f43f5e" strokeWidth="1.4" />
              <line x1="92" y1="28" x2="96" y2="32" stroke="#f43f5e" strokeWidth="1.4" />
              <line x1="96" y1="28" x2="92" y2="32" stroke="#f43f5e" strokeWidth="1.4" />
            </svg>
          </div>
        </div>
      </div>
    );
  }

  if (!isVerifiedAccount) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <Mail className="w-8 h-8 text-orange-400" />
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold font-display text-slate-100">
              E-Mail-Adresse bestätigen
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Du bist als <span className="font-mono text-slate-200">{user.email}</span> angemeldet. Bitte bestätige zuerst deine E-Mail-Adresse, damit dein Team-Zugang sicher verifiziert werden kann.
            </p>
          </div>
          {verificationMessage && (
            <div className="text-xs text-slate-200 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
              {verificationMessage}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={verificationBusy}
              onClick={handleSendVerificationEmail}
              className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              Bestätigungs-E-Mail senden
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={handleReloadVerification}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Status prüfen</span>
            </button>
            <button
              type="button"
              onClick={signOutUser}
              className="px-3 py-2 rounded-lg text-slate-400 hover:text-slate-200 text-xs"
            >
              Abmelden
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (workspaceChecked && !hasWorkspaceAccess) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <Lock className="w-8 h-8 text-orange-400" />
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold font-display text-slate-100">
              Noch kein Team-Zugang hinterlegt
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Du bist angemeldet als{' '}
              <span className="font-mono text-slate-200">
                {formatLoginIdentifierForDisplay(user.email)}
              </span>
              . Bitte lass diesen Zugang zuerst von deinem Coach oder Admin unter „Teams &amp; Kader → Benutzer &amp; Rollen“ freischalten.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingWorkspace}
              onClick={() => void bootstrapSessionWorkspace(user, preferredCoachId)}
              className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Erneut prüfen</span>
            </button>
            <button
              type="button"
              onClick={signOutUser}
              className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
            >
              Abmelden
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-slate-950 border-b border-slate-800 px-6 py-3.5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setView('games')}
            className="text-lg font-bold font-display tracking-tight text-white whitespace-nowrap shrink-0"
          >
            CourtLens
          </button>
          {isRealAdmin ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setRoleMenuOpen((prev) => !prev)}
                title="Rollenansicht für Vorschau wechseln"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border whitespace-nowrap transition-colors ${
                  adminPreviewMode === 'admin'
                    ? 'bg-purple-500/15 text-purple-300 border-purple-500/30 hover:bg-purple-500/25'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                }`}
              >
                {adminPreviewMode !== 'admin' && <Eye className="w-3 h-3 shrink-0" />}
                <span>
                  {adminPreviewMode === 'admin'
                    ? 'Admin'
                    : adminPreviewMode === 'coach'
                    ? 'Ansicht: Coach'
                    : adminPreviewMode === 'player_stats'
                    ? 'Ansicht: Spieler (Stat-Recht)'
                    : 'Ansicht: Spieler (Nur Lesen)'}
                </span>
                <ChevronDown className="w-3 h-3 opacity-80" />
              </button>

              {roleMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setRoleMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute left-0 top-full mt-2 z-50 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2 space-y-2">
                    <div className="px-2 py-1 border-b border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-200">
                        App-Ansicht nach Rolle testen
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Wähle aus, in welcher Rolle die Oberfläche angezeigt wird.
                      </div>
                    </div>

                    <div className="space-y-1">
                      {(
                        [
                          {
                            key: 'admin',
                            title: 'Admin',
                            desc: 'Voller globaler Zugriff auf alle Teams & Rollen',
                          },
                          {
                            key: 'coach',
                            title: 'Coach',
                            desc: 'Team-Admin für zugewiesene Teams & Spieler',
                          },
                          {
                            key: 'player_stats',
                            title: 'Spieler · Stat-Recht',
                            desc: 'Darf Tags & Stats erfassen, kein Spiel-/Team-Setup',
                          },
                          {
                            key: 'player_readonly',
                            title: 'Spieler · Nur Lesen',
                            desc: 'Nur Ansicht von Spielen, Videos & Statistiken',
                          },
                        ] as const
                      ).map((opt) => {
                        const active = adminPreviewMode === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => {
                              setAdminPreviewMode(opt.key);
                              if (
                                (opt.key === 'player_stats' || opt.key === 'player_readonly') &&
                                previewPlayerId
                              ) {
                                setSelectedProfilePlayerId(previewPlayerId);
                              }
                              setRoleMenuOpen(false);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors border ${
                              active
                                ? 'bg-orange-500/15 border-orange-500/40 text-orange-200'
                                : 'bg-transparent border-transparent hover:bg-slate-800 text-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-medium">
                              <span>{opt.title}</span>
                              {active && (
                                <span className="text-[10px] font-mono text-orange-400">
                                  Aktiv
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">{opt.desc}</div>
                          </button>
                        );
                      })}
                    </div>

                    {adminPreviewMode === 'coach' && teams.length > 0 && (
                      <div className="pt-1.5 border-t border-slate-800 px-1 space-y-1">
                        <label className="block text-[10px] text-slate-400">
                          Simuliertes Coach-Team
                        </label>
                        <select
                          value={previewTeamId || teams[0].id}
                          onChange={(e) => setPreviewTeamId(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
                        >
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                          {teams.length > 1 && (
                            <option value="__all__">Alle Teams (Coach-Test)</option>
                          )}
                        </select>
                      </div>
                    )}

                    {(adminPreviewMode === 'player_stats' ||
                      adminPreviewMode === 'player_readonly') &&
                      players.length > 0 && (
                        <div className="pt-1.5 border-t border-slate-800 px-1 space-y-1">
                          <label className="block text-[10px] text-slate-400">
                            Verknüpftes Spielerprofil testen
                          </label>
                          <select
                            value={previewPlayerId}
                            onChange={(e) => {
                              const nextPid = e.target.value;
                              setPreviewPlayerId(nextPid);
                              if (nextPid) setSelectedProfilePlayerId(nextPid);
                            }}
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
                          >
                            <option value="">Kein verknüpftes Profil</option>
                            {players.map((p) => (
                              <option key={p.id} value={p.id}>
                                #{p.jerseyNumber || '–'} {p.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <span
              className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border whitespace-nowrap ${
                currentUserRole === 'coach'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : canTrackPlayerStats
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              {currentUserRole === 'coach'
                ? 'Coach'
                : canTrackPlayerStats
                ? 'Spieler · Stat-Recht'
                : 'Spieler'}
            </span>
          )}
          {availableGrants.length > 1 && (
            <select
              aria-label="Bereich wechseln"
              value={workspaceOwnerId}
              onChange={(e) => setPreferredCoachId(e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-orange-500"
            >
              {availableGrants.map((g) => (
                <option key={g.id} value={g.coachId}>
                  {g.coachName}
                </option>
              ))}
            </select>
          )}
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setView('games')}
            className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
              view === 'games'
                ? 'text-orange-400 border-b-2 border-orange-500'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Spiele
          </button>
          <button
            type="button"
            onClick={() => setView('analyze')}
            disabled={!activeGame}
            className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 disabled:opacity-40 ${
              view === 'analyze'
                ? 'text-orange-400 border-b-2 border-orange-500'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Video-Analyse
          </button>
          {canManageRoster && (
            <button
              type="button"
              onClick={() => setView('roster')}
              className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
                view === 'roster'
                  ? 'text-orange-400 border-b-2 border-orange-500'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Teams &amp; Kader
            </button>
          )}
          <button
            type="button"
            onClick={() => setView('analytics')}
            className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
              view === 'analytics'
                ? 'text-orange-400 border-b-2 border-orange-500'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Saison-Statistik
          </button>
          <button
            type="button"
            onClick={() => {
              setPlayerBackView(null);
              if (linkedPlayerId && !selectedProfilePlayerId) {
                setSelectedProfilePlayerId(linkedPlayerId);
              }
              setView('player');
            }}
            className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
              view === 'player'
                ? 'text-orange-400 border-b-2 border-orange-500'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {linkedPlayerId ? 'Mein Profil' : 'Spieler'}
          </button>
          {canManageRoster && (
            <button
              type="button"
              onClick={() => setView('settings')}
              className={`whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
                view === 'settings'
                  ? 'text-orange-400 border-b-2 border-orange-500'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Einstellungen
            </button>
          )}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {canManageRoster && (
            <button
              type="button"
              onClick={() => {
                setEditingGame(null);
                setGameModalOpen(true);
              }}
              className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Neues Spiel</span>
            </button>
          )}
          <button
            type="button"
            onClick={signOutUser}
            title={`Abmelden (${formatLoginIdentifierForDisplay(user.email)})`}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Nav Bar */}
      <div className="md:hidden border-b border-slate-800 bg-slate-900 px-3 py-2 flex items-center gap-2 overflow-x-auto">
        {(
          [
            { key: 'games', label: 'Spiele', visible: true },
            { key: 'analyze', label: 'Video-Analyse', disabled: !activeGame, visible: true },
            { key: 'roster', label: 'Teams & Kader', visible: canManageRoster },
            { key: 'analytics', label: 'Statistiken', visible: true },
            { key: 'player', label: linkedPlayerId ? 'Mein Profil' : 'Spieler', visible: true },
            { key: 'settings', label: 'Einstellungen', visible: canManageRoster },
          ] as const
        )
          .filter((item) => item.visible)
          .map((item) => (
            <button
              key={item.key}
              type="button"
              disabled={'disabled' in item && item.disabled}
              onClick={() => {
                if (item.key === 'player') {
                  setPlayerBackView(null);
                  if (linkedPlayerId && !selectedProfilePlayerId) {
                    setSelectedProfilePlayerId(linkedPlayerId);
                  }
                }
                setView(item.key);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-40 ${
                view === item.key
                  ? 'bg-orange-500 text-white'
                  : 'text-slate-300 bg-slate-950 border border-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
      </div>

      {/* Main Content Viewport */}
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-5">
        {view === 'games' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold font-display text-slate-100">
                  Aufgezeichnete Spiele
                </h1>
                <p className="text-sm text-slate-400 mt-0.5">
                  {canManageRoster
                    ? 'Wähle ein Spiel zur Videoanalyse aus oder lege ein neues Spiel mit YouTube-Link an.'
                    : 'Wähle ein Spiel aus, um Videoanalyse, Shot Charts und Statistiken einzusehen.'}
                </p>
              </div>
              {currentUserRole === 'admin' && games.length === 0 && !loadingWorkspace && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleSeedSample}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                  <span>{seeding ? 'Erstelle Beispielspiel...' : 'Beispielspiel laden'}</span>
                </button>
              )}
            </div>

            {loadingWorkspace ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-64 rounded-xl bg-slate-900 border border-slate-800 animate-pulse"
                  />
                ))}
              </div>
            ) : games.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-4 max-w-xl mx-auto mt-8">
                <Film className="w-8 h-8 text-orange-400 mx-auto" />
                <div className="space-y-1">
                  <h2 className="text-base font-semibold font-display text-slate-100">
                    Noch keine Spiele vorhanden
                  </h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {canManageRoster
                      ? 'Füge ein YouTube-Spielvideo hinzu, erfasse Würfe auf dem Shot Chart und springe aus jeder Statistik direkt zur Video-Szene.'
                      : 'Sobald dein Coach oder Admin Spiele hinterlegt hat, erscheinen sie hier für dich zur Video- und Statistikanalyse.'}
                  </p>
                </div>
                {canManageRoster && (
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGame(null);
                        setGameModalOpen(true);
                      }}
                      className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Erstes Spiel anlegen</span>
                    </button>
                    {currentUserRole === 'admin' && (
                      <button
                        type="button"
                        disabled={seeding}
                        onClick={handleSeedSample}
                        className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                        <span>{seeding ? 'Lade...' : 'Beispielspiel laden'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-5">
                {games.map((g) => {
                  const hasVideo = Boolean(g.youtubeVideoId);
                  const thumbUrl = hasVideo
                    ? `https://i.ytimg.com/vi/${g.youtubeVideoId}/hqdefault.jpg`
                    : '';
                  const isBroken = !hasVideo || brokenThumbs[g.id];
                  const gameEvents = effectiveEventsByGame[g.id] || [];
                  const eventsLoaded = Boolean(eventsByGame[g.id]);
                  const overview = computeGameOverviewMetrics(
                    gameEvents,
                    playersById,
                    g,
                    customStats
                  );
                  const qScores = computeQuarterScores(gameEvents);
                  const hasQEvents = Object.values(qScores).some(
                    (q) => q.home > 0 || q.away > 0
                  );
                  const homeShort =
                    teamsById.get(g.homeTeamId)?.shortName ||
                    g.homeTeamName.slice(0, 10);
                  const awayShort =
                    teamsById.get(g.awayTeamId)?.shortName ||
                    g.awayTeamName.slice(0, 10);
                  const homeTsaColor = getPtsPerTsaColor(
                    overview.homeTotals.ptsPerTsa,
                    settings.ptsPerTsaThresholds,
                    settings.ptsPerTsaColors
                  );
                  const awayTsaColor = getPtsPerTsaColor(
                    overview.awayTotals.ptsPerTsa,
                    settings.ptsPerTsaThresholds,
                    settings.ptsPerTsaColors
                  );

                  const fmtPct = (v: number | null) =>
                    v === null ? '–' : `${v.toFixed(1)}%`;
                  const fmtRate = (v: number | null) =>
                    v === null ? '–' : v.toFixed(3);
                  const fmtDec1 = (v: number | null) =>
                    v === null ? '–' : v.toFixed(1);

                  const fourFactorsRows = [
                    {
                      key: 'efg',
                      label: 'eFG%',
                      hint: 'Effective Field Goal % = (FG + 0,5 × 3P) / FGA',
                      homeVal: overview.home.efgPct,
                      awayVal: overview.away.efgPct,
                      homeText: fmtPct(overview.home.efgPct),
                      awayText: fmtPct(overview.away.efgPct),
                      lowerIsBetter: false,
                    },
                    {
                      key: 'tov',
                      label: 'TOV%',
                      hint: 'Turnover % = TOV / (FGA + 0,44 × FTA + TOV) · niedriger ist besser',
                      homeVal: overview.home.tovPct,
                      awayVal: overview.away.tovPct,
                      homeText: fmtPct(overview.home.tovPct),
                      awayText: fmtPct(overview.away.tovPct),
                      lowerIsBetter: true,
                    },
                    {
                      key: 'orb',
                      label: 'ORB%',
                      hint: 'Offensive Rebound % = ORB / (ORB + Geg. DRB)',
                      homeVal: overview.home.orbPct,
                      awayVal: overview.away.orbPct,
                      homeText: fmtPct(overview.home.orbPct),
                      awayText: fmtPct(overview.away.orbPct),
                      lowerIsBetter: false,
                    },
                    {
                      key: 'ftr',
                      label: 'FT/FGA',
                      hint: 'Free Throw Rate = FTM / FGA',
                      homeVal: overview.home.ftPerFga,
                      awayVal: overview.away.ftPerFga,
                      homeText: fmtRate(overview.home.ftPerFga),
                      awayText: fmtRate(overview.away.ftPerFga),
                      lowerIsBetter: false,
                    },
                  ];

                  return (
                    <div
                      key={g.id}
                      className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between group hover:border-slate-700 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenGame(g.id)}
                        className="text-left block w-full cursor-pointer"
                      >
                        <div className="relative h-36 bg-slate-950 overflow-hidden">
                          {!isBroken && hasVideo ? (
                            <img
                              src={thumbUrl}
                              alt={g.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenThumbs((prev) => ({ ...prev, [g.id]: true }))
                              }
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-slate-900 to-slate-950 text-slate-500">
                              <Film className="w-7 h-7 text-orange-500/60" />
                              <span className="text-xs font-mono">
                                {hasVideo ? g.youtubeVideoId : 'Kein Video hinterlegt'}
                              </span>
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex items-end justify-between gap-2 p-3">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
                              <Play className="w-3.5 h-3.5 text-orange-400 fill-current" />
                              <span>{hasVideo ? 'Video-Analyse öffnen' : 'Spiel öffnen'}</span>
                            </span>
                            <div className="flex items-center gap-2">
                              {g.completed && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded px-1.5 py-0.5">
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Abgeschlossen</span>
                                </span>
                              )}
                              {g.manualBoxScore && (
                                <span className="text-[11px] font-medium text-orange-300">
                                  Manueller Box Score
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="p-4 space-y-3">
                          {/* Title & Date */}
                          <div>
                            <h2 className="text-sm font-semibold font-display text-slate-100 line-clamp-1">
                              {g.title}
                            </h2>
                            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span className="font-mono tabular-nums">{g.date}</span>
                              {g.competition && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">{g.competition}</span>
                                </>
                              )}
                              {eventsLoaded && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums">
                                    {gameEvents.length} Aktionen
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Matchup & Score */}
                          <div className="bg-slate-950/60 rounded-lg px-3 py-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: g.homeTeamColor }}
                                />
                                <span className="text-xs font-medium text-slate-200 truncate">
                                  {g.homeTeamName}
                                </span>
                              </div>
                              <div className="font-mono tabular-nums text-base font-bold text-slate-100 px-2 whitespace-nowrap shrink-0">
                                {overview.hasStats
                                  ? `${overview.homeScore} : ${overview.awayScore}`
                                  : '– : –'}
                              </div>
                              <div className="flex items-center justify-end gap-1.5 min-w-0 flex-1 text-right">
                                <span className="text-xs font-medium text-slate-200 truncate">
                                  {g.awayTeamName}
                                </span>
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: g.awayTeamColor }}
                                />
                              </div>
                            </div>

                            {hasQEvents && (
                              <div className="flex items-center justify-center gap-3 pt-1 border-t border-slate-800/70 text-[10px] font-mono tabular-nums text-slate-400">
                                {(['Q1', 'Q2', 'Q3', 'Q4'] as Quarter[]).map((q) => (
                                  <span key={q}>
                                    <span className="text-slate-500 mr-1">{q}</span>
                                    <span className="text-slate-300">
                                      {qScores[q].home}:{qScores[q].away}
                                    </span>
                                  </span>
                                ))}
                                {(qScores.OT1.home > 0 || qScores.OT1.away > 0) && (
                                  <span>
                                    <span className="text-slate-500 mr-1">OT1</span>
                                    <span className="text-slate-300">
                                      {qScores.OT1.home}:{qScores.OT1.away}
                                    </span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Key Metrics + Basketball-Reference Four Factors */}
                          {!eventsLoaded && !g.manualBoxScore ? (
                            <div className="text-[11px] text-slate-500 py-2">
                              Lade Spielstatistiken...
                            </div>
                          ) : !overview.hasStats ? (
                            <div className="text-[11px] text-slate-500 py-1">
                              Noch keine Statistiken erfasst
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              {/* Key Metrics at a Glance */}
                              <div className="grid grid-cols-4 gap-2 py-1.5 border-y border-slate-800/80 text-center font-mono tabular-nums">
                                <div title="Offensiv-Rating (Punkte pro 100 Ballbesitze)">
                                  <div className="text-[10px] text-slate-500">ORtg</div>
                                  <div className="text-[11px] font-semibold text-slate-200 mt-0.5">
                                    {fmtDec1(overview.home.offRating)}
                                    <span className="text-slate-600 mx-0.5">/</span>
                                    {fmtDec1(overview.away.offRating)}
                                  </div>
                                </div>
                                <div title="Punkte pro True Shooting Attempt (PKT / TSA)">
                                  <div className="text-[10px] text-slate-500">PKT/TSA</div>
                                  <div className="text-[11px] font-semibold mt-0.5">
                                    <span
                                      style={
                                        homeTsaColor ? { color: homeTsaColor } : undefined
                                      }
                                      className={!homeTsaColor ? 'text-slate-300' : ''}
                                    >
                                      {formatPtsPerTsa(overview.homeTotals.ptsPerTsa)}
                                    </span>
                                    <span className="text-slate-600 mx-0.5">/</span>
                                    <span
                                      style={
                                        awayTsaColor ? { color: awayTsaColor } : undefined
                                      }
                                      className={!awayTsaColor ? 'text-slate-300' : ''}
                                    >
                                      {formatPtsPerTsa(overview.awayTotals.ptsPerTsa)}
                                    </span>
                                  </div>
                                </div>
                                <div title="Geschätzte Ballbesitze (Possessions)">
                                  <div className="text-[10px] text-slate-500">Poss.</div>
                                  <div className="text-[11px] font-semibold text-slate-200 mt-0.5">
                                    {overview.pacePossessions !== null
                                      ? Math.round(overview.pacePossessions)
                                      : '–'}
                                  </div>
                                </div>
                                <div title="Assists · Rebounds (Heim : Gast)">
                                  <div className="text-[10px] text-slate-500">AST·REB</div>
                                  <div className="text-[11px] font-semibold text-slate-200 mt-0.5">
                                    {overview.homeTotals.ast}:{overview.awayTotals.ast}
                                    <span className="text-slate-600 mx-0.5">·</span>
                                    {overview.homeTotals.reb}:{overview.awayTotals.reb}
                                  </div>
                                </div>
                              </div>

                              {/* Four Factors Table (Basketball-Reference) */}
                              <div className="space-y-1">
                                <div className="grid grid-cols-3 text-[10px] text-slate-500 pb-0.5">
                                  <span className="font-medium text-slate-400">
                                    Four Factors
                                  </span>
                                  <span className="text-right font-mono truncate">
                                    {homeShort}
                                  </span>
                                  <span className="text-right font-mono truncate">
                                    {awayShort}
                                  </span>
                                </div>
                                <div className="divide-y divide-slate-800/60">
                                  {fourFactorsRows.map((row) => {
                                    const canCompare =
                                      row.homeVal !== null &&
                                      row.awayVal !== null &&
                                      Math.abs(row.homeVal - row.awayVal) > 0.0005;
                                    const homeBetter = canCompare
                                      ? row.lowerIsBetter
                                        ? row.homeVal! < row.awayVal!
                                        : row.homeVal! > row.awayVal!
                                      : false;
                                    const awayBetter = canCompare
                                      ? row.lowerIsBetter
                                        ? row.awayVal! < row.homeVal!
                                        : row.awayVal! > row.homeVal!
                                      : false;

                                    return (
                                      <div
                                        key={row.key}
                                        title={row.hint}
                                        className="grid grid-cols-3 items-center py-1 text-[11px] font-mono tabular-nums"
                                      >
                                        <span className="text-slate-400 font-sans">
                                          {row.label}
                                        </span>
                                        <span
                                          className={`text-right ${
                                            homeBetter
                                              ? 'text-emerald-400 font-semibold'
                                              : 'text-slate-300'
                                          }`}
                                        >
                                          {homeBetter ? '▲ ' : ''}
                                          {row.homeText}
                                        </span>
                                        <span
                                          className={`text-right ${
                                            awayBetter
                                              ? 'text-emerald-400 font-semibold'
                                              : 'text-slate-300'
                                          }`}
                                        >
                                          {awayBetter ? '▲ ' : ''}
                                          {row.awayText}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="px-4 py-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-500">
                        <span>
                          {g.homeTrackingMode === 'team_only' ? 'Heim: Team' : 'Heim: Spieler'}
                          {' · '}
                          {g.awayTrackingMode === 'team_only' ? 'Gast: Team' : 'Gast: Spieler'}
                        </span>
                        {!g.completed && canManageGame(g) && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGame(g);
                                setGameModalOpen(true);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                              title="Spiel bearbeiten"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGame(g.id)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                              title="Spiel löschen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === 'analyze' && activeGame && (
          <GameWorkspace
            game={activeGame}
            events={effectiveEventsByGame[activeGame.id] || []}
            loadingEvents={loadingEvents}
            playersById={playersById}
            customStats={customStats}
            shotClassifications={shotClassifications}
            settings={settings}
            initialFocus={gameJumpTarget}
            isAdmin={currentUserRole === 'admin'}
            isPlayerView={currentUserRole === 'player'}
            canManageGame={canManageGame(activeGame)}
            canTrackStats={canTrackGame(activeGame)}
            onBack={() => setView('games')}
            onEditGame={() => {
              setEditingGame(activeGame);
              setGameModalOpen(true);
            }}
            onToggleCompleted={
              canManageGame(activeGame)
                ? (nextCompleted) =>
                    handleToggleGameCompleted(activeGame.id, nextCompleted)
                : undefined
            }
            onCreateEvent={(input) => handleCreateEvent(activeGame.id, input)}
            onUpdateEvent={(eventId, updates) =>
              handleUpdateEvent(activeGame.id, eventId, updates)
            }
            onDeleteEvent={(eventId) => handleDeleteEvent(activeGame.id, eventId)}
            onCreateCustomStat={(input) => handleSaveCustomStat(input)}
            onCreateShotClassification={(input) => handleSaveShotClassification(input)}
            onSeedDefaultShotClassifications={handleSeedDefaultShotClassifications}
            onAddPlayTag={handleAddPlayTag}
            onAddTurnoverReason={handleAddTurnoverReason}
            onUpdateManualBoxScore={(updates) =>
              handleUpdateManualBoxScore(activeGame.id, updates)
            }
            onUpdateTimelineOfficialStats={(stats) =>
              handleUpdateTimelineOfficialStats(activeGame.id, stats)
            }
            onUpdateQuarterEndMarkers={(markers) =>
              handleUpdateQuarterEndMarkers(activeGame.id, markers)
            }
          />
        )}

        {view === 'roster' && canManageRoster && (
          <RosterManager
            key={currentUserRole}
            players={players}
            teams={teams}
            customStats={customStats}
            shotClassifications={shotClassifications}
            onSavePlayer={handleSavePlayer}
            onDeletePlayer={handleDeletePlayer}
            onSaveTeam={handleSaveTeam}
            onDeleteTeam={handleDeleteTeam}
            onSaveCustomStat={async (input) => {
              await handleSaveCustomStat(input);
            }}
            onDeleteCustomStat={handleDeleteCustomStat}
            onSaveShotClassification={async (input) => {
              await handleSaveShotClassification(input);
            }}
            onDeleteShotClassification={handleDeleteShotClassification}
            onSeedDefaultShotClassifications={handleSeedDefaultShotClassifications}
            currentUserRole={currentUserRole}
            assignedTeamIds={assignedTeamIds}
            playerAccessList={playerAccessList}
            onSavePlayerAccess={handleSavePlayerAccess}
            onTogglePlayerAccessStatus={handleTogglePlayerAccessStatus}
            onTogglePlayerStatPermission={handleTogglePlayerStatPermission}
            onDeletePlayerAccess={handleDeletePlayerAccess}
            onOpenSettings={() => setView('settings')}
            onOpenPlayer={(playerId) => handleOpenPlayer(playerId, 'all', 'roster')}
          />
        )}

        {view === 'analytics' && (
          <SeasonAnalytics
            games={games}
            eventsByGame={effectiveEventsByGame}
            loadingAllEvents={loadingAllEvents}
            teams={teams}
            playersById={playersById}
            customStats={customStats}
            shotClassifications={shotClassifications}
            defaultPreRollSec={settings.defaultPreRollSec}
            tsaThresholds={settings.ptsPerTsaThresholds}
            tsaColors={settings.ptsPerTsaColors}
            isAdmin={currentUserRole === 'admin'}
            playTags={settings.playTags}
            turnoverReasons={settings.turnoverReasons}
            onUpdateEvent={handleUpdateEvent}
            onDeleteEvent={handleDeleteEvent}
            onOpenGame={handleOpenGame}
            onOpenPlayer={(playerId, teamId) =>
              handleOpenPlayer(playerId, teamId, 'analytics')
            }
          />
        )}

        {view === 'player' && (
          <PlayerProfilePage
            players={players}
            teams={teams}
            games={games}
            eventsByGame={effectiveEventsByGame}
            loadingAllEvents={loadingAllEvents}
            playersById={playersById}
            customStats={customStats}
            shotClassifications={shotClassifications}
            defaultPreRollSec={settings.defaultPreRollSec}
            tsaThresholds={settings.ptsPerTsaThresholds}
            tsaColors={settings.ptsPerTsaColors}
            selectedPlayerId={selectedProfilePlayerId}
            linkedPlayerId={linkedPlayerId || undefined}
            onSelectPlayerId={setSelectedProfilePlayerId}
            teamFilter={playerTeamFilter}
            onTeamFilterChange={setPlayerTeamFilter}
            onBack={
              playerBackView
                ? () => setView(playerBackView)
                : undefined
            }
            backLabel={
              playerBackView === 'analytics'
                ? 'Zurück zur Saison-Statistik'
                : playerBackView === 'roster'
                ? 'Zurück zu Teams & Kader'
                : undefined
            }
            onOpenRoster={canManageRoster ? () => setView('roster') : undefined}
            isAdmin={currentUserRole === 'admin'}
            playTags={settings.playTags}
            turnoverReasons={settings.turnoverReasons}
            onUpdateEvent={handleUpdateEvent}
            onDeleteEvent={handleDeleteEvent}
            onOpenGame={handleOpenGame}
          />
        )}

        {view === 'settings' && canManageRoster && (
          <SettingsPage
            settings={settings}
            shotClassifications={shotClassifications}
            customStats={customStats}
            players={players}
            teams={teams}
            games={games}
            onSaveSettings={handleSaveSettings}
            onSaveShotClassification={async (input) => {
              await handleSaveShotClassification(input);
            }}
            onDeleteShotClassification={handleDeleteShotClassification}
            onSeedDefaultShotClassifications={handleSeedDefaultShotClassifications}
            onSaveCustomStat={async (input) => {
              await handleSaveCustomStat(input);
            }}
            onDeleteCustomStat={handleDeleteCustomStat}
          />
        )}
      </main>

      <GameModal
        isOpen={gameModalOpen}
        initialGame={editingGame}
        teams={teams}
        players={players}
        defaultHomeTrackingMode={settings.defaultHomeTrackingMode}
        defaultAwayTrackingMode={settings.defaultAwayTrackingMode}
        allowedTeamIds={currentUserRole === 'coach' ? assignedTeamIds : undefined}
        onClose={() => {
          setGameModalOpen(false);
          setEditingGame(null);
        }}
        onSave={handleSaveGame}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
      <AppUpdateBanner />
    </ErrorBoundary>
  );
}
