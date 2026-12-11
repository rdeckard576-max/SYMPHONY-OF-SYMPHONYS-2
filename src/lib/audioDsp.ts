import type { AudioEngineSettings, EqualizerConfig } from '../types';

export const EQ_BAND_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_BAND_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6, 5, 4, 2, 0, 0, 0, 1, 2, 2],
  Rock: [4, 3, 2, 0, -1, 0, 2, 3, 4, 4],
  Pop: [-1, 1, 3, 4, 3, 0, -1, 1, 2, 3],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 2, 3, 3],
  Classical: [4, 3, 2, 1, 0, 0, 0, 2, 3, 4],
  Electronic: [5, 4, 2, 0, -2, 1, 0, 2, 4, 5],
  Vocal: [-2, -2, -1, 1, 3, 4, 4, 2, 0, -1],
  Acoustic: [3, 2, 1, 1, 2, 1, 2, 3, 3, 2],
  Dance: [5, 4, 3, 0, 1, 0, 2, 3, 4, 3],
};

export const DEFAULT_EQUALIZER_CONFIG: EqualizerConfig = {
  enabled: false,
  preset: 'Flat',
  preampDb: 0,
  bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoost: 0,
  virtualizer: 0,
};

export const DEFAULT_AUDIO_ENGINE_SETTINGS: AudioEngineSettings = {
  playbackSpeed: 1,
  pitchSemitones: 0,
  preservePitch: true,
  audioFocusLevel: 4,
  gaplessPlayback: true,
  fadeInEnabled: true,
  fadeInMs: 4000,
  fadeOutEnabled: true,
  fadeOutMs: 4000,
  decoder: 'hybrid',
  equalizerToUse: 'builtin',
  equalizer: DEFAULT_EQUALIZER_CONFIG,
  disallowPlayAtZeroVolume: true,
  pauseWhenMuted: true,
  resumeWhenUnmuted: true,
  screenOffBehavior: 'pause-inactive',
};

const AUDIO_ENGINE_SETTINGS_KEY = 'symphony_audio_engine_settings_v1';

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

