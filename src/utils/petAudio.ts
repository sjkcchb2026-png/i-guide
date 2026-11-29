// ============================================================================
// iSEPADU AI — Taman Haiwan Kelas Web Audio API Synthesizer & Voice TTS Engine
// Zero external audio dependencies; pure browser-native Web Audio API + SpeechSynthesis
// ============================================================================

import type { PetInteractionType } from './sahsiahRulesAndPetsCatalog';

let audioCtx: AudioContext | null = null;
let isMuted: boolean = false;
let isBgmPlaying: boolean = false;
let bgmTimerId: number | null = null;
let bgmStepIndex: number = 0;
const muteListeners = new Set<(muted: boolean) => void>();

// Pentatonic Music-Box / Marimba Melody Notes (C Major / G Major Pentatonic in Hz)
// Gentle, cheerful, child-friendly cozy home pet theme
const BGM_MELODY_SEQUENCE: Array<{ freq: number; bass?: number; dur: number }> = [
  { freq: 523.25, bass: 261.63, dur: 0.34 }, // C5 + C4
  { freq: 587.33, dur: 0.34 },               // D5
  { freq: 659.25, bass: 329.63, dur: 0.34 }, // E5 + E4
  { freq: 783.99, dur: 0.34 },               // G5
  { freq: 880.0, bass: 349.23, dur: 0.42 },  // A5 + F4
  { freq: 783.99, dur: 0.34 },               // G5
  { freq: 659.25, bass: 392.0, dur: 0.34 },  // E5 + G4
  { freq: 587.33, dur: 0.44 },               // D5
  { freq: 659.25, bass: 261.63, dur: 0.34 }, // E5 + C4
  { freq: 783.99, dur: 0.34 },               // G5
  { freq: 1046.5, bass: 329.63, dur: 0.46 }, // C6 + E4
  { freq: 880.0, dur: 0.34 },                // A5
  { freq: 783.99, bass: 293.66, dur: 0.34 }, // G5 + D4
  { freq: 659.25, dur: 0.34 },               // E5
  { freq: 587.33, bass: 392.0, dur: 0.34 },  // D5 + G4
  { freq: 523.25, bass: 261.63, dur: 0.56 }, // C5 + C4
];

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const CtxClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!CtxClass) return null;
    audioCtx = new CtxClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(params: {
  freq: number;
  endFreq?: number;
  type?: OscillatorType;
  startTimeOffset?: number;
  duration: number;
  gainPeak?: number;
}) {
  if (isMuted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + (params.startTimeOffset || 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = params.type || 'sine';
  osc.frequency.setValueAtTime(params.freq, now);
  if (params.endFreq && params.endFreq !== params.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, params.endFreq), now + params.duration);
  }

  const peak = params.gainPeak ?? 0.08;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peak, now + Math.min(0.025, params.duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + params.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + params.duration + 0.02);
}

// ============================================================================
// 1. BGM CONTROLLER (Music-Box / Marimba Loop)
// ============================================================================
function scheduleNextBgmNote() {
  if (!isBgmPlaying) return;
  const step = BGM_MELODY_SEQUENCE[bgmStepIndex % BGM_MELODY_SEQUENCE.length];
  bgmStepIndex = (bgmStepIndex + 1) % BGM_MELODY_SEQUENCE.length;

  if (!isMuted) {
    playTone({
      freq: step.freq,
      type: 'triangle',
      duration: step.dur * 0.92,
      gainPeak: 0.032,
    });
    playTone({
      freq: step.freq * 2,
      type: 'sine',
      duration: step.dur * 0.55,
      gainPeak: 0.009,
    });
    if (step.bass) {
      playTone({
        freq: step.bass,
        type: 'sine',
        duration: step.dur * 1.15,
        gainPeak: 0.022,
      });
    }
  }

  bgmTimerId = window.setTimeout(scheduleNextBgmNote, Math.round(step.dur * 1000));
}

export function startPetGardenBgm(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (isBgmPlaying) return;
  isBgmPlaying = true;
  scheduleNextBgmNote();
}

export function stopPetGardenBgm(): void {
  isBgmPlaying = false;
  if (bgmTimerId !== null) {
    clearTimeout(bgmTimerId);
    bgmTimerId = null;
  }
}

