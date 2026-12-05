import { clamp } from './math';

/**
 * Web Audio API 만으로 합성하는 당구 사운드. 외부 오디오 파일을 쓰지 않는다.
 * AudioContext 는 사용자 제스처 이후(unlock)에 만들어진다.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private ambience: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private lastBallHit = 0;
  private lastCushion = 0;
  private ambientOn = false;
  private ambientNodes: Array<AudioNode & { stop?: (when?: number) => void }> = [];
  /** 올스톱 직후 SFX를 잠깐 눌러 정적 여운을 만든다 */
  private settleUntil = 0;

  /** 첫 사용자 입력에서 호출 */
  unlock(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 16;
      comp.ratio.value = 5;
      comp.attack.value = 0.003;
      comp.release.value = 0.18;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.92;

      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = 1;
      this.ambience = this.ctx.createGain();
      this.ambience.gain.value = 0;

      this.sfx.connect(this.master);
      this.ambience.connect(this.master);
      this.master.connect(comp).connect(this.ctx.destination);

      // 1초 노이즈 + 부드러운 룸톤용 저역 버퍼
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // 가벼운 브라운 노이즈 성분 (홀 공기감)
        prev = (prev + 0.02 * white) * 0.98;
        d[i] = white * 0.55 + prev * 0.45;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.startAmbience();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.92, this.ctx.currentTime, 0.02);
    }
    if (!m) this.startAmbience();
    else this.stopAmbience(true);
  }

  // ------------------------------------------------------------ primitives
  private out(): GainNode {
    return this.sfx!;
  }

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
    osc.connect(g).connect(this.out());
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
    src.connect(f).connect(g).connect(this.out());
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.02);
  }

  private ready(): boolean {
    return (
      !!this.ctx &&
      !!this.master &&
      !!this.sfx &&
      !!this.noise &&
      !this.muted &&
      this.ctx.state === 'running'
    );
  }

  private sfxGain(): number {
    if (!this.ctx) return 1;
    // 올스톱 여운: 잠깐 SFX를 눌러 정적 공간을 만든다
    if (this.ctx.currentTime < this.settleUntil) return 0.35;
    return 1;
  }

  // ----------------------------------------------------------- ambience
  /** 아주 낮은 당구장 룸톤 (에어컨·공간감). 거슬리지 않게 유지 */
  startAmbience(): void {
    if (!this.ctx || !this.ambience || !this.noise || this.muted) return;
    if (this.ctx.state !== 'running') return;
    if (this.ambientOn) return;
    this.ambientOn = true;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.ambience.gain.cancelScheduledValues(t);
    this.ambience.gain.setValueAtTime(this.ambience.gain.value || 0.0001, t);
    this.ambience.gain.exponentialRampToValueAtTime(0.055, t + 1.6);

    // 저역 공기
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const airLp = ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    airLp.frequency.value = 280;
    airLp.Q.value = 0.5;
    const airG = ctx.createGain();
    airG.gain.value = 0.4;
    air.connect(airLp).connect(airG).connect(this.ambience);
    air.start();
    this.ambientNodes.push(air);

    // 아주 희미한 중역 허 (멀리 있는 홀 느낌)
    const hush = ctx.createBufferSource();
    hush.buffer = this.noise;
    hush.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.4;
    const hushG = ctx.createGain();
    hushG.gain.value = 0.045;
    hush.connect(bp).connect(hushG).connect(this.ambience);
    hush.start();
    this.ambientNodes.push(hush);

    // 낮은 전기 험 (형광등/냉장고 수준의 존재감)
    const hum = ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = 58;
    const humG = ctx.createGain();
    humG.gain.value = 0.007;
    hum.connect(humG).connect(this.ambience);
    hum.start();
    this.ambientNodes.push(hum);
  }

  stopAmbience(immediate = false): void {
    if (!this.ctx || !this.ambience) return;
    const t = this.ctx.currentTime;
    if (immediate) {
      this.ambience.gain.setValueAtTime(0, t);
    } else {
      this.ambience.gain.setTargetAtTime(0.0001, t, 0.25);
    }
    for (const n of this.ambientNodes) {
      try {
        n.stop?.(t + (immediate ? 0.02 : 0.4));
      } catch {
        /* already stopped */
      }
    }
    this.ambientNodes = [];
    this.ambientOn = false;
  }

  // --------------------------------------------------------------- effects
  /** 공 - 공 충돌: 약한 키스와 강한 브레이크를 구분 */
  playBallHit(speed: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    if (t - this.lastBallHit < 0.012) return;
    this.lastBallHit = t;

    const v = clamp(speed / 1500, 0, 1);
    const k = this.sfxGain();
    const vol = (0.05 + 0.95 * Math.pow(v, 0.72)) * k;
    const pitch = 0.94 + Math.random() * 0.12;

    // 약한 키스: 높고 짧은 틱
    if (v < 0.22) {
      this.noiseBurst(t, 0.012, 4200 * pitch, 1.8, 0.35 * vol, 'bandpass', 0.0004);
      this.tone(t, 2600 * pitch, 1800 * pitch, 0.028, 0.22 * vol);
      return;
    }

    this.noiseBurst(t, 0.018, 3600 * pitch, 1.4, 0.55 * vol, 'bandpass', 0.0006);
    this.tone(t, 2250 * pitch, 1500 * pitch, 0.05, 0.34 * vol);
    this.tone(t, 3350 * pitch, 2600 * pitch, 0.028, 0.16 * vol);
    this.tone(t, 330 * pitch, 190 * pitch, 0.07, 0.28 * vol, 'triangle');
    // 강충돌 바디
    if (v > 0.55) {
      this.tone(t, 140 * pitch, 70 * pitch, 0.09, 0.22 * vol, 'triangle');
      this.noiseBurst(t, 0.04, 1800, 0.7, 0.2 * vol, 'lowpass', 0.001);
    }
  }

  /** 쿠션 충돌: 고무가 압축되는 둔탁한 "툭" */
  playCushion(speed: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    if (t - this.lastCushion < 0.028) return;
    this.lastCushion = t;

    const v = clamp(speed / 1300, 0, 1);
    const k = this.sfxGain();
    const vol = (0.06 + 0.94 * Math.pow(v, 0.8)) * k;
    const pitch = 0.95 + Math.random() * 0.1;

    this.tone(t, 145 * pitch, 55 * pitch, 0.15, 0.72 * vol);
    this.tone(t, 88 * pitch, 42 * pitch, 0.2, 0.28 * vol, 'triangle');
    this.noiseBurst(t, 0.08, 680, 0.7, 0.48 * vol, 'lowpass', 0.002);
    this.tone(t, 880 * pitch, 480, 0.03, 0.07 * vol);
    // 강한 레일: 테이블 프레임이 살짝 울림
    if (v > 0.5) {
      this.tone(t, 210 * pitch, 95 * pitch, 0.18, 0.18 * vol, 'sine');
    }
  }

  /**
   * 포켓 입수: 입구 탁 → 가죽/그물 흡수(꿀렁) → 안에 굴러감.
   */
  playPocket(speed: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const v = clamp(speed / 1200, 0, 1);
    const k = this.sfxGain();
    const vol = (0.42 + 0.48 * v) * k;

    // 림에 걸리는 순간
    this.tone(t, 210, 75, 0.12, 0.45 * vol);
    this.noiseBurst(t, 0.06, 1400, 0.8, 0.22 * vol, 'bandpass', 0.002);

    // 꿀렁 — 저역 흡수
    this.tone(t + 0.04, 95, 38, 0.26, 0.52 * vol, 'sine');
    this.tone(t + 0.05, 62, 28, 0.3, 0.32 * vol, 'triangle');
    this.noiseBurst(t + 0.03, 0.28, 380, 0.55, 0.42 * vol, 'lowpass', 0.02);

    // 가죽 망을 스치는 중역
    this.noiseBurst(t + 0.1, 0.45, 980, 0.85, 0.2 * vol, 'bandpass', 0.05);

    // 포켓 안쪽 작은 착지
    this.tone(t + 0.28, 980, 620, 0.04, 0.12 * vol);
    this.tone(t + 0.34, 720, 480, 0.03, 0.08 * vol);
  }

  /**
   * 큐 타격: 약샷은 부드러운 톡, 강샷은 팁+페룰+바디.
   */
  playCueStrike(power: number): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const p = clamp(power, 0, 1);
    const k = this.sfxGain();
    const vol = (0.22 + 0.78 * p) * k;

    // 팁(초크) 클릭
    this.noiseBurst(t, 0.01, 3200 + p * 800, 1.4, 0.55 * vol, 'bandpass', 0.0004);
    this.tone(t, 1400 + p * 400, 700, 0.03, 0.28 * vol);

    // 페룰/샤프트
    this.tone(t, 980, 420, 0.045, 0.35 * vol);
    this.tone(t, 240, 100, 0.09, 0.45 * vol, 'triangle');

    if (p < 0.35) {
      // 소프트 샷: 짧게 끝
      this.noiseBurst(t, 0.025, 1600, 0.9, 0.15 * vol, 'lowpass', 0.001);
      return;
    }

    // 강샷: 나무 버트 울림 + 저역 펀치
    this.tone(t, 130, 55, 0.14, 0.4 * vol, 'sine');
    this.noiseBurst(t, 0.05, 900, 0.6, 0.32 * vol, 'lowpass', 0.001);
    if (p > 0.7) {
      this.tone(t + 0.01, 70, 40, 0.12, 0.22 * vol, 'triangle');
    }
  }

  /**
   * 공이 모두 멈춘 직후: SFX를 잠깐 누르고 룸톤만 남겨 당구장 특유의 정적을 만든다.
   */
  playSettle(): void {
    if (!this.ctx || !this.sfx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.settleUntil = t + 0.28;

    this.sfx.gain.cancelScheduledValues(t);
    this.sfx.gain.setValueAtTime(this.sfx.gain.value, t);
    this.sfx.gain.linearRampToValueAtTime(0.45, t + 0.05);
    this.sfx.gain.linearRampToValueAtTime(1, t + 0.32);

    // 아주 짧은 공간 잔향(노이즈 한 줌)
    if (this.ready()) {
      this.noiseBurst(t, 0.28, 420, 0.45, 0.035, 'lowpass', 0.08);
    }

    // 룸톤을 살짝 드러냄
    if (this.ambience && this.ambientOn) {
      const g = this.ambience.gain.value;
      this.ambience.gain.cancelScheduledValues(t);
      this.ambience.gain.setValueAtTime(g, t);
      this.ambience.gain.linearRampToValueAtTime(Math.min(0.08, g + 0.02), t + 0.1);
      this.ambience.gain.linearRampToValueAtTime(0.055, t + 0.55);
    }
  }
}
