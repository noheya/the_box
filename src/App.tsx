import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, CircleHelp, Dices, Eraser, FileDown, Info,
  Minus, Music, Pause, Play, Plus, Shuffle, Trash2, Volume2,
  X,
} from 'lucide-react';
import {
  calculateHandsWithDoubles,
  calculateSingleStrokes,
  calculateStrokeTypes,
  detectParadiddles,
  generateAlternativeStickings,
  generateBassLine,
  isLoopValid,
  makeNotes,
  type BassKey,
  type BassNote,
  type Hand,
  type Note,
  type ParadiddleMatch,
  type StickingMode,
  type StrokeType,
} from './types';
import { playBass, playCowbell, playSnare, resumeAudio } from './audio';
import { MeasureNotation } from './Notation';
import woodshedLogo from './assets/woodshed-logo.png';

type Phase = 'idle' | 'countin' | 'playing';
type PlaybackMode = 'snare' | 'bass' | 'both';

const BASS_KEYS: BassKey[] = ['random', 'C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Eb'];
const MAX_MEASURES = 4;
const LOCKOUT_MS = 15 * 60 * 1000;
const PATTERN_SESSION_KEY = 'the-box-pattern-session-v1';

type SavedPatternSession = {
  notes: Note[];
  measureCount: number;
  lockoutStart: number | null;
};

