import type {
  EventType,
  GameEvent,
  ManualBoxScoreEntry,
  Quarter,
  QuarterEndMarkers,
  UserSettings,
} from '../types/basketball';

/**
 * Limits matching firebase-blueprint.json verbatim so client validation
 * stays 100% synchronized with firestore.rules.
 */
export const LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  HEX_COLOR_PATTERN: /^#[0-9a-fA-F]{6}$/,
  PLAYER_NAME_MAX: 80,
  JERSEY_MAX: 6,
  NOTES_MAX: 300,
  TEAM_NAME_MAX: 80,
  TEAM_SHORT_MAX: 8,
  SEASON_MAX: 40,
  TEAM_PLAYERS_MAX: 30,
  GAME_PLAYERS_MAX: 30,
  CUSTOM_STAT_CODE_MAX: 12,
  CUSTOM_STAT_LABEL_MAX: 60,
  GAME_TITLE_MAX: 120,
  GAME_COMPETITION_MAX: 60,
  GAME_NOTES_MAX: 1000,
  YOUTUBE_URL_MAX: 300,
  EVENT_TAGS_MAX: 10,
  PLAY_TAGS_MAX: 40,
  PLAY_TAG_LENGTH_MAX: 40,
  TURNOVER_REASONS_MAX: 30,
  TURNOVER_REASON_LENGTH_MAX: 50,
  SHOT_CLASS_GROUP_MAX: 40,
  SHOT_CLASS_LABEL_MAX: 50,
  EVENT_SHOT_CLASS_MAX: 15,
  EVENT_NOTE_MAX: 240,
  TIMESTAMP_MAX_SEC: 36000,
};

export const DEFAULT_PLAY_TAGS: string[] = [
  'Pick & Roll',
  'Fastbreak',
  'Zone Defense',
  'ATO',
  'Press Defense',
  'Box Out',
  'Highlight',
];

export const DEFAULT_TURNOVER_REASONS: string[] = [
  "Fehlpass",
  "Steal (Pass)",
  "Steal (Dribbling)",
  "Schrittfehler",
  "Dribbling-Fehler",
  "Offensiv-Foul",
  "Aus / Seitenaus",
  "Zeitregel (3s/5s/8s/24s)",
  "Rückspiel",
  "Fangfehler / Missverständnis",
  "3s",
  "8s",
  "24s"
];

export const DEFAULT_PTS_PER_TSA_THRESHOLDS: [number, number, number] = [0.6, 0.8, 1.0];

export const DEFAULT_PTS_PER_TSA_COLORS: [string, string, string, string] = [
  '#fb7185', // < 0.6 (Rot)
  '#fb923c', // 0.6 - <0.8 (Orange)
  '#facc15', // 0.8 - <1.0 (Gelb)
  '#34d399', // >= 1.0 (Grün)
];

export const DEFAULT_USER_SETTINGS: UserSettings = {
  playTags: DEFAULT_PLAY_TAGS,
  turnoverReasons: DEFAULT_TURNOVER_REASONS,
  defaultPreRollSec: 10,
  seekStepSec: 5,
  enableFollowUpPrompts: true,
  autoKeepShotClassifications: false,
  defaultHomeTrackingMode: 'players',
  defaultAwayTrackingMode: 'team_only',
  ptsPerTsaThresholds: [...DEFAULT_PTS_PER_TSA_THRESHOLDS],
  ptsPerTsaColors: [...DEFAULT_PTS_PER_TSA_COLORS],
};

export const DEFAULT_SHOT_CLASSIFICATIONS: Array<{
  group: string;
  label: string;
  color: string;
  sortOrder: number;
}> = [
  { group: 'Wurfart', label: 'Catch & Shoot', color: '#38bdf8', sortOrder: 10 },
  { group: 'Wurfart', label: 'Pull-Up', color: '#38bdf8', sortOrder: 20 },
  { group: 'Wurfart', label: 'Layup / Korbleger', color: '#38bdf8', sortOrder: 30 },
  { group: 'Wurfart', label: 'Floater', color: '#38bdf8', sortOrder: 40 },
  { group: 'Wurfart', label: 'Stepback', color: '#38bdf8', sortOrder: 50 },
  { group: 'Wurfart', label: 'Putback', color: '#38bdf8', sortOrder: 60 },
  { group: 'Verteidigung', label: 'Offen', color: '#10b981', sortOrder: 70 },
  { group: 'Verteidigung', label: 'Contested / Bedrängt', color: '#f59e0b', sortOrder: 80 },
  { group: 'Verteidigung', label: 'Stark bedrängt', color: '#f43f5e', sortOrder: 90 },
  { group: 'Entstehung', label: 'Nach Pick & Roll', color: '#a78bfa', sortOrder: 100 },
  { group: 'Entstehung', label: 'Transition', color: '#a78bfa', sortOrder: 110 },
  { group: 'Entstehung', label: 'Off-Ball Screen', color: '#a78bfa', sortOrder: 120 },
];

