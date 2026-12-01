// 程序化配乐：和音效一样不加载任何音频文件。每首曲子用 Builder 离线渲染成一段无缝循环，
// 播放只是一个 loop 的 BufferSource，换层是交叉淡入，所以没有解码延迟、也不会在交火时卡一下。
// 曲子按情绪和场景分成七层（菜单 / 室外探索 / 室内潜行 / 跑动 / 交火 / 压场 / 撤离），
// 由 game/game_audio.js 按交火热度、血量和室内外决定挂哪一层，这里只管合成和淡入淡出。
import { Builder } from './synth.js';

const MUSIC_GAIN = 0.5; // 配乐总开度：比枪声低一档，让脚步声和枪声还压得住
const HOLD = 2.5;       // 两次换层至少隔这么久。低血量和交火热度是连续量，卡在阈值上会来回跳
const TAIL = 1.6;       // 渲染时多出来的余响，折回循环开头，接缝处才不会把鼓的尾巴切掉

const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = (name, oct) => 12 * (oct + 1) + NOTE[name];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ---- 音色。全部建立在 Builder 的 osc / burst / ping 上，和音效用的是同一套原语 ----

// 底鼓：频率从 f0 滑到 f1 的那一下是鼓皮的张力，前面的噪声脉冲是槌头
function kick(b, at, { peak = 0.85, f0 = 118, f1 = 44, tau = 0.16 } = {}) {
  b.ping(f0, { at, peak, tau, freqTo: f1, sweep: 0.07 });
  b.burst('white', { at, type: 'lowpass', freq: 2800, q: 1, peak: peak * 0.18, tau: 0.012 });
}

function snare(b, at, { peak = 0.32, freq = 1900, tau = 0.075 } = {}) {
  b.burst('white', { at, type: 'bandpass', freq, q: 0.8, peak, tau });
  b.ping(190, { at, peak: peak * 0.5, tau: 0.05, type: 'triangle', freqTo: 150, sweep: 0.04 });
}

function hat(b, at, { peak = 0.1, freq = 7600, tau = 0.02 } = {}) {
  b.burst('white', { at, type: 'highpass', freq, q: 0.7, peak, tau });
}

// 通鼓：有音高的“咚”，frequency 直接决定砸在第几个通鼓上
function tom(b, at, freq = 150, { peak = 0.42, tau = 0.2 } = {}) {
  b.ping(freq, { at, peak, tau, freqTo: freq * 0.66, sweep: 0.1 });
  b.burst('white', { at, type: 'bandpass', freq: freq * 6, q: 1.2, peak: peak * 0.22, tau: 0.05 });
}

// 大鼓（太鼓）：皮声比通鼓低沉得多，槌击的噪声也更闷，衰减拖得长
function taiko(b, at, freq = 78, { peak = 0.95 } = {}) {
  b.ping(freq, { at, peak, tau: 0.42, freqTo: freq * 0.62, sweep: 0.09 });
  b.burst('brown', { at, type: 'lowpass', freq: 520, q: 1, peak: peak * 0.34, tau: 0.13 });
  b.burst('white', { at, type: 'bandpass', freq: 1500, q: 1, peak: peak * 0.1, tau: 0.03 });
}

// 低音：锯齿过共振低通。envelope 的 tau 压到 osc 停之前的八成以内，收尾不会有咔哒
function bass(b, at, freq, dur, { peak = 0.3, cutoff = 400, q = 4, drive = false } = {}) {
  const o = b.osc('sawtooth', freq, { at, dur });
  const f = b.filter('lowpass', cutoff, q);
  const g = b.gain(0);
  b.perc(g.gain, peak, Math.max(0.04, dur * 0.26), at, 0.006);
  b.chain(o, f, g);
  if (drive) { const s = b.shaper('hard'); b.out(b.chain(g, s), 0.5); } else b.out(g);
}

// 超低音：正弦，只要那一下“推”
function sub(b, at, freq, dur, peak = 0.24) {
  const o = b.osc('sine', freq, { at, dur });
  const g = b.gain(0);
  b.perc(g.gain, peak, Math.max(0.05, dur * 0.3), at, 0.01);
  b.chain(o, g);
  b.out(g);
}

// 铺底：每个音两份锯齿拉开 9 音分，左右各偏一点，慢起音。和声的宽度全靠这里
function pad(b, at, notes, dur, { peak = 0.09, cutoff = 1100, attack = 0.6, release = 0.5 } = {}) {
  const a = Math.min(attack, dur * 0.45), r = Math.min(release, dur * 0.45);
  notes.forEach((m, i) => {
    const f = b.filter('lowpass', cutoff, 0.8), g = b.gain(0);
    g.gain.setValueAtTime(1e-4, b.t + at);
    g.gain.linearRampToValueAtTime(peak, b.t + at + a);
    g.gain.setValueAtTime(peak, b.t + at + dur - r);
    g.gain.linearRampToValueAtTime(1e-4, b.t + at + dur);
    for (const d of [-9, 9]) b.osc('sawtooth', hz(m), { at, dur, detune: d }).connect(f);
    b.chain(f, g);
    b.out(g, 1, i % 2 ? 0.25 : -0.25);
  });
}