export function loadAudioEngineSettings(): AudioEngineSettings {
  try {
    const raw = localStorage.getItem(AUDIO_ENGINE_SETTINGS_KEY);
    if (!raw) return DEFAULT_AUDIO_ENGINE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AudioEngineSettings> & {
      equalizer?: Partial<EqualizerConfig>;
    };
    const rawEq: Partial<EqualizerConfig> = parsed.equalizer ?? {};
    const bandsDb =
      Array.isArray(rawEq.bandsDb) && rawEq.bandsDb.length === EQ_BAND_FREQUENCIES.length
        ? rawEq.bandsDb.map((v: number) => clampNumber(v, -12, 12, 0))
        : [...DEFAULT_EQUALIZER_CONFIG.bandsDb];
    const focusRaw = parsed.audioFocusLevel;
    const audioFocusLevel =
      focusRaw === 1 || focusRaw === 2 || focusRaw === 3 || focusRaw === 4 ? focusRaw : 4;
    const decoder =
      parsed.decoder === 'system' || parsed.decoder === 'ffmpeg' || parsed.decoder === 'hybrid'
        ? parsed.decoder
        : 'hybrid';
    const equalizerToUse =
      parsed.equalizerToUse === 'builtin' || parsed.equalizerToUse === 'system'
        ? parsed.equalizerToUse
        : 'builtin';

    return {
      playbackSpeed: clampNumber(parsed.playbackSpeed, 0.5, 2.5, 1),
      pitchSemitones: clampNumber(parsed.pitchSemitones, -12, 12, 0),
      preservePitch:
        typeof parsed.preservePitch === 'boolean'
          ? parsed.preservePitch
          : DEFAULT_AUDIO_ENGINE_SETTINGS.preservePitch,
      audioFocusLevel,
      gaplessPlayback:
        typeof parsed.gaplessPlayback === 'boolean'
          ? parsed.gaplessPlayback
          : DEFAULT_AUDIO_ENGINE_SETTINGS.gaplessPlayback,
      fadeInEnabled:
        typeof parsed.fadeInEnabled === 'boolean'
          ? parsed.fadeInEnabled
          : typeof parsed.fadeInMs === 'number'
            ? parsed.fadeInMs > 0
            : DEFAULT_AUDIO_ENGINE_SETTINGS.fadeInEnabled,
      fadeInMs: clampNumber(parsed.fadeInMs, 0, 15000, DEFAULT_AUDIO_ENGINE_SETTINGS.fadeInMs),
      fadeOutEnabled:
        typeof parsed.fadeOutEnabled === 'boolean'
          ? parsed.fadeOutEnabled
          : typeof parsed.fadeOutMs === 'number'
            ? parsed.fadeOutMs > 0
            : DEFAULT_AUDIO_ENGINE_SETTINGS.fadeOutEnabled,
      fadeOutMs: clampNumber(parsed.fadeOutMs, 0, 15000, DEFAULT_AUDIO_ENGINE_SETTINGS.fadeOutMs),
      decoder,
      equalizerToUse,
      equalizer: {
        enabled:
          typeof rawEq.enabled === 'boolean' ? rawEq.enabled : DEFAULT_EQUALIZER_CONFIG.enabled,
        preset: typeof rawEq.preset === 'string' && rawEq.preset ? rawEq.preset : 'Flat',
        preampDb: clampNumber(rawEq.preampDb, -12, 12, 0),
        bandsDb,
        bassBoost: clampNumber(rawEq.bassBoost, 0, 100, 0),
        virtualizer: clampNumber(rawEq.virtualizer, 0, 100, 0),
      },
      disallowPlayAtZeroVolume:
        typeof parsed.disallowPlayAtZeroVolume === 'boolean'
          ? parsed.disallowPlayAtZeroVolume
          : DEFAULT_AUDIO_ENGINE_SETTINGS.disallowPlayAtZeroVolume,
      pauseWhenMuted:
        typeof parsed.pauseWhenMuted === 'boolean'
          ? parsed.pauseWhenMuted
          : DEFAULT_AUDIO_ENGINE_SETTINGS.pauseWhenMuted,
      resumeWhenUnmuted:
        typeof parsed.resumeWhenUnmuted === 'boolean'
          ? parsed.resumeWhenUnmuted
          : DEFAULT_AUDIO_ENGINE_SETTINGS.resumeWhenUnmuted,
      screenOffBehavior:
        parsed.screenOffBehavior === 'pause-inactive' ||
        parsed.screenOffBehavior === 'pause-always' ||
        parsed.screenOffBehavior === 'keep-playing'
          ? parsed.screenOffBehavior
          : DEFAULT_AUDIO_ENGINE_SETTINGS.screenOffBehavior,
    };
  } catch {
    return DEFAULT_AUDIO_ENGINE_SETTINGS;
  }
}

