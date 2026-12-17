export type PlayerPosition = 'PG' | 'SG' | 'SF' | 'PF' | 'C' | 'G' | 'F' | '';

export interface Player {
  id: string;
  ownerId: string;
  name: string;
  jerseyNumber: string;
  position: PlayerPosition;
  heightCm: number;
  notes: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Team {
  id: string;
  ownerId: string;
  name: string;
  shortName: string;
  color: string;
  season: string;
  playerIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CustomStatCategory = 'positive' | 'negative' | 'tactical';

export interface CustomStat {
  id: string;
  ownerId: string;
  code: string;
  label: string;
  category: CustomStatCategory;
  color: string;
  includeInBoxScore: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShotClassification {
  id: string;
  ownerId: string;
  group: string;
  label: string;
  color: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TrackingMode = 'players' | 'team_only';

export type QuarterEndMarkers = Partial<Record<Quarter, number>>;

export interface TimelineOfficialStatValue {
  minutesSec: number;
  plusMinus: number;
}

export interface TimelineOfficialStatsMap {
  home: Record<string, TimelineOfficialStatValue>;
  away: Record<string, TimelineOfficialStatValue>;
}

export interface Game {
  id: string;
  ownerId: string;
  title: string;
  date: string;
  competition: string;
  youtubeUrl: string;
  youtubeVideoId: string;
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
  manualHomeBoxScore?: ManualBoxScoreEntry[];
  manualAwayBoxScore?: ManualBoxScoreEntry[];
  timelineOfficialStats?: TimelineOfficialStatsMap;
  quarterEndMarkers?: QuarterEndMarkers;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PlayerAccessStatus = 'active' | 'revoked';

export type WorkspaceRole = 'admin' | 'coach' | 'player';

export interface PlayerAccessGrant {
  id: string;
  coachId: string;
  coachName: string;
  playerId: string;
  playerName: string;
  email: string;
  role?: WorkspaceRole;
  teamIds?: string[];
  canTrackStats?: boolean;
  status: PlayerAccessStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlayerWorkspaceLink {
  uid: string;
  email: string;
  coachId: string;
  coachName: string;
  playerId: string;
  accessId: string;
  role?: WorkspaceRole;
  teamIds?: string[];
  canTrackStats?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ManualBoxScoreEntry {
  rowKey: string;
  playerId: string | null;
  displayName: string;
  jerseyNumber: string;
  position: string;
  isTeamRow: boolean;
  minutesSec?: number;
  plusMinus?: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  oreb: number;
  dreb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  fd: number;
  customCounts: Record<string, number>;
}

export type Quarter = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'OT1' | 'OT2';

export type TeamSide = 'home' | 'away' | 'neutral';

export type EventType =
  | 'shot_made_2'
  | 'shot_miss_2'
  | 'shot_made_3'
  | 'shot_miss_3'
  | 'ft_made'
  | 'ft_miss'
  | 'assist'
  | 'rebound_off'
  | 'rebound_def'
  | 'turnover'
  | 'steal'
  | 'block'
  | 'foul'
  | 'foul_offensive'
  | 'foul_drawn'
  | 'custom_stat'
  | 'video_tag';

export type PlayOutcome = 'success' | 'fail' | 'neutral';

export interface GameEvent {
  id: string;
  ownerId: string;
  gameId: string;
  timestampSec: number;
  quarter: Quarter;
  teamSide: TeamSide;
  teamId: string;
  playerId: string;
  isTeamStat: boolean;
  eventType: EventType;
  customStatId: string;
  customStatLabel: string;
  shotX: number; // 0..100 normalized court X, -1 if non-shot
  shotY: number; // 0..100 normalized court Y, -1 if non-shot
  linkedEventId: string;
  tags: string[];
  shotClassifications?: string[];
  playOutcome?: PlayOutcome;
  turnoverReason?: string;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BoxScoreRow {
  rowKey: string;
  playerId: string | null;
  displayName: string;
  jerseyNumber: string;
  position: string;
  isTeamRow: boolean;
  minutesSec: number;
  plusMinus: number;
  pts: number;
  fgm: number;
  fga: number;
  fg2m: number;
  fg2a: number;
  fg3m: number;
  fg3a: number;
  ftm: number;
  fta: number;
  oreb: number;
  dreb: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  fd: number;
  pir: number; // Performance Index Rating / EFF
  tsa: number; // True Shooting Attempts = FGA + 0.44 * FTA
  ptsPerTsa: number | null; // PKT/TSA = PTS / TSA
  customCounts: Record<string, number>;
}

export interface EventFilterState {
  teamSide: 'all' | 'home' | 'away' | 'neutral';
  playerId: string; // 'all' or specific playerId or '__team__'
  eventTypes: EventType[]; // empty = all
  quarter: Quarter | 'all';
  tag: string; // '' = all
  shotClassifications: string[]; // empty = all
  customStatId: string; // '' = all
  search: string;
}

export interface UserSettings {
  playTags: string[];
  turnoverReasons: string[];
  defaultPreRollSec: number;
  seekStepSec: number;
  enableFollowUpPrompts: boolean;
  autoKeepShotClassifications: boolean;
  defaultHomeTrackingMode: TrackingMode;
  defaultAwayTrackingMode: TrackingMode;
  ptsPerTsaThresholds: [number, number, number];
  ptsPerTsaColors: [string, string, string, string];
}

