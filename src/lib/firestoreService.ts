import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  CustomStat,
  CustomStatCategory,
  EventType,
  Game,
  GameEvent,
  ManualBoxScoreEntry,
  Player,
  PlayerPosition,
  PlayOutcome,
  Quarter,
  QuarterEndMarkers,
  ShotClassification,
  Team,
  TeamSide,
  TrackingMode,
  UserSettings,
} from '../types/basketball';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_SHOT_CLASSIFICATIONS,
  DEFAULT_USER_SETTINGS,
  extractYouTubeVideoId,
  generateSafeId,
  LIMITS,
  sanitizeHexColor,
  sanitizeManualBoxScoreEntries,
  sanitizePtsPerTsaColors,
  sanitizePtsPerTsaThresholds,
  sanitizeQuarterEndMarkers,
  sanitizeString,
} from './validation';

// --- Fetch Queries (bounded with limit and ownerId filter) ---
export async function fetchPlayers(uid: string): Promise<Player[]> {
  const path = 'players';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Player, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchTeams(uid: string): Promise<Team[]> {
  const path = 'teams';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Team, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchCustomStats(uid: string): Promise<CustomStat[]> {
  const path = 'customStats';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CustomStat, 'id'>) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'de'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchShotClassifications(uid: string): Promise<ShotClassification[]> {
  const path = 'shotClassifications';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ShotClassification, 'id'>) }))
      .sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        const gCmp = a.group.localeCompare(b.group, 'de');
        return gCmp !== 0 ? gCmp : a.label.localeCompare(b.label, 'de');
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchGames(uid: string): Promise<Game[]> {
  const path = 'games';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Game, 'id'>) }))
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchGameEvents(uid: string, gameId: string): Promise<GameEvent[]> {
  const path = `games/${gameId}/events`;
  try {
    const q = query(collection(db, 'games', gameId, 'events'), where('ownerId', '==', uid), limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<GameEvent, 'id'>) }))
      .sort((a, b) => a.timestampSec - b.timestampSec);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- User Settings (stored on users/{uid}) ---