export function saveAudioEngineSettings(settings: AudioEngineSettings): void {
  try {
    localStorage.setItem(AUDIO_ENGINE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

interface PitchStage {
  input: GainNode;
  output: GainNode;
  setSemitones: (semitones: number) => void;
}

interface AudioDspPipeline {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  preampGain: GainNode;
  filters: BiquadFilterNode[];
  bassBoostFilter: BiquadFilterNode;
  virtualizerDry: GainNode;
  virtualizerWet: GainNode;
  pitchStage: PitchStage | null;
}

function createPitchShifterStage(ctx: AudioContext): PitchStage | null {
  try {
    const bufferTime = 0.085;
    const fadeTime = 0.0425;
    const sampleRate = ctx.sampleRate;
    const length = Math.max(256, Math.floor(sampleRate * bufferTime * 2));
    const input = ctx.createGain();
    const output = ctx.createGain();
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    dryGain.gain.value = 1;
    wetGain.gain.value = 0;
    input.connect(dryGain);
    dryGain.connect(output);

    const mod1Buffer = ctx.createBuffer(1, length, sampleRate);
    const mod2Buffer = ctx.createBuffer(1, length, sampleRate);
    const fade1Buffer = ctx.createBuffer(1, length, sampleRate);
    const fade2Buffer = ctx.createBuffer(1, length, sampleRate);
    const m1 = mod1Buffer.getChannelData(0);
    const m2 = mod2Buffer.getChannelData(0);
    const f1 = fade1Buffer.getChannelData(0);
    const f2 = fade2Buffer.getChannelData(0);
    const half = Math.floor(length / 2);
    const fadeSamples = Math.max(1, Math.floor(fadeTime * sampleRate));

    for (let i = 0; i < length; i++) {
      m1[i] = (i / length) * bufferTime;
      m2[i] = (((i + half) % length) / length) * bufferTime;
      const phase1 = (i % length) / length;
      const phase2 = ((i + half) % length) / length;
      const dist1 = Math.min(phase1, 1 - phase1) * (length / fadeSamples);
      const dist2 = Math.min(phase2, 1 - phase2) * (length / fadeSamples);
      f1[i] = Math.sin(Math.min(1, Math.max(0, dist1)) * (Math.PI / 2));
      f2[i] = Math.sin(Math.min(1, Math.max(0, dist2)) * (Math.PI / 2));
    }

    const delay1 = ctx.createDelay(0.5);
    const delay2 = ctx.createDelay(0.5);
    const gain1 = ctx.createGain();
    const gain2 = ctx.createGain();
    gain1.gain.value = 0;
    gain2.gain.value = 0;
    const mod1Gain = ctx.createGain();
    const mod2Gain = ctx.createGain();
    mod1Gain.gain.value = 0;
    mod2Gain.gain.value = 0;

    const offsetSource = ctx.createConstantSource();
    offsetSource.offset.value = bufferTime;
    const offsetGain = ctx.createGain();
    offsetGain.gain.value = 0;
    offsetSource.connect(offsetGain);
    offsetGain.connect(delay1.delayTime);
    offsetGain.connect(delay2.delayTime);

    const mod1Src = ctx.createBufferSource();
    mod1Src.buffer = mod1Buffer;
    mod1Src.loop = true;
    const mod2Src = ctx.createBufferSource();
    mod2Src.buffer = mod2Buffer;
    mod2Src.loop = true;
    const fade1Src = ctx.createBufferSource();
    fade1Src.buffer = fade1Buffer;
    fade1Src.loop = true;
    const fade2Src = ctx.createBufferSource();
    fade2Src.buffer = fade2Buffer;
    fade2Src.loop = true;

    mod1Src.connect(mod1Gain);
    mod2Src.connect(mod2Gain);
    mod1Gain.connect(delay1.delayTime);
    mod2Gain.connect(delay2.delayTime);
    fade1Src.connect(gain1.gain);
    fade2Src.connect(gain2.gain);

    input.connect(delay1);
    input.connect(delay2);
    delay1.connect(gain1);
    delay2.connect(gain2);
    gain1.connect(wetGain);
    gain2.connect(wetGain);
    wetGain.connect(output);

    offsetSource.start();
    mod1Src.start();
    mod2Src.start();
    fade1Src.start();
    fade2Src.start();

    const setSemitones = (semitones: number) => {
      const clamped = Math.max(-12, Math.min(12, semitones));
      const now = ctx.currentTime;
      if (Math.abs(clamped) < 0.05) {
        dryGain.gain.setTargetAtTime(1, now, 0.015);
        wetGain.gain.setTargetAtTime(0, now, 0.015);
        mod1Gain.gain.setTargetAtTime(0, now, 0.015);
        mod2Gain.gain.setTargetAtTime(0, now, 0.015);
        offsetGain.gain.setTargetAtTime(0, now, 0.015);
      } else {
        const rate = 1 - Math.pow(2, clamped / 12);
        const speedMult = rate < 0 ? -rate : rate;
        const playbackRate = Math.max(0.05, speedMult);
        const modPolarity = rate >= 0 ? 1 : -1;
        mod1Src.playbackRate.setTargetAtTime(playbackRate, now, 0.015);
        mod2Src.playbackRate.setTargetAtTime(playbackRate, now, 0.015);
        fade1Src.playbackRate.setTargetAtTime(playbackRate, now, 0.015);
        fade2Src.playbackRate.setTargetAtTime(playbackRate, now, 0.015);
        mod1Gain.gain.setTargetAtTime(modPolarity, now, 0.015);
        mod2Gain.gain.setTargetAtTime(modPolarity, now, 0.015);
        offsetGain.gain.setTargetAtTime(modPolarity < 0 ? 1 : 0, now, 0.015);
        dryGain.gain.setTargetAtTime(0, now, 0.015);
        wetGain.gain.setTargetAtTime(1, now, 0.015);
      }
    };

    return { input, output, setSemitones };
  } catch {
    return null;
  }
}

const pipelineByElement = new WeakMap<HTMLAudioElement, AudioDspPipeline>();

function needsWebAudioGraph(settings: AudioEngineSettings): boolean {
  const eq = settings.equalizer;
  const hasEqActive =
    settings.equalizerToUse === 'builtin' &&
    eq.enabled &&
    (Math.abs(eq.preampDb) > 0.05 ||
      eq.bandsDb.some((b) => Math.abs(b) > 0.05) ||
      eq.bassBoost > 0 ||
      eq.virtualizer > 0);
  const hasPitchShift = Math.abs(settings.pitchSemitones) >= 0.1;
  return hasEqActive || hasPitchShift;
}

function ensurePipeline(audio: HTMLAudioElement): AudioDspPipeline | null {
  const existing = pipelineByElement.get(audio);
  if (existing) return existing;
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx) return null;
  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audio);
    const preampGain = ctx.createGain();
    const filters = EQ_BAND_FREQUENCIES.map((freq, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_BAND_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.4;
      f.gain.value = 0;
      return f;
    });
    const bassBoostFilter = ctx.createBiquadFilter();
    bassBoostFilter.type = 'lowshelf';
    bassBoostFilter.frequency.value = 85;
    bassBoostFilter.gain.value = 0;

    const virtualizerDry = ctx.createGain();
    const virtualizerWet = ctx.createGain();
    virtualizerDry.gain.value = 1;
    virtualizerWet.gain.value = 0;

    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const delayR = ctx.createDelay(0.05);
    delayR.delayTime.value = 0.008;
    const invGain = ctx.createGain();
    invGain.gain.value = -0.35;
    const posGain = ctx.createGain();
    posGain.gain.value = 0.35;

    const pitchStage = createPitchShifterStage(ctx);
    if (pitchStage) {
      source.connect(pitchStage.input);
      pitchStage.output.connect(preampGain);
    } else {
      source.connect(preampGain);
    }

    let head: AudioNode = preampGain;
    for (const f of filters) {
      head.connect(f);
      head = f;
    }
    head.connect(bassBoostFilter);
    bassBoostFilter.connect(virtualizerDry);
    virtualizerDry.connect(ctx.destination);

    bassBoostFilter.connect(splitter);
    splitter.connect(posGain, 0);
    splitter.connect(delayR, 1);
    delayR.connect(invGain);
    posGain.connect(merger, 0, 0);
    invGain.connect(merger, 0, 1);
    merger.connect(virtualizerWet);
    virtualizerWet.connect(ctx.destination);

    const pipeline: AudioDspPipeline = {
      ctx,
      source,
      preampGain,
      filters,
      bassBoostFilter,
      virtualizerDry,
      virtualizerWet,
      pitchStage,
    };
    pipelineByElement.set(audio, pipeline);
    return pipeline;
  } catch {
    return null;
  }
}

