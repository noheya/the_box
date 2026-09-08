export type Hand = 'R' | 'L';
export type Note = { accent: boolean };
export type StrokeType = 'F' | 'D' | 'T' | 'U';

export type StickingMode = 'random' | 'single';

export const subdivisions = ['1', 'e', '&', 'a'];
export const noteLabels = Array.from(
  { length: 16 },
  (_, index) => {
    const noteInBeat = index % 4;
    if (noteInBeat === 0) return String(Math.floor(index / 4) + 1);
    return subdivisions[noteInBeat];
  },
);

export function isLoopValid(hands: Hand[], notes: Note[]) {
  const length = hands.length;
  for (let index = 0; index < length; index += 1) {
    const next = (index + 1) % length;
    const nextNext = (index + 2) % length;
    if (hands[index] === hands[next] && hands[next] === hands[nextNext]) return false;
    if (hands[index] === hands[next] && (notes[index].accent || notes[next].accent)) return false;
  }
  return true;
}

// Single-stroke mode: strict alternation R L R L... starting from startingHand.
export function calculateSingleStrokes(notes: Note[], startingHand: Hand): Hand[] {
  const otherHand: Hand = startingHand === 'R' ? 'L' : 'R';
  return notes.map((_, index) => (index % 2 === 0 ? startingHand : otherHand));
}

// Doubles-allowed mode: DP that maximizes doubles while respecting Rule 1 & 2,
// and prefers a valid loop (Rule 3).
export function calculateHandsWithDoubles(notes: Note[], startingHand: Hand): Hand[] {
  const otherHand: Hand = startingHand === 'R' ? 'L' : 'R';
  const options: Hand[][] = [];

  for (let first = 0; first < 2; first += 1) {
    if ((first === 0 ? startingHand : otherHand) !== startingHand) continue;
    const best = new Map<string, { score: number; hands: Hand[] }>();
    const firstHand = first === 0 ? startingHand : otherHand;
    best.set(`${firstHand}|1`, { score: 0, hands: [firstHand] });

    for (let index = 1; index < notes.length; index += 1) {
      const next = new Map<string, { score: number; hands: Hand[] }>();
      best.forEach((entry, key) => {
        const [previous, runText] = key.split('|');
        const run = Number(runText);
        ([startingHand, otherHand] as Hand[]).forEach((hand) => {
          const same = hand === previous;
          if (same && run === 2) return;
          if (same && (notes[index - 1].accent || notes[index].accent)) return;
          const newRun = same ? run + 1 : 1;
          const newScore = entry.score + (same ? 1 : 0);
          const newHands = [...entry.hands, hand];
          const stateKey = `${hand}|${newRun}`;
          const existing = next.get(stateKey);
          if (!existing || newScore > existing.score) next.set(stateKey, { score: newScore, hands: newHands });
        });
      });
      best.clear();
      next.forEach((value, key) => best.set(key, value));
    }

    const valid = [...best.values()].filter((entry) => isLoopValid(entry.hands, notes));
    if (valid.length > 0) {
      valid.sort((a, b) => b.score - a.score);
      options.push(valid[0].hands);
    }
  }

  return options[0] ?? notes.map((_, index) => (index % 2 === 0 ? startingHand : otherHand));
}

// Generate alternative stickings that follow the same rules without changing
// the accent pattern. Returns up to `count` distinct sticking arrays.
export function generateAlternativeStickings(
  notes: Note[],
  startingHand: Hand,
  mode: StickingMode,
  count: number,
): Hand[][] {
  const otherHand: Hand = startingHand === 'R' ? 'L' : 'R';
  const results: Hand[][] = [];
  const seen = new Set<string>();

  for (let attempt = 0; attempt < count * 50 && results.length < count; attempt += 1) {
    const hands: Hand[] = [startingHand];
    for (let i = 1; i < notes.length; i += 1) {
      const prev = hands[i - 1];
      const run = hands.filter((h, idx) => idx < i && idx >= i - 2 && h === prev).length;
      const canSame = mode === 'random' && run < 2 && !notes[i - 1].accent && !notes[i].accent;
      const choices: Hand[] = canSame ? [startingHand, otherHand] : [prev === startingHand ? otherHand : startingHand];
      const pick = choices[Math.floor(Math.random() * choices.length)];
      hands.push(pick);
    }
    if (!isLoopValid(hands, notes)) continue;
    const key = hands.join('');
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(hands);
  }
  return results;
}

