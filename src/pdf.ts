import { jsPDF } from 'jspdf';
import type { BassNote, Hand, Note, StickingMode, StrokeType } from './types';
import { noteLabels } from './types';

// Generates a clean, print-friendly PDF: title, BPM, and the full notation grid.
// No dark backgrounds or UI chrome — just ink-saving black-on-white text.
// Respects current visibility state for R/L and F/D/T/U.
export function exportPdf(opts: {
  measures: number;
  bpm: number;
  notes: Note[];
  hands: Hand[];
  strokeTypes: StrokeType[];
  startingHand: Hand;
  stickingMode: StickingMode;
  loopValid: boolean;
  showSticking: boolean;
  showStrokeTypes: boolean;
  bassLine: BassNote[];
  bassKeyLabel: string;
}) {
  const {
    measures, bpm, notes, hands, strokeTypes, startingHand,
    stickingMode, loopValid, showSticking, showStrokeTypes,
    bassLine, bassKeyLabel,
  } = opts;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  let y = 50;

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('16th-Note Sticking Phrase', margin, y);

  y += 22;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);

  const modeLabel = stickingMode === 'single' ? 'Single strokes only' : 'Singles & Doubles';

  const meta = [
    `Measures: ${measures}  |  BPM: ${bpm}  |  Notes: ${notes.length}`,
    `Starting hand: ${startingHand === 'R' ? 'Right (R)' : 'Left (L)'}  |  Sticking: ${modeLabel}`,
    `Loop: ${loopValid ? 'Valid' : 'Invalid sticking upon looping'}`,
  ];
  meta.forEach((line) => {
    doc.text(line, margin, y);
    y += 16;
  });

  if (bassLine.length > 0 && bassKeyLabel) {
    doc.text(`Bass: ${bassLine.length} notes in key of ${bassKeyLabel}`, margin, y);
    y += 16;
  }

  y += 14;

  const notesPerMeasure = 16;
  const gridWidth = pageWidth - margin * 2;
  const colWidth = gridWidth / 16;

  // Row heights depend on what's visible
  const hasStrokeRow = showStrokeTypes;
  const hasHandRow = showSticking;
  const accentRowY = y;
  let nextY = accentRowY + 18;
  const strokeRowY = hasStrokeRow ? nextY : -1;
  if (hasStrokeRow) nextY += 16;
  const countRowY = nextY;
  nextY += 16;
  const handRowY = hasHandRow ? nextY : -1;
  if (hasHandRow) nextY += 18;
  const rowHeight = nextY - y;

  for (let m = 0; m < measures; m += 1) {
    // Measure label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`Measure ${String(m + 1).padStart(2, '0')}  (4/4)`, margin, y);
    y += 18;

    const baseX = margin;

    doc.setFontSize(10);

    for (let i = 0; i < notesPerMeasure; i += 1) {
      const idx = m * notesPerMeasure + i;
      const note = notes[idx];
      const hand = hands[idx];
      const stroke = strokeTypes[idx];
      const x = baseX + i * colWidth + colWidth / 2;

      // Accent row
      doc.setFont('helvetica', 'bold');
      if (note.accent) {
        doc.setTextColor(200, 80, 30);
        doc.text('>', x, accentRowY, { align: 'center' });
      } else {
        doc.setTextColor(180, 180, 180);
        doc.text('·', x, accentRowY, { align: 'center' });
      }

      // F/D/T/U row
      if (hasStrokeRow) {
        doc.setFont('helvetica', 'bold');
        const strokeColor: [number, number, number] =
          stroke === 'F' ? [200, 80, 30] :
          stroke === 'D' ? [180, 70, 40] :
          stroke === 'U' ? [50, 110, 180] :
          [110, 120, 120];
        doc.setTextColor(...strokeColor);
        doc.text(stroke, x, strokeRowY, { align: 'center' });
      }

      // Count row
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(90, 90, 90);
      doc.text(noteLabels[i], x, countRowY, { align: 'center' });

      // Hand row
      if (hasHandRow) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(hand === 'R' ? 20 : 200, hand === 'R' ? 40 : 100, hand === 'R' ? 50 : 30);
        doc.text(hand, x, handRowY, { align: 'center' });
      }
    }

    // Measure barline — stronger than beat gap
    doc.setDrawColor(120, 120, 120);
    doc.setLineWidth(1.2);
    const barX = baseX + gridWidth;
    doc.line(barX, accentRowY - 12, barX, (hasHandRow ? handRowY : countRowY) + 4);

    // Light underline
    doc.setDrawColor(210, 210, 210);
    doc.setLineWidth(0.5);
    doc.line(baseX, nextY - 2, baseX + gridWidth, nextY - 2);

    y += rowHeight + 18;

    // Page break if needed
    if (y > pageHeight - 80 && m < measures - 1) {
      doc.addPage();
      y = 50;
    }
  }

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(150, 150, 150);
  doc.text('Generated with 16th-Note Drumming Sticking Generator', margin, pageHeight - 24);

  doc.save(`sticking-phrase-${bpm}bpm.pdf`);
}