export function ensureBgmStartedOnInteraction(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (!isBgmPlaying && !isMuted) {
    startPetGardenBgm();
  }
}

export function isPetAudioMuted(): boolean {
  return isMuted;
}

export function isPetBgmActive(): boolean {
  return isBgmPlaying && !isMuted;
}

export function togglePetAudioMute(): boolean {
  isMuted = !isMuted;
  if (isMuted) {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } else {
    startPetGardenBgm();
    playHandshakeSfx();
  }
  muteListeners.forEach((fn) => fn(isMuted));
  return isMuted;
}

export function subscribePetAudioMute(listener: (muted: boolean) => void): () => void {
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

// ============================================================================
// 2. INTERACTIVE SOUND EFFECTS (SFX) & CHINESE VOICE TTS
// ============================================================================

// 敲击蛋壳清脆裂纹声 (Tap 1/3, 2/3, 3/3 pitches up progressively)
export function playEggTapSfx(tapCount: number = 1): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  const basePitch = 420 + tapCount * 140;
  playTone({
    freq: basePitch * 1.8,
    endFreq: basePitch * 0.7,
    type: 'square',
    duration: 0.065,
    gainPeak: 0.075,
  });
  playTone({
    freq: basePitch,
    endFreq: basePitch * 1.35,
    type: 'triangle',
    startTimeOffset: 0.05,
    duration: 0.22,
    gainPeak: 0.09,
  });
}

// 破壳庆祝和弦旋律 (3/3 Hatching Ritual Celebration Fanfare)
export function playEggHatchFanfareSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
  notes.forEach((freq, idx) => {
    playTone({
      freq,
      type: 'triangle',
      startTimeOffset: idx * 0.085,
      duration: idx === notes.length - 1 ? 0.65 : 0.26,
      gainPeak: 0.11,
    });
    playTone({
      freq: freq * 1.5,
      type: 'sine',
      startTimeOffset: idx * 0.085 + 0.02,
      duration: 0.22,
      gainPeak: 0.035,
    });
  });
}

// 每次点击宠物咬食音效 (3/3 -> 2/3 -> 1/3 -> 0/3 满足欢呼)
export function playFeedBiteSfx(remainingAfterBite: number): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;

  // Crunchy bite + happy nom-nom chew
  [0, 0.11, 0.22].forEach((offset, i) => {
    playTone({
      freq: 360 + i * 55,
      endFreq: 540 + i * 65,
      type: 'sine',
      startTimeOffset: offset,
      duration: 0.095,
      gainPeak: 0.1,
    });
  });

  if (remainingAfterBite <= 0) {
    // Finished all 3 bites -> joyful full-tummy arpeggio!
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      playTone({
        freq: f,
        type: 'triangle',
        startTimeOffset: 0.34 + idx * 0.075,
        duration: idx === 3 ? 0.42 : 0.18,
        gainPeak: 0.11,
      });
    });
  } else {
    playTone({
      freq: 783.99,
      endFreq: 987.77,
      type: 'triangle',
      startTimeOffset: 0.33,
      duration: 0.18,
      gainPeak: 0.09,
    });
  }
}

// 喂养按钮激活音效 (Food prop spawns on stage)
export function playFeedSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  playTone({
    freq: 523.25,
    endFreq: 783.99,
    type: 'triangle',
    startTimeOffset: 0,
    duration: 0.16,
    gainPeak: 0.095,
  });
  playTone({
    freq: 783.99,
    endFreq: 1046.5,
    type: 'triangle',
    startTimeOffset: 0.14,
    duration: 0.22,
    gainPeak: 0.1,
  });
}

// 低头喝水清脆水滴音效
export function playWaterDrinkSfx(): void {
  if (isMuted) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  [0, 0.24].forEach((offset, idx) => {
    playTone({
      freq: 620 + idx * 90,
      endFreq: 980 + idx * 110,
      type: 'sine',
      startTimeOffset: offset,
      duration: 0.11,
      gainPeak: 0.045,
    });
  });
}

