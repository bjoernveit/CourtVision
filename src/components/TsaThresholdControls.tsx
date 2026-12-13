import React, { useEffect, useState } from 'react';
import { Check, RotateCcw, Sliders, X } from 'lucide-react';
import {
  DEFAULT_PTS_PER_TSA_COLORS,
  DEFAULT_PTS_PER_TSA_THRESHOLDS,
} from '../lib/validation';

interface TsaThresholdEditorProps {
  thresholds: [number, number, number];
  colors: [string, string, string, string];
  onSave: (
    nextThresholds: [number, number, number],
    nextColors: [string, string, string, string]
  ) => Promise<void>;
  onCancel?: () => void;
  compact?: boolean;
}

export const TsaThresholdEditor: React.FC<TsaThresholdEditorProps> = ({
  thresholds,
  colors,
  onSave,
  onCancel,
  compact = false,
}) => {
  const [t1, setT1] = useState(thresholds[0].toFixed(2));
  const [t2, setT2] = useState(thresholds[1].toFixed(2));
  const [t3, setT3] = useState(thresholds[2].toFixed(2));
  const [draftColors, setDraftColors] = useState<[string, string, string, string]>([
    ...colors,
  ]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setT1(thresholds[0].toFixed(2));
    setT2(thresholds[1].toFixed(2));
    setT3(thresholds[2].toFixed(2));
    setDraftColors([...colors]);
    setError('');
  }, [thresholds, colors]);

  const parsed = [Number(t1), Number(t2), Number(t3)];
  const isValid =
    parsed.every((n) => Number.isFinite(n) && n >= 0 && n <= 5) &&
    parsed[0] < parsed[1] &&
    parsed[1] < parsed[2];

  const tierLabels = isValid
    ? [
        `< ${parsed[0].toFixed(2)}`,
        `${parsed[0].toFixed(2)} – < ${parsed[1].toFixed(2)}`,
        `${parsed[1].toFixed(2)} – < ${parsed[2].toFixed(2)}`,
        `≥ ${parsed[2].toFixed(2)}`,
      ]
    : ['Stufe 1', 'Stufe 2', 'Stufe 3', 'Stufe 4'];

  const tierDescriptions = ['Niedrig', 'Unterdurchschnittlich', 'Solide', 'Stark'];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) {
      setError('Schwellwerte müssen zwischen 0,00 und 5,00 liegen und streng aufsteigend sein (Stufe 1 < Stufe 2 < Stufe 3).');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const nextT: [number, number, number] = [
        Number(parsed[0].toFixed(2)),
        Number(parsed[1].toFixed(2)),
        Number(parsed[2].toFixed(2)),
      ];
      await onSave(nextT, [...draftColors]);
      onCancel?.();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setT1(DEFAULT_PTS_PER_TSA_THRESHOLDS[0].toFixed(2));
    setT2(DEFAULT_PTS_PER_TSA_THRESHOLDS[1].toFixed(2));
    setT3(DEFAULT_PTS_PER_TSA_THRESHOLDS[2].toFixed(2));
    setDraftColors([...DEFAULT_PTS_PER_TSA_COLORS]);
    setError('');
  };

  return (
    <form onSubmit={handleSubmit} className={compact ? 'space-y-4' : 'space-y-4'}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            Grenze 1 (Rot → Orange)
          </label>
          <input
            type="number"
            step="0.05"
            min={0}
            max={4.9}
            value={t1}
            onChange={(e) => setT1(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-orange-500"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            Grenze 2 (Orange → Gelb)
          </label>
          <input
            type="number"
            step="0.05"
            min={0.01}
            max={4.95}
            value={t2}
            onChange={(e) => setT2(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-orange-500"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">
            Grenze 3 (Gelb → Grün)
          </label>
          <input
            type="number"
            step="0.05"
            min={0.02}
            max={5}
            value={t3}
            onChange={(e) => setT3(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-orange-500"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {draftColors.map((col, idx) => (
          <div
            key={idx}
            className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">{tierDescriptions[idx]}</span>
              <input
                type="color"
                aria-label={`Farbe Stufe ${idx + 1}`}
                value={col}
                onChange={(e) => {
                  const next = [...draftColors] as [string, string, string, string];
                  next[idx] = e.target.value;
                  setDraftColors(next);
                }}
                className="w-6 h-6 rounded bg-transparent border border-slate-700 cursor-pointer p-0"
              />
            </div>
            <div
              className="text-xs font-mono tabular-nums font-semibold"
              style={{ color: col }}
            >
              {tierLabels[idx]}
            </div>
          </div>
        ))}
      </div>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={handleReset}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Standard (0,6 / 0,8 / 1,0)</span>
        </button>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs whitespace-nowrap"
            >
              Abbrechen
            </button>
          )}
          <button
            type="submit"
            disabled={saving || !isValid}
            className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Speichere...' : 'Schwellwerte speichern'}</span>
          </button>
        </div>
      </div>
    </form>
  );
};

interface TsaThresholdLegendBarProps {
  thresholds: [number, number, number];
  colors: [string, string, string, string];
  onSave?: (
    nextThresholds: [number, number, number],
    nextColors: [string, string, string, string]
  ) => Promise<void>;
}

export const TsaThresholdLegendBar: React.FC<TsaThresholdLegendBarProps> = ({
  thresholds,
  colors,
  onSave,
}) => {
  const [modalOpen, setModalOpen] = useState(false);

  const ranges = [
    `< ${thresholds[0].toFixed(2)}`,
    `${thresholds[0].toFixed(2)}–${thresholds[1].toFixed(2)}`,
    `${thresholds[1].toFixed(2)}–${thresholds[2].toFixed(2)}`,
    `≥ ${thresholds[2].toFixed(2)}`,
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/70 border border-slate-800/80 rounded-xl px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-slate-400 font-medium">
            PKT/TSA (Punkte pro FGA + 0,44×FTA):
          </span>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono tabular-nums text-[11px]">
            {ranges.map((label, idx) => (
              <span key={idx} className="inline-flex items-center gap-1.5 text-slate-300">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: colors[idx] }}
                />
                <span style={{ color: colors[idx] }} className="font-semibold">
                  {label}
                </span>
              </span>
            ))}
          </div>
        </div>

        {onSave && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Sliders className="w-3 h-3 text-orange-400" />
            <span>Schwellwerte anpassen</span>
          </button>
        )}
      </div>

      {modalOpen && onSave && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold font-display text-slate-100">
                  PKT/TSA Farbschwellen anpassen
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Definiere die vier Effizienz-Stufen und ihre Farben für alle Tabellen und KPIs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                aria-label="Schließen"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">
              <TsaThresholdEditor
                thresholds={thresholds}
                colors={colors}
                onSave={onSave}
                onCancel={() => setModalOpen(false)}
                compact
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
