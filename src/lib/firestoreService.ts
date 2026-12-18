import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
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
  PlayerAccessGrant,
  PlayerAccessStatus,
  PlayerPosition,
  PlayerWorkspaceLink,
  PlayOutcome,
  Quarter,
  QuarterEndMarkers,
  ShotClassification,
  Team,
  TeamSide,
  TimelineOfficialStatsMap,
  TimelineOfficialStatValue,
  TrackingMode,
  UserSettings,
  WorkspaceRole,
} from '../types/basketball';
import {
  auth,
  db,
  handleFirestoreError,
  isAccountAccessVerified,
  isQuizLocalEmail,
  normalizeQuizLoginIdentifier,
  OperationType,
} from './firebase';
import {
  clampMinutesSec,
  clampPlusMinus,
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
    const completionsQ = query(
      collection(db, 'gameCompletions'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const [snap, completionsSnap] = await Promise.all([
      getDocs(q),
      getDocs(completionsQ).catch(() => null),
    ]);
    const completionByGameId = new Map<string, boolean>();
    if (completionsSnap) {
      for (const d of completionsSnap.docs) {
        const data = d.data() as { completed?: unknown };
        if (typeof data.completed === 'boolean') {
          completionByGameId.set(d.id, data.completed);
        }
      }
    }
    return snap.docs
      .map((d) => {
        const data = d.data() as Omit<Game, 'id'>;
        const overrideCompleted = completionByGameId.get(d.id);
        return {
          id: d.id,
          ...data,
          ...(overrideCompleted !== undefined ? { completed: overrideCompleted } : {}),
        };
      })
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
    position?: PlayerPosition;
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
    position: input.position ?? '',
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
    completed?: boolean;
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
    completed: Boolean(input.completed),
    manualBoxScore: Boolean(input.manualBoxScore),
  };

  try {
    if (input.id) {
      const { completed: completedFlag, ...gameFields } = payload;
      await repairAndUpdateGameDoc(id, {
        ...gameFields,
        updatedAt: serverTimestamp(),
      });
      if (input.completed !== undefined) {
        await writeGameCompletionDoc(id, Boolean(completedFlag), uid);
      }
      const updatedSnap = await getDoc(doc(db, 'games', id));
      if (updatedSnap.exists()) {
        return {
          id: updatedSnap.id,
          ...(updatedSnap.data() as Omit<Game, 'id'>),
          ...(input.completed !== undefined ? { completed: Boolean(completedFlag) } : {}),
        };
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

let lastManualBoxRuleDiagnosis = '';

export function getLastManualBoxRuleDiagnosis(): string {
  return lastManualBoxRuleDiagnosis;
}

const GAME_ALLOWED_KEYS = new Set([
  'ownerId', 'title', 'date', 'competition', 'youtubeUrl', 'youtubeVideoId',
  'homeTeamId', 'homeTeamName', 'homeTeamColor', 'homeTrackingMode', 'homePlayerIds',
  'awayTeamId', 'awayTeamName', 'awayTeamColor', 'awayTrackingMode', 'awayPlayerIds',
  'notes', 'completed', 'manualBoxScore', 'manualHomeBoxScore', 'manualAwayBoxScore',
  'quarterEndMarkers', 'createdAt', 'updatedAt',
]);

const GAME_REQUIRED_KEYS = [
  'ownerId', 'title', 'date', 'competition', 'youtubeUrl', 'youtubeVideoId',
  'homeTeamId', 'homeTeamName', 'homeTeamColor', 'homeTrackingMode', 'homePlayerIds',
  'awayTeamId', 'awayTeamName', 'awayTeamColor', 'awayTrackingMode', 'awayPlayerIds',
  'notes', 'createdAt', 'updatedAt',
];

const MANUAL_ENTRY_KEYS = [
  'rowKey', 'playerId', 'displayName', 'jerseyNumber', 'position', 'isTeamRow',
  'minutesSec', 'plusMinus',
  'fg2m', 'fg2a', 'fg3m', 'fg3a', 'ftm', 'fta',
  'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'fd', 'customCounts',
];

const MANUAL_ENTRY_KEY_SET = new Set(MANUAL_ENTRY_KEYS);

const GAME_UPDATE_ALLOWED_AFFECTED_KEYS = new Set([
  'title', 'date', 'competition', 'youtubeUrl', 'youtubeVideoId',
  'homeTeamId', 'homeTeamName', 'homeTeamColor', 'homeTrackingMode', 'homePlayerIds',
  'awayTeamId', 'awayTeamName', 'awayTeamColor', 'awayTrackingMode', 'awayPlayerIds',
  'notes', 'completed', 'manualBoxScore', 'manualHomeBoxScore', 'manualAwayBoxScore',
  'quarterEndMarkers', 'updatedAt',
]);

function isValidQuarterMarkersForRule(val: unknown): boolean {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (!['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2'].includes(k)) return false;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 36000) {
      return false;
    }
  }
  return true;
}

function diagnoseManualEntryRuleIssues(
  label: string,
  entry: unknown
): string[] {
  const out: string[] = [];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return [`${label}[0] ist kein Map-Objekt`];
  }
  const e = entry as Record<string, unknown>;
  const keys = Object.keys(e);
  for (const k of MANUAL_ENTRY_KEYS) {
    if (!(k in e)) out.push(`${label}[0] fehlt Key ${k}`);
  }
  for (const k of keys) {
    if (!MANUAL_ENTRY_KEY_SET.has(k)) out.push(`${label}[0] unerlaubter Key ${k}`);
  }
  if (typeof e.rowKey !== 'string' || e.rowKey.length < 1 || e.rowKey.length > 128) {
    out.push(`${label}[0].rowKey ungültig`);
  }
  if (e.playerId !== null && (typeof e.playerId !== 'string' || e.playerId.length > 128)) {
    out.push(`${label}[0].playerId ungültig (${String(e.playerId)})`);
  }
  if (typeof e.displayName !== 'string' || e.displayName.length < 1 || e.displayName.length > 80) {
    out.push(`${label}[0].displayName ungültig`);
  }
  if (typeof e.jerseyNumber !== 'string' || e.jerseyNumber.length > 6) {
    out.push(`${label}[0].jerseyNumber ungültig`);
  }
  if (typeof e.position !== 'string' || e.position.length > 10) {
    out.push(`${label}[0].position ungültig`);
  }
  if (typeof e.isTeamRow !== 'boolean') {
    out.push(`${label}[0].isTeamRow ungültig`);
  }
  const checkNum = (name: string, min: number, max: number) => {
    const val = e[name];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
      out.push(`${label}[0].${name} ungültig (${String(val)})`);
    }
  };
  checkNum('fg2m', 0, 200);
  checkNum('fg2a', typeof e.fg2m === 'number' ? e.fg2m : 0, 300);
  checkNum('fg3m', 0, 200);
  checkNum('fg3a', typeof e.fg3m === 'number' ? e.fg3m : 0, 300);
  checkNum('ftm', 0, 200);
  checkNum('fta', typeof e.ftm === 'number' ? e.ftm : 0, 300);
  for (const k of ['oreb', 'dreb', 'ast', 'stl', 'blk', 'tov', 'pf', 'fd']) {
    checkNum(k, 0, 200);
  }
  if (
    !e.customCounts ||
    typeof e.customCounts !== 'object' ||
    Array.isArray(e.customCounts) ||
    Object.keys(e.customCounts).length > 50
  ) {
    out.push(`${label}[0].customCounts ungültig`);
  }
  if (e.minutesSec !== undefined) {
    checkNum('minutesSec', 0, 6000);
  }
  if (e.plusMinus !== undefined) {
    checkNum('plusMinus', -200, 200);
  }
  return out;
}

function diagnoseGameUpdateRuleIssues(
  gameId: string,
  existing: Record<string, unknown>,
  merged: Record<string, unknown>,
  clean: Record<string, unknown>,
  uid: string
): string[] {
  const issues: string[] = [];
  if (!uid) issues.push('auth.uid fehlt');
  if (!isAccountAccessVerified(auth.currentUser)) issues.push('email_verified != true');
  if (!LIMITS.ID_PATTERN.test(gameId) || gameId.length < 1 || gameId.length > 128) {
    issues.push(`gameId ungültig (${gameId})`);
  }
  if (existing.ownerId !== uid) issues.push(`ownerId mismatch (${String(existing.ownerId)})`);

  for (const k of GAME_REQUIRED_KEYS) {
    if (!(k in merged)) issues.push(`Fehlendes Pflichtfeld: ${k}`);
  }
  for (const k of Object.keys(merged)) {
    if (!GAME_ALLOWED_KEYS.has(k)) issues.push(`Unerlaubtes Feld auf Spieldokument: ${k}`);
  }
  for (const k of Object.keys(clean)) {
    if (!GAME_UPDATE_ALLOWED_AFFECTED_KEYS.has(k)) {
      issues.push(`Unerlaubter Update-Key: ${k}`);
    }
  }
  if (typeof merged.title !== 'string' || merged.title.length < 1 || merged.title.length > 120) {
    issues.push(`title ungültig (len=${typeof merged.title === 'string' ? merged.title.length : typeof merged.title})`);
  }
  if (typeof merged.date !== 'string' || merged.date.length < 1 || merged.date.length > 20) {
    issues.push(`date ungültig`);
  }
  if (typeof merged.competition !== 'string' || merged.competition.length > 60) {
    issues.push(`competition ungültig`);
  }
  if (typeof merged.youtubeUrl !== 'string' || merged.youtubeUrl.length > 300) {
    issues.push(`youtubeUrl ungültig`);
  }
  if (typeof merged.youtubeVideoId !== 'string' || merged.youtubeVideoId.length > 32) {
    issues.push(`youtubeVideoId ungültig`);
  }
  if (typeof merged.homeTeamId !== 'string' || merged.homeTeamId.length > 128) {
    issues.push(`homeTeamId ungültig`);
  }
  if (typeof merged.homeTeamName !== 'string' || merged.homeTeamName.length < 1 || merged.homeTeamName.length > 80) {
    issues.push(`homeTeamName ungültig`);
  }
  if (typeof merged.homeTeamColor !== 'string' || merged.homeTeamColor.length !== 7) {
    issues.push(`homeTeamColor ungültig (${String(merged.homeTeamColor)})`);
  }
  if (merged.homeTrackingMode !== 'players' && merged.homeTrackingMode !== 'team_only') {
    issues.push(`homeTrackingMode ungültig (${String(merged.homeTrackingMode)})`);
  }
  if (!Array.isArray(merged.homePlayerIds) || merged.homePlayerIds.length > 30) {
    issues.push(`homePlayerIds ungültig (len=${Array.isArray(merged.homePlayerIds) ? merged.homePlayerIds.length : typeof merged.homePlayerIds})`);
  }
  if (typeof merged.awayTeamId !== 'string' || merged.awayTeamId.length > 128) {
    issues.push(`awayTeamId ungültig`);
  }
  if (typeof merged.awayTeamName !== 'string' || merged.awayTeamName.length < 1 || merged.awayTeamName.length > 80) {
    issues.push(`awayTeamName ungültig`);
  }
  if (typeof merged.awayTeamColor !== 'string' || merged.awayTeamColor.length !== 7) {
    issues.push(`awayTeamColor ungültig (${String(merged.awayTeamColor)})`);
  }
  if (merged.awayTrackingMode !== 'players' && merged.awayTrackingMode !== 'team_only') {
    issues.push(`awayTrackingMode ungültig (${String(merged.awayTrackingMode)})`);
  }
  if (!Array.isArray(merged.awayPlayerIds) || merged.awayPlayerIds.length > 30) {
    issues.push(`awayPlayerIds ungültig (len=${Array.isArray(merged.awayPlayerIds) ? merged.awayPlayerIds.length : typeof merged.awayPlayerIds})`);
  }
  if (typeof merged.notes !== 'string' || merged.notes.length > 1000) {
    issues.push(`notes ungültig`);
  }
  if (
    merged.completed !== undefined &&
    merged.completed !== null &&
    typeof merged.completed !== 'boolean'
  ) {
    issues.push(`completed ungültig (${typeof merged.completed})`);
  }
  if (
    merged.manualBoxScore !== undefined &&
    merged.manualBoxScore !== null &&
    typeof merged.manualBoxScore !== 'boolean'
  ) {
    issues.push(`manualBoxScore ungültig (${typeof merged.manualBoxScore})`);
  }
  const checkManualArr = (label: string, arr: unknown) => {
    if (arr === undefined || arr === null) return;
    if (!Array.isArray(arr) || arr.length > 30) {
      issues.push(`${label} kein gültiges Array <= 30`);
      return;
    }
    if (arr.length > 0) {
      issues.push(...diagnoseManualEntryRuleIssues(label, arr[0]));
    }
  };
  checkManualArr('manualHomeBoxScore', merged.manualHomeBoxScore);
  checkManualArr('manualAwayBoxScore', merged.manualAwayBoxScore);
  if (merged.quarterEndMarkers !== undefined && merged.quarterEndMarkers !== null) {
    if (!isValidQuarterMarkersForRule(merged.quarterEndMarkers)) {
      issues.push(`quarterEndMarkers ungültig (${JSON.stringify(merged.quarterEndMarkers)})`);
    }
  }
  if (!(existing.createdAt instanceof Timestamp)) {
    const createdAt = existing.createdAt as { seconds?: unknown } | null | undefined;
    issues.push(
      `createdAt ist kein Firestore Timestamp (instance=${existing.createdAt?.constructor?.name ?? typeof existing.createdAt}, hasSeconds=${typeof createdAt?.seconds})`
    );
  }
  return issues;
}

export async function fetchManualBoxEntries(
  uid: string,
  gameId: string
): Promise<{
  home: ManualBoxScoreEntry[];
  away: ManualBoxScoreEntry[];
  hasEntries: boolean;
}> {
  const path = `games/${gameId}/manualBoxEntries`;
  try {
    const q = query(
      collection(db, 'games', gameId, 'manualBoxEntries'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      return { home: [], away: [], hasEntries: false };
    }
    const homeRaw: Array<{ sortOrder: number; entry: ManualBoxScoreEntry }> = [];
    const awayRaw: Array<{ sortOrder: number; entry: ManualBoxScoreEntry }> = [];

    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const side = data.side === 'away' ? 'away' : 'home';
      const sortOrder = typeof data.sortOrder === 'number' ? data.sortOrder : 0;
      const [sanitized] = sanitizeManualBoxScoreEntries([data]);
      if (!sanitized) continue;
      if (side === 'away') awayRaw.push({ sortOrder, entry: sanitized });
      else homeRaw.push({ sortOrder, entry: sanitized });
    }

    homeRaw.sort((a, b) => a.sortOrder - b.sortOrder);
    awayRaw.sort((a, b) => a.sortOrder - b.sortOrder);

    return {
      home: homeRaw.map((x) => x.entry),
      away: awayRaw.map((x) => x.entry),
      hasEntries: homeRaw.length > 0 || awayRaw.length > 0,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchTimelineOfficialStats(
  uid: string,
  gameId: string
): Promise<TimelineOfficialStatsMap | null> {
  const path = `games/${gameId}/timelineOfficialStats`;
  try {
    const q = query(
      collection(db, 'games', gameId, 'timelineOfficialStats'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const result: TimelineOfficialStatsMap = { home: {}, away: {} };
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const side = data.side === 'away' ? 'away' : 'home';
      const rowKey = sanitizeString(String(data.rowKey ?? ''), 128);
      if (!rowKey) continue;
      result[side][rowKey] = {
        minutesSec: clampMinutesSec(data.minutesSec),
        plusMinus: clampPlusMinus(data.plusMinus),
      };
    }
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveTimelineOfficialStats(
  uid: string,
  gameId: string,
  stats: TimelineOfficialStatsMap
): Promise<TimelineOfficialStatsMap> {
  const path = `games/${gameId}/timelineOfficialStats`;
  const cleanMap: TimelineOfficialStatsMap = { home: {}, away: {} };

  for (const side of ['home', 'away'] as const) {
    let count = 0;
    for (const [rawKey, val] of Object.entries(stats[side] || {})) {
      if (count >= 30) break;
      const rowKey = sanitizeString(rawKey, 128);
      if (!rowKey) continue;
      const minutesSec = clampMinutesSec(val?.minutesSec);
      const plusMinus = clampPlusMinus(val?.plusMinus);
      if (minutesSec > 0 || plusMinus !== 0) {
        cleanMap[side][rowKey] = { minutesSec, plusMinus };
        count += 1;
      }
    }
  }

  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'games', gameId, 'timelineOfficialStats'),
        where('ownerId', '==', uid),
        limit(100)
      )
    );
    const batch = writeBatch(db);
    const ts = serverTimestamp();

    for (const existingDoc of existingSnap.docs) {
      batch.delete(existingDoc.ref);
    }

    for (const side of ['home', 'away'] as const) {
      let idx = 0;
      for (const [rowKey, val] of Object.entries(cleanMap[side])) {
        const entryId = generateSafeId(`tstat_${side === 'home' ? 'h' : 'a'}${idx}`);
        const playerId = rowKey.startsWith('team_') ? '' : rowKey;
        batch.set(doc(db, 'games', gameId, 'timelineOfficialStats', entryId), {
          ownerId: uid,
          gameId,
          side,
          rowKey,
          playerId,
          minutesSec: val.minutesSec,
          plusMinus: val.plusMinus,
          createdAt: ts,
          updatedAt: ts,
        });
        idx += 1;
      }
    }

    await batch.commit();
    return cleanMap;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function repairAndUpdateGameDoc(
  gameId: string,
  clean: Record<string, unknown>
): Promise<void> {
  const path = `games/${gameId}`;
  try {
    await updateDoc(doc(db, 'games', gameId), clean);
  } catch (err) {
    try {
      let snap: Awaited<ReturnType<typeof getDoc>> | null = null;
      try {
        snap = await getDocFromServer(doc(db, 'games', gameId));
      } catch {
        snap = await getDoc(doc(db, 'games', gameId));
      }

      if (snap && snap.exists()) {
        const existing = snap.data() as Record<string, unknown>;
        const repair: Record<string, unknown> = {};
        if (typeof existing.title !== 'string' || existing.title.length < 1) {
          repair.title = 'Basketball Spiel';
        } else if (existing.title.length > 120) {
          repair.title = existing.title.slice(0, 120);
        }
        if (typeof existing.date !== 'string' || existing.date.length < 1) {
          repair.date = new Date().toISOString().slice(0, 10);
        } else if (existing.date.length > 20) {
          repair.date = existing.date.slice(0, 20);
        }
        if (typeof existing.competition !== 'string') repair.competition = '';
        else if (existing.competition.length > 60) repair.competition = existing.competition.slice(0, 60);
        if (typeof existing.youtubeUrl !== 'string') repair.youtubeUrl = '';
        else if (existing.youtubeUrl.length > 300) repair.youtubeUrl = existing.youtubeUrl.slice(0, 300);
        if (typeof existing.youtubeVideoId !== 'string') repair.youtubeVideoId = '';
        else if (existing.youtubeVideoId.length > 32) repair.youtubeVideoId = existing.youtubeVideoId.slice(0, 32);
        if (typeof existing.homeTeamId !== 'string') repair.homeTeamId = '';
        else if (existing.homeTeamId.length > 128) repair.homeTeamId = existing.homeTeamId.slice(0, 128);
        if (typeof existing.homeTeamName !== 'string' || existing.homeTeamName.length < 1) {
          repair.homeTeamName = 'Heimteam';
        } else if (existing.homeTeamName.length > 80) {
          repair.homeTeamName = existing.homeTeamName.slice(0, 80);
        }
        if (typeof existing.awayTeamId !== 'string') repair.awayTeamId = '';
        else if (existing.awayTeamId.length > 128) repair.awayTeamId = existing.awayTeamId.slice(0, 128);
        if (typeof existing.awayTeamName !== 'string' || existing.awayTeamName.length < 1) {
          repair.awayTeamName = 'Gastteam';
        } else if (existing.awayTeamName.length > 80) {
          repair.awayTeamName = existing.awayTeamName.slice(0, 80);
        }
        if (typeof existing.notes !== 'string') repair.notes = '';
        else if (existing.notes.length > 1000) repair.notes = existing.notes.slice(0, 1000);
        if (typeof existing.homeTeamColor !== 'string' || existing.homeTeamColor.length !== 7) {
          repair.homeTeamColor = sanitizeHexColor(String(existing.homeTeamColor ?? ''), '#f97316');
        }
        if (typeof existing.awayTeamColor !== 'string' || existing.awayTeamColor.length !== 7) {
          repair.awayTeamColor = sanitizeHexColor(String(existing.awayTeamColor ?? ''), '#38bdf8');
        }
        if (existing.homeTrackingMode !== 'players' && existing.homeTrackingMode !== 'team_only') {
          repair.homeTrackingMode = 'players';
        }
        if (existing.awayTrackingMode !== 'players' && existing.awayTrackingMode !== 'team_only') {
          repair.awayTrackingMode = 'team_only';
        }
        if (Array.isArray(existing.homePlayerIds) && existing.homePlayerIds.length > 30) {
          repair.homePlayerIds = existing.homePlayerIds.slice(0, 30);
        } else if (!Array.isArray(existing.homePlayerIds)) {
          repair.homePlayerIds = [];
        }
        if (Array.isArray(existing.awayPlayerIds) && existing.awayPlayerIds.length > 30) {
          repair.awayPlayerIds = existing.awayPlayerIds.slice(0, 30);
        } else if (!Array.isArray(existing.awayPlayerIds)) {
          repair.awayPlayerIds = [];
        }
        if (
          existing.completed !== undefined &&
          existing.completed !== null &&
          typeof existing.completed !== 'boolean'
        ) {
          repair.completed = Boolean(existing.completed);
        }
        if (
          existing.manualBoxScore !== undefined &&
          existing.manualBoxScore !== null &&
          typeof existing.manualBoxScore !== 'boolean'
        ) {
          repair.manualBoxScore = Boolean(existing.manualBoxScore);
        }
        if (existing.manualHomeBoxScore !== undefined && existing.manualHomeBoxScore !== null) {
          if (
            !Array.isArray(existing.manualHomeBoxScore) ||
            existing.manualHomeBoxScore.length > 30 ||
            (existing.manualHomeBoxScore.length > 0 &&
              diagnoseManualEntryRuleIssues('manualHomeBoxScore', existing.manualHomeBoxScore[0]).length > 0)
          ) {
            repair.manualHomeBoxScore = Array.isArray(existing.manualHomeBoxScore)
              ? sanitizeManualBoxScoreEntries(existing.manualHomeBoxScore)
              : [];
          }
        }
        if (existing.manualAwayBoxScore !== undefined && existing.manualAwayBoxScore !== null) {
          if (
            !Array.isArray(existing.manualAwayBoxScore) ||
            existing.manualAwayBoxScore.length > 30 ||
            (existing.manualAwayBoxScore.length > 0 &&
              diagnoseManualEntryRuleIssues('manualAwayBoxScore', existing.manualAwayBoxScore[0]).length > 0)
          ) {
            repair.manualAwayBoxScore = Array.isArray(existing.manualAwayBoxScore)
              ? sanitizeManualBoxScoreEntries(existing.manualAwayBoxScore)
              : [];
          }
        }
        if (
          existing.quarterEndMarkers !== undefined &&
          existing.quarterEndMarkers !== null &&
          !isValidQuarterMarkersForRule(existing.quarterEndMarkers)
        ) {
          repair.quarterEndMarkers = sanitizeQuarterEndMarkers(existing.quarterEndMarkers);
        }
        for (const k of Object.keys(existing)) {
          if (!GAME_ALLOWED_KEYS.has(k) && !(k in clean)) {
            repair[k] = deleteField();
          }
        }

        if (Object.keys(repair).length > 0) {
          try {
            await updateDoc(doc(db, 'games', gameId), { ...repair, ...clean });
            return;
          } catch {
            // Fall through to diagnostics below
          }
        }

        const merged = { ...existing, ...repair, ...clean };
        const issues = diagnoseGameUpdateRuleIssues(
          gameId,
          existing,
          merged,
          { ...repair, ...clean },
          typeof existing.ownerId === 'string' ? existing.ownerId : auth.currentUser?.uid || ''
        );
        if (existing.completed === true && clean.completed !== false) {
          issues.push('Spiel ist bereits abgeschlossen (completed=true)');
        }

        lastManualBoxRuleDiagnosis =
          issues.length > 0
            ? issues.join('; ')
            : `Alle Standard-Checks ok (createdAtTs=${existing.createdAt instanceof Timestamp}, completed=${String(existing.completed)}, qMarkers=${JSON.stringify(merged.quarterEndMarkers ?? null)}, repair=${Object.keys(repair).join(',') || 'none'})`;
      } else {
        lastManualBoxRuleDiagnosis = 'Spieldokument existiert nicht in Firestore.';
      }
    } catch (diagErr) {
      lastManualBoxRuleDiagnosis = `Diagnose fehlgeschlagen: ${diagErr instanceof Error ? diagErr.message : String(diagErr)}`;
    }
    const baseMsg = err instanceof Error ? err.message : String(err);
    const wrappedErr = lastManualBoxRuleDiagnosis
      ? new Error(`${baseMsg} [Diagnose: ${lastManualBoxRuleDiagnosis}]`)
      : err;
    handleFirestoreError(wrappedErr, OperationType.UPDATE, path);
  }
}

export async function updateGameManualBoxScore(
  gameId: string,
  updates: {
    manualBoxScore?: boolean;
    manualHomeBoxScore?: ManualBoxScoreEntry[];
    manualAwayBoxScore?: ManualBoxScoreEntry[];
  },
  options?: {
    uid?: string;
    currentManualBoxScore?: boolean;
  }
): Promise<{
  manualBoxScore?: boolean;
  manualHomeBoxScore?: ManualBoxScoreEntry[];
  manualAwayBoxScore?: ManualBoxScoreEntry[];
}> {
  lastManualBoxRuleDiagnosis = '';
  const result: {
    manualBoxScore?: boolean;
    manualHomeBoxScore?: ManualBoxScoreEntry[];
    manualAwayBoxScore?: ManualBoxScoreEntry[];
  } = {};

  const hasEntriesUpdate =
    updates.manualHomeBoxScore !== undefined ||
    updates.manualAwayBoxScore !== undefined;

  if (hasEntriesUpdate) {
    const uid = options?.uid || auth.currentUser?.uid || '';
    if (!uid) {
      lastManualBoxRuleDiagnosis = 'Kein angemeldeter Benutzer (uid fehlt).';
      handleFirestoreError(
        new Error('Missing user authentication'),
        OperationType.WRITE,
        `games/${gameId}/manualBoxEntries`
      );
    }

    const homeEntries =
      updates.manualHomeBoxScore !== undefined
        ? sanitizeManualBoxScoreEntries(updates.manualHomeBoxScore)
        : undefined;
    const awayEntries =
      updates.manualAwayBoxScore !== undefined
        ? sanitizeManualBoxScoreEntries(updates.manualAwayBoxScore)
        : undefined;

    if (homeEntries !== undefined) result.manualHomeBoxScore = homeEntries;
    if (awayEntries !== undefined) result.manualAwayBoxScore = awayEntries;

    const subPath = `games/${gameId}/manualBoxEntries`;
    try {
      const existingSnap = await getDocs(
        query(
          collection(db, 'games', gameId, 'manualBoxEntries'),
          where('ownerId', '==', uid),
          limit(100)
        )
      );

      const batch = writeBatch(db);
      const ts = serverTimestamp();

      for (const existingDoc of existingSnap.docs) {
        const dSide = existingDoc.data()?.side === 'away' ? 'away' : 'home';
        if (
          (dSide === 'home' && homeEntries !== undefined) ||
          (dSide === 'away' && awayEntries !== undefined)
        ) {
          batch.delete(existingDoc.ref);
        }
      }

      const writeSide = (
        side: 'home' | 'away',
        entries: ManualBoxScoreEntry[] | undefined
      ) => {
        if (!entries) return;
        entries.forEach((entry, index) => {
          const entryId = generateSafeId(`mbox_${side === 'home' ? 'h' : 'a'}${index}`);
          batch.set(doc(db, 'games', gameId, 'manualBoxEntries', entryId), {
            ownerId: uid,
            gameId,
            side,
            sortOrder: index,
            rowKey: entry.rowKey,
            playerId: entry.playerId || '',
            displayName: entry.displayName,
            jerseyNumber: entry.jerseyNumber,
            position: entry.position,
            isTeamRow: entry.isTeamRow,
            minutesSec: clampMinutesSec(entry.minutesSec),
            plusMinus: clampPlusMinus(entry.plusMinus),
            fg2m: entry.fg2m,
            fg2a: entry.fg2a,
            fg3m: entry.fg3m,
            fg3a: entry.fg3a,
            ftm: entry.ftm,
            fta: entry.fta,
            oreb: entry.oreb,
            dreb: entry.dreb,
            ast: entry.ast,
            stl: entry.stl,
            blk: entry.blk,
            tov: entry.tov,
            pf: entry.pf,
            fd: entry.fd,
            customCounts: entry.customCounts || {},
            createdAt: ts,
            updatedAt: ts,
          });
        });
      };

      writeSide('home', homeEntries);
      writeSide('away', awayEntries);

      await batch.commit();
    } catch (err) {
      lastManualBoxRuleDiagnosis = `Subcollection-Speicherung fehlgeschlagen (${subPath}): ${
        err instanceof Error ? err.message : String(err)
      }`;
      handleFirestoreError(err, OperationType.WRITE, subPath);
    }

    if (updates.manualBoxScore !== undefined) {
      const nextFlag = Boolean(updates.manualBoxScore);
      result.manualBoxScore = nextFlag;
      if (options?.currentManualBoxScore !== nextFlag) {
        try {
          await repairAndUpdateGameDoc(gameId, {
            manualBoxScore: nextFlag,
            updatedAt: serverTimestamp(),
          });
        } catch (flagErr) {
          // Box score entries are already persisted in manualBoxEntries subcollection;
          // App.tsx also treats non-empty manualBoxEntries as active manual mode.
          console.warn('Could not sync manualBoxScore flag on game doc:', flagErr);
        }
      }
    }

    return result;
  }

  if (updates.manualBoxScore !== undefined) {
    const val = Boolean(updates.manualBoxScore);
    result.manualBoxScore = val;
    await repairAndUpdateGameDoc(gameId, {
      manualBoxScore: val,
      updatedAt: serverTimestamp(),
    });
  }

  return result;
}

export async function updateGameQuarterEndMarkers(
  gameId: string,
  markers: QuarterEndMarkers
): Promise<QuarterEndMarkers> {
  const cleanMarkers = sanitizeQuarterEndMarkers(markers);
  await repairAndUpdateGameDoc(gameId, {
    quarterEndMarkers: cleanMarkers,
    updatedAt: serverTimestamp(),
  });
  return cleanMarkers;
}

async function writeGameCompletionDoc(
  gameId: string,
  completed: boolean,
  explicitOwnerId?: string
): Promise<boolean> {
  const val = Boolean(completed);
  const compRef = doc(db, 'gameCompletions', gameId);
  const path = `gameCompletions/${gameId}`;

  let existingCompSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
  try {
    existingCompSnap = await getDocFromServer(compRef);
  } catch {
    try {
      existingCompSnap = await getDoc(compRef);
    } catch {
      existingCompSnap = null;
    }
  }

  if (existingCompSnap && existingCompSnap.exists()) {
    try {
      await updateDoc(compRef, {
        completed: val,
        updatedAt: serverTimestamp(),
      });
      return val;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  let ownerId = sanitizeString(explicitOwnerId || '', 128);
  if (!ownerId) {
    try {
      const gameSnap = await getDoc(doc(db, 'games', gameId));
      const rawOwner = gameSnap.exists() ? gameSnap.data()?.ownerId : undefined;
      if (typeof rawOwner === 'string') ownerId = rawOwner;
    } catch {
      // handled below if empty
    }
  }
  if (!ownerId) {
    ownerId = auth.currentUser?.uid || '';
  }

  try {
    await setDoc(compRef, {
      ownerId,
      gameId,
      completed: val,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return val;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateGameCompleted(
  gameId: string,
  completed: boolean,
  ownerId?: string
): Promise<boolean> {
  const val = await writeGameCompletionDoc(gameId, completed, ownerId);
  try {
    await updateDoc(doc(db, 'games', gameId), {
      completed: val,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Primary completion state is persisted in gameCompletions/{gameId}
  }
  return val;
}

export async function deleteGameDoc(gameId: string): Promise<void> {
  const path = `games/${gameId}`;
  try {
    await deleteDoc(doc(db, 'games', gameId));
    try {
      await deleteDoc(doc(db, 'gameCompletions', gameId));
    } catch {
      // Optional completion record cleanup
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Player Access & Quiz-App Workspace Coupling ---
export async function fetchCoachPlayerAccessList(
  coachId: string
): Promise<PlayerAccessGrant[]> {
  const path = 'playerAccess';
  try {
    const q = query(
      collection(db, path),
      where('coachId', '==', coachId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const raw = d.data() as Omit<PlayerAccessGrant, 'id'>;
        return {
          id: d.id,
          ...raw,
          role: (raw.role === 'admin' || raw.role === 'coach' ? raw.role : 'player') as WorkspaceRole,
          teamIds: Array.isArray(raw.teamIds) ? raw.teamIds : [],
          canTrackStats: Boolean(raw.canTrackStats),
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email, 'de'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function savePlayerAccessGrant(
  coachId: string,
  coachName: string,
  input: {
    id?: string;
    email: string;
    playerId: string;
    playerName: string;
    role?: WorkspaceRole;
    teamIds?: string[];
    canTrackStats?: boolean;
    status?: PlayerAccessStatus;
  }
): Promise<PlayerAccessGrant> {
  const id = input.id || generateSafeId('pacc');
  const path = `playerAccess/${id}`;
  const normalizedEmail = normalizeQuizLoginIdentifier(sanitizeString(input.email, 150));
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Bitte gib einen gültigen Benutzernamen oder eine gültige E-Mail-Adresse ein.');
  }
  const cleanCoachName = sanitizeString(coachName, 100) || 'Admin';
  const role: WorkspaceRole =
    input.role === 'admin' || input.role === 'coach' ? input.role : 'player';
  const teamIds = (input.teamIds || [])
    .map((tid) => sanitizeString(tid, 128))
    .filter(Boolean)
    .slice(0, 20);
  const canTrackStats =
    role === 'admin' || role === 'coach' ? true : Boolean(input.canTrackStats);

  const payload = {
    coachName: cleanCoachName,
    playerId: sanitizeString(input.playerId || '', 128),
    playerName: sanitizeString(input.playerName || '', LIMITS.PLAYER_NAME_MAX),
    email: normalizedEmail,
    role,
    teamIds,
    canTrackStats,
    status: (input.status === 'revoked' ? 'revoked' : 'active') as PlayerAccessStatus,
  };

  try {
    if (input.id) {
      await updateDoc(doc(db, 'playerAccess', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'playerAccess', id), {
        coachId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id, coachId, ...payload };
  } catch (err) {
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function togglePlayerAccessStatus(
  accessId: string,
  status: PlayerAccessStatus
): Promise<void> {
  const path = `playerAccess/${accessId}`;
  try {
    await updateDoc(doc(db, 'playerAccess', accessId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function togglePlayerStatTrackingPermission(
  accessId: string,
  canTrackStats: boolean
): Promise<void> {
  const path = `playerAccess/${accessId}`;
  try {
    await updateDoc(doc(db, 'playerAccess', accessId), {
      canTrackStats: Boolean(canTrackStats),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePlayerAccessGrant(accessId: string): Promise<void> {
  const path = `playerAccess/${accessId}`;
  try {
    await deleteDoc(doc(db, 'playerAccess', accessId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function resolvePlayerWorkspaceAccess(
  uid: string,
  email: string | null | undefined,
  emailVerified: boolean,
  preferredCoachId?: string
): Promise<{
  activeLink: PlayerWorkspaceLink | null;
  availableGrants: PlayerAccessGrant[];
}> {
  const normalizedEmail = (email || '').trim().toLowerCase();
  const hasTrustedIdentity = emailVerified || isQuizLocalEmail(normalizedEmail);
  if (!uid || !normalizedEmail || !hasTrustedIdentity) {
    return { activeLink: null, availableGrants: [] };
  }

  const grantsPath = 'playerAccess';
  let availableGrants: PlayerAccessGrant[] = [];
  try {
    const q = query(
      collection(db, grantsPath),
      where('email', '==', normalizedEmail),
      limit(20)
    );
    const snap = await getDocs(q);
    availableGrants = snap.docs
      .map((d) => {
        const raw = d.data() as Omit<PlayerAccessGrant, 'id'>;
        return {
          id: d.id,
          ...raw,
          role: (raw.role === 'admin' || raw.role === 'coach' ? raw.role : 'player') as WorkspaceRole,
          teamIds: Array.isArray(raw.teamIds) ? raw.teamIds : [],
          canTrackStats: Boolean(raw.canTrackStats),
        };
      })
      .filter((g) => g.status === 'active')
      .sort((a, b) => a.coachName.localeCompare(b.coachName, 'de'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, grantsPath);
  }

  const linkPath = `playerLinks/${uid}`;
  const linkRef = doc(db, 'playerLinks', uid);

  try {
    const existingSnap = await getDoc(linkRef);
    const existingData = existingSnap.exists()
      ? (existingSnap.data() as Partial<PlayerWorkspaceLink>)
      : null;

    if (availableGrants.length === 0) {
      if (existingSnap.exists()) {
        await deleteDoc(linkRef);
      }
      return { activeLink: null, availableGrants: [] };
    }

    const chosenGrant =
      (preferredCoachId
        ? availableGrants.find((g) => g.coachId === preferredCoachId)
        : undefined) ||
      (existingData?.accessId
        ? availableGrants.find((g) => g.id === existingData.accessId)
        : undefined) ||
      availableGrants[0];

    const grantRole: WorkspaceRole =
      chosenGrant.role === 'admin' || chosenGrant.role === 'coach'
        ? chosenGrant.role
        : 'player';
    const grantTeamIds = Array.isArray(chosenGrant.teamIds) ? chosenGrant.teamIds : [];
    const grantCanTrack = Boolean(chosenGrant.canTrackStats);

    const existingTeamIds = Array.isArray(existingData?.teamIds)
      ? existingData.teamIds
      : [];
    const teamIdsDiffer =
      existingTeamIds.length !== grantTeamIds.length ||
      existingTeamIds.some((id, idx) => id !== grantTeamIds[idx]);

    const needsSync =
      !existingData ||
      existingData.accessId !== chosenGrant.id ||
      existingData.coachId !== chosenGrant.coachId ||
      existingData.coachName !== chosenGrant.coachName ||
      (existingData.playerId || '') !== (chosenGrant.playerId || '') ||
      existingData.email !== normalizedEmail ||
      existingData.role !== grantRole ||
      Boolean(existingData.canTrackStats) !== grantCanTrack ||
      teamIdsDiffer;

    const nextLink: PlayerWorkspaceLink = {
      uid,
      email: normalizedEmail,
      coachId: chosenGrant.coachId,
      coachName: chosenGrant.coachName,
      playerId: chosenGrant.playerId || '',
      accessId: chosenGrant.id,
      role: grantRole,
      teamIds: grantTeamIds,
      canTrackStats: grantCanTrack,
    };

    if (needsSync) {
      if (existingSnap.exists()) {
        await updateDoc(linkRef, {
          email: nextLink.email,
          coachId: nextLink.coachId,
          coachName: nextLink.coachName,
          playerId: nextLink.playerId,
          accessId: nextLink.accessId,
          role: grantRole,
          teamIds: grantTeamIds,
          canTrackStats: grantCanTrack,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(linkRef, {
          ...nextLink,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    return { activeLink: nextLink, availableGrants };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, linkPath);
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
    eventType?: EventType;
    customStatId?: string;
    customStatLabel?: string;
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
  if (updates.eventType !== undefined) {
    clean.eventType = updates.eventType;
  }
  if (updates.customStatId !== undefined) {
    clean.customStatId = sanitizeString(updates.customStatId, 128);
  }
  if (updates.customStatLabel !== undefined) {
    clean.customStatLabel = sanitizeString(updates.customStatLabel, LIMITS.CUSTOM_STAT_LABEL_MAX);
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
    { id: p1, ownerId: uid, name: 'Lukas Weber', jerseyNumber: '4', position: '', heightCm: 188, notes: 'Playmaker, stark im Pick & Roll', isActive: true },
    { id: p2, ownerId: uid, name: 'Jonas Richter', jerseyNumber: '11', position: '', heightCm: 194, notes: 'Catch & Shoot Spezialist', isActive: true },
    { id: p3, ownerId: uid, name: 'Maximilian Becker', jerseyNumber: '23', position: '', heightCm: 199, notes: 'Two-Way Wing', isActive: true },
    { id: p4, ownerId: uid, name: 'Tim Hoffmann', jerseyNumber: '15', position: '', heightCm: 204, notes: 'Stretch Four, Offensiv-Rebound', isActive: true },
    { id: p5, ownerId: uid, name: 'David Krause', jerseyNumber: '34', position: '', heightCm: 210, notes: 'Rim Protector & Roll Man', isActive: true },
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
