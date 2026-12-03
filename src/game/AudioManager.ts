import { clamp } from './math';

/**
 * Web Audio API 만으로 합성하는 당구 사운드. 외부 오디오 파일을 쓰지 않는다.
 * AudioContext 는 사용자 제스처 이후(unlock)에 만들어진다.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private lastBallHit = 0;
  private lastCushion = 0;

  /** 첫 사용자 입력에서 호출 */
  unlock(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(comp).connect(this.ctx.destination);

      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.015);
    }
  }

  // ------------------------------------------------------------ primitives
  private tone(
    t: number,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    type: OscillatorType = 'sine',
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseBurst(
    t: number,
    dur: number,
    freq: number,
    q: number,
    gain: number,
    type: BiquadFilterType = 'bandpass',
    attack = 0.001,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.02);
  }

  private ready(): boolean {
    return !!this.ctx && !!this.master && !!this.noise && !this.muted && this.ctx.state === 'running';
  }

  // --------------------------------------------------------------- effects
  /** 공 - 공 충돌: 속도에 비례한 볼륨의 딱! 소리 */
  playBallHit(speed: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    if (t - this.lastBallHit < 0.012) return;
    this.lastBallHit = t;

    const v = clamp(speed / 1500, 0, 1);
    const vol = 0.06 + 0.94 * Math.pow(v, 0.75);
    const pitch = 0.94 + Math.random() * 0.12;

    this.noiseBurst(t, 0.018, 3600 * pitch, 1.4, 0.55 * vol, 'bandpass', 0.0006);
    this.tone(t, 2250 * pitch, 1500 * pitch, 0.05, 0.34 * vol);
    this.tone(t, 3350 * pitch, 2600 * pitch, 0.028, 0.16 * vol);
    this.tone(t, 330 * pitch, 190 * pitch, 0.07, 0.3 * vol, 'triangle');
  }

  /** 쿠션 충돌: 둔탁한 "툭" */
  playCushion(speed: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    if (t - this.lastCushion < 0.03) return;
    this.lastCushion = t;

    const v = clamp(speed / 1300, 0, 1);
    const vol = 0.06 + 0.94 * Math.pow(v, 0.8);
    const pitch = 0.95 + Math.random() * 0.1;
    this.tone(t, 150 * pitch, 62 * pitch, 0.13, 0.7 * vol);
    this.noiseBurst(t, 0.07, 750, 0.8, 0.5 * vol, 'lowpass', 0.002);
    this.tone(t, 900 * pitch, 500, 0.03, 0.08 * vol);
  }

  /** 포켓 입수: 구멍으로 떨어지는 "툭 - 데구르르 - 딱" */
  playPocket(speed: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const v = clamp(speed / 1200, 0, 1);
    const vol = 0.45 + 0.55 * v;

    this.tone(t, 190, 70, 0.16, 0.7 * vol);
    this.noiseBurst(t, 0.28, 520, 0.6, 0.5 * vol, 'lowpass', 0.01);
    // 포켓 내부(가죽 망)를 굴러가는 소리
    this.noiseBurst(t + 0.09, 0.42, 1100, 0.9, 0.18 * vol, 'bandpass', 0.06);
    // 바닥에 닿는 작은 딱
    this.tone(t + 0.24, 1250, 760, 0.04, 0.16 * vol);
    this.tone(t + 0.3, 930, 600, 0.035, 0.1 * vol);
  }

  /** 큐대가 공을 치는 소리 */
  playCueStrike(power: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const vol = 0.25 + 0.75 * clamp(power, 0, 1);
    this.noiseBurst(t, 0.012, 2800, 1.2, 0.7 * vol, 'bandpass', 0.0005);
    this.tone(t, 1100, 520, 0.04, 0.4 * vol);
    this.tone(t, 210, 110, 0.08, 0.5 * vol, 'triangle');
  }
}