// 握手叮咚声 (HANDSHAKE)
export function playHandshakeSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  playTone({
    freq: 659.25, // E5
    type: 'triangle',
    startTimeOffset: 0,
    duration: 0.18,
    gainPeak: 0.095,
  });
  playTone({
    freq: 880.0, // A5
    type: 'triangle',
    startTimeOffset: 0.14,
    duration: 0.32,
    gainPeak: 0.1,
  });
}

// 羽毛逗它滑音 (TEASE)
export function playTeaseSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  playTone({
    freq: 440,
    endFreq: 987.77,
    type: 'sine',
    startTimeOffset: 0,
    duration: 0.2,
    gainPeak: 0.09,
  });
  playTone({
    freq: 587.33,
    endFreq: 1174.66,
    type: 'triangle',
    startTimeOffset: 0.16,
    duration: 0.24,
    gainPeak: 0.095,
  });
  playTone({
    freq: 659.25,
    endFreq: 1318.5,
    type: 'sine',
    startTimeOffset: 0.34,
    duration: 0.22,
    gainPeak: 0.09,
  });
}

// 讲话气泡音 + 浏览器柔和中文语音朗读 (TALK)
export function playTalkSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  const bubbleNotes = [587.33, 783.99, 659.25, 1046.5];
  bubbleNotes.forEach((f, idx) => {
    playTone({
      freq: f,
      type: 'sine',
      startTimeOffset: idx * 0.075,
      duration: 0.14,
      gainPeak: 0.085,
    });
  });
}

export function speakPetEncouragement(textZh: string): void {
  if (isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const cleanText = textZh.replace(/[^\u4e00-\u9fa5，。！？A-Za-z0-9]/g, '');
    const utter = new SpeechSynthesisUtterance(cleanText || textZh);
    utter.lang = 'zh-CN';
    utter.pitch = 1.28; // Cute, gentle child/pet voice pitch
    utter.rate = 0.98;
    utter.volume = 0.95;

    const voices = window.speechSynthesis.getVoices();
    const zhVoice =
      voices.find((v) => v.lang.toLowerCase().includes('zh') && v.name.toLowerCase().includes('female')) ||
      voices.find((v) => v.lang.toLowerCase().includes('zh-cn')) ||
      voices.find((v) => v.lang.toLowerCase().includes('zh'));
    if (zhVoice) {
      utter.voice = zhVoice;
    }
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speechSynthesis errors on unsupported browsers
  }
}

// 玩耍弹力球跳跃音 (PLAY)
export function playPlayJumpSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  // Multiple bouncy ball boings + joyful triad
  [0, 0.28, 0.56].forEach((offset, idx) => {
    playTone({
      freq: 260 + idx * 40,
      endFreq: 760 + idx * 80,
      type: 'sine',
      startTimeOffset: offset,
      duration: 0.19,
      gainPeak: 0.095,
    });
  });
  [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
    playTone({
      freq: f,
      type: 'triangle',
      startTimeOffset: 0.8 + idx * 0.06,
      duration: 0.24,
      gainPeak: 0.09,
    });
  });
}

// 进化升级号角音效 (Evolution Level-Up / Class Celebration Horn)
export function playEvolutionLevelUpSfx(): void {
  ensureBgmStartedOnInteraction();
  if (isMuted) return;
  const fanfare = [
    { freq: 523.25, offset: 0, dur: 0.14 },
    { freq: 523.25, offset: 0.15, dur: 0.14 },
    { freq: 523.25, offset: 0.3, dur: 0.14 },
    { freq: 659.25, offset: 0.45, dur: 0.32 },
    { freq: 783.99, offset: 0.78, dur: 0.24 },
    { freq: 1046.5, offset: 1.03, dur: 0.55 },
  ];
  fanfare.forEach((n) => {
    playTone({
      freq: n.freq,
      type: 'triangle',
      startTimeOffset: n.offset,
      duration: n.dur,
      gainPeak: 0.11,
    });
  });
}

export function playInteractionSfx(type: PetInteractionType): void {
  switch (type) {
    case 'FEED':
      playFeedSfx();
      break;
    case 'HANDSHAKE':
      playHandshakeSfx();
      break;
    case 'TEASE':
      playTeaseSfx();
      break;
    case 'TALK':
      playTalkSfx();
      break;
    case 'PLAY':
      playPlayJumpSfx();
      break;
    default:
      playHandshakeSfx();
  }
}