export function sanitizeString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export function sanitizeHexColor(val: string, fallback = '#f97316'): string {
  const trimmed = val.trim();
  return LIMITS.HEX_COLOR_PATTERN.test(trimmed) ? trimmed : fallback;
}

export function sanitizePtsPerTsaThresholds(
  raw: unknown
): [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3) {
    return [...DEFAULT_PTS_PER_TSA_THRESHOLDS];
  }
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 5)) {
    return [...DEFAULT_PTS_PER_TSA_THRESHOLDS];
  }
  const rounded = nums.map((n) => Number(n.toFixed(2))) as [number, number, number];
  if (!(rounded[0] < rounded[1] && rounded[1] < rounded[2])) {
    return [...DEFAULT_PTS_PER_TSA_THRESHOLDS];
  }
  return rounded;
}

export function sanitizePtsPerTsaColors(
  raw: unknown
): [string, string, string, string] {
  if (!Array.isArray(raw) || raw.length !== 4) {
    return [...DEFAULT_PTS_PER_TSA_COLORS];
  }
  return [
    sanitizeHexColor(String(raw[0] ?? ''), DEFAULT_PTS_PER_TSA_COLORS[0]),
    sanitizeHexColor(String(raw[1] ?? ''), DEFAULT_PTS_PER_TSA_COLORS[1]),
    sanitizeHexColor(String(raw[2] ?? ''), DEFAULT_PTS_PER_TSA_COLORS[2]),
    sanitizeHexColor(String(raw[3] ?? ''), DEFAULT_PTS_PER_TSA_COLORS[3]),
  ];
}

export const MANUAL_BOX_ROWS_MAX = 30;

function clampNonNegInt(val: unknown, max = 200): number {
  const n = Math.round(Number(val) || 0);
  return Math.max(0, Math.min(max, n));
}

export function clampMinutesSec(val: unknown): number {
  const n = Math.round(Number(val) || 0);
  return Math.max(0, Math.min(6000, n));
}

export function clampPlusMinus(val: unknown): number {
  const n = Math.round(Number(val) || 0);
  return Math.max(-200, Math.min(200, n));
}

export function parseMinutesInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    const mins = Math.max(0, parseInt(parts[0] || '0', 10) || 0);
    const secs = Math.max(0, Math.min(59, parseInt(parts[1] || '0', 10) || 0));
    return clampMinutesSec(mins * 60 + secs);
  }
  const normalized = trimmed.replace(',', '.');
  const mins = Number(normalized);
  if (!Number.isFinite(mins) || mins <= 0) return 0;
  return clampMinutesSec(Math.round(mins * 60));
}

