/**
 * Slot-machine sound effects, synthesised with the Web Audio API.
 * No audio files: everything is generated from oscillators and noise.
 * The AudioContext is created on the first sound so browsers' autoplay rules hold.
 */

const RATIOS = [1, 2.76, 5.4]; // inharmonic partials give a metallic bell timbre
const RATIO_GAINS = [1, 0.4, 0.18];

export class Sfx {
  enabled: boolean;
  private ctx: AudioContext | null = null;
  private bus: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
  }

  /** Returns a running context with a compressor for punch, or null if audio is blocked. */
  private ready(): { ctx: AudioContext; bus: DynamicsCompressorNode; noise: AudioBuffer } | null {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.bus = this.ctx.createDynamicsCompressor();
        this.bus.threshold.value = -18;
        this.bus.ratio.value = 4;
        this.bus.connect(this.ctx.destination);

        // One second of white noise, reused for every mechanical click.
        const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.noise = buffer;
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return { ctx: this.ctx, bus: this.bus!, noise: this.noise! };
    } catch {
      return null;
    }
  }

  /** Sine partials with exponential decay: the sound of a metal coin or bell. */
  private bell(t: number, freq: number, volume: number, decay: number) {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, bus } = audio;

    RATIOS.forEach((ratio, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const peak = volume * RATIO_GAINS[i];
      const fade = decay / (i + 1);
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * ratio, t);
      gain.gain.setValueAtTime(peak, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + fade);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(t);
      osc.stop(t + fade + 0.02);
    });
  }

  /** Short band-passed noise burst: relay ticks, reel clicks. */
  private click(t: number, centre: number, volume: number, length: number) {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, bus, noise } = audio;

    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = noise;
    filter.type = "bandpass";
    filter.frequency.value = centre;
    filter.Q.value = 1.2;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(t, Math.random() * 0.5, length + 0.01);
  }

  /** Low thump with a pitch drop: a reel locking into place. */
  private thunk(t: number, volume: number) {
    const audio = this.ready();
    if (!audio) return;
    const { ctx, bus } = audio;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.14);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  /**
   * Reel motor hum plus relay ticks for the whole spin. The ticks slow down
   * towards the end, as a real reel does before it stops.
   */
  spinStart(durationMs = 900) {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    const { ctx, bus } = audio;

    const dur = durationMs / 1000;
    const t0 = ctx.currentTime;

    const motor = ctx.createOscillator();
    const lowpass = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    motor.type = "sawtooth";
    motor.frequency.setValueAtTime(52, t0);
    lowpass.type = "lowpass";
    lowpass.frequency.value = 240;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.035, t0 + 0.08);
    gain.gain.setValueAtTime(0.035, t0 + dur - 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    motor.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(bus);
    motor.start(t0);
    motor.stop(t0 + dur + 0.02);

    let t = t0;
    while (t < t0 + dur) {
      const progress = (t - t0) / dur;
      this.click(t, 3800 + Math.random() * 600, 0.05 * (1 - progress * 0.5), 0.02);
      t += 0.045 + 0.09 * progress * progress;
    }
  }

  /** Heavy clunk as one reel locks, with a mechanical click on top. */
  reelStop() {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    const t = audio.ctx.currentTime;
    this.thunk(t, 0.7);
    this.click(t, 1200, 0.12, 0.03);
  }

  /**
   * Coin payout: a rattle of metallic coins. More coins for bigger multiples,
   * and a bell fanfare when the win is big.
   * @param multiple total payout divided by the bet
   */
  win(multiple: number) {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    const t0 = audio.ctx.currentTime + 0.05;

    const coins = Math.min(28, Math.max(5, Math.round(multiple * 3)));
    let t = t0;
    for (let i = 0; i < coins; i++) {
      this.click(t, 5200, 0.08, 0.012);
      this.bell(t, 2300 + Math.random() * 1100, 0.07, 0.22);
      t += 0.05 + (i / coins) * 0.03;
    }

    if (multiple >= 10) {
      [523, 659, 784, 1047].forEach((freq, i) => this.bell(t0 + 0.2 + i * 0.11, freq, 0.12, 1.1));
    }
  }

  /** Jackpot-style cascade for combos: a long coin rain and a rising bell run. */
  combo() {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    const t0 = audio.ctx.currentTime + 0.05;

    for (let i = 0; i < 30; i++) {
      const t = t0 + i * 0.045;
      this.click(t, 5200, 0.08, 0.012);
      this.bell(t, 2000 + Math.random() * 1400, 0.06, 0.25);
    }
    [523, 659, 784, 1047, 1319].forEach((freq, i) =>
      this.bell(t0 + 0.1 + i * 0.1, freq, 0.13, 1.4)
    );
    this.bell(t0 + 0.7, 1568, 0.1, 2.0);
  }

  /** Jackpot fanfare: a long coin rain, a rising bell run and a final chime. */
  jackpot() {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    const t0 = audio.ctx.currentTime + 0.05;

    for (let i = 0; i < 60; i++) {
      const t = t0 + i * 0.05;
      this.click(t, 5200, 0.09, 0.012);
      this.bell(t, 1800 + Math.random() * 1800, 0.07, 0.3);
    }
    [392, 523, 659, 784, 1047, 1319, 1568].forEach((freq, i) =>
      this.bell(t0 + 0.2 + i * 0.16, freq, 0.14, 1.8)
    );
    this.bell(t0 + 1.6, 2093, 0.12, 3.0);
  }

  /** Soft low thud for a spin with no win. Quiet on purpose. */
  loss() {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    this.thunk(audio.ctx.currentTime, 0.25);
  }

  /** Two-tone buzzer when the balance can no longer cover the lowest bet. */
  empty() {
    if (!this.enabled) return;
    const audio = this.ready();
    if (!audio) return;
    const { ctx, bus } = audio;

    [0, 0.28].forEach((offset, i) => {
      const t = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(i === 0 ? 170 : 120, t);
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  vibrate(pattern: number | number[]) {
    if ("vibrate" in navigator) navigator.vibrate(pattern);
  }

  close() {
    void this.ctx?.close();
    this.ctx = null;
    this.bus = null;
    this.noise = null;
  }
}
