import { getPreferences, worldState } from '../core/state.js';
import { platform } from '../core/platform.js';
import { randomSource } from '../core/math.js';
import { knownSoundVolume, preferredAudioSampleRate, soundVolumeRange } from '../data/interface.js';
import { rideFeedback } from '../data/ride-controls.js';
import { rideAudioTargets } from '../ride/ride-feedback.js';

export const CUSTOM_SOUND_KEYS = ['countdown', 'go', 'checkpoint', 'finish', 'bell', 'rejoin'];
const customSoundMap = new Map();
let customSoundReady = false;
let toneContext = null;
let soundOutput = null;
let rideAudioEngine = null;
let audioUnlockInstalled = false;
let suspendingOutput = false;
let audioRequested = false;

const BUILTIN_TONES = {
  countdown: [[520, 0, .075, 'sine', .09]],
  go: [[880, 0, .20, 'triangle', .12]],
  checkpoint: [[660, 0, .085, 'triangle', .11], [990, .075, .14, 'triangle', .12]],
  finish: [[523, 0, .09, 'triangle', .10], [659, .085, .09, 'triangle', .10], [784, .17, .09, 'triangle', .11], [1047, .255, .22, 'triangle', .12]],
  bell: [[1760, 0, .22, 'sine', .09], [2637, 0, .18, 'sine', .06]],
  rejoin: [[440, 0, .07, 'sine', .08], [330, .065, .09, 'sine', .08]],
  ping: [[1180, 0, .06, 'sine', .075], [1480, .055, .11, 'sine', .06]],
  catch: [[587, 0, .08, 'triangle', .11], [880, .07, .09, 'triangle', .11], [1175, .14, .19, 'triangle', .12]],
  hazard: [[220, 0, .09, 'sawtooth', .045], [185, .08, .12, 'triangle', .05]],
  splash: [[410, 0, .047, 'triangle', .035], [230, .022, .085, 'sine', .047], [530, .038, .038, 'triangle', .021]],
};

export function isSoundEnabled() {
  return getPreferences()?.sound !== false;
}

function soundLevel() {
  return isSoundEnabled() ? knownSoundVolume(getPreferences()?.soundVolume) / soundVolumeRange.max : 0;
}

export function applySoundVolume() {
  if (soundOutput) soundOutput.gain.setTargetAtTime(soundLevel(), toneContext.currentTime, 0.04);
}

function connectToneOutput(ctx) {
  const output = ctx.createGain();
  output.gain.value = soundLevel();
  output.connect(ctx.destination);
  toneContext = ctx;
  soundOutput = output;
}

// Chromium can synchronously wait for the device rate in the constructor and again
// on a sink change. Keep the default output and let it start on the first gesture.
function prepareToneOutput() {
  const Ctor = globalThis.AudioContext;
  if (toneContext || !isSoundEnabled() || typeof Ctor?.prototype.setSinkId !== 'function') return;
  try {
    const ctx = new Ctor({ sampleRate: preferredAudioSampleRate });
    connectToneOutput(ctx);
    if (ctx.state === 'running') {
      const paused = ctx.suspend();
      suspendingOutput = true;
      void paused.catch(() => {}).then(() => {
        suspendingOutput = false;
        if (audioRequested) getToneContext();
      });
    }
  } catch { /* The first gesture can still open the device through the default constructor. */ }
}

function getToneContext(allowCreate = true) {
  try {
    if (allowCreate) audioRequested = true;
    if (!toneContext && allowCreate) {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return null;
      connectToneOutput(new Ctor());
    }
    if (!suspendingOutput && allowCreate && toneContext?.state === 'suspended') {
      void toneContext.resume().catch(() => {});
    }
    return suspendingOutput && !allowCreate ? null : toneContext;
  } catch { return null; }
}