// 拨弦/琶音：一记短促的衰减音
function pluck(b, at, freq, { peak = 0.11, tau = 0.12, type = 'triangle' } = {}) {
  b.ping(freq, { at, peak, tau, type });
}

// ---- 七首曲子。build(b, m) 里 m 是这一首的节拍信息：spb 一拍多少秒，bars 几小节，len 循环长度 ----
// 和声都用自然小调，暗色调统一；同一层内部的音色和律动是固定的，换层靠交叉淡入，不做节拍对齐
const TRACKS = {
  // 菜单：缓慢的空灵铺底 + 稀疏的琶音，不抢镜，停在主菜单上听十分钟也不烦
  menu: {
    bpm: 88, beats: 4, bars: 4,
    build(b, m) {
      const bar = m.beats * m.spb;
      const chords = [
        [midi('A', 3), midi('C', 4), midi('E', 4)],
        [midi('F', 3), midi('A', 3), midi('C', 4)],
        [midi('C', 4), midi('E', 4), midi('G', 4)],
        [midi('G', 3), midi('B', 3), midi('D', 4)],
      ];
      for (let i = 0; i < m.bars; i++) {
        pad(b, i * bar, chords[i], bar * 1.02, { peak: 0.1, cutoff: 1500, attack: 0.9, release: 0.8 });
        sub(b, i * bar, hz(chords[i][0] - 12), bar * 0.85, 0.2);
      }
      const arp = [midi('A', 5), midi('E', 5), midi('C', 6), midi('E', 5)];
      for (let i = 0; i < m.bars * 4; i++) {
        if (i % 4 === 3) continue; // 每小节三下，第四拍留白
        pluck(b, i * bar, hz(arp[i % 4]), { peak: 0.07, tau: 0.55, type: 'sine' });
      }
    },
  },

  // 室外探索：零号码头雨夜的 deep house。四拍底鼓、反拍踩镲、八分超低音脉冲，正好垫住雨声
  explore: {
    bpm: 112, beats: 4, bars: 8,
    build(b, m) {
      const bar = m.beats * m.spb, half = m.spb / 2;
      const chords = [
        [midi('D', 3), midi('F', 3), midi('A', 3)],
        [midi('A', 2), midi('D', 3), midi('F', 3)],
        [midi('C', 3), midi('F', 3), midi('A', 3)],
        [midi('G', 2), midi('C', 3), midi('E', 3)],
      ];
      for (let i = 0; i < m.bars; i++) {
        const t = i * bar, ch = chords[i >> 1];
        for (let k = 0; k < 4; k++) kick(b, t + k * m.spb, { peak: 0.78, f0: 116, f1: 44, tau: 0.14 });
        for (let k = 0; k < 4; k++) hat(b, t + k * m.spb + half, { peak: 0.09, tau: 0.032 });
        for (let k = 0; k < 8; k++) sub(b, t + k * half, hz(ch[0] - 12), half * 0.8, k % 2 ? 0.15 : 0.23);
        if (i % 2 === 0) pad(b, t, ch, bar * 2, { peak: 0.062, cutoff: 900, attack: 0.7 });
        snare(b, t + m.spb * 2, { peak: 0.17, freq: 2300, tau: 0.09 });
      }
    },
  },

  // 室内潜行：76 BPM 的低频长音和不和谐的 Bb 压着，只有零星的鼓，适合仓库和办公楼里搜刮
  indoor: {
    bpm: 76, beats: 4, bars: 4,
    build(b, m) {
      const bar = m.beats * m.spb;
      pad(b, 0, [midi('A', 1), midi('E', 2)], m.len, { peak: 0.14, cutoff: 320, attack: 1.4, release: 1.2 });
      for (let i = 0; i < m.bars; i++) {
        const t = i * bar;
        tom(b, t, 96, { peak: 0.28, tau: 0.5 });
        if (i % 2 === 1) tom(b, t + m.spb * 2.5, 82, { peak: 0.2, tau: 0.6 });
        // 第三小节叠一个 A 与 Bb 的小二度：不详，但音量低到只是“有点不对”
        if (i === 2) pad(b, t, [midi('A', 3), midi('A', 3) + 1, midi('E', 4)], bar * 1.4, { peak: 0.05, cutoff: 760, attack: 0.8 });
      }
    },
  },

  // 跑动：124 BPM 的脉冲电子，十六分琶音 + 八分低音，赶路时有推进感又不算进入战斗
  run: {
    bpm: 124, beats: 4, bars: 8,
    build(b, m) {
      const bar = m.beats * m.spb, half = m.spb / 2, step = m.spb / 4;
      const chords = [
        [midi('E', 3), midi('G', 3), midi('B', 3)],
        [midi('C', 3), midi('E', 3), midi('G', 3)],
        [midi('G', 3), midi('B', 3), midi('D', 4)],
        [midi('D', 3), midi('F', 3), midi('A', 3)],
      ];
      for (let i = 0; i < m.bars; i++) {
        const t = i * bar, ch = chords[i % 4];
        for (let k = 0; k < 4; k++) kick(b, t + k * m.spb, { peak: 0.7, f0: 110, f1: 46, tau: 0.13 });
        for (let k = 0; k < 8; k++) hat(b, t + k * half, { peak: k % 2 ? 0.06 : 0.1 });
        for (let k = 0; k < 8; k++) bass(b, t + k * half, hz(ch[0] - 12), half * 0.7, { peak: 0.2, cutoff: 520 });
        for (let k = 0; k < 16; k++) pluck(b, t + k * step, hz(ch[k % 3] + 12), { peak: 0.055, tau: 0.09 });
      }
    },
  },

  // 交火：游击作战的紧绷感。3-3-2 的通鼓循环铺在四拍上，低音固定在一个音上来回蹭
  combat: {
    bpm: 128, beats: 4, bars: 8,
    build(b, m) {
      const bar = m.beats * m.spb, eighth = m.spb / 2;
      const root = midi('E', 2);
      for (let i = 0; i < m.bars; i++) {
        const t = i * bar;
        [0, 3, 6].forEach((k, j) => tom(b, t + k * eighth, 152 - j * 14, { peak: 0.4, tau: 0.18 }));
        tom(b, t + 4 * eighth, 128, { peak: 0.48, tau: 0.22 });
        kick(b, t, { peak: 0.82, f0: 124, f1: 44 });
        kick(b, t + 2 * m.spb, { peak: 0.76, f0: 120, f1: 44 });
        snare(b, t + m.spb, { peak: 0.28 });
        snare(b, t + 3 * m.spb, { peak: 0.32 });
        hat(b, t + 7 * eighth, { peak: 0.08 });
        for (let k = 0; k < 8; k++) {
          const oct = k === 3 || k === 7 ? 3 : 0;
          bass(b, t + k * eighth, hz(root + oct), eighth * 0.75, { peak: 0.24, cutoff: 380, drive: true });
        }
      }
    },
  },

  // 压场：140 BPM 的大鼓推进，每拍一下太鼓，十六分通鼓填缝，失真低音顶在最前面
  combatHigh: {
    bpm: 140, beats: 4, bars: 8,
    build(b, m) {
      const bar = m.beats * m.spb, sixteenth = m.spb / 4;
      const root = midi('E', 2);
      for (let i = 0; i < m.bars; i++) {
        const t = i * bar;
        for (let k = 0; k < 4; k++) taiko(b, t + k * m.spb, 78, { peak: 0.88 });
        for (let k = 0; k < 16; k++) {
          if (k % 4 === 0) continue; // 正拍留给太鼓
          tom(b, t + k * sixteenth, 120 + (k % 3) * 22, { peak: 0.16, tau: 0.11 });
        }
        snare(b, t + m.spb * 1.5, { peak: 0.22 });
        snare(b, t + m.spb * 3.5, { peak: 0.26 });
        for (let k = 0; k < 8; k++) bass(b, t + k * m.spb / 2, hz(root), m.spb * 0.3, { peak: 0.28, cutoff: 320, drive: true });
      }
    },
  },

  // 低血量：三拍子的华尔兹，强-弱-弱全砸在失真低音上，高音偶尔插一下不协和的音
  critical: {
    bpm: 148, beats: 3, bars: 8,
    build(b, m) {
      const bar = m.beats * m.spb;
      const root = midi('D', 2);
      for (let i = 0; i < m.bars; i++) {
        const t = i * bar;
        taiko(b, t, 74, { peak: 0.92 });
        hat(b, t + m.spb, { peak: 0.11, tau: 0.06 });
        hat(b, t + 2 * m.spb, { peak: 0.08, tau: 0.06 });
        for (let k = 0; k < 3; k++) {
          bass(b, t + k * m.spb, hz(root + (k === 2 ? 5 : 0)), m.spb * 0.66, { peak: 0.28, cutoff: 300, drive: true });
        }
        if (i % 2 === 1) pluck(b, t + m.spb * 1.5, hz(root + 13), { peak: 0.09, tau: 0.8, type: 'square' });
      }
    },
  },
};