export async function fetchUserSettings(uid: string): Promise<UserSettings> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) {
      return { ...DEFAULT_USER_SETTINGS };
    }
    const d = snap.data() as Partial<UserSettings>;
    return {
      playTags: Array.isArray(d.playTags)
        ? d.playTags.map((t) => sanitizeString(String(t), LIMITS.PLAY_TAG_LENGTH_MAX)).filter(Boolean).slice(0, LIMITS.PLAY_TAGS_MAX)
        : [...DEFAULT_USER_SETTINGS.playTags],
      turnoverReasons: Array.isArray(d.turnoverReasons)
        ? d.turnoverReasons.map((r) => sanitizeString(String(r), LIMITS.TURNOVER_REASON_LENGTH_MAX)).filter(Boolean).slice(0, LIMITS.TURNOVER_REASONS_MAX)
        : [...DEFAULT_USER_SETTINGS.turnoverReasons],
      defaultPreRollSec:
        typeof d.defaultPreRollSec === 'number'
          ? Math.max(0, Math.min(15, Math.round(d.defaultPreRollSec)))
          : DEFAULT_USER_SETTINGS.defaultPreRollSec,
      seekStepSec:
        typeof d.seekStepSec === 'number'
          ? Math.max(1, Math.min(30, Math.round(d.seekStepSec)))
          : DEFAULT_USER_SETTINGS.seekStepSec,
      enableFollowUpPrompts:
        typeof d.enableFollowUpPrompts === 'boolean'
          ? d.enableFollowUpPrompts
          : DEFAULT_USER_SETTINGS.enableFollowUpPrompts,
      autoKeepShotClassifications:
        typeof d.autoKeepShotClassifications === 'boolean'
          ? d.autoKeepShotClassifications
          : DEFAULT_USER_SETTINGS.autoKeepShotClassifications,
      defaultHomeTrackingMode:
        d.defaultHomeTrackingMode === 'players' || d.defaultHomeTrackingMode === 'team_only'
          ? d.defaultHomeTrackingMode
          : DEFAULT_USER_SETTINGS.defaultHomeTrackingMode,
      defaultAwayTrackingMode:
        d.defaultAwayTrackingMode === 'players' || d.defaultAwayTrackingMode === 'team_only'
          ? d.defaultAwayTrackingMode
          : DEFAULT_USER_SETTINGS.defaultAwayTrackingMode,
      ptsPerTsaThresholds: sanitizePtsPerTsaThresholds(d.ptsPerTsaThresholds),
      ptsPerTsaColors: sanitizePtsPerTsaColors(d.ptsPerTsaColors),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserSettings(
  uid: string,
  next: Partial<UserSettings>
): Promise<UserSettings> {
  const path = `users/${uid}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };

  if (next.playTags !== undefined) {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const raw of next.playTags) {
      const s = sanitizeString(raw, LIMITS.PLAY_TAG_LENGTH_MAX);
      if (s && !seen.has(s.toLowerCase())) {
        seen.add(s.toLowerCase());
        tags.push(s);
      }
      if (tags.length >= LIMITS.PLAY_TAGS_MAX) break;
    }
    clean.playTags = tags;
  }
  if (next.turnoverReasons !== undefined) {
    const seen = new Set<string>();
    const reasons: string[] = [];
    for (const raw of next.turnoverReasons) {
      const s = sanitizeString(raw, LIMITS.TURNOVER_REASON_LENGTH_MAX);
      if (s && !seen.has(s.toLowerCase())) {
        seen.add(s.toLowerCase());
        reasons.push(s);
      }
      if (reasons.length >= LIMITS.TURNOVER_REASONS_MAX) break;
    }
    clean.turnoverReasons = reasons;
  }
  if (next.defaultPreRollSec !== undefined) {
    clean.defaultPreRollSec = Math.max(0, Math.min(15, Math.round(Number(next.defaultPreRollSec) || 0)));
  }
  if (next.seekStepSec !== undefined) {
    clean.seekStepSec = Math.max(1, Math.min(30, Math.round(Number(next.seekStepSec) || 5)));
  }
  if (next.enableFollowUpPrompts !== undefined) {
    clean.enableFollowUpPrompts = Boolean(next.enableFollowUpPrompts);
  }
  if (next.autoKeepShotClassifications !== undefined) {
    clean.autoKeepShotClassifications = Boolean(next.autoKeepShotClassifications);
  }
  if (next.defaultHomeTrackingMode !== undefined) {
    clean.defaultHomeTrackingMode = next.defaultHomeTrackingMode;
  }
  if (next.defaultAwayTrackingMode !== undefined) {
    clean.defaultAwayTrackingMode = next.defaultAwayTrackingMode;
  }
  if (next.ptsPerTsaThresholds !== undefined) {
    clean.ptsPerTsaThresholds = sanitizePtsPerTsaThresholds(next.ptsPerTsaThresholds);
  }
  if (next.ptsPerTsaColors !== undefined) {
    clean.ptsPerTsaColors = sanitizePtsPerTsaColors(next.ptsPerTsaColors);
  }

  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      await updateDoc(userRef, clean);
    } else {
      const u = auth.currentUser;
      const displayName = (u?.displayName || u?.email?.split('@')[0] || 'Coach').slice(0, 100);
      const email = (u?.email || 'coach@example.com').slice(0, 150);
      await setDoc(userRef, {
        uid,
        displayName,
        email,
        ...clean,
        createdAt: serverTimestamp(),
      });
    }
    return await fetchUserSettings(uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Player CRUD ---
export async function savePlayer(
  uid: string,
  input: {
    id?: string;
    name: string;
    jerseyNumber: string;
    position: PlayerPosition;
    heightCm: number;
    notes: string;
    isActive: boolean;
  }
): Promise<Player> {
  const id = input.id || generateSafeId('plr');
  const path = `players/${id}`;
  const payload = {
    name: sanitizeString(input.name, LIMITS.PLAYER_NAME_MAX) || 'Spieler',
    jerseyNumber: sanitizeString(input.jerseyNumber, LIMITS.JERSEY_MAX),
    position: input.position,
    heightCm: Math.max(0, Math.min(260, Math.round(Number(input.heightCm) || 0))),
    notes: sanitizeString(input.notes, LIMITS.NOTES_MAX),
    isActive: Boolean(input.isActive),
  };

  try {
    if (input.id) {
      await updateDoc(doc(db, 'players', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'players', id), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id, ownerId: uid, ...payload };
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deletePlayerDoc(playerId: string): Promise<void> {
  const path = `players/${playerId}`;
  try {
    await deleteDoc(doc(db, 'players', playerId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Team CRUD ---
export async function saveTeam(
  uid: string,
  input: {
    id?: string;
    name: string;
    shortName: string;
    color: string;
    season: string;
    playerIds: string[];
  }
): Promise<Team> {
  const id = input.id || generateSafeId('team');
  const path = `teams/${id}`;
  const name = sanitizeString(input.name, LIMITS.TEAM_NAME_MAX) || 'Team';
  const shortName =
    sanitizeString(input.shortName, LIMITS.TEAM_SHORT_MAX) ||
    name.slice(0, 3).toUpperCase();
  const payload = {
    name,
    shortName,
    color: sanitizeHexColor(input.color, '#f97316'),
    season: sanitizeString(input.season, LIMITS.SEASON_MAX),
    playerIds: input.playerIds.slice(0, LIMITS.TEAM_PLAYERS_MAX),
  };

  try {
    if (input.id) {
      await updateDoc(doc(db, 'teams', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'teams', id), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id, ownerId: uid, ...payload };
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteTeamDoc(teamId: string): Promise<void> {
  const path = `teams/${teamId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Custom Stat CRUD ---
export async function saveCustomStat(
  uid: string,
  input: {
    id?: string;
    code: string;
    label: string;
    category: CustomStatCategory;
    color: string;
    includeInBoxScore: boolean;
  }
): Promise<CustomStat> {
  const id = input.id || generateSafeId('cstat');
  const path = `customStats/${id}`;
  const label = sanitizeString(input.label, LIMITS.CUSTOM_STAT_LABEL_MAX) || 'Statistik';
  const code =
    sanitizeString(input.code, LIMITS.CUSTOM_STAT_CODE_MAX).toUpperCase() ||
    label.slice(0, 4).toUpperCase();

  const payload = {
    code,
    label,
    category: input.category,
    color: sanitizeHexColor(input.color, '#38bdf8'),
    includeInBoxScore: Boolean(input.includeInBoxScore),
  };

  try {
    if (input.id) {
      await updateDoc(doc(db, 'customStats', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'customStats', id), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id, ownerId: uid, ...payload };
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCustomStatDoc(statId: string): Promise<void> {
  const path = `customStats/${statId}`;
  try {
    await deleteDoc(doc(db, 'customStats', statId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- ShotClassification CRUD ---
export async function saveShotClassification(
  uid: string,
  input: {
    id?: string;
    group: string;
    label: string;
    color: string;
    sortOrder?: number;
  }
): Promise<ShotClassification> {
  const id = input.id || generateSafeId('scls');
  const path = `shotClassifications/${id}`;
  const payload = {
    group: sanitizeString(input.group, LIMITS.SHOT_CLASS_GROUP_MAX),
    label: sanitizeString(input.label, LIMITS.SHOT_CLASS_LABEL_MAX) || 'Merkmal',
    color: sanitizeHexColor(input.color, '#38bdf8'),
    sortOrder: Math.max(0, Math.min(1000, Math.round(Number(input.sortOrder) || 100))),
  };

  try {
    if (input.id) {
      await updateDoc(doc(db, 'shotClassifications', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'shotClassifications', id), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id, ownerId: uid, ...payload };
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteShotClassificationDoc(classificationId: string): Promise<void> {
  const path = `shotClassifications/${classificationId}`;
  try {
    await deleteDoc(doc(db, 'shotClassifications', classificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedDefaultShotClassifications(
  uid: string,
  existingLabels: string[] = []
): Promise<ShotClassification[]> {
  const existingSet = new Set(existingLabels.map((l) => l.trim().toLowerCase()));
  const toCreate = DEFAULT_SHOT_CLASSIFICATIONS.filter(
    (item) => !existingSet.has(item.label.trim().toLowerCase())
  );
  if (toCreate.length === 0) return [];

  const batch = writeBatch(db);
  const ts = serverTimestamp();
  const created: ShotClassification[] = [];

  for (const item of toCreate) {
    const id = generateSafeId('scls');
    batch.set(doc(db, 'shotClassifications', id), {
      ownerId: uid,
      ...item,
      createdAt: ts,
      updatedAt: ts,
    });
    created.push({ id, ownerId: uid, ...item });
  }

  try {
    await batch.commit();
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'shotClassifications');
  }
}

// --- Game CRUD ---
export async function saveGame(
  uid: string,
  input: {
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
    manualBoxScore?: boolean;
  }
): Promise<Game> {
  const id = input.id || generateSafeId('game');
  const path = `games/${id}`;
  const cleanUrl = sanitizeString(input.youtubeUrl, LIMITS.YOUTUBE_URL_MAX);
  const videoId = cleanUrl ? extractYouTubeVideoId(cleanUrl) || '' : '';

  const payload: Omit<Game, 'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'manualHomeBoxScore' | 'manualAwayBoxScore'> = {
    title: sanitizeString(input.title, LIMITS.GAME_TITLE_MAX) || 'Basketball Spiel',
    date: sanitizeString(input.date, 20) || new Date().toISOString().slice(0, 10),
    competition: sanitizeString(input.competition, LIMITS.GAME_COMPETITION_MAX),
    youtubeUrl: cleanUrl,
    youtubeVideoId: videoId,
    homeTeamId: sanitizeString(input.homeTeamId, 128),
    homeTeamName: sanitizeString(input.homeTeamName, LIMITS.TEAM_NAME_MAX) || 'Heimteam',
    homeTeamColor: sanitizeHexColor(input.homeTeamColor, '#f97316'),
    homeTrackingMode: input.homeTrackingMode,
    homePlayerIds: input.homePlayerIds.slice(0, LIMITS.GAME_PLAYERS_MAX),
    awayTeamId: sanitizeString(input.awayTeamId, 128),
    awayTeamName: sanitizeString(input.awayTeamName, LIMITS.TEAM_NAME_MAX) || 'Gastteam',
    awayTeamColor: sanitizeHexColor(input.awayTeamColor, '#38bdf8'),
    awayTrackingMode: input.awayTrackingMode,
    awayPlayerIds: input.awayPlayerIds.slice(0, LIMITS.GAME_PLAYERS_MAX),
    notes: sanitizeString(input.notes, LIMITS.GAME_NOTES_MAX),
    manualBoxScore: Boolean(input.manualBoxScore),
  };

  try {
    if (input.id) {
      await updateDoc(doc(db, 'games', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      const updatedSnap = await getDoc(doc(db, 'games', id));
      if (updatedSnap.exists()) {
        return { id: updatedSnap.id, ...(updatedSnap.data() as Omit<Game, 'id'>) };
      }
    } else {
      await setDoc(doc(db, 'games', id), {
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id, ownerId: uid, ...payload };
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateGameManualBoxScore(
  gameId: string,
  updates: {
    manualBoxScore?: boolean;
    manualHomeBoxScore?: ManualBoxScoreEntry[];
    manualAwayBoxScore?: ManualBoxScoreEntry[];
  }
): Promise<{
  manualBoxScore?: boolean;
  manualHomeBoxScore?: ManualBoxScoreEntry[];
  manualAwayBoxScore?: ManualBoxScoreEntry[];
}> {
  const path = `games/${gameId}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  const result: {
    manualBoxScore?: boolean;
    manualHomeBoxScore?: ManualBoxScoreEntry[];
    manualAwayBoxScore?: ManualBoxScoreEntry[];
  } = {};

  if (updates.manualBoxScore !== undefined) {
    const val = Boolean(updates.manualBoxScore);
    clean.manualBoxScore = val;
    result.manualBoxScore = val;
  }
  if (updates.manualHomeBoxScore !== undefined) {
    const val = sanitizeManualBoxScoreEntries(updates.manualHomeBoxScore);
    clean.manualHomeBoxScore = val;
    result.manualHomeBoxScore = val;
  }
  if (updates.manualAwayBoxScore !== undefined) {
    const val = sanitizeManualBoxScoreEntries(updates.manualAwayBoxScore);
    clean.manualAwayBoxScore = val;
    result.manualAwayBoxScore = val;
  }

  try {
    await updateDoc(doc(db, 'games', gameId), clean);
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateGameQuarterEndMarkers(
  gameId: string,
  markers: QuarterEndMarkers
): Promise<QuarterEndMarkers> {
  const path = `games/${gameId}`;
  const cleanMarkers = sanitizeQuarterEndMarkers(markers);
  try {
    await updateDoc(doc(db, 'games', gameId), {
      quarterEndMarkers: cleanMarkers,
      updatedAt: serverTimestamp(),
    });
    return cleanMarkers;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGameDoc(gameId: string): Promise<void> {
  const path = `games/${gameId}`;
  try {
    await deleteDoc(doc(db, 'games', gameId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- GameEvent CRUD ---
export async function createGameEvent(
  uid: string,
  gameId: string,
  input: {
    id?: string;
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
    playOutcome?: PlayOutcome;
    turnoverReason?: string;
    note?: string;
  }
): Promise<GameEvent> {
  const id = input.id || generateSafeId('ev');
  const path = `games/${gameId}/events/${id}`;
  const playOutcome: PlayOutcome =
    input.playOutcome === 'success' || input.playOutcome === 'fail'
      ? input.playOutcome
      : 'neutral';
  const payload = {
    ownerId: uid,
    gameId,
    timestampSec: Math.max(0, Math.min(LIMITS.TIMESTAMP_MAX_SEC, Number(input.timestampSec) || 0)),
    quarter: input.quarter,
    teamSide: input.teamSide,
    teamId: sanitizeString(input.teamId || '', 128),
    playerId: sanitizeString(input.playerId || '', 128),
    isTeamStat: Boolean(input.isTeamStat),
    eventType: input.eventType,
    customStatId: sanitizeString(input.customStatId || '', 128),
    customStatLabel: sanitizeString(input.customStatLabel || '', LIMITS.CUSTOM_STAT_LABEL_MAX),
    shotX: input.shotX !== undefined ? Math.max(-1, Math.min(101, Number(input.shotX))) : -1,
    shotY: input.shotY !== undefined ? Math.max(-1, Math.min(101, Number(input.shotY))) : -1,
    linkedEventId: sanitizeString(input.linkedEventId || '', 128),
    tags: (input.tags || [])
      .map((t) => sanitizeString(t, 40))
      .filter(Boolean)
      .slice(0, LIMITS.EVENT_TAGS_MAX),
    shotClassifications: (input.shotClassifications || [])
      .map((c) => sanitizeString(c, LIMITS.SHOT_CLASS_LABEL_MAX))
      .filter(Boolean)
      .slice(0, LIMITS.EVENT_SHOT_CLASS_MAX),
    playOutcome,
    turnoverReason: sanitizeString(input.turnoverReason || '', LIMITS.TURNOVER_REASON_LENGTH_MAX),
    note: sanitizeString(input.note || '', LIMITS.EVENT_NOTE_MAX),
  };

  try {
    await setDoc(doc(db, 'games', gameId, 'events', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGameEvent(
  gameId: string,
  eventId: string,
  updates: {
    timestampSec?: number;
    quarter?: Quarter;
    teamSide?: TeamSide;
    teamId?: string;
    playerId?: string;
    isTeamStat?: boolean;
    tags?: string[];
    shotClassifications?: string[];
    playOutcome?: PlayOutcome;
    turnoverReason?: string;
    note?: string;
  }
): Promise<void> {
  const path = `games/${gameId}/events/${eventId}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.timestampSec !== undefined) {
    clean.timestampSec = Math.max(0, Math.min(LIMITS.TIMESTAMP_MAX_SEC, Number(updates.timestampSec)));
  }
  if (updates.quarter !== undefined) {
    clean.quarter = updates.quarter;
  }
  if (updates.teamSide !== undefined) {
    clean.teamSide = updates.teamSide;
  }
  if (updates.teamId !== undefined) {
    clean.teamId = sanitizeString(updates.teamId, 128);
  }
  if (updates.playerId !== undefined) {
    clean.playerId = sanitizeString(updates.playerId, 128);
  }
  if (updates.isTeamStat !== undefined) {
    clean.isTeamStat = Boolean(updates.isTeamStat);
  }
  if (updates.tags !== undefined) {
    clean.tags = updates.tags
      .map((t) => sanitizeString(t, 40))
      .filter(Boolean)
      .slice(0, LIMITS.EVENT_TAGS_MAX);
  }
  if (updates.shotClassifications !== undefined) {
    clean.shotClassifications = updates.shotClassifications
      .map((c) => sanitizeString(c, LIMITS.SHOT_CLASS_LABEL_MAX))
      .filter(Boolean)
      .slice(0, LIMITS.EVENT_SHOT_CLASS_MAX);
  }
  if (updates.playOutcome !== undefined) {
    clean.playOutcome =
      updates.playOutcome === 'success' || updates.playOutcome === 'fail'
        ? updates.playOutcome
        : 'neutral';
  }
  if (updates.turnoverReason !== undefined) {
    clean.turnoverReason = sanitizeString(updates.turnoverReason, LIMITS.TURNOVER_REASON_LENGTH_MAX);
  }
  if (updates.note !== undefined) {
    clean.note = sanitizeString(updates.note, LIMITS.EVENT_NOTE_MAX);
  }

  try {
    await updateDoc(doc(db, 'games', gameId, 'events', eventId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteGameEvent(gameId: string, eventId: string): Promise<void> {
  const path = `games/${gameId}/events/${eventId}`;
  try {
    await deleteDoc(doc(db, 'games', gameId, 'events', eventId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Explicit User-Triggered Sample Workspace Seeder ---
export async function seedSampleWorkspace(uid: string): Promise<string> {
  const batch = writeBatch(db);
  const ts = serverTimestamp();

  const p1 = generateSafeId('plr');
  const p2 = generateSafeId('plr');
  const p3 = generateSafeId('plr');
  const p4 = generateSafeId('plr');
  const p5 = generateSafeId('plr');

  const samplePlayers: Omit<Player, 'createdAt' | 'updatedAt'>[] = [
    { id: p1, ownerId: uid, name: 'Lukas Weber', jerseyNumber: '4', position: 'PG', heightCm: 188, notes: 'Playmaker, stark im Pick & Roll', isActive: true },
    { id: p2, ownerId: uid, name: 'Jonas Richter', jerseyNumber: '11', position: 'SG', heightCm: 194, notes: 'Catch & Shoot Spezialist', isActive: true },
    { id: p3, ownerId: uid, name: 'Maximilian Becker', jerseyNumber: '23', position: 'SF', heightCm: 199, notes: 'Two-Way Wing', isActive: true },
    { id: p4, ownerId: uid, name: 'Tim Hoffmann', jerseyNumber: '15', position: 'PF', heightCm: 204, notes: 'Stretch Four, Offensiv-Rebound', isActive: true },
    { id: p5, ownerId: uid, name: 'David Krause', jerseyNumber: '34', position: 'C', heightCm: 210, notes: 'Rim Protector & Roll Man', isActive: true },
  ];

  for (const p of samplePlayers) {
    const { id, ...data } = p;
    batch.set(doc(db, 'players', id), { ...data, createdAt: ts, updatedAt: ts });
  }

  const teamHomeId = generateSafeId('team');
  batch.set(doc(db, 'teams', teamHomeId), {
    ownerId: uid,
    name: 'TSV Eagles Herren 1',
    shortName: 'EAG',
    color: '#f97316',
    season: '2026/27',
    playerIds: [p1, p2, p3, p4, p5],
    createdAt: ts,
    updatedAt: ts,
  });

  const csHustle = generateSafeId('cstat');
  const csDeflection = generateSafeId('cstat');
  batch.set(doc(db, 'customStats', csHustle), {
    ownerId: uid,
    code: 'HUSTLE',
    label: 'Hustle / 50-50 Ball',
    category: 'positive',
    color: '#10b981',
    includeInBoxScore: true,
    createdAt: ts,
    updatedAt: ts,
  });
  batch.set(doc(db, 'customStats', csDeflection), {
    ownerId: uid,
    code: 'DEFL',
    label: 'Deflection',
    category: 'tactical',
    color: '#38bdf8',
    includeInBoxScore: true,
    createdAt: ts,
    updatedAt: ts,
  });

  for (const item of DEFAULT_SHOT_CLASSIFICATIONS) {
    const scId = generateSafeId('scls');
    batch.set(doc(db, 'shotClassifications', scId), {
      ownerId: uid,
      ...item,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  const gameId = generateSafeId('game');
  // FIBA Basketball World Cup European Qualifiers: Latvia vs Germany full game
  const sampleYtId = 'uQwV2kv1mdU';
  batch.set(doc(db, 'games', gameId), {
    ownerId: uid,
    title: 'TSV Eagles vs. Baskets Nord (Beispielspiel)',
    date: new Date().toISOString().slice(0, 10),
    competition: 'Regionalliga Spieltag 8',
    youtubeUrl: `https://www.youtube.com/watch?v=${sampleYtId}`,
    youtubeVideoId: sampleYtId,
    homeTeamId: teamHomeId,
    homeTeamName: 'TSV Eagles Herren 1',
    homeTeamColor: '#f97316',
    homeTrackingMode: 'players',
    homePlayerIds: [p1, p2, p3, p4, p5],
    awayTeamId: '',
    awayTeamName: 'Baskets Nord',
    awayTeamColor: '#38bdf8',
    awayTrackingMode: 'team_only',
    awayPlayerIds: [],
    notes: 'Beispielanalyse mit Spieler-Erfassung (Heim) und Team-Erfassung (Gast).',
    createdAt: ts,
    updatedAt: ts,
  });

  const sampleEvents: Array<Omit<GameEvent, 'createdAt' | 'updatedAt'>> = [
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 12, quarter: 'Q1', teamSide: 'home', teamId: teamHomeId, playerId: p2, isTeamStat: false, eventType: 'shot_made_3', customStatId: '', customStatLabel: '', shotX: 16, shotY: 42, linkedEventId: '', tags: ['Pick & Roll', 'Horns'], shotClassifications: ['Catch & Shoot', 'Offen', 'Nach Pick & Roll'], note: 'Freier Corner-Wing Dreier nach Kickout' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 12, quarter: 'Q1', teamSide: 'home', teamId: teamHomeId, playerId: p1, isTeamStat: false, eventType: 'assist', customStatId: '', customStatLabel: '', shotX: -1, shotY: -1, linkedEventId: '', tags: ['Pick & Roll'], shotClassifications: [], note: 'Skip Pass auf Jonas' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 34, quarter: 'Q1', teamSide: 'away', teamId: '', playerId: '', isTeamStat: true, eventType: 'shot_miss_2', customStatId: '', customStatLabel: '', shotX: 54, shotY: 22, linkedEventId: '', tags: ['Zone Defense'], shotClassifications: ['Floater', 'Contested / Bedrängt'], note: 'Guter Contest am Ring' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 36, quarter: 'Q1', teamSide: 'home', teamId: teamHomeId, playerId: p5, isTeamStat: false, eventType: 'rebound_def', customStatId: '', customStatLabel: '', shotX: -1, shotY: -1, linkedEventId: '', tags: ['Box Out'], shotClassifications: [], note: 'Sicherer Defensiv-Rebound' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 49, quarter: 'Q1', teamSide: 'home', teamId: teamHomeId, playerId: p3, isTeamStat: false, eventType: 'shot_made_2', customStatId: '', customStatLabel: '', shotX: 48, shotY: 16, linkedEventId: '', tags: ['Fastbreak'], shotClassifications: ['Layup / Korbleger', 'Transition'], note: 'Transition Layup links' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 68, quarter: 'Q1', teamSide: 'home', teamId: teamHomeId, playerId: p1, isTeamStat: false, eventType: 'custom_stat', customStatId: csDeflection, customStatLabel: 'Deflection', shotX: -1, shotY: -1, linkedEventId: '', tags: ['Press Defense'], shotClassifications: [], note: 'Passweg im High-Post gestört' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 88, quarter: 'Q2', teamSide: 'home', teamId: teamHomeId, playerId: p4, isTeamStat: false, eventType: 'shot_miss_3', customStatId: '', customStatLabel: '', shotX: 82, shotY: 46, linkedEventId: '', tags: ['Pick & Pop'], shotClassifications: ['Catch & Shoot', 'Offen', 'Nach Pick & Roll'], note: 'Offener Pop-Dreier knapp zu kurz' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 90, quarter: 'Q2', teamSide: 'home', teamId: teamHomeId, playerId: p5, isTeamStat: false, eventType: 'rebound_off', customStatId: '', customStatLabel: '', shotX: -1, shotY: -1, linkedEventId: '', tags: ['Second Chance'], shotClassifications: [], note: 'Offensiv-Rebound zwischen zwei Verteidigern' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 92, quarter: 'Q2', teamSide: 'home', teamId: teamHomeId, playerId: p5, isTeamStat: false, eventType: 'shot_made_2', customStatId: '', customStatLabel: '', shotX: 50, shotY: 13, linkedEventId: '', tags: ['Second Chance'], shotClassifications: ['Putback', 'Contested / Bedrängt'], note: 'Putback Korbleger' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 118, quarter: 'Q2', teamSide: 'neutral', teamId: '', playerId: '', isTeamStat: true, eventType: 'video_tag', customStatId: '', customStatLabel: '', shotX: -1, shotY: -1, linkedEventId: '', tags: ['Switch Fehler', 'Video Review'], shotClassifications: [], note: 'Rotation auf Weakside zu spät – im Training besprechen' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 145, quarter: 'Q3', teamSide: 'away', teamId: '', playerId: '', isTeamStat: true, eventType: 'shot_made_3', customStatId: '', customStatLabel: '', shotX: 95, shotY: 15, linkedEventId: '', tags: ['Corner 3'], shotClassifications: ['Catch & Shoot', 'Contested / Bedrängt'], note: 'Gegner trifft aus der Ecke' },
    { id: generateSafeId('ev'), ownerId: uid, gameId, timestampSec: 164, quarter: 'Q3', teamSide: 'home', teamId: teamHomeId, playerId: p3, isTeamStat: false, eventType: 'custom_stat', customStatId: csHustle, customStatLabel: 'Hustle / 50-50 Ball', shotX: -1, shotY: -1, linkedEventId: '', tags: ['Hustle'], shotClassifications: [], note: 'Hechtet nach freiem Ball und sichert Ballbesitz' },
  ];

  for (const ev of sampleEvents) {
    const { id, ...data } = ev;
    batch.set(doc(db, 'games', gameId, 'events', id), { ...data, createdAt: ts, updatedAt: ts });
  }

  try {
    await batch.commit();
    return gameId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'sample_seed');
  }
}
