export const FORMATIONS = [
  { id: 'lantern', label: '宫灯', title: '星穹宫灯', seconds: 8 },
  { id: 'blessing', label: '祝福', title: '新年快乐', seconds: 8 },
  { id: 'year', label: '2027', title: '2027', seconds: 12 },
  { id: 'english', label: '英文', title: 'HAPPY NEW YEAR', seconds: 8 },
] as const;

type Formation = typeof FORMATIONS[number];
type Morph = (formation: Formation, text: string, opening: boolean) => void;
export const MANUAL_SECONDS = 15;

// Keep the salvo and drones together on slower displays, but skip long background gaps.
export function galaFrameSeconds(frameMs: number): number {
  return Math.max(0.001, Math.min(0.2, frameMs / 1000));
}

/** All durations include the morph and use the same simulation clock as the fireworks. */
export class NewYearFormations {
  private index = 0;
  private remaining: number = FORMATIONS[0].seconds;
  private blessing = '';
  onChange?: () => void;

  private readonly morph: Morph;

  constructor(morph: Morph) {
    this.morph = morph;
  }

  get step() { return this.index; }
  get current() { return FORMATIONS[this.index]; }
  get text() { return this.current.id === 'blessing' && this.blessing ? this.blessing : this.current.title; }

  setBlessing(value: string) {
    const previous = this.text;
    this.blessing = value.trim();
    if (previous !== this.text) this.morph(this.current, this.text, false);
  }

  opening() { this.select(0, 'opening'); }
  startShow() { this.select(1, 'auto'); }
  choose(step: number) { this.select(step, 'manual'); }
  next() { this.choose((this.step + 1) % FORMATIONS.length); }

  update(dt: number) {
    this.remaining -= dt;
    if (this.remaining <= 1e-9) this.select((this.step + 1) % FORMATIONS.length, 'auto');
  }

  private select(step: number, reason: 'opening' | 'auto' | 'manual') {
    if (!Number.isInteger(step) || !FORMATIONS[step]) return;
    this.remaining = reason === 'manual' ? MANUAL_SECONDS : FORMATIONS[step].seconds;
    // Re-selecting a pose extends the photo window without scattering the drones.
    if (step === this.index && reason !== 'opening') return;
    this.index = step;
    this.morph(this.current, this.text, reason === 'opening');
    this.onChange?.();
  }
}