// 撤离沿用压场那一首（同一份 buffer，不重复渲染）
export const MUSIC = { ...TRACKS, extract: TRACKS.combatHigh };

// 离线渲染一首：多渲染 TAIL 秒的余响，再把超出的部分折回开头，循环接点就听不出接缝
async function bakeTrack(engine, def) {
  const sr = engine.ctx.sampleRate, spb = 60 / def.bpm;
  const len = def.bars * def.beats * spb;
  const off = new OfflineAudioContext(2, Math.ceil((len + TAIL) * sr), sr);
  const b = new Builder(off, engine.res, off.destination, 0, {});
  def.build(b, { spb, bars: def.bars, beats: def.beats, len });
  const raw = await off.startRendering();
  const loopLen = Math.round(len * sr);
  const out = engine.ctx.createBuffer(2, loopLen, sr);
  for (let c = 0; c < 2; c++) {
    const src = raw.getChannelData(c), dst = out.getChannelData(c);
    dst.set(src.subarray(0, loopLen));
    for (let i = loopLen; i < src.length; i++) dst[i - loopLen] += src[i];
  }
  normalize(out);
  return out;
}

// 各层响度对齐：按 RMS 归一到同一个值，压场曲才不会比菜单曲突然响一大截；峰值留出余量交给总线压缩
function normalize(buf, targetRms = 0.1, peakMax = 0.9) {
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let sum = 0, peak = 0;
  for (let i = 0; i < L.length; i++) {
    const a = L[i], b = R[i];
    sum += a * a + b * b;
    peak = Math.max(peak, Math.abs(a), Math.abs(b));
  }
  const rms = Math.sqrt(sum / (L.length * 2));
  if (rms < 1e-6 || peak < 1e-6) return;
  const k = Math.min(targetRms / rms, peakMax / peak);
  for (let i = 0; i < L.length; i++) { L[i] *= k; R[i] *= k; }
}