export function formatMinutesSec(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '–';
  const total = Math.max(0, Math.round(sec));
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatMinutesInputValue(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  return formatMinutesSec(sec);
}

export function formatPlusMinus(
  val?: number | null,
  showZero = false
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '–';
  const n = Math.round(val);
  if (n > 0) return `+${n}`;
  if (n < 0) return `${n}`;
  return showZero ? '0' : '–';
}

export function sanitizeManualBoxScoreEntries(
  raw: unknown
): ManualBoxScoreEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ManualBoxScoreEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rowKey = sanitizeString(String(obj.rowKey ?? ''), 128);
    if (!rowKey) continue;
    const fg2m = clampNonNegInt(obj.fg2m, 200);
    const fg2a = Math.max(fg2m, clampNonNegInt(obj.fg2a, 300));
    const fg3m = clampNonNegInt(obj.fg3m, 200);
    const fg3a = Math.max(fg3m, clampNonNegInt(obj.fg3a, 300));
    const ftm = clampNonNegInt(obj.ftm, 200);
    const fta = Math.max(ftm, clampNonNegInt(obj.fta, 300));

    const customCounts: Record<string, number> = {};
    if (obj.customCounts && typeof obj.customCounts === 'object') {
      let count = 0;
      for (const [k, v] of Object.entries(obj.customCounts as Record<string, unknown>)) {
        if (count >= 50) break;
        const cleanKey = sanitizeString(k, 128);
        if (!cleanKey) continue;
        const num = clampNonNegInt(v, 200);
        if (num > 0) {
          customCounts[cleanKey] = num;
          count += 1;
        }
      }
    }

    const playerIdRaw = obj.playerId;
    const playerId =
      playerIdRaw === null || playerIdRaw === undefined || playerIdRaw === ''
        ? ''
        : sanitizeString(String(playerIdRaw), 128);

    const isTeamRow = Boolean(obj.isTeamRow);

    out.push({
      rowKey,
      playerId,
      displayName: sanitizeString(String(obj.displayName ?? ''), LIMITS.TEAM_NAME_MAX) || 'Spieler',
      jerseyNumber: sanitizeString(String(obj.jerseyNumber ?? ''), LIMITS.JERSEY_MAX),
      position: sanitizeString(String(obj.position ?? ''), 10),
      isTeamRow,
      minutesSec: isTeamRow ? 0 : clampMinutesSec(obj.minutesSec),
      plusMinus: isTeamRow ? 0 : clampPlusMinus(obj.plusMinus),
      fg2m,
      fg2a,
      fg3m,
      fg3a,
      ftm,
      fta,
      oreb: clampNonNegInt(obj.oreb, 200),
      dreb: clampNonNegInt(obj.dreb, 200),
      ast: clampNonNegInt(obj.ast, 200),
      stl: clampNonNegInt(obj.stl, 200),
      blk: clampNonNegInt(obj.blk, 200),
      tov: clampNonNegInt(obj.tov, 200),
      pf: clampNonNegInt(obj.pf, 200),
      fd: clampNonNegInt(obj.fd, 200),
      customCounts,
    });
    if (out.length >= MANUAL_BOX_ROWS_MAX) break;
  }
  return out;
}

export function generateSafeId(prefix = 'id'): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

/**
 * Extracts a 11-char (or up to 32-char safe) YouTube video ID from any standard YouTube URL:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://www.youtube.com/live/VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 * - https://www.youtube.com/shorts/VIDEO_ID
 * - or raw video ID
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const normalized = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0];
      if (seg && LIMITS.ID_PATTERN.test(seg) && seg.length <= 32) return seg;
    }

    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const vParam = url.searchParams.get('v');
      if (vParam && LIMITS.ID_PATTERN.test(vParam) && vParam.length <= 32) {
        return vParam;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => ['embed', 'live', 'shorts', 'v'].includes(p));
      if (markerIdx !== -1 && parts[markerIdx + 1]) {
        const candidate = parts[markerIdx + 1];
        if (LIMITS.ID_PATTERN.test(candidate) && candidate.length <= 32) {
          return candidate;
        }
      }
    }
  } catch {
    // Fallback regex
  }

  const match = trimmed.match(/(?:v=|\/embed\/|\/live\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{6,32})/);
  return match ? match[1] : null;
}

export function formatVideoTime(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Determines whether normalized half-court coordinates (0..100, 0..100)
 * correspond to a 3-point shot or a 2-point shot based on FIBA court proportions.
 *
 * Half-court viewBox: width 150 (15m), height 140 (14m).
 * Hoop center is at x=50% (7.5m), y = 1.575 / 14 = 11.25% from baseline top.
 * 3PT arc radius is 6.75m -> in X: 45%, in Y: 48.2%.
 * Corner 3PT lines are at 0.9m from sidelines -> x < 6% or x > 94%.
 */
export function isThreePointCoordinate(shotX: number, shotY: number): boolean {
  if (shotX < 0 || shotY < 0) return false;
  // Convert percentage coordinates back to meters (15m wide x 14m deep half-court)
  const xm = (shotX / 100) * 15;
  const ym = (shotY / 100) * 14;
  const hoopX = 7.5;
  const hoopY = 1.575;

  // Corner 3 straight sideline zones (y <= 2.99m, x <= 0.9m or x >= 14.1m)
  if (ym <= 2.99) {
    return xm <= 0.9 || xm >= 14.1;
  }

  const dx = xm - hoopX;
  const dy = ym - hoopY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  return dist >= 6.75;
}