export function installAudioUnlock() {
  if (audioUnlockInstalled || typeof window === 'undefined') return;
  audioUnlockInstalled = true;
  prepareToneOutput();
  const unlock = () => {
    if (!isSoundEnabled()) return;
    getToneContext(true);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  // Touch activation may only be granted on release, with the first resume still pending.
  window.addEventListener('pointerup', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function ensureRideAudioEngine() {
  if (rideAudioEngine) return rideAudioEngine;
  const ctx = getToneContext(false);
  if (!ctx || ctx.state !== 'running') return null;
  try {
    const rate = ctx.sampleRate || 44100;
    const len = Math.floor(rate * 2);
    const buffer = ctx.createBuffer(1, len, rate);
    const data = buffer.getChannelData(0);
    const random = randomSource(rideFeedback.soundNoiseSeed);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = white * 0.55 + last * 1.4;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.9;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 320;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0;
    const grains = ctx.createOscillator();
    grains.type = 'triangle';
    const grainDepth = ctx.createGain();
    grainDepth.gain.value = 0;
    const slipFilter = ctx.createBiquadFilter();
    slipFilter.type = 'bandpass';
    slipFilter.Q.value = 1.4;
    const slipGain = ctx.createGain();
    slipGain.gain.value = 0;

    const thump = ctx.createOscillator(), thumpGain = ctx.createGain();
    const impact = rideFeedback.terrainImpact;
    thump.frequency.value = impact.edgeFrequency;
    thumpGain.gain.value = 0;
    const landingFilter = ctx.createBiquadFilter(), landingGain = ctx.createGain();
    landingFilter.type = 'bandpass';
    landingFilter.frequency.value = impact.landingNoiseFrequency;
    landingFilter.Q.value = .7;
    landingGain.gain.value = 0;
    const motor = ctx.createOscillator(), motorTwin = ctx.createOscillator();
    const motorFilter = ctx.createBiquadFilter(), motorGain = ctx.createGain(), twinGain = ctx.createGain();
    motorFilter.type = 'lowpass';
    motorGain.gain.value = twinGain.gain.value = 0;

    const masterGain = ctx.createGain();
    masterGain.gain.value = isSoundEnabled() ? 0.55 : 0;

    noise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    noise.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(masterGain);
    grains.connect(grainDepth);
    grainDepth.connect(surfGain.gain);

    noise.connect(slipFilter);
    slipFilter.connect(slipGain);
    slipGain.connect(masterGain);
    thump.connect(thumpGain);
    thumpGain.connect(masterGain);
    noise.connect(landingFilter);
    landingFilter.connect(landingGain);
    landingGain.connect(masterGain);
    motor.connect(motorFilter);
    motorTwin.connect(twinGain);
    twinGain.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(masterGain);

    masterGain.connect(soundOutput);
    noise.start();
    grains.start();
    thump.start();
    motor.start();
    motorTwin.start();

    rideAudioEngine = {
      ctx, noise, windFilter, windGain, surfFilter, surfGain, grains, grainDepth, slipFilter, slipGain, masterGain,
      thump, thumpGain, landingGain, motor, motorTwin, motorFilter, motorGain, twinGain,
      freehubPhase: 0, lastTickAt: 0,
    };
    return rideAudioEngine;
  } catch { return null; }
}

function playFreehubTick(ctx, destination, time) {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2450, time);
    osc.frequency.exponentialRampToValueAtTime(1400, time + 0.014);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.022, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.016);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(time);
    osc.stop(time + 0.02);
  } catch {}
}

// One-shot mechanical impact. The existing master gain and mute setting own it.
export function campusClick(message=false) {
  if(!isSoundEnabled())return;
  const engine=ensureRideAudioEngine();
  if(!engine)return;
  const {ctx,noise}=engine,start=ctx.currentTime;
  const impact=ctx.createBufferSource(),level=ctx.createGain(),filter=ctx.createBiquadFilter();
  impact.buffer=noise.buffer;
  filter.type='bandpass';
  filter.frequency.value=message?310:1480;
  filter.Q.value=message?3:.75;
  level.gain.setValueAtTime(.23,start);
  level.gain.exponentialRampToValueAtTime(.0001,start+(message?.28:.075));
  impact.connect(filter);filter.connect(level);level.connect(soundOutput);
  impact.onended=()=>{impact.disconnect();filter.disconnect();level.disconnect();};
  impact.start(start);impact.stop(start+.3);
}