export function makeNotes(count: number, probability: number): Note[] {
  return Array.from({ length: count * 16 }, () => ({ accent: Math.random() < probability }));
}

// --- F/D/T/U stroke type calculation ---
// F = Accent → Accent (next same-hand note is accent)
// D = Accent → Tap   (next same-hand note is tap)
// T = Tap → Tap       (next same-hand note is tap)
// U = Tap → Accent    (next same-hand note is accent)
// "Next" = next note played by the SAME HAND, looping around the pattern.
export function calculateStrokeTypes(notes: Note[], hands: Hand[]): StrokeType[] {
  const length = notes.length;
  const result: StrokeType[] = new Array(length).fill('T');

  // Pre-compute next-same-hand index for each position (with loop wrap).
  const nextSameHand: number[] = new Array(length).fill(-1);
  for (let i = 0; i < length; i += 1) {
    for (let step = 1; step <= length; step += 1) {
      const j = (i + step) % length;
      if (hands[j] === hands[i]) {
        nextSameHand[i] = j;
        break;
      }
    }
    // If no other same-hand note exists (all same hand — shouldn't happen),
    // default to self.
    if (nextSameHand[i] === -1) nextSameHand[i] = i;
  }

  for (let i = 0; i < length; i += 1) {
    const currentAccent = notes[i].accent;
    const nextIdx = nextSameHand[i];
    const nextAccent = notes[nextIdx].accent;

    if (currentAccent && nextAccent) result[i] = 'F';
    else if (currentAccent && !nextAccent) result[i] = 'D';
    else if (!currentAccent && !nextAccent) result[i] = 'T';
    else result[i] = 'U';
  }

  return result;
}

// --- Paradiddle family detection ---
// Scans the sticking array for occurrences of any paradiddle-family pattern
// and returns the start index + label for each match (loop-aware).

export type ParadiddleMatch = { start: number; length: number; label: string };

// Canonical patterns (R-led). L-led versions are just the mirror.
// We match against both R-led and L-led forms.
const PARADIDDLE_PATTERNS: { pattern: Hand[]; label: string }[] = [
  // Single Paradiddle: RLRR / LRLL (4 notes)
  { pattern: ['R', 'L', 'R', 'R'], label: 'Single' },
  { pattern: ['L', 'R', 'L', 'L'], label: 'Single' },
  // Double Paradiddle: RLRLRR / LRLRLL (6 notes)
  { pattern: ['R', 'L', 'R', 'L', 'R', 'R'], label: 'Double' },
  { pattern: ['L', 'R', 'L', 'R', 'L', 'L'], label: 'Double' },
  // Triple Paradiddle: RLRLRLRR / LRLRLRLL (8 notes)
  { pattern: ['R', 'L', 'R', 'L', 'R', 'L', 'R', 'R'], label: 'Triple' },
  { pattern: ['L', 'R', 'L', 'R', 'L', 'R', 'L', 'L'], label: 'Triple' },
  // Paradiddle-diddle: RLRRLL / LRLLRR (6 notes)
  { pattern: ['R', 'L', 'R', 'R', 'L', 'L'], label: 'Para-diddle' },
  { pattern: ['L', 'R', 'L', 'L', 'R', 'R'], label: 'Para-diddle' },
];

export function detectParadiddles(hands: Hand[]): ParadiddleMatch[] {
  const length = hands.length;
  const matches: ParadiddleMatch[] = [];
  const occupied = new Array<boolean>(length).fill(false);

  // Try longer patterns first so shorter ones don't shadow them.
  const sorted = [...PARADIDDLE_PATTERNS].sort((a, b) => b.pattern.length - a.pattern.length);

  for (let i = 0; i < length; i += 1) {
    if (occupied[i]) continue;
    for (const { pattern, label } of sorted) {
      let ok = true;
      for (let j = 0; j < pattern.length; j += 1) {
        const idx = (i + j) % length;
        if (occupied[idx] || hands[idx] !== pattern[j]) { ok = false; break; }
      }
      if (ok) {
        matches.push({ start: i, length: pattern.length, label });
        for (let j = 0; j < pattern.length; j += 1) occupied[(i + j) % length] = true;
        break;
      }
    }
  }

  return matches;
}