function loadSavedPatternSession(): SavedPatternSession | null {
  try {
    const saved = window.localStorage.getItem(PATTERN_SESSION_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as SavedPatternSession;
    const validMeasureCount = Number.isInteger(parsed.measureCount)
      && parsed.measureCount >= 1
      && parsed.measureCount <= MAX_MEASURES;
    const validNotes = Array.isArray(parsed.notes) && parsed.notes.length === parsed.measureCount * 16;
    if (!validMeasureCount || !validNotes) return null;
    return parsed;
  } catch {
    return null;
  }
}

function formatSticking(hands: Hand[]) {
  return hands.reduce<string[]>((groups, hand, index) => {
    const groupIndex = Math.floor(index / 4);
    groups[groupIndex] = `${groups[groupIndex] ? `${groups[groupIndex]} ` : ''}${hand}`;
    return groups;
  }, []).join('   ');
}

function StatefulToggle({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-[11px] font-bold tracking-tight transition active:scale-[.97] ${
        active
          ? 'bg-[#ee7b38] text-white shadow-sm'
          : 'border border-[#d9d9d2] bg-white text-[#59717a] hover:border-[#ee7b38] hover:text-[#172b36]'
      }`}
    >
      {label} {active ? 'On' : 'Off'}
    </button>
  );
}

function Modal({
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onCancel}>
      <div className="max-w-md rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">{title}</h3>
          <button onClick={onCancel} className="text-[#9aa6a5] hover:text-[#172b36]"><X size={18} /></button>
        </div>
        <p className="mb-6 whitespace-pre-line text-sm leading-6 text-[#59717a]">{message}</p>
        <div className="flex justify-end gap-3">
          <button onClick={onCancel} className="rounded-xl border border-[#d9d9d2] px-4 py-2.5 text-sm font-bold text-[#59717a] transition hover:border-[#172b36] hover:text-[#172b36]">{cancelLabel}</button>
          <button onClick={onConfirm} className="rounded-xl bg-[#ee7b38] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#d9672b] active:scale-[.98]">{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const [initialSession] = useState(loadSavedPatternSession);
  const [startingHand, setStartingHand] = useState<Hand>('R');
  const [measureCount, setMeasureCount] = useState(() => initialSession?.measureCount ?? 1);
  const [accentProbability, setAccentProbability] = useState(30);
  const [bpm, setBpm] = useState(100);
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [countIn, setCountIn] = useState(false);
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('snare');
  const [showCountdown, setShowCountdown] = useState(false);
  const [notes, setNotes] = useState<Note[]>(() => initialSession?.notes ?? makeNotes(1, 0.3));

  // Generate cooldown state
  const [lockoutStart, setLockoutStart] = useState<number | null>(() => initialSession?.lockoutStart ?? null);
  const [showLockoutModal, setShowLockoutModal] = useState(false);
  const [pendingAccentProb, setPendingAccentProb] = useState<number | null>(null);

  // Alternative stickings
  const [altStickings, setAltStickings] = useState<Hand[][]>([]);
  const [showAltStickings, setShowAltStickings] = useState(false);
  const [selectedHands, setSelectedHands] = useState<Hand[] | null>(null);

  // Sticking mode
  const [stickingMode, setStickingMode] = useState<StickingMode>('random');

  // Practice visibility
  const [showSticking, setShowSticking] = useState(true);
  const [showStrokeTypes, setShowStrokeTypes] = useState(true);
  const [showCounts, setShowCounts] = useState(true);

  // Bass
  const [bassKey, setBassKey] = useState<BassKey>('random');
  const [bassLine, setBassLine] = useState<BassNote[]>([]);
  const [bassKeyLabel, setBassKeyLabel] = useState<string>('');

  // Playback state
  const [phase, setPhase] = useState<Phase>('idle');
  const [currentNote, setCurrentNote] = useState<number>(-1);
  const [countdownBeat, setCountdownBeat] = useState<number>(-1);
  const stepRef = useRef<number>(-1);
  const timerRef = useRef<number | null>(null);

  // Refs mirror state so the running playback loop reads live values each tick
  const playbackModeRef = useRef(playbackMode);
  const metronomeOnRef = useRef(metronomeOn);
  const notesRef = useRef(notes);
  const bassLineRef = useRef(bassLine);
  playbackModeRef.current = playbackMode;
  metronomeOnRef.current = metronomeOn;
  notesRef.current = notes;
  bassLineRef.current = bassLine;

  // Check lockout timer
  const isLockedOut = lockoutStart !== null && Date.now() - lockoutStart < LOCKOUT_MS;

  // Preserve both the active pattern and its cooldown across a page refresh.
  useEffect(() => {
    try {
      window.localStorage.setItem(PATTERN_SESSION_KEY, JSON.stringify({ notes, measureCount, lockoutStart }));
    } catch {
      // Continue normally when browser storage is unavailable.
    }
  }, [notes, measureCount, lockoutStart]);

  // A refresh during the cooldown cannot silently create a fresh pattern.
  useEffect(() => {
    if (isLockedOut) setShowLockoutModal(true);
  }, [isLockedOut]);

  // Sticking calculation based on mode
  const calculatedHands = useMemo<Hand[]>(() => {
    if (stickingMode === 'single') return calculateSingleStrokes(notes, startingHand);
    return calculateHandsWithDoubles(notes, startingHand);
  }, [notes, startingHand, stickingMode]);

  const hands = selectedHands ?? calculatedHands;

  const stickingOptions = useMemo<Hand[][]>(() => {
    const unique = new Map<string, Hand[]>();
    [calculatedHands, ...altStickings, ...(selectedHands ? [selectedHands] : [])].forEach((option) => {
      unique.set(option.join(''), option);
    });
    return [...unique.values()];
  }, [calculatedHands, altStickings, selectedHands]);

  useEffect(() => {
    setSelectedHands(null);
    setAltStickings([]);
    setShowAltStickings(false);
  }, [notes, startingHand, stickingMode]);

  const strokeTypes = useMemo<StrokeType[]>(
    () => calculateStrokeTypes(notes, hands),
    [notes, hands],
  );

  // Auto-generate bass line whenever the sticking pattern changes
  const autoBass = useMemo(() => generateBassLine(notes, bassKey), [notes, bassKey]);

  useEffect(() => {
    setBassLine(autoBass.bass);
    setBassKeyLabel(autoBass.keyLabel);
  }, [autoBass]);

  // Detect paradiddle-family patterns in the sticking (for highlighting)
  const paradiddleMatches = useMemo<ParadiddleMatch[]>(
    () => stickingMode === 'random' ? detectParadiddles(hands) : [],
    [hands, stickingMode],
  );
  const paradiddleCount = paradiddleMatches.length;

  const loopValid = isLoopValid(hands, notes);
  const accentCount = notes.filter((note) => note.accent).length;
  const doubleCount = hands.filter((hand, index) => index > 0 && hand === hands[index - 1]).length;
  const isPlaying = phase !== 'idle';

  const updateNote = (index: number) => {
    setNotes((current) =>
      current.map((note, noteIndex) => (noteIndex === index ? { ...note, accent: !note.accent } : note)),
    );
  };

  const addMeasure = () => {
    if (measureCount >= MAX_MEASURES) return;
    const newCount = measureCount + 1;
    setMeasureCount(newCount);
    setNotes((current) => [...current, ...makeNotes(1, accentProbability / 100)]);
  };

  const removeMeasure = () => {
    if (measureCount <= 1) return;
    const newCount = measureCount - 1;
    setMeasureCount(newCount);
    setNotes((current) => current.slice(0, newCount * 16));
  };

  const doGenerateAccents = (density = accentProbability) => {
    setNotes(makeNotes(measureCount, density / 100));
    setLockoutStart(Date.now());
    setShowAltStickings(false);
    setAltStickings([]);
  };

  const generateAccents = () => {
    if (isLockedOut) {
      setShowLockoutModal(true);
      return;
    }
    doGenerateAccents();
  };

  const confirmBreakLockout = () => {
    const density = pendingAccentProb ?? accentProbability;
    setShowLockoutModal(false);
    if (pendingAccentProb !== null) setAccentProbability(pendingAccentProb);
    setPendingAccentProb(null);
    setLockoutStart(null);
    doGenerateAccents(density);
  };

  const clearAccents = () => {
    setNotes((current) => current.map((note) => ({ ...note, accent: false })));
  };

  const handleAccentDensityChange = (value: number) => {
    setPendingAccentProb(value === accentProbability ? null : value);
  };

  const requestAccentRegeneration = () => {
    if (pendingAccentProb === null) return;
    if (isLockedOut) {
      setShowLockoutModal(true);
      return;
    }
    setAccentProbability(pendingAccentProb);
    const density = pendingAccentProb;
    setPendingAccentProb(null);
    doGenerateAccents(density);
  };

  const handleShowAltStickings = () => {
    if (showAltStickings) {
      setShowAltStickings(false);
      return;
    }
    const alts = generateAlternativeStickings(notes, startingHand, 'random', 3);
    setAltStickings(alts);
    setShowAltStickings(true);
  };

  const flipSticking = () => {
    setSelectedHands(hands.map((hand) => (hand === 'R' ? 'L' : 'R')));
  };

  // --- Playback engine ---
  const stopPlayback = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPhase('idle');
    setCurrentNote(-1);
    setCountdownBeat(-1);
    stepRef.current = -1;
  }, []);

  const intervalMs = (60 / bpm / 4) * 1000;

  // Keep the current beat in sync with the audio engine even while the display is hidden.
  useEffect(() => {
    if (!metronomeOn || phase === 'idle') {
      setCountdownBeat(-1);
    }
  }, [metronomeOn, phase]);

  const startPlayback = useCallback(() => {
    resumeAudio();
    stepRef.current = 0;

    const playPhraseSounds = (index: number) => {
      const mode = playbackModeRef.current;
      const note = notesRef.current[index];
      if (mode === 'snare' || mode === 'both') {
        if (note) playSnare(note.accent);
      }
      if (mode === 'bass' || mode === 'both') {
        const bn = bassLineRef.current.find((bassNote) => bassNote.step === index);
        if (bn) {
          const durSec = (60 / bpm / 4) * bn.duration;
          playBass(bn.pitch, bn.velocity, durSec);
        }
      }
    };

    const playMetronome = (localIndex: number) => {
      if (metronomeOnRef.current && localIndex % 4 === 0) {
        playCowbell(localIndex === 0);
        setCountdownBeat(Math.floor(localIndex / 4) % 4);
      }
    };

    if (countIn) {
      setPhase('countin');
      setCountdownBeat(metronomeOnRef.current ? 0 : -1);
      if (metronomeOnRef.current) playCowbell(true);

      const countInTick = () => {
        stepRef.current += 1;
        if (stepRef.current >= 16) {
          stepRef.current = 0;
          setPhase('playing');
          setCurrentNote(0);
          playPhraseSounds(0);
          playMetronome(0);
          timerRef.current = window.setTimeout(playTick, intervalMs);
          return;
        }
        const beat = Math.floor(stepRef.current / 4);
        if (metronomeOnRef.current) setCountdownBeat(beat);
        if (stepRef.current % 4 === 0 && metronomeOnRef.current) playCowbell(beat === 0);
        timerRef.current = window.setTimeout(countInTick, intervalMs);
      };
      timerRef.current = window.setTimeout(countInTick, intervalMs);
    } else {
      setPhase('playing');
      setCurrentNote(0);
      playPhraseSounds(0);
      playMetronome(0);
      timerRef.current = window.setTimeout(playTick, intervalMs);
    }

    function playTick() {
      stepRef.current += 1;
      if (stepRef.current >= notesRef.current.length) stepRef.current = 0;
      const index = stepRef.current;
      setCurrentNote(index);
      playPhraseSounds(index);
      playMetronome(index % 16);
      timerRef.current = window.setTimeout(playTick, intervalMs);
    }
  }, [bpm, countIn, intervalMs]);

  const pausePlayback = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPhase('idle');
    setCurrentNote(-1);
    setCountdownBeat(-1);
  }, []);

  // Space always toggles transport, regardless of which control was last used.
  useEffect(() => {
    const togglePlaybackWithSpace = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      event.preventDefault();
      if (phase === 'idle') startPlayback();
      else pausePlayback();
    };

    window.addEventListener('keydown', togglePlaybackWithSpace);
    return () => window.removeEventListener('keydown', togglePlaybackWithSpace);
  }, [phase, pausePlayback, startPlayback]);

  useEffect(() => {
    if (isPlaying) stopPlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes.length, bpm, stickingMode, startingHand, countIn]);

  useEffect(() => () => stopPlayback(), [stopPlayback]);

  const handleExport = async () => {
    const { exportPdf } = await import('./pdf');
    exportPdf({
      measures: measureCount,
      bpm,
      notes,
      hands,
      strokeTypes,
      startingHand,
      stickingMode,
      loopValid,
      showSticking,
      showStrokeTypes,
      bassLine,
      bassKeyLabel,
    });
  };

  const displayedAccentProbability = pendingAccentProb ?? accentProbability;
  const rangeStyle = { '--range': `${((displayedAccentProbability - 20) / 30) * 100}%` } as React.CSSProperties;

  return (
    <main className="min-h-screen overflow-hidden bg-[#f6f4ef] text-[#172b36]">
      <div className="relative z-10 mx-auto max-w-[1440px] px-6 py-10 lg:px-12 lg:py-14">
        <div className="mb-10 max-w-3xl">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.24em] text-[#ee7b38]">
            Practice with intention <span className="normal-case tracking-normal">／帶著目的練習</span>
          </p>
          <h2 className="font-display text-4xl font-bold leading-[1.08] tracking-[-0.04em] md:text-6xl">The Box</h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-[#59717a]">
            Sometimes we don't need more information, but restrictions.
            <span className="block mt-1">有時候我們需要的不是練習更多新的東西，而是學會去使用那些已經會的。</span>
          </p>
        </div>

        <section className="grid gap-5 lg:grid-cols-[300px_1fr]">
          {/* --- Sidebar Controls --- */}
          <aside className="order-2 rounded-2xl border border-[#d9d9d2] bg-white p-5 shadow-[0_12px_40px_rgba(23,43,54,0.05)] sm:order-1">
            <div className="mb-7 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Controls</h3>
              <CircleHelp size={18} className="text-[#9aa6a5]" />
            </div>

            {/* Generate / Clear buttons — at top of controls */}
            <div className="mb-7 space-y-2">
              <button onClick={generateAccents} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ee7b38] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#d9672b] active:scale-[.98]">
                <Dices size={17} /> Generate accents
              </button>
              <button onClick={clearAccents} className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d9d9d2] px-4 py-3 text-sm font-bold text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36]">
                <Eraser size={15} /> Clear all accents
              </button>
              {isLockedOut && (
                <p className="text-center text-xs font-semibold text-[#c45b32]">
                  Pattern locked — master it before generating a new one
                </p>
              )}
            </div>

            <div className="space-y-7">
              {/* Leading Hand */}
              <div>
                <label className="mb-3 block text-[11px] font-bold uppercase tracking-[0.18em] text-[#59717a]">Leading hand</label>
                <div className="flex rounded-xl bg-[#eef0eb] p-1">
                  <button onClick={() => setStartingHand('R')} className={`flex-1 rounded-lg py-2.5 text-sm font-bold transition ${startingHand === 'R' ? 'bg-[#172b36] text-white shadow-sm' : 'text-[#59717a]'}`}>Right <span className="ml-1 text-[#ee7b38]">R</span></button>
                  <button onClick={() => setStartingHand('L')} className={`flex-1 rounded-lg py-2.5 text-sm font-bold transition ${startingHand === 'L' ? 'bg-[#172b36] text-white shadow-sm' : 'text-[#59717a]'}`}>Left <span className="ml-1 text-[#ee7b38]">L</span></button>
                </div>
              </div>

              {/* Sticking Mode */}
              <div>
                <label className="mb-3 block text-[11px] font-bold uppercase tracking-[0.18em] text-[#59717a]">Sticking mode</label>
                <div className="flex rounded-xl bg-[#eef0eb] p-1">
                  <button onClick={() => setStickingMode('random')} className={`flex-1 rounded-lg px-1 py-2 text-xs font-bold transition ${stickingMode === 'random' ? 'bg-[#172b36] text-white shadow-sm' : 'text-[#59717a]'}`}>Singles & Doubles</button>
                  <button onClick={() => setStickingMode('single')} className={`flex-1 rounded-lg px-1 py-2 text-xs font-bold transition ${stickingMode === 'single' ? 'bg-[#172b36] text-white shadow-sm' : 'text-[#59717a]'}`}>Singles Only</button>
                </div>
                {stickingMode === 'random' && paradiddleCount > 0 && (
                  <p className="mt-2 text-[11px] font-semibold text-[#3b82c4]">
                    {paradiddleCount} paradiddle-family pattern{paradiddleCount === 1 ? '' : 's'} detected & highlighted
                  </p>
                )}
              </div>

              <button
                onClick={flipSticking}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d9d9d2] px-4 py-2.5 text-sm font-bold text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36] active:scale-[.98]"
              >
                <Shuffle size={15} /> Flip sticking
              </button>
              {stickingMode === 'random' && (
                <div className="space-y-2">
                  <button
                    onClick={handleShowAltStickings}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d9d9d2] px-4 py-2.5 text-sm font-bold text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36] active:scale-[.98]"
                  >
                    <Shuffle size={15} /> {showAltStickings ? 'Hide' : 'Show'} different stickings
                  </button>
                  {showAltStickings && (
                    <div className="space-y-2">
                      {stickingOptions.map((option, index) => {
                        const isSelected = option.join('') === hands.join('');
                        return (
                          <button
                            key={option.join('')}
                            onClick={() => setSelectedHands([...option])}
                            aria-pressed={isSelected}
                            className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                              isSelected
                                ? 'border-[#ee7b38] bg-[#fff4ed] text-[#172b36]'
                                : 'border-[#e6e6e0] bg-[#fbfbf8] text-[#172b36] hover:border-[#ee7b38]'
                            }`}
                          >
                            <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-[#9aa6a5]">
                              {index === 0 ? 'Original' : `Option ${index}`}
                            </span>
                            <span className="mt-1 block whitespace-pre-wrap font-display text-sm font-bold tracking-wider">{formatSticking(option)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <a
                href="https://www.woodshed.tw"
                aria-label="造訪木屑 X Woodshed 主網站"
                className="flex justify-center border-t border-[#e6e6e0] pt-5 transition-opacity hover:opacity-75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ee7b38]"
              >
                <img
                  src={woodshedLogo}
                  alt="木屑 X Woodshed"
                  className="h-auto w-40 select-none mix-blend-multiply"
                />
              </a>
            </div>
          </aside>

          {/* --- Main content --- */}
          <div className="order-1 flex min-w-0 flex-col sm:order-2">
            <div className="order-1 mb-5 flex flex-wrap items-center justify-between gap-4 sm:order-none">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#9aa6a5]">Current phrase</p>
                <p className="mt-1 text-sm font-semibold text-[#59717a]">
                  {measureCount} {measureCount === 1 ? 'measure' : 'measures'} <span className="mx-2 text-[#c4c9c4]">/</span> {notes.length} notes
                </p>
              </div>
              <div className={`flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-bold ${loopValid ? 'border-[#b9ddce] bg-[#ebf7f1] text-[#318264]' : 'border-[#f3c1af] bg-[#fff1eb] text-[#c45b32]'}`}>
                {loopValid ? <Check size={14} /> : <Info size={14} />}
                {loopValid ? 'Loop valid' : 'Invalid sticking upon looping'}
              </div>
            </div>

            {/* Independent 1-2-3-4 display; Count-in highlights the active beat. */}
            {showCountdown && (
              <div className="order-2 mb-5 flex items-center justify-center gap-4 rounded-2xl border border-[#f6c4a7] bg-[#fff4ed] py-8 sm:order-none">
                {[0, 1, 2, 3].map((beat) => (
                  <div key={beat} className={`flex h-16 w-16 items-center justify-center rounded-full font-display text-3xl font-bold transition-all duration-150 ${countdownBeat === beat ? 'scale-110 bg-[#ee7b38] text-white shadow-lg' : 'bg-white text-[#c2c9c4]'}`}>
                    {beat + 1}
                  </div>
                ))}
              </div>
            )}

            {/* Playback bar */}
            <div className="order-4 mb-5 rounded-2xl border border-[#d9d9d2] bg-white p-4 shadow-[0_12px_40px_rgba(23,43,54,0.05)] sm:order-none">
              <div className="flex flex-wrap items-center gap-4">
                <button onClick={isPlaying ? pausePlayback : startPlayback} aria-label={isPlaying ? 'Stop' : 'Play'} className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${isPlaying ? 'bg-[#172b36] text-white hover:bg-[#0c1b22]' : 'bg-[#ee7b38] text-white hover:bg-[#d9672b]'}`}>
                  {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                </button>

                <StatefulToggle label="Count-in" active={countIn} onClick={() => setCountIn(!countIn)} />
                <StatefulToggle label="Metronome" active={metronomeOn} onClick={() => setMetronomeOn(!metronomeOn)} />
                <StatefulToggle label="1-2-3-4 display" active={showCountdown} onClick={() => setShowCountdown(!showCountdown)} />

                {/* Playback mode */}
                <div className="flex gap-1.5">
                  {([
                    ['snare', 'Snare'],
                    ['bass', 'Bass'],
                    ['both', 'Both'],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      onClick={() => setPlaybackMode(mode)}
                      className={`rounded-lg px-3 py-2 text-[11px] font-bold transition active:scale-[.97] ${
                        playbackMode === mode
                          ? 'bg-[#ee7b38] text-white shadow-sm'
                          : 'border border-[#d9d9d2] bg-white text-[#59717a] hover:border-[#ee7b38] hover:text-[#172b36]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex-1" />

                {/* Bass key selector */}
                <div className="flex items-center gap-2">
                  <Music size={16} className="shrink-0 text-[#ee7b38]" />
                  <div className="relative">
                    <select value={bassKey} onChange={(e) => setBassKey(e.target.value as BassKey)} className="appearance-none rounded-xl border border-[#d9d9d2] bg-white py-2.5 pl-3 pr-9 text-sm font-semibold outline-none focus:border-[#ee7b38]">
                      {BASS_KEYS.map((k) => (
                        <option key={k} value={k}>{k === 'random' ? 'Random Key' : `Key of ${k}`}</option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-3 text-[#59717a]" size={16} />
                  </div>
                </div>

                <button onClick={handleExport} className="flex items-center gap-2 rounded-xl border border-[#d9d9d2] px-4 py-2.5 text-sm font-bold text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36] active:scale-[.98]">
                  <FileDown size={16} /> Export PDF
                </button>
              </div>

              {/* Sliders row */}
              <div className="mt-4 grid gap-5 sm:grid-cols-2">
                {/* Tempo with +/- buttons */}
                <div className="flex items-center gap-3">
                  <Volume2 size={16} className="shrink-0 text-[#9aa6a5]" />
                  <div className="flex-1">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#59717a]">Tempo</span>
                      <span className="font-display text-sm font-bold text-[#ee7b38]">{bpm} BPM</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setBpm((b) => Math.max(40, b - 1))} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#d9d9d2] text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36] active:scale-95"><Minus size={14} /></button>
                      <input aria-label="Tempo" type="range" min="40" max="240" value={bpm} onChange={(event) => setBpm(Number(event.target.value))} className="accent-range w-full" />
                      <button onClick={() => setBpm((b) => Math.min(240, b + 1))} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#d9d9d2] text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36] active:scale-95"><Plus size={14} /></button>
                    </div>
                  </div>
                </div>

                {/* Accent density */}
                <div className="flex items-center gap-3">
                  <div className="flex-1">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#59717a]">Accent density</span>
                      <span className="font-display text-sm font-bold text-[#ee7b38]">{displayedAccentProbability}%</span>
                    </div>
                    <input aria-label="Accent probability" type="range" min="20" max="50" value={displayedAccentProbability} onChange={(event) => handleAccentDensityChange(Number(event.target.value))} style={rangeStyle} className="accent-range w-full" />
                    <div className="mt-1 flex justify-between text-[10px] font-semibold text-[#9aa6a5]"><span>SPARSE</span><span>DENSE</span></div>
                    {pendingAccentProb !== null && (
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          onClick={requestAccentRegeneration}
                          className="rounded-lg border border-[#ee7b38] px-3 py-1.5 text-[11px] font-bold text-[#c45b32] transition hover:bg-[#fff4ed] active:scale-[.98]"
                        >
                          Apply new density
                        </button>
                        <button
                          onClick={() => setPendingAccentProb(null)}
                          className="rounded-lg px-3 py-1.5 text-[11px] font-bold text-[#59717a] transition hover:bg-[#eef0eb] hover:text-[#172b36] active:scale-[.98]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* View toggles */}
            <div className="order-5 mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-[#d9d9d2] bg-white p-4 shadow-[0_12px_40px_rgba(23,43,54,0.05)] sm:order-none">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#59717a]">View</span>
              <StatefulToggle label="Sticking" active={showSticking} onClick={() => setShowSticking(!showSticking)} />
              <StatefulToggle label="Counting" active={showCounts} onClick={() => setShowCounts(!showCounts)} />
              <StatefulToggle label="Stroke sequence" active={showStrokeTypes} onClick={() => setShowStrokeTypes(!showStrokeTypes)} />
              {bassKeyLabel && (
                <span className="ml-auto text-xs font-semibold text-[#8b9897]">
                  Bass in {bassKeyLabel} {bassLine.length > 0 && `— ${bassLine.length} notes`}
                </span>
              )}
            </div>

            {/* Notation */}
            <div className="order-3 overflow-hidden rounded-2xl border border-[#d9d9d2] bg-white shadow-[0_12px_40px_rgba(23,43,54,0.05)] sm:order-none">
              <div className="flex items-center justify-between border-b border-[#e6e6e0] bg-[#fbfbf8] px-5 py-4">
                <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.16em] text-[#59717a]">
                  <span className="h-2 w-2 rounded-full bg-[#ee7b38]" /> Click note heads to toggle accents
                </div>
                <div className="hidden items-center gap-4 text-xs font-semibold text-[#8b9897] sm:flex">
                  <span><b className="text-[#ee7b38]">{accentCount}</b> accents</span>
                  <span><b className="text-[#172b36]">{doubleCount}</b> doubles</span>
                  {stickingMode === 'random' && paradiddleCount > 0 && <span><b className="text-[#3b82c4]">{paradiddleCount}</b> paradiddles</span>}
                </div>
              </div>
              <div className="overflow-x-auto p-4 sm:p-6">
                <div className="space-y-6">
                  {Array.from({ length: measureCount }, (_, measureIndex) => (
                    <div key={measureIndex} className="relative">
                      <div className="mb-2 flex items-center gap-3">
                        <span className="font-display text-sm font-bold text-[#172b36]">Measure {String(measureIndex + 1).padStart(2, '0')}</span>
                        <div className="h-px flex-1 bg-[#e6e6e0]" />
                        <span className="text-[10px] font-bold tracking-[0.16em] text-[#9aa6a5]">4 / 4</span>
                      </div>
                      <MeasureNotation
                        notes={notes}
                        hands={hands}
                        strokeTypes={strokeTypes}
                        paradiddleMatches={paradiddleMatches}
                        measureIndex={measureIndex}
                        measureCount={measureCount}
                        currentNote={currentNote}
                        isPlaying={phase === 'playing'}
                        showSticking={showSticking}
                        showStrokeTypes={showStrokeTypes}
                        showCounts={showCounts}
                        onToggle={updateNote}
                      />
                    </div>
                  ))}
                </div>
              </div>
              {/* Add / Remove measure buttons */}
              <div className="flex items-center gap-3 border-t border-[#e6e6e0] bg-[#fbfbf8] px-5 py-4">
                <button
                  onClick={addMeasure}
                  disabled={measureCount >= MAX_MEASURES}
                  className="flex items-center gap-2 rounded-xl border border-[#d9d9d2] px-4 py-2.5 text-sm font-bold text-[#59717a] transition hover:border-[#ee7b38] hover:text-[#172b36] active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#d9d9d2] disabled:hover:text-[#59717a]"
                >
                  <Plus size={16} /> Add measure
                  <span className="ml-1 text-xs font-semibold text-[#9aa6a5]">({measureCount}/{MAX_MEASURES})</span>
                </button>
                <button
                  onClick={removeMeasure}
                  disabled={measureCount <= 1}
                  className="flex items-center gap-2 rounded-xl border border-[#d9d9d2] px-4 py-2.5 text-sm font-bold text-[#59717a] transition hover:border-[#c45b32] hover:text-[#c45b32] active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#d9d9d2] disabled:hover:text-[#59717a]"
                >
                  <Trash2 size={16} /> Remove measure
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6e6e0] bg-[#fbfbf8] px-5 py-4">
                <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold uppercase tracking-[0.12em] text-[#8b9897]">
                  <span className="flex items-center gap-1.5"><span className="text-base font-black text-[#ee7b38]">&gt;</span> Accent</span>
                  {showStrokeTypes && <span className="flex items-center gap-1.5"><span className="font-black text-[#c45b32]">F</span> Full</span>}
                  {showStrokeTypes && <span className="flex items-center gap-1.5"><span className="font-black text-[#c45b32]">D</span> Down</span>}
                  {showStrokeTypes && <span className="flex items-center gap-1.5"><span className="font-black text-[#172b36]">T</span> Tap</span>}
                  {showStrokeTypes && <span className="flex items-center gap-1.5"><span className="font-black text-[#172b36]">U</span> Up</span>}
                </div>
                <span className="text-xs font-semibold text-[#59717a]">
                  {stickingMode === 'single' ? 'Single strokes only' : `${doubleCount} doubles woven in`}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer className="border-t border-[#d9d9d2] px-6 py-6 text-center text-xs font-medium text-[#59717a] lg:px-12">
        <a
          href="https://www.woodshed.tw"
          className="transition hover:text-[#ee7b38] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ee7b38]"
        >
          © 2026 Woodshed Drum Studio 木屑爵士鼓工作室｜Cheng-Yuan Wang 王政元
        </a>
      </footer>

      {/* Lockout modal */}
      {showLockoutModal && (
        <Modal
          title="Pattern locked"
          message={'Are you sure you have mastered this pattern? Take your time to internalize the current one before moving on. Tip: Try play with generated bass sound and move the accents on the toms!\n\n你確定你已經練好了嗎？練新的之前花點時間內化這個組合。小秘訣：試試看跟著bass的旋律一起練習，或是把重音打在Tom上面！'}
          confirmLabel="Generate new pattern"
          cancelLabel="Keep practicing"
          onConfirm={confirmBreakLockout}
          onCancel={() => setShowLockoutModal(false)}
        />
      )}
    </main>
  );
}

export default App;