export function updateRideAudio(rider, dt, active = true, school = null) {
  installAudioUnlock();
  const engine = ensureRideAudioEngine();
  if (!engine) return;
  try {
    const ctx = engine.ctx;
    const now = ctx.currentTime;
    const enabled = active && isSoundEnabled() && rider;
    if(enabled&&school&&!engine.ambient){
      const wet=ctx.createGain(),rain=ctx.createBiquadFilter(),echo=ctx.createGain(),delay=ctx.createDelay();
      rain.type='highpass';rain.frequency.value=3250;
      wet.gain.value=echo.gain.value=0;
      delay.delayTime.value=.118;
      engine.noise.connect(rain);rain.connect(wet);wet.connect(engine.masterGain);
      engine.surfGain.connect(delay);engine.windGain.connect(delay);delay.connect(echo);echo.connect(engine.masterGain);
      engine.ambient={wet,echo,lastBell:-30};
    }
    if(engine.ambient) {
      const ambient=engine.ambient;
      ambient.wet.gain.setTargetAtTime(enabled&&school?.rain?.024:0,now,.18);
      ambient.echo.gain.setTargetAtTime(enabled&&school&&rider.position[1]<-2?.78:0,now,.09);
      if(enabled&&school?.bell&&now-ambient.lastBell>16){
        ambient.lastBell=now;
        playBuiltInTone('bell');
      }
    }
    engine.masterGain.gain.setTargetAtTime(enabled ? 0.55 : 0, now, 0.05);
    if (!enabled) {
      engine.windGain.gain.setTargetAtTime(0, now, 0.05);
      engine.surfGain.gain.setTargetAtTime(0, now, 0.05);
      engine.grainDepth.gain.setTargetAtTime(0, now, 0.05);
      engine.slipGain.gain.setTargetAtTime(0, now, 0.05);
      engine.thumpGain.gain.setTargetAtTime(0, now, .025);
      engine.landingGain.gain.setTargetAtTime(0, now, .025);
      engine.motorGain.gain.setTargetAtTime(0, now, .025);
      engine.freehubPhase = 0;
      return;
    }
    const spd = Math.abs(rider.speed ?? 0);
    const windAmt = Math.pow(Math.min(spd / 17.5, 1.15), 1.6) * 0.11;
    const wake = rider.draft?.charge ?? 0;
    const windFreq = (260 + Math.min(spd, 20) * 68) * (1 - wake * .38);
    engine.windFilter.frequency.setTargetAtTime(windFreq, now, 0.08);
    engine.windGain.gain.setTargetAtTime(windAmt * (1 + wake * .34), now, 0.08);

    const { surfaceGain, surfaceFrequency, grainRate, grainDepth, slipGain, slipFrequency, freewheelRate,
      thump, thumpFrequency, landingNoise, motor } = rideAudioTargets(rider);
    engine.surfFilter.frequency.setTargetAtTime(surfaceFrequency, now, .025);
    engine.surfGain.gain.setTargetAtTime(surfaceGain, now, surfaceGain ? .025 : .055);
    engine.grains.frequency.setTargetAtTime(grainRate, now, .025);
    engine.grainDepth.gain.setTargetAtTime(grainDepth, now, surfaceGain ? .025 : .055);
    engine.slipFilter.frequency.setTargetAtTime(slipFrequency, now, .055);
    engine.slipGain.gain.setTargetAtTime(slipGain, now, .055);
    const { landingAttack, landingRelease } = rideFeedback.terrainImpact;
    engine.thump.frequency.setTargetAtTime(thumpFrequency, now, landingAttack);
    engine.thumpGain.gain.setTargetAtTime(thump, now, thump > engine.thumpGain.gain.value ? landingAttack : landingRelease);
    engine.landingGain.gain.setTargetAtTime(landingNoise, now,
      landingNoise > engine.landingGain.gain.value ? landingAttack : landingRelease);
    engine.motorGain.gain.setTargetAtTime(motor?.gain ?? 0, now, .05);
    if (motor) {
      if (engine.motor.type !== motor.wave) engine.motor.type = motor.wave;
      engine.motor.frequency.setTargetAtTime(motor.frequency, now, .04);
      engine.motorFilter.frequency.setTargetAtTime(320 + motor.frequency * 2.25, now, .04);
      engine.motorTwin.frequency.setTargetAtTime(motor.frequency * 1.065, now, .04);
      engine.twinGain.gain.setTargetAtTime(rider.vehicle === 'chair' ? .5 : 0, now, .04);
    }

    if (freewheelRate) {
      engine.freehubPhase += dt * freewheelRate;
      if (engine.freehubPhase >= 1 && now - engine.lastTickAt >= 0.045) {
        engine.freehubPhase %= 1;
        engine.lastTickAt = now;
        playFreehubTick(ctx, engine.masterGain, now + 0.004);
      }
    } else {
      engine.freehubPhase = 0;
    }
  } catch {}
}