export const musicMethods = {
  initMusic() {
    this.musicBank = new Map(); // 层名 → 循环 buffer
    this._musicWant = null;     // 想要的层；还没烤好就先记着
    this._musicCur = null;      // 正在响的层
    this._musicVoice = null;
    this._musicAt = 0;          // 上次真正换层的时刻
    this._musicBaking = null;
  },

  // unlock 之后调。七首在后台依次烤，不挡加载：哪一首先好，切到那一层时就能听上
  startMusic() {
    if (this._musicBaking || !this.ready || this.offline) return;
    this.bus.music.gain.value = MUSIC_GAIN;
    this._musicBaking = this._bakeMusic();
  },

  async _bakeMusic() {
    const done = new Set(); // extract 和 combatHigh 是同一份，只烤一次
    for (const [name, def] of Object.entries(MUSIC)) {
      if (done.has(def)) continue;
      done.add(def);
      try {
        const buf = await bakeTrack(this, def);
        for (const [n, d] of Object.entries(MUSIC)) if (d === def) this.musicBank.set(n, buf);
      } catch (err) {
        this._warn(`music:${name}`, `配乐 ${name} 没烤成`, err);
      }
      this._updateMusic();
    }
  },

  // 请求换层。曲子还没烤好就先记着，烤好那一刻自动接上
  setMusic(name, { fade = 1.8 } = {}) {
    if (!name || name === this._musicWant) return;
    this._musicWant = name;
    this._musicFade = fade;
    this._updateMusic();
  },

  _updateMusic() {
    if (!this.ready || !this._musicWant) return;
    const want = this._musicWant;
    if (want === this._musicCur) return;
    const buf = this.musicBank.get(want);
    if (!buf) return;
    const now = this.ctx.currentTime, fade = this._musicFade || 1.8;
    // 菜单进出不受限（玩家刚坐下就要听到东西），其余层之间按 HOLD 限一下频率
    const jump = want === 'menu' || this._musicCur === 'menu' || !this._musicCur;
    if (!jump && now - this._musicAt < HOLD) return;
    this._musicCur = want;
    this._musicAt = now;

    const old = this._musicVoice;
    if (old) {
      old.g.gain.cancelScheduledValues(now);
      old.g.gain.setTargetAtTime(0, now, fade / 3);
      old.src.stop(now + fade + 0.2);
      setTimeout(() => { old.src.disconnect(); old.g.disconnect(); }, (fade + 0.4) * 1000);
    }
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = buf;
    src.loop = true;
    g.gain.setValueAtTime(0, now);
    g.gain.setTargetAtTime(1, now, fade / 3);
    src.connect(g).connect(this.bus.music);
    src.start(now);
    this._musicVoice = { src, g, name: want };
  },
};
