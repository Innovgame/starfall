export interface NoteEvent {
  /** Beat offset from start of loop */
  beat: number;
  /** MIDI note number (e.g., 60 = C4) */
  midi: number;
  /** Duration in beats */
  dur: number;
  /** Velocity 0..1 */
  vel?: number;
}

export interface ChordEvent {
  beat: number;
  notes: number[];
  dur: number;
  vel?: number;
}

export interface MusicTrack {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  totalBeats: number;
  sleighBells: boolean;
  melody: NoteEvent[];
  harmony: NoteEvent[];
  chords: ChordEvent[];
  bass: NoteEvent[];
}

export const TRACKS: MusicTrack[] = [
  {
    id: 'newyear-gala-overture',
    title: 'New Year Gala Overture',
    subtitle: '盛世星穹跨年交响序曲',
    bpm: 116,
    totalBeats: 32,
    sleighBells: false,
    melody: [
      // Triumphant pentatonic / major-9th fanfare over soaring strings
      { beat: 0, midi: 74, dur: 0.9, vel: 0.9 },
      { beat: 1, midi: 76, dur: 0.9, vel: 0.88 },
      { beat: 2, midi: 79, dur: 1.8, vel: 0.96 },
      { beat: 4, midi: 81, dur: 0.9, vel: 0.92 },
      { beat: 5, midi: 79, dur: 0.9, vel: 0.88 },
      { beat: 6, midi: 76, dur: 1.8, vel: 0.92 },
      { beat: 8, midi: 74, dur: 0.9, vel: 0.88 },
      { beat: 9, midi: 76, dur: 0.9, vel: 0.9 },
      { beat: 10, midi: 81, dur: 1.4, vel: 0.94 },
      { beat: 11.5, midi: 83, dur: 0.5, vel: 0.9 },
      { beat: 12, midi: 86, dur: 3.4, vel: 0.98 },
      // Soaring climax
      { beat: 16, midi: 84, dur: 0.9, vel: 0.92 },
      { beat: 17, midi: 83, dur: 0.9, vel: 0.9 },
      { beat: 18, midi: 81, dur: 1.4, vel: 0.92 },
      { beat: 19.5, midi: 79, dur: 0.5, vel: 0.86 },
      { beat: 20, midi: 76, dur: 0.9, vel: 0.88 },
      { beat: 21, midi: 79, dur: 0.9, vel: 0.92 },
      { beat: 22, midi: 81, dur: 1.8, vel: 0.94 },
      { beat: 24, midi: 83, dur: 0.9, vel: 0.95 },
      { beat: 25, midi: 81, dur: 0.9, vel: 0.92 },
      { beat: 26, midi: 79, dur: 0.9, vel: 0.92 },
      { beat: 27, midi: 76, dur: 0.9, vel: 0.9 },
      { beat: 28, midi: 74, dur: 3.6, vel: 0.98 },
    ],
    harmony: [
      { beat: 2, midi: 86, dur: 1.8, vel: 0.52 },
      { beat: 6, midi: 83, dur: 1.8, vel: 0.5 },
      { beat: 12, midi: 91, dur: 2.4, vel: 0.58 },
      { beat: 18, midi: 88, dur: 2.0, vel: 0.54 },
      { beat: 24, midi: 91, dur: 2.0, vel: 0.56 },
      { beat: 28, midi: 86, dur: 3.4, vel: 0.6 },
    ],
    chords: [
      { beat: 0, notes: [55, 59, 62, 66], dur: 4, vel: 0.48 },
      { beat: 4, notes: [52, 55, 59, 64], dur: 4, vel: 0.48 },
      { beat: 8, notes: [48, 55, 60, 64], dur: 4, vel: 0.5 },
      { beat: 12, notes: [50, 57, 62, 66], dur: 4, vel: 0.52 },
      { beat: 16, notes: [48, 55, 60, 64], dur: 4, vel: 0.52 },
      { beat: 20, notes: [52, 59, 64, 67], dur: 4, vel: 0.5 },
      { beat: 24, notes: [57, 60, 64, 69], dur: 4, vel: 0.52 },
      { beat: 28, notes: [50, 55, 59, 62], dur: 4, vel: 0.55 },
    ],
    bass: [
      { beat: 0, midi: 43, dur: 3.8, vel: 0.72 },
      { beat: 4, midi: 40, dur: 3.8, vel: 0.7 },
      { beat: 8, midi: 36, dur: 3.8, vel: 0.74 },
      { beat: 12, midi: 38, dur: 3.8, vel: 0.74 },
      { beat: 16, midi: 36, dur: 3.8, vel: 0.75 },
      { beat: 20, midi: 40, dur: 3.8, vel: 0.72 },
      { beat: 24, midi: 45, dur: 3.8, vel: 0.74 },
      { beat: 28, midi: 43, dur: 3.8, vel: 0.78 },
    ],
  },
  {
    id: 'jingle-cinema',
    title: 'Jingle Bells Cinema',
    subtitle: '星河钟琴与弦乐交响',
    bpm: 112,
    totalBeats: 32,
    sleighBells: true,
    melody: [
      // Bar 1-2: E5 E5 E5 - E5 E5 E5
      { beat: 0, midi: 76, dur: 0.9, vel: 0.85 },
      { beat: 1, midi: 76, dur: 0.9, vel: 0.82 },
      { beat: 2, midi: 76, dur: 1.8, vel: 0.92 },
      { beat: 4, midi: 76, dur: 0.9, vel: 0.85 },
      { beat: 5, midi: 76, dur: 0.9, vel: 0.82 },
      { beat: 6, midi: 76, dur: 1.8, vel: 0.92 },
      // Bar 3-4: E5 G5 C5 D5 E5
      { beat: 8, midi: 76, dur: 0.9, vel: 0.88 },
      { beat: 9, midi: 79, dur: 0.9, vel: 0.92 },
      { beat: 10, midi: 72, dur: 1.35, vel: 0.86 },
      { beat: 11.5, midi: 74, dur: 0.5, vel: 0.8 },
      { beat: 12, midi: 76, dur: 3.4, vel: 0.95 },
      // Bar 5-6: F5 F5 F5 F5 F5 E5 E5 E5
      { beat: 16, midi: 77, dur: 0.9, vel: 0.88 },
      { beat: 17, midi: 77, dur: 0.9, vel: 0.85 },
      { beat: 18, midi: 77, dur: 1.35, vel: 0.9 },
      { beat: 19.5, midi: 77, dur: 0.5, vel: 0.82 },
      { beat: 20, midi: 77, dur: 0.9, vel: 0.86 },
      { beat: 21, midi: 76, dur: 0.9, vel: 0.86 },
      { beat: 22, midi: 76, dur: 0.9, vel: 0.84 },
      { beat: 23, midi: 76, dur: 0.5, vel: 0.8 },
      { beat: 23.5, midi: 76, dur: 0.5, vel: 0.82 },
      // Bar 7-8: G5 G5 F5 D5 C5
      { beat: 24, midi: 79, dur: 0.9, vel: 0.94 },
      { beat: 25, midi: 79, dur: 0.9, vel: 0.9 },
      { beat: 26, midi: 77, dur: 0.9, vel: 0.88 },
      { beat: 27, midi: 74, dur: 0.9, vel: 0.86 },
      { beat: 28, midi: 72, dur: 3.6, vel: 0.96 },
    ],
    harmony: [
      { beat: 2, midi: 84, dur: 1.5, vel: 0.45 },
      { beat: 6, midi: 83, dur: 1.5, vel: 0.45 },
      { beat: 12, midi: 84, dur: 1.5, vel: 0.48 },
      { beat: 14, midi: 79, dur: 1.5, vel: 0.42 },
      { beat: 20, midi: 81, dur: 1.5, vel: 0.45 },
      { beat: 28, midi: 84, dur: 3.0, vel: 0.55 },
      { beat: 30, midi: 88, dur: 1.8, vel: 0.45 },
    ],
    chords: [
      { beat: 0, notes: [60, 64, 67, 71], dur: 4, vel: 0.42 },
      { beat: 4, notes: [60, 64, 67, 72], dur: 4, vel: 0.42 },
      { beat: 8, notes: [57, 60, 64, 67], dur: 4, vel: 0.44 },
      { beat: 12, notes: [60, 64, 67, 71], dur: 4, vel: 0.45 },
      { beat: 16, notes: [53, 57, 60, 64], dur: 4, vel: 0.46 },
      { beat: 20, notes: [60, 64, 67, 72], dur: 4, vel: 0.44 },
      { beat: 24, notes: [55, 59, 62, 65], dur: 4, vel: 0.48 },
      { beat: 28, notes: [60, 64, 67, 72], dur: 4, vel: 0.5 },
    ],
    bass: [
      { beat: 0, midi: 48, dur: 3.8, vel: 0.65 },
      { beat: 4, midi: 48, dur: 3.8, vel: 0.6 },
      { beat: 8, midi: 45, dur: 3.8, vel: 0.65 },
      { beat: 12, midi: 48, dur: 3.8, vel: 0.62 },
      { beat: 16, midi: 41, dur: 3.8, vel: 0.68 },
      { beat: 20, midi: 48, dur: 3.8, vel: 0.65 },
      { beat: 24, midi: 43, dur: 3.8, vel: 0.7 },
      { beat: 28, midi: 48, dur: 3.8, vel: 0.72 },
    ],
  },
  {
    id: 'silent-night-ethereal',
    title: 'Silent Night Ethereal',
    subtitle: '极光下的星穹摇篮曲',
    bpm: 78,
    totalBeats: 36,
    sleighBells: false,
    melody: [
      // G4. A4 G4 | E4. | G4. A4 G4 | E4.
      { beat: 0, midi: 67, dur: 1.4, vel: 0.82 },
      { beat: 1.5, midi: 69, dur: 0.5, vel: 0.76 },
      { beat: 2, midi: 67, dur: 0.95, vel: 0.8 },
      { beat: 3, midi: 64, dur: 2.8, vel: 0.85 },
      { beat: 6, midi: 67, dur: 1.4, vel: 0.82 },
      { beat: 7.5, midi: 69, dur: 0.5, vel: 0.76 },
      { beat: 8, midi: 67, dur: 0.95, vel: 0.8 },
      { beat: 9, midi: 64, dur: 2.8, vel: 0.85 },
      // D5 D5 | B4. | C5 C5 | G4.
      { beat: 12, midi: 74, dur: 1.9, vel: 0.9 },
      { beat: 14, midi: 74, dur: 0.95, vel: 0.85 },
      { beat: 15, midi: 71, dur: 2.8, vel: 0.88 },
      { beat: 18, midi: 72, dur: 1.9, vel: 0.9 },
      { beat: 20, midi: 72, dur: 0.95, vel: 0.84 },
      { beat: 21, midi: 67, dur: 2.8, vel: 0.85 },
      // A4 A4 | C5. B4 A4 | G4. A4 G4 | E4.
      { beat: 24, midi: 69, dur: 1.9, vel: 0.86 },
      { beat: 26, midi: 69, dur: 0.95, vel: 0.82 },
      { beat: 27, midi: 72, dur: 1.4, vel: 0.9 },
      { beat: 28.5, midi: 71, dur: 0.5, vel: 0.82 },
      { beat: 29, midi: 69, dur: 0.95, vel: 0.8 },
      { beat: 30, midi: 67, dur: 1.4, vel: 0.86 },
      { beat: 31.5, midi: 69, dur: 0.5, vel: 0.78 },
      { beat: 32, midi: 67, dur: 0.95, vel: 0.8 },
      { beat: 33, midi: 64, dur: 2.8, vel: 0.88 },
    ],
    harmony: [
      { beat: 0, midi: 79, dur: 2.5, vel: 0.42 },
      { beat: 3, midi: 76, dur: 2.5, vel: 0.42 },
      { beat: 12, midi: 83, dur: 2.5, vel: 0.45 },
      { beat: 18, midi: 84, dur: 2.5, vel: 0.48 },
      { beat: 24, midi: 81, dur: 2.5, vel: 0.45 },
      { beat: 33, midi: 79, dur: 2.8, vel: 0.5 },
    ],
    chords: [
      { beat: 0, notes: [60, 64, 67, 71], dur: 6, vel: 0.45 },
      { beat: 6, notes: [60, 64, 67, 72], dur: 6, vel: 0.45 },
      { beat: 12, notes: [55, 59, 62, 67], dur: 6, vel: 0.48 },
      { beat: 18, notes: [60, 64, 67, 71], dur: 6, vel: 0.46 },
      { beat: 24, notes: [53, 57, 60, 64], dur: 6, vel: 0.48 },
      { beat: 30, notes: [60, 64, 67, 72], dur: 6, vel: 0.5 },
    ],
    bass: [
      { beat: 0, midi: 48, dur: 5.8, vel: 0.65 },
      { beat: 6, midi: 48, dur: 5.8, vel: 0.62 },
      { beat: 12, midi: 43, dur: 5.8, vel: 0.68 },
      { beat: 18, midi: 48, dur: 5.8, vel: 0.65 },
      { beat: 24, midi: 41, dur: 5.8, vel: 0.68 },
      { beat: 30, midi: 48, dur: 5.8, vel: 0.7 },
    ],
  },
  {
    id: 'we-wish-orchestral',
    title: 'We Wish You Orchestral',
    subtitle: '金色大厅节日华尔兹',
    bpm: 118,
    totalBeats: 24,
    sleighBells: true,
    melody: [
      { beat: 0, midi: 67, dur: 0.9, vel: 0.8 },
      { beat: 1, midi: 72, dur: 0.9, vel: 0.88 },
      { beat: 2, midi: 72, dur: 0.45, vel: 0.82 },
      { beat: 2.5, midi: 74, dur: 0.45, vel: 0.84 },
      { beat: 3, midi: 72, dur: 0.45, vel: 0.84 },
      { beat: 3.5, midi: 71, dur: 0.45, vel: 0.82 },
      { beat: 4, midi: 69, dur: 0.9, vel: 0.86 },
      { beat: 5, midi: 69, dur: 0.9, vel: 0.84 },
      { beat: 6, midi: 69, dur: 0.9, vel: 0.84 },
      { beat: 7, midi: 74, dur: 0.9, vel: 0.9 },
      { beat: 8, midi: 74, dur: 0.45, vel: 0.86 },
      { beat: 8.5, midi: 76, dur: 0.45, vel: 0.88 },
      { beat: 9, midi: 74, dur: 0.45, vel: 0.86 },
      { beat: 9.5, midi: 72, dur: 0.45, vel: 0.84 },
      { beat: 10, midi: 71, dur: 0.9, vel: 0.86 },
      { beat: 11, midi: 67, dur: 0.9, vel: 0.82 },
      { beat: 12, midi: 67, dur: 0.9, vel: 0.84 },
      { beat: 13, midi: 76, dur: 0.9, vel: 0.92 },
      { beat: 14, midi: 76, dur: 0.45, vel: 0.88 },
      { beat: 14.5, midi: 77, dur: 0.45, vel: 0.9 },
      { beat: 15, midi: 76, dur: 0.45, vel: 0.88 },
      { beat: 15.5, midi: 74, dur: 0.45, vel: 0.86 },
      { beat: 16, midi: 72, dur: 0.9, vel: 0.9 },
      { beat: 17, midi: 69, dur: 0.9, vel: 0.84 },
      { beat: 18, midi: 67, dur: 0.45, vel: 0.8 },
      { beat: 18.5, midi: 67, dur: 0.45, vel: 0.82 },
      { beat: 19, midi: 69, dur: 0.9, vel: 0.86 },
      { beat: 20, midi: 74, dur: 0.9, vel: 0.9 },
      { beat: 21, midi: 71, dur: 0.9, vel: 0.88 },
      { beat: 22, midi: 72, dur: 1.9, vel: 0.95 },
    ],
    harmony: [
      { beat: 1, midi: 84, dur: 2.5, vel: 0.45 },
      { beat: 7, midi: 86, dur: 2.5, vel: 0.48 },
      { beat: 13, midi: 88, dur: 2.5, vel: 0.5 },
      { beat: 22, midi: 84, dur: 2.0, vel: 0.52 },
    ],
    chords: [
      { beat: 0, notes: [60, 64, 67], dur: 4, vel: 0.45 },
      { beat: 4, notes: [57, 60, 64, 69], dur: 3, vel: 0.46 },
      { beat: 7, notes: [50, 57, 62, 66], dur: 3, vel: 0.46 },
      { beat: 10, notes: [55, 59, 62, 67], dur: 3, vel: 0.48 },
      { beat: 13, notes: [52, 56, 59, 64], dur: 3, vel: 0.48 },
      { beat: 16, notes: [53, 57, 60, 65], dur: 3, vel: 0.48 },
      { beat: 19, notes: [55, 59, 62, 65], dur: 3, vel: 0.5 },
      { beat: 22, notes: [60, 64, 67, 72], dur: 2, vel: 0.52 },
    ],
    bass: [
      { beat: 0, midi: 48, dur: 3.8, vel: 0.65 },
      { beat: 4, midi: 45, dur: 2.8, vel: 0.64 },
      { beat: 7, midi: 50, dur: 2.8, vel: 0.66 },
      { beat: 10, midi: 43, dur: 2.8, vel: 0.68 },
      { beat: 13, midi: 40, dur: 2.8, vel: 0.68 },
      { beat: 16, midi: 41, dur: 2.8, vel: 0.68 },
      { beat: 19, midi: 43, dur: 2.8, vel: 0.7 },
      { beat: 22, midi: 48, dur: 1.9, vel: 0.74 },
    ],
  },
  {
    id: 'carol-cosmic',
    title: 'Carol of the Bells Cosmic',
    subtitle: '星际奇幻钟声协奏',
    bpm: 132,
    totalBeats: 24,
    sleighBells: true,
    melody: [
      // Classic 4-note ostinato motif: Bb4 A4 Bb4 G4
      ...[0, 3, 6, 9].flatMap((b) => [
        { beat: b, midi: 70, dur: 0.9, vel: 0.86 },
        { beat: b + 1, midi: 69, dur: 0.45, vel: 0.78 },
        { beat: b + 1.5, midi: 70, dur: 0.45, vel: 0.82 },
        { beat: b + 2, midi: 67, dur: 0.9, vel: 0.8 },
      ]),
      // High soaring climax: D5 C5 D5 Bb4 | G5 F5 G5 D5
      { beat: 12, midi: 74, dur: 0.9, vel: 0.92 },
      { beat: 13, midi: 72, dur: 0.45, vel: 0.86 },
      { beat: 13.5, midi: 74, dur: 0.45, vel: 0.88 },
      { beat: 14, midi: 70, dur: 0.9, vel: 0.85 },
      { beat: 15, midi: 74, dur: 0.9, vel: 0.92 },
      { beat: 16, midi: 72, dur: 0.45, vel: 0.86 },
      { beat: 16.5, midi: 74, dur: 0.45, vel: 0.88 },
      { beat: 17, midi: 70, dur: 0.9, vel: 0.85 },
      { beat: 18, midi: 79, dur: 0.9, vel: 0.96 },
      { beat: 19, midi: 77, dur: 0.45, vel: 0.9 },
      { beat: 19.5, midi: 79, dur: 0.45, vel: 0.92 },
      { beat: 20, midi: 74, dur: 0.9, vel: 0.88 },
      { beat: 21, midi: 74, dur: 0.9, vel: 0.9 },
      { beat: 22, midi: 72, dur: 0.45, vel: 0.84 },
      { beat: 22.5, midi: 70, dur: 0.45, vel: 0.82 },
      { beat: 23, midi: 69, dur: 0.9, vel: 0.86 },
    ],
    harmony: [
      { beat: 6, midi: 74, dur: 2.5, vel: 0.5 },
      { beat: 9, midi: 77, dur: 2.5, vel: 0.52 },
      { beat: 12, midi: 82, dur: 2.8, vel: 0.55 },
      { beat: 18, midi: 86, dur: 2.8, vel: 0.6 },
    ],
    chords: [
      { beat: 0, notes: [55, 58, 62], dur: 6, vel: 0.44 },
      { beat: 6, notes: [53, 57, 60, 65], dur: 6, vel: 0.46 },
      { beat: 12, notes: [51, 55, 58, 62], dur: 6, vel: 0.5 },
      { beat: 18, notes: [50, 54, 57, 62], dur: 6, vel: 0.52 },
    ],
    bass: [
      { beat: 0, midi: 43, dur: 5.8, vel: 0.7 },
      { beat: 6, midi: 41, dur: 5.8, vel: 0.7 },
      { beat: 12, midi: 39, dur: 5.8, vel: 0.72 },
      { beat: 18, midi: 38, dur: 5.8, vel: 0.75 },
    ],
  },
];
