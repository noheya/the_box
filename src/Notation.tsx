import { noteLabels, type Hand, type Note, type ParadiddleMatch, type StrokeType } from './types';

// SVG-based 16th-note notation with double beams, accent marks, F/D/T/U labels,
// count labels, and R/L sticking. Each measure renders as one responsive SVG.

const NOTE_SPACING = 32;
const BEAT_GAP = 30;
const PADDING_X = 28;
const STEM_TOP = 44;
const BEAM_THICKNESS = 3.5;
const BEAM_GAP = 5;
const NOTE_HEAD_Y = 104;
const NOTE_HEAD_RX = 7;
const NOTE_HEAD_RY = 5.5;
const ACCENT_Y = 20;
const STROKE_Y = 36;
const COUNT_Y = 126;
const HAND_Y = 152;

const SVG_HEIGHT = 172;

function noteX(beatIndex: number, noteInBeat: number) {
  return PADDING_X + beatIndex * (4 * NOTE_SPACING + BEAT_GAP) + noteInBeat * NOTE_SPACING;
}

const SVG_WIDTH = noteX(3, 3) + PADDING_X + NOTE_HEAD_RX;

type Props = {
  notes: Note[];
  hands: Hand[];
  strokeTypes: StrokeType[];
  paradiddleMatches: ParadiddleMatch[];
  measureIndex: number;
  measureCount: number;
  currentNote: number;
  isPlaying: boolean;
  showSticking: boolean;
  showStrokeTypes: boolean;
  showCounts: boolean;
  onToggle: (index: number) => void;
};