export function syncAudioDsp(audio: HTMLAudioElement | null, settings: AudioEngineSettings): void {
  if (!audio) return;
  const existing = pipelineByElement.get(audio);
  if (!existing && !needsWebAudioGraph(settings)) return;
  const pipeline = existing || ensurePipeline(audio);
  if (!pipeline) return;
  if (pipeline.ctx.state === 'suspended' && !audio.paused) {
    pipeline.ctx.resume().catch(() => {});
  }
  const now = pipeline.ctx.currentTime;
  const eq = settings.equalizer;
  const eqActive = settings.equalizerToUse === 'builtin' && eq.enabled;
  const preampLinear = eqActive ? Math.pow(10, clampNumber(eq.preampDb, -12, 12, 0) / 20) : 1;
  pipeline.preampGain.gain.setTargetAtTime(preampLinear, now, 0.02);

  pipeline.filters.forEach((filter, idx) => {
    const db = eqActive ? clampNumber(eq.bandsDb[idx] ?? 0, -12, 12, 0) : 0;
    filter.gain.setTargetAtTime(db, now, 0.02);
  });

  const bassDb = eqActive ? (clampNumber(eq.bassBoost, 0, 100, 0) / 100) * 11 : 0;
  pipeline.bassBoostFilter.gain.setTargetAtTime(bassDb, now, 0.02);

  const virtAmt = eqActive ? clampNumber(eq.virtualizer, 0, 100, 0) / 100 : 0;
  pipeline.virtualizerDry.gain.setTargetAtTime(1 - virtAmt * 0.15, now, 0.02);
  pipeline.virtualizerWet.gain.setTargetAtTime(virtAmt * 0.65, now, 0.02);

  pipeline.pitchStage?.setSemitones(settings.pitchSemitones);
}

export function resumeAudioDspIfAttached(audio: HTMLAudioElement | null): void {
  if (!audio) return;
  const pipeline = pipelineByElement.get(audio);
  if (pipeline && pipeline.ctx.state === 'suspended') {
    pipeline.ctx.resume().catch(() => {});
  }
}