// --- Bass line generation ---

export type BassNote = {
  step: number;       // 16th-note step index (0-based)
  pitch: number;      // MIDI note number
  velocity: number;   // 0-1
  duration: number;   // in 16th-note units
};

export type BassKey = 'C' | 'G' | 'D' | 'A' | 'E' | 'F' | 'Bb' | 'Eb' | 'random';

// Scale degrees (semitone offsets from root) for minor pentatonic + passing,
// which works well for bass grooves.
const SCALE_OFFSETS = [0, 3, 5, 7, 10, 12, 15, 17]; // root, m3, 4, 5, b7, octave, m10, 11

const KEY_ROOTS: Record<Exclude<BassKey, 'random'>, number> = {
  C: 36,
  G: 31,
  D: 26,
  A: 33,
  E: 28,
  F: 29,
  Bb: 34,
  Eb: 27,
};

export function resolveBassKey(key: BassKey): { root: number; label: string } {
  if (key === 'random') {
    const keys = Object.keys(KEY_ROOTS) as Exclude<BassKey, 'random'>[];
    const chosen = keys[Math.floor(Math.random() * keys.length)];
    return { root: KEY_ROOTS[chosen], label: chosen };
  }
  return { root: KEY_ROOTS[key], label: key };
}

// Generate a musical bass line inspired by — but not copying — the accent pattern.
// The bass has its own rhythm with syncopation, rests, repetition, and variation.
export function generateBassLine(notes: Note[], key: BassKey): { bass: BassNote[]; keyLabel: string } {
  const { root, label } = resolveBassKey(key);
  const total = notes.length;
  const bass: BassNote[] = [];
  const accentPositions = new Set(notes.map((n, i) => (n.accent ? i : -1)).filter((i) => i >= 0));

  let i = 0;
  while (i < total) {
    const measureProgress = i % 16;
    const beat = Math.floor(measureProgress / 4);
    const isAccentPos = accentPositions.has(i);
    const r = Math.random();

    // Decide whether to play at this step.
    let playProb = 0.45;
    if (isAccentPos) playProb += 0.25; // more likely to play near accents
    if (beat === 0 && measureProgress === 0) playProb = 0.85; // almost always hit beat 1
    if (measureProgress % 4 === 0) playProb += 0.2; // favor downbeats

    if (r > playProb) {
      i += 1;
      continue;
    }

    // Choose duration: 1, 2, or 3 sixteenths
    let duration = 1;
    const durRoll = Math.random();
    if (isAccentPos && durRoll < 0.4) duration = 2;
    else if (durRoll < 0.25) duration = 2;
    if (measureProgress === 0) duration = Math.random() < 0.5 ? 2 : 1;
    duration = Math.min(duration, total - i);

    // Choose pitch: favor root and fifth, use passing tones sparingly
    let degreeIndex: number;
    const pitchRoll = Math.random();
    if (pitchRoll < 0.35) degreeIndex = 0; // root
    else if (pitchRoll < 0.6) degreeIndex = 3; // fifth
    else if (pitchRoll < 0.75) degreeIndex = 2; // fourth
    else if (pitchRoll < 0.88) degreeIndex = 1; // minor third
    else degreeIndex = 4; // flat seven

    // Occasionally jump up an octave for variation
    if (beat === 2 && Math.random() < 0.2) degreeIndex += 5; // octave-ish

    const pitch = root + SCALE_OFFSETS[degreeIndex % SCALE_OFFSETS.length];

    // Velocity: stronger on accents and downbeats
    let velocity = 0.5;
    if (isAccentPos) velocity = 0.8;
    else if (measureProgress % 4 === 0) velocity = 0.65;
    else velocity = 0.4 + Math.random() * 0.2;

    bass.push({ step: i, pitch, velocity, duration });
    i += duration;
  }

  return { bass, keyLabel: label };
}