export function MeasureNotation({
  notes,
  hands,
  strokeTypes,
  paradiddleMatches,
  measureIndex,
  measureCount,
  currentNote,
  isPlaying,
  showSticking,
  showStrokeTypes,
  showCounts,
  onToggle,
}: Props) {
  const measureNotes = notes.slice(measureIndex * 16, measureIndex * 16 + 16);
  const measureHands = hands.slice(measureIndex * 16, measureIndex * 16 + 16);
  const measureStrokes = strokeTypes.slice(measureIndex * 16, measureIndex * 16 + 16);
  const isLast = measureIndex === measureCount - 1;
  const barTop = STEM_TOP - 8;
  const barBottom = NOTE_HEAD_Y + 12;

  return (
    <svg
      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
      width={SVG_WIDTH}
      height={SVG_HEIGHT}
      className="notation-svg block"
    >
      {/* Start barline */}
      <line x1={PADDING_X / 2} y1={barTop} x2={PADDING_X / 2} y2={barBottom} stroke="#172b36" strokeWidth={1.5} />

      {/* End barline — double bar for final measure */}
      <line
        x1={SVG_WIDTH - PADDING_X / 2 - (isLast ? 6 : 0)}
        y1={barTop}
        x2={SVG_WIDTH - PADDING_X / 2 - (isLast ? 6 : 0)}
        y2={barBottom}
        stroke="#172b36"
        strokeWidth={1.5}
      />
      {isLast && (
        <line
          x1={SVG_WIDTH - PADDING_X / 2}
          y1={barTop}
          x2={SVG_WIDTH - PADDING_X / 2}
          y2={barBottom}
          stroke="#172b36"
          strokeWidth={3.5}
        />
      )}

      {/* Double beams per beat group — continuous, no gaps */}
      {Array.from({ length: 4 }, (_, beatIndex) => {
        const firstX = noteX(beatIndex, 0);
        const lastX = noteX(beatIndex, 3);
        const beamLeft = firstX - NOTE_HEAD_RX + 1;
        const beamRight = lastX + NOTE_HEAD_RX - 1;
        const beamWidth = beamRight - beamLeft;
        return (
          <g key={`beam-${beatIndex}`}>
            <rect x={beamLeft} y={STEM_TOP} width={beamWidth} height={BEAM_THICKNESS} fill="#172b36" rx={0.5} />
            <rect
              x={beamLeft}
              y={STEM_TOP + BEAM_THICKNESS + BEAM_GAP}
              width={beamWidth}
              height={BEAM_THICKNESS}
              fill="#172b36"
              rx={0.5}
            />
          </g>
        );
      })}

      {/* Notes */}
      {measureNotes.map((note, localIndex) => {
        const beatIndex = Math.floor(localIndex / 4);
        const noteInBeat = localIndex % 4;
        const x = noteX(beatIndex, noteInBeat);
        const globalIndex = measureIndex * 16 + localIndex;
        const hand = measureHands[localIndex];
        const stroke = measureStrokes[localIndex];
        const isCurrent = isPlaying && currentNote === globalIndex;
        const stemBottom = NOTE_HEAD_Y - NOTE_HEAD_RY + 2;
        const stemTop = STEM_TOP + BEAM_THICKNESS * 2 + BEAM_GAP;
        const headColor = isCurrent ? '#ee7b38' : note.accent ? '#ee7b38' : '#172b36';
        const stemColor = isCurrent ? '#ee7b38' : '#172b36';
        const strokeColor = stroke === 'F' ? '#c45b32' : stroke === 'D' ? '#c45b32' : '#172b36';
        const paradiddleHighlighted = paradiddleMatches.some((match) => {
          const offset = (globalIndex - match.start + notes.length) % notes.length;
          return offset < match.length;
        });

        return (
          <g key={localIndex} className="note-group" onClick={() => onToggle(globalIndex)} style={{ cursor: 'pointer' }}>
            {/* Hover background */}
            <rect
              x={x - NOTE_SPACING / 2}
              y={barTop}
              width={NOTE_SPACING}
              height={barBottom - barTop}
              fill="#ee7b38"
              opacity={0}
              className="note-hover-bg"
              rx={6}
            />

            {/* Paradiddle-family match highlight */}
            {paradiddleHighlighted && (
              <rect
                x={x - NOTE_SPACING / 2 + 2}
                y={70}
                width={NOTE_SPACING - 4}
                height={52}
                rx={6}
                fill="#3b82c4"
                opacity={0.1}
                stroke="#3b82c4"
                strokeWidth={1}
                strokeOpacity={0.32}
              />
            )}

            {/* Current-note highlight */}
            {isCurrent && <circle cx={x} cy={NOTE_HEAD_Y} r={14} fill="#ee7b38" opacity={0.18} />}

            {/* Stem — connects note head to beams */}
            <line x1={x} y1={stemBottom} x2={x} y2={stemTop} stroke={stemColor} strokeWidth={1.6} strokeLinecap="round" />

            {/* Note head — natural oval, slightly tilted */}
            <ellipse
              cx={x}
              cy={NOTE_HEAD_Y}
              rx={NOTE_HEAD_RX}
              ry={NOTE_HEAD_RY}
              fill={headColor}
              transform={`rotate(-20 ${x} ${NOTE_HEAD_Y})`}
            />

            {/* Accent mark above beam */}
            {note.accent && (
              <text
                x={x}
                y={ACCENT_Y}
                textAnchor="middle"
                fontSize={18}
                fontWeight={900}
                fill="#ee7b38"
                fontFamily="Manrope, sans-serif"
              >
                {'>'}
              </text>
            )}

            {/* F/D/T/U stroke type label */}
            {showStrokeTypes && (
              <text
                x={x}
                y={STROKE_Y}
                textAnchor="middle"
                fontSize={12}
                fontWeight={800}
                fill={strokeColor}
                fontFamily="Manrope, sans-serif"
              >
                {stroke}
              </text>
            )}

            {/* Count label */}
            {showCounts && (
              <text
                x={x}
                y={COUNT_Y}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill={noteInBeat === 0 ? '#172b36' : '#718288'}
                fontFamily="Manrope, sans-serif"
              >
                {noteLabels[localIndex]}
              </text>
            )}

            {/* Hand label — only when sticking is visible */}
            {showSticking && (
              <text
                x={x}
                y={HAND_Y}
                textAnchor="middle"
                fontSize={19}
                fontWeight={800}
                fill="#172b36"
                fontFamily="Manrope, sans-serif"
              >
                {hand}
              </text>
            )}

            {/* Click target — full height, transparent */}
            <rect x={x - NOTE_SPACING / 2} y={0} width={NOTE_SPACING} height={SVG_HEIGHT} fill="transparent" />
          </g>
        );
      })}
    </svg>
  );
}