export function getShotZoneLabel(shotX: number, shotY: number): string {
  if (shotX < 0 || shotY < 0) return 'Unbekannt';
  const xm = (shotX / 100) * 15;
  const ym = (shotY / 100) * 14;
  const dx = xm - 7.5;
  const dy = ym - 1.575;
  const dist = Math.sqrt(dx * dx + dy * dy);

  if (isThreePointCoordinate(shotX, shotY)) {
    if (ym <= 3.2) return xm < 7.5 ? 'Corner 3 Links' : 'Corner 3 Rechts';
    if (Math.abs(dx) <= 2.8) return 'Top of Key 3';
    return dx < 0 ? 'Wing 3 Links' : 'Wing 3 Rechts';
  }
  if (dist <= 2.4 && ym <= 5.8) return 'Zone / Korbnähe';
  if (xm >= 5.05 && xm <= 9.95 && ym <= 5.8) return 'Paint / Mitteldistanz';
  return 'Mitteldistanz';
}

export const EVENT_TYPE_LABELS: Record<EventType, { short: string; label: string; color: string }> = {
  shot_made_2: { short: '2PT+', label: '2er Treffer', color: '#10b981' },
  shot_miss_2: { short: '2PT-', label: '2er Fehlwurf', color: '#f43f5e' },
  shot_made_3: { short: '3PT+', label: '3er Treffer', color: '#10b981' },
  shot_miss_3: { short: '3PT-', label: '3er Fehlwurf', color: '#f43f5e' },
  ft_made: { short: 'FT+', label: 'Freiwurf Treffer', color: '#34d399' },
  ft_miss: { short: 'FT-', label: 'Freiwurf Fehlwurf', color: '#fb7185' },
  assist: { short: 'AST', label: 'Assist', color: '#38bdf8' },
  rebound_off: { short: 'OREB', label: 'Offensiv-Rebound', color: '#f59e0b' },
  rebound_def: { short: 'DREB', label: 'Defensiv-Rebound', color: '#60a5fa' },
  turnover: { short: 'TOV', label: 'Turnover', color: '#ef4444' },
  steal: { short: 'STL', label: 'Steal', color: '#22d3ee' },
  block: { short: 'BLK', label: 'Block', color: '#a78bfa' },
  foul: { short: 'PF', label: 'Foul', color: '#fb923c' },
  foul_offensive: { short: 'OF', label: 'Offensiv-Foul', color: '#f97316' },
  foul_drawn: { short: 'FD', label: 'Foul gezogen', color: '#34d399' },
  custom_stat: { short: 'STAT', label: 'Eigene Statistik', color: '#c084fc' },
  video_tag: { short: 'TAG', label: 'Video-Tag', color: '#94a3b8' },
};

export const QUARTERS: Quarter[] = ['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2'];

export function sanitizeQuarterEndMarkers(raw: unknown): QuarterEndMarkers {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: QuarterEndMarkers = {};
  for (const q of QUARTERS) {
    const val = obj[q];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[q] = Math.max(0, Math.min(LIMITS.TIMESTAMP_MAX_SEC, Math.round(val)));
    }
  }
  return out;
}

export function hasQuarterEndMarkers(
  markers?: QuarterEndMarkers | null
): boolean {
  if (!markers) return false;
  return QUARTERS.some(
    (q) => typeof markers[q] === 'number' && Number.isFinite(markers[q])
  );
}

export function resolveQuarterForTimestamp(
  timestampSec: number,
  markers?: QuarterEndMarkers | null
): Quarter | null {
  if (!markers) return null;
  const entries: Array<{ quarter: Quarter; endSec: number }> = [];
  for (const q of QUARTERS) {
    const val = markers[q];
    if (typeof val === 'number' && Number.isFinite(val)) {
      entries.push({ quarter: q, endSec: val });
    }
  }
  if (entries.length === 0) return null;

  // Sort by timestamp ascending (and canonical quarter order on ties) so resolution stays consistent
  entries.sort(
    (a, b) =>
      a.endSec - b.endSec ||
      QUARTERS.indexOf(a.quarter) - QUARTERS.indexOf(b.quarter)
  );

  for (const entry of entries) {
    if (timestampSec <= entry.endSec) {
      return entry.quarter;
    }
  }

  const lastQuarter = entries[entries.length - 1].quarter;
  const lastIdx = QUARTERS.indexOf(lastQuarter);
  return QUARTERS[Math.min(QUARTERS.length - 1, lastIdx + 1)];
}

export function applyQuarterEndMarkersToEvents(
  events: GameEvent[],
  markers?: QuarterEndMarkers | null
): GameEvent[] {
  if (!hasQuarterEndMarkers(markers)) return events;
  return events.map((ev) => {
    const autoQ = resolveQuarterForTimestamp(ev.timestampSec, markers);
    return autoQ && autoQ !== ev.quarter ? { ...ev, quarter: autoQ } : ev;
  });
}