function playSlingshot() {
  const engine = ensureRideAudioEngine();
  if (!engine) return false;
  const { ctx, noise, masterGain } = engine;
  const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  const now = ctx.currentTime;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(460, now);
  filter.frequency.exponentialRampToValueAtTime(2200, now + .26);
  gain.gain.setValueAtTime(.001, now);
  gain.gain.exponentialRampToValueAtTime(.17, now + .065);
  gain.gain.exponentialRampToValueAtTime(.001, now + .35);
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  setTimeout(() => {
    noise.disconnect(filter);
    filter.disconnect();
    gain.disconnect();
  }, 420);
  return true;
}

export function playBuiltInTone(key) {
  if (!isSoundEnabled()) return false;
  if (key === 'slingshot') return playSlingshot();
  const notes = BUILTIN_TONES[key];
  if (!notes) return false;
  try {
    const ctx = getToneContext(true);
    if (!ctx) return false;
    const start = ctx.currentTime + 0.005;
    for (const [freq, delay, duration, type, peak] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start + delay);
      gain.gain.setValueAtTime(0.0001, start + delay);
      gain.gain.linearRampToValueAtTime(peak, start + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + delay + duration);
      osc.connect(gain);
      gain.connect(soundOutput);
      osc.start(start + delay);
      osc.stop(start + delay + duration + 0.02);
    }
    return true;
  } catch { return false; }
}

export async function initCustomSounds() {
  installAudioUnlock();
  if (customSoundReady) return;
  customSoundReady = true;
  if (!platform.localServices || !/^https?:$/.test(location.protocol)) return;
  try {
    const response = await fetch('/sound/manifest.json', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json().catch(() => null);
    if (!data?.files || typeof data.files !== 'object') return;
    for (const key of CUSTOM_SOUND_KEYS) {
      const url = data.files[key];
      if (typeof url !== 'string' || !url.startsWith('/sound/')) continue;
      const audio = new Audio(url);
      audio.preload = 'auto';
      customSoundMap.set(key, { audio, gain: null });
    }
  } catch {}
}

export function playCustomSound(key) {
  if (!isSoundEnabled()) return false;
  const custom = customSoundMap.get(key);
  if (!custom) return playBuiltInTone(key);
  try {
    const ctx = getToneContext(true);
    if (!ctx) return false;
    const useBase = custom.audio.paused;
    const clip = useBase ? custom.audio : custom.audio.cloneNode();
    clip.currentTime = 0;
    let gain = useBase ? custom.gain : null;
    if (!gain) {
      gain = ctx.createGain();
      gain.gain.value = key === 'bell' ? 0.85 : 0.72;
      ctx.createMediaElementSource(clip).connect(gain);
      gain.connect(soundOutput);
      if (useBase) custom.gain = gain;
      else {
        const release = () => gain.disconnect();
        clip.addEventListener('ended', release, { once: true });
        clip.addEventListener('error', release, { once: true });
      }
    }
    void clip.play().catch(() => {
      if (!useBase) gain.disconnect();
      playBuiltInTone(key);
    });
    return true;
  } catch { return playBuiltInTone(key); }
}

worldState.hooks.playSound = playCustomSound;
