// Web Audio synthesized BGM + SFX. No external audio files (license-safe).
// AudioContext is created/resumed on the first user gesture (autoplay policies).
import type { BoxFit, Prefs } from '@shared/constants';

export type Sfx =
  | 'click'
  | 'select'
  | 'apply'
  | 'cut'
  | 'undo'
  | 'tick'
  | 'go'
  | 'transfer'
  | 'timeUp'
  | 'reveal'
  | 'reverse'
  | 'win'
  | 'error'
  | 'join'
  | 'boxSnug'
  | 'boxLoose'
  | 'boxOpen'
  | 'boxTorn';

/** Box fit feedback: SFX + vibration pattern per authority-decided fit. */
export const BOX_FIT_SFX: Record<BoxFit, Sfx> = { snug: 'boxSnug', loose: 'boxLoose', open: 'boxOpen', torn: 'boxTorn' };
export const BOX_FIT_VIBRATION: Record<BoxFit, number | number[] | null> = { snug: 15, loose: null, open: [20, 40, 20], torn: [60, 40, 90] };

export type BgmMood = 'menu' | 'work' | 'result' | 'off';

// C major pentatonic-ish semitone offsets from A4 (440Hz)
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

/** Pure: a bar-based pattern for each mood. Each step = 1/8 note. -1 = rest. */
export const BGM_PATTERNS: Record<Exclude<BgmMood, 'off'>, { bpm: number; lead: number[]; bass: number[]; wave: OscillatorType }> = {
  menu: {
    bpm: 104,
    lead: [72, -1, 76, 79, 81, -1, 79, 76, 74, -1, 76, 72, 69, -1, 72, -1, 72, -1, 76, 79, 84, -1, 81, 79, 76, -1, 74, 72, 74, -1, -1, -1],
    bass: [48, -1, 55, -1, 45, -1, 52, -1, 41, -1, 48, -1, 43, -1, 50, -1],
    wave: 'triangle',
  },
  work: {
    bpm: 132,
    lead: [76, 79, 81, 79, 76, -1, 74, 76, 79, -1, 76, 74, 72, -1, 74, -1, 76, 79, 84, 81, 79, -1, 76, 79, 81, -1, 79, 76, 74, 76, 72, -1],
    bass: [48, 48, 55, 55, 45, 45, 52, 52, 41, 41, 48, 48, 43, 43, 50, 50],
    wave: 'square',
  },
  result: {
    bpm: 96,
    lead: [72, 76, 79, 84, -1, 84, 83, 81, 79, -1, 77, 76, 74, -1, 72, -1, 77, 81, 84, 86, -1, 84, 81, 79, 76, -1, 79, 84, 84, -1, -1, -1],
    bass: [48, -1, 52, -1, 53, -1, 55, -1, 53, -1, 50, -1, 55, -1, 48, -1],
    wave: 'triangle',
  },
};

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private prefs: Pick<Prefs, 'bgm' | 'sfx' | 'vibration' | 'volume'> = { bgm: true, sfx: true, vibration: true, volume: 0.7 };
  private mood: BgmMood = 'off';
  private scheduler: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextTime = 0;
  private noiseBuf: AudioBuffer | null = null;
  private unlocked = false;

  /** Call from a user gesture handler. Safe to call repeatedly. */
  unlock() {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.bgmGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.bgmGain.connect(this.master);
        this.sfxGain.connect(this.master);
        this.master.connect(this.ctx.destination);
        this.applyGains();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      if (!this.unlocked) {
        this.unlocked = true;
        this.restartBgm();
      }
    } catch {
      /* audio unavailable */
    }
  }

  setPrefs(p: Pick<Prefs, 'bgm' | 'sfx' | 'vibration' | 'volume'>) {
    const bgmChanged = p.bgm !== this.prefs.bgm;
    this.prefs = { ...p };
    this.applyGains();
    if (bgmChanged) this.restartBgm();
  }

  private applyGains() {
    if (!this.ctx || !this.master || !this.bgmGain || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.prefs.volume, t, 0.05);
    this.bgmGain.gain.setTargetAtTime(this.prefs.bgm ? 0.16 : 0, t, 0.05);
    this.sfxGain.gain.setTargetAtTime(this.prefs.sfx ? 0.5 : 0, t, 0.02);
  }

  setMood(m: BgmMood) {
    if (m === this.mood) return;
    this.mood = m;
    this.restartBgm();
  }

  private restartBgm() {
    if (this.scheduler) clearInterval(this.scheduler);
    this.scheduler = null;
    if (!this.ctx || this.mood === 'off' || !this.prefs.bgm) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.scheduler = setInterval(() => this.schedule(), 25);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || this.mood === 'off' || !this.bgmGain) return;
    const pat = BGM_PATTERNS[this.mood];
    const stepDur = 60 / pat.bpm / 2;
    while (this.nextTime < ctx.currentTime + 0.12) {
      const li = this.step % pat.lead.length;
      const note = pat.lead[li];
      if (note >= 0) this.tone(midi(note), this.nextTime, stepDur * 0.9, pat.wave, 0.22, this.bgmGain);
      if (this.step % 2 === 0) {
        const b = pat.bass[(this.step / 2) % pat.bass.length];
        if (b >= 0) this.tone(midi(b), this.nextTime, stepDur * 1.8, 'sine', 0.5, this.bgmGain);
      }
      if (this.mood === 'work' && this.step % 2 === 1) this.noise(this.nextTime, 0.03, 0.08, 6000, this.bgmGain);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, dest: AudioNode, slideTo?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  private noise(at: number, dur: number, vol: number, freq: number, dest: AudioNode) {
    const ctx = this.ctx!;
    if (!this.noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 0.5);
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(at);
    src.stop(at + dur + 0.02);
  }

  play(s: Sfx) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || !this.prefs.sfx) return;
    const t = ctx.currentTime + 0.005;
    const d = this.sfxGain;
    switch (s) {
      case 'click':
        this.tone(880, t, 0.06, 'triangle', 0.3, d);
        break;
      case 'select':
        this.tone(660, t, 0.06, 'triangle', 0.3, d);
        this.tone(990, t + 0.05, 0.08, 'triangle', 0.3, d);
        break;
      case 'apply':
        this.tone(520, t, 0.12, 'sine', 0.5, d, 1040);
        break;
      case 'cut':
        this.noise(t, 0.08, 0.6, 3500, d);
        this.noise(t + 0.09, 0.08, 0.6, 4200, d);
        break;
      case 'undo':
        this.tone(700, t, 0.12, 'sine', 0.4, d, 350);
        break;
      case 'tick':
        this.tone(1200, t, 0.05, 'square', 0.18, d);
        break;
      case 'go':
        this.tone(784, t, 0.12, 'square', 0.25, d);
        this.tone(1175, t + 0.1, 0.25, 'square', 0.25, d);
        break;
      case 'transfer':
        this.noise(t, 0.4, 0.3, 900, d);
        this.tone(220, t, 0.4, 'sine', 0.3, d, 440);
        break;
      case 'timeUp':
        this.tone(988, t, 0.15, 'square', 0.3, d);
        this.tone(784, t + 0.16, 0.15, 'square', 0.3, d);
        this.tone(523, t + 0.32, 0.35, 'square', 0.3, d);
        break;
      case 'reveal':
        this.tone(523, t, 0.08, 'triangle', 0.35, d);
        this.tone(784, t + 0.07, 0.14, 'triangle', 0.35, d);
        break;
      case 'reverse':
        this.tone(300, t, 0.3, 'sawtooth', 0.2, d, 900);
        this.tone(900, t + 0.3, 0.2, 'square', 0.25, d);
        break;
      case 'win':
        [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.12, 0.22, 'square', 0.25, d));
        break;
      case 'error':
        this.tone(220, t, 0.18, 'sawtooth', 0.25, d);
        break;
      case 'join':
        this.tone(660, t, 0.08, 'sine', 0.35, d);
        this.tone(880, t + 0.08, 0.1, 'sine', 0.35, d);
        break;
      case 'boxSnug': // short knock + happy "딱!" chime
        this.noise(t, 0.03, 0.5, 1800, d);
        this.tone(784, t + 0.03, 0.08, 'square', 0.22, d);
        this.tone(1175, t + 0.1, 0.1, 'triangle', 0.32, d);
        this.tone(1568, t + 0.18, 0.18, 'triangle', 0.28, d);
        break;
      case 'boxLoose': // soft hollow thud with a little wobble
        this.tone(180, t, 0.22, 'sine', 0.5, d, 110);
        this.noise(t, 0.12, 0.25, 400, d);
        this.tone(330, t + 0.18, 0.12, 'triangle', 0.18, d, 300);
        break;
      case 'boxOpen': // lid creak: slow rising saw + bump down
        this.tone(220, t, 0.35, 'sawtooth', 0.12, d, 340);
        this.noise(t + 0.05, 0.3, 0.12, 1200, d);
        this.tone(300, t + 0.38, 0.14, 'sine', 0.35, d, 200);
        break;
      case 'boxTorn': // paper rip: two bright noise bursts + falling tone
        this.noise(t, 0.12, 0.7, 2800, d);
        this.noise(t + 0.1, 0.18, 0.6, 5200, d);
        this.tone(500, t + 0.05, 0.25, 'sawtooth', 0.15, d, 160);
        break;
    }
  }

  vibrate(pattern: number | number[]) {
    if (!this.prefs.vibration) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
    } catch {
      /* unsupported */
    }
  }
}

export const audio = new AudioEngine();

export function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

/** Install a one-time global gesture listener that unlocks audio and plays click on buttons. */
export function installAudioGestures(): () => void {
  if (typeof document === 'undefined') return () => {};
  const onDown = () => audio.unlock();
  const onClick = (e: MouseEvent) => {
    const el = (e.target as HTMLElement | null)?.closest?.('button, [role="button"], a');
    if (el && !(el as HTMLButtonElement).disabled && !el.hasAttribute('data-silent')) audio.play('click');
  };
  document.addEventListener('pointerdown', onDown, { passive: true });
  document.addEventListener('keydown', onDown);
  document.addEventListener('click', onClick);
  return () => {
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('keydown', onDown);
    document.removeEventListener('click', onClick);
  };
}
