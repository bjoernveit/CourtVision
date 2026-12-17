import React, { useEffect, useState } from 'react';
import { X, Youtube, CheckCircle2, AlertCircle } from 'lucide-react';
import type { Game, Player, Team, TrackingMode } from '../types/basketball';
import { extractYouTubeVideoId } from '../lib/validation';

interface GameModalProps {
  isOpen: boolean;
  initialGame?: Game | null;
  teams: Team[];
  players: Player[];
  defaultHomeTrackingMode?: TrackingMode;
  defaultAwayTrackingMode?: TrackingMode;
  allowedTeamIds?: string[];
  onClose: () => void;
  onSave: (data: {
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
  }) => Promise<void>;
}

export const GameModal: React.FC<GameModalProps> = ({
  isOpen,
  initialGame,
  teams,
  players,
  defaultHomeTrackingMode = 'players',
  defaultAwayTrackingMode = 'team_only',
  allowedTeamIds,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [competition, setCompetition] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [notes, setNotes] = useState('');

  const [homeTeamId, setHomeTeamId] = useState('');
  const [homeTeamName, setHomeTeamName] = useState('Heimteam');
  const [homeTeamColor, setHomeTeamColor] = useState('#f97316');
  const [homeTrackingMode, setHomeTrackingMode] = useState<TrackingMode>(defaultHomeTrackingMode);
  const [homePlayerIds, setHomePlayerIds] = useState<string[]>([]);

  const [awayTeamId, setAwayTeamId] = useState('');
  const [awayTeamName, setAwayTeamName] = useState('Gegner');
  const [awayTeamColor, setAwayTeamColor] = useState('#38bdf8');
  const [awayTrackingMode, setAwayTrackingMode] = useState<TrackingMode>(defaultAwayTrackingMode);
  const [awayPlayerIds, setAwayPlayerIds] = useState<string[]>([]);
  const [completed, setCompleted] = useState(false);
  const [manualBoxScore, setManualBoxScore] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (initialGame) {
      setTitle(initialGame.title);
      setDate(initialGame.date);
      setCompetition(initialGame.competition);
      setYoutubeUrl(initialGame.youtubeUrl);
      setNotes(initialGame.notes);
      setHomeTeamId(initialGame.homeTeamId);
      setHomeTeamName(initialGame.homeTeamName);
      setHomeTeamColor(initialGame.homeTeamColor);
      setHomeTrackingMode(initialGame.homeTrackingMode);
      setHomePlayerIds(initialGame.homePlayerIds);
      setAwayTeamId(initialGame.awayTeamId);
      setAwayTeamName(initialGame.awayTeamName);
      setAwayTeamColor(initialGame.awayTeamColor);
      setAwayTrackingMode(initialGame.awayTrackingMode);
      setAwayPlayerIds(initialGame.awayPlayerIds);
      setCompleted(Boolean(initialGame.completed));
      setManualBoxScore(Boolean(initialGame.manualBoxScore));
    } else {
      const defaultTeam =
        (allowedTeamIds && allowedTeamIds.length > 0
          ? teams.find((t) => allowedTeamIds.includes(t.id))
          : undefined) || teams[0];
      setTitle('');
      setDate(new Date().toISOString().slice(0, 10));
      setCompetition('');
      setYoutubeUrl('');
      setNotes('');
      setHomeTeamId(defaultTeam?.id || '');
      setHomeTeamName(defaultTeam?.name || 'Heimteam');
      setHomeTeamColor(defaultTeam?.color || '#f97316');
      setHomeTrackingMode(defaultHomeTrackingMode);
      setHomePlayerIds(defaultTeam?.playerIds || []);
      setAwayTeamId('');
      setAwayTeamName('Gegner');
      setAwayTeamColor('#38bdf8');
      setAwayTrackingMode(defaultAwayTrackingMode);
      setAwayPlayerIds([]);
      setCompleted(false);
      setManualBoxScore(false);
    }
  }, [isOpen, initialGame, teams, defaultHomeTrackingMode, defaultAwayTrackingMode, allowedTeamIds]);

  if (!isOpen) return null;

  const extractedId = extractYouTubeVideoId(youtubeUrl);

  const handleSelectTeam = (side: 'home' | 'away', teamId: string) => {
    const team = teams.find((t) => t.id === teamId);
    if (side === 'home') {
      setHomeTeamId(teamId);
      if (team) {
        setHomeTeamName(team.name);
        setHomeTeamColor(team.color);
        setHomePlayerIds(team.playerIds);
        setHomeTrackingMode('players');
      }
    } else {
      setAwayTeamId(teamId);
      if (team) {
        setAwayTeamName(team.name);
        setAwayTeamColor(team.color);
        setAwayPlayerIds(team.playerIds);
        setAwayTrackingMode('players');
      }
    }
  };

  const togglePlayer = (side: 'home' | 'away', playerId: string) => {
    if (side === 'home') {
      setHomePlayerIds((prev) =>
        prev.includes(playerId)
          ? prev.filter((id) => id !== playerId)
          : [...prev, playerId].slice(0, 30)
      );
    } else {
      setAwayPlayerIds((prev) =>
        prev.includes(playerId)
          ? prev.filter((id) => id !== playerId)
          : [...prev, playerId].slice(0, 30)
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedUrl = youtubeUrl.trim();
    if (trimmedUrl && !extractedId) {
      setErrorMsg('Bitte gib einen gültigen YouTube-Link oder eine YouTube-Video-ID ein.');
      return;
    }
    if (!manualBoxScore && !trimmedUrl) {
      setErrorMsg('Bitte gib einen gültigen YouTube-Link oder eine YouTube-Video-ID ein.');
      return;
    }
    if (
      allowedTeamIds &&
      !allowedTeamIds.includes(homeTeamId) &&
      !allowedTeamIds.includes(awayTeamId)
    ) {
      setErrorMsg('Als Coach muss mindestens eines deiner zugewiesenen Teams als Heim- oder Gastteam ausgewählt sein.');
      return;
    }

    const computedTitle =
      title.trim() || `${homeTeamName.trim() || 'Heim'} vs. ${awayTeamName.trim() || 'Gast'}`;

    setSaving(true);
    try {
      await onSave({
        id: initialGame?.id,
        title: computedTitle,
        date,
        competition,
        youtubeUrl: trimmedUrl,
        homeTeamId,
        homeTeamName: homeTeamName.trim() || 'Heimteam',
        homeTeamColor,
        homeTrackingMode,
        homePlayerIds: homeTrackingMode === 'team_only' ? [] : homePlayerIds,
        awayTeamId,
        awayTeamName: awayTeamName.trim() || 'Gastteam',
        awayTeamColor,
        awayTrackingMode,
        awayPlayerIds: awayTrackingMode === 'team_only' ? [] : awayPlayerIds,
        notes,
        completed,
        manualBoxScore,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-3xl my-8 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-lg font-semibold font-display text-slate-100">
            {initialGame ? 'Spiel bearbeiten' : 'Neues Spiel anlegen'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {errorMsg && (
            <div className="bg-rose-500/10 border border-rose-500/40 rounded-lg px-3.5 py-2.5 text-xs text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* YouTube Link */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              {manualBoxScore ? 'YouTube Video-Link (optional)' : 'YouTube Video-Link *'}
            </label>
            <div className="relative">
              <Youtube className="w-4 h-4 text-rose-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required={!manualBoxScore}
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... oder https://youtu.be/..."
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>
            {youtubeUrl.trim() && (
              <div className="text-xs flex items-center gap-1.5">
                {extractedId ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400 font-mono">
                      Video-ID erkannt: {extractedId}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                    <span className="text-rose-400">
                      Ungültige YouTube-URL. Bitte Link prüfen.
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Box Score Source Mode */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                Box-Score-Quelle
              </span>
              <span className="text-[11px] text-slate-400">
                Jederzeit im Spiel umschaltbar
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setManualBoxScore(false)}
                className={`text-left p-2.5 rounded-lg border transition-colors ${
                  !manualBoxScore
                    ? 'bg-orange-500/15 border-orange-500/60 text-slate-100'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-semibold">Aus Zeitleiste berechnen</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Werte werden automatisch aus den erfassten Video-Events summiert.
                </div>
              </button>
              <button
                type="button"
                onClick={() => setManualBoxScore(true)}
                className={`text-left p-2.5 rounded-lg border transition-colors ${
                  manualBoxScore
                    ? 'bg-orange-500/15 border-orange-500/60 text-slate-100'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-semibold">Box Score direkt pflegen</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Vorhandene Spiel-Statistiken direkt eintragen; Video &amp; Clips bleiben optional nutzbar.
                </div>
              </button>
            </div>
          </div>

          {/* Game Meta */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-300 mb-1">Datum</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 font-mono focus:outline-none focus:border-orange-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Spieltitel (optional — wird sonst automatisch generiert)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="z.B. Eagles vs. Tigers"
                maxLength={120}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Wettbewerb / Liga (optional)
            </label>
            <input
              type="text"
              value={competition}
              onChange={(e) => setCompetition(e.target.value)}
              placeholder="z.B. Regionalliga Spieltag 12, Pokal Viertelfinale"
              maxLength={60}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-orange-500"
            />
          </div>

          {/* Home vs Away Configuration */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Home Team */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Heimteam</span>
                <input
                  type="color"
                  value={homeTeamColor}
                  onChange={(e) => setHomeTeamColor(e.target.value)}
                  className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer"
                />
              </div>

              <select
                value={homeTeamId}
                onChange={(e) => handleSelectTeam('home', e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="">Benutzerdefiniertes Team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.playerIds.length} Spieler)
                  </option>
                ))}
              </select>

              <input
                type="text"
                required
                value={homeTeamName}
                onChange={(e) => setHomeTeamName(e.target.value)}
                placeholder="Teamname Heim"
                maxLength={80}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />

              <div className="space-y-1">
                <span className="block text-[11px] text-slate-400">Erfassungsmodus</span>
                <div className="grid grid-cols-2 gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setHomeTrackingMode('players')}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors ${
                      homeTrackingMode === 'players'
                        ? 'bg-orange-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Einzelspieler
                  </button>
                  <button
                    type="button"
                    onClick={() => setHomeTrackingMode('team_only')}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors ${
                      homeTrackingMode === 'team_only'
                        ? 'bg-orange-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Nur als Team
                  </button>
                </div>
              </div>

              {homeTrackingMode === 'players' && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] text-slate-400">
                    Kader ({homePlayerIds.length} gewählt)
                  </span>
                  <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                    {players.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        Noch keine Spieler unter &bdquo;Teams &amp; Kader&ldquo; angelegt.
                      </p>
                    ) : (
                      players.map((p) => (
                        <label
                          key={p.id}
                          className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer hover:text-white"
                        >
                          <input
                            type="checkbox"
                            checked={homePlayerIds.includes(p.id)}
                            onChange={() => togglePlayer('home', p.id)}
                            className="rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                          />
                          <span className="font-mono text-orange-400 w-6">
                            #{p.jerseyNumber || '–'}
                          </span>
                          <span className="truncate">{p.name}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Away Team */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Gastteam / Gegner</span>
                <input
                  type="color"
                  value={awayTeamColor}
                  onChange={(e) => setAwayTeamColor(e.target.value)}
                  className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer"
                />
              </div>

              <select
                value={awayTeamId}
                onChange={(e) => handleSelectTeam('away', e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-orange-500"
              >
                <option value="">Benutzerdefiniertes Team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.playerIds.length} Spieler)
                  </option>
                ))}
              </select>

              <input
                type="text"
                required
                value={awayTeamName}
                onChange={(e) => setAwayTeamName(e.target.value)}
                placeholder="Teamname Gast"
                maxLength={80}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
              />

              <div className="space-y-1">
                <span className="block text-[11px] text-slate-400">Erfassungsmodus</span>
                <div className="grid grid-cols-2 gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAwayTrackingMode('players')}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors ${
                      awayTrackingMode === 'players'
                        ? 'bg-orange-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Einzelspieler
                  </button>
                  <button
                    type="button"
                    onClick={() => setAwayTrackingMode('team_only')}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors ${
                      awayTrackingMode === 'team_only'
                        ? 'bg-orange-500 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Nur als Team
                  </button>
                </div>
              </div>

              {awayTrackingMode === 'players' && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] text-slate-400">
                    Kader ({awayPlayerIds.length} gewählt)
                  </span>
                  <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                    {players.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        Noch keine Spieler angelegt.
                      </p>
                    ) : (
                      players.map((p) => (
                        <label
                          key={p.id}
                          className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer hover:text-white"
                        >
                          <input
                            type="checkbox"
                            checked={awayPlayerIds.includes(p.id)}
                            onChange={() => togglePlayer('away', p.id)}
                            className="rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
                          />
                          <span className="font-mono text-sky-400 w-6">
                            #{p.jerseyNumber || '–'}
                          </span>
                          <span className="truncate">{p.name}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Spiel-Notizen (optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              placeholder="Schwerpunkte für die Videoanalyse..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
            />
          </div>

          {initialGame && (
            <label className="flex items-start gap-2.5 bg-slate-950 border border-slate-800 rounded-xl p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={completed}
                onChange={(e) => setCompleted(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 bg-slate-900 text-orange-500 focus:ring-0"
              />
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  Spiel als abgeschlossen markieren
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Blendet alle Eingabemasken, Tagging-Leisten und Bearbeitungsoptionen aus. Kann vom Coach jederzeit wieder freigegeben werden.
                </div>
              </div>
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
            >
              {saving ? 'Speichern...' : initialGame ? 'Änderungen speichern' : 'Spiel anlegen'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
