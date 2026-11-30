// Small synthesized sound effects (no audio files to download on slow Wi-Fi).
let ctx: AudioContext | null = null;
function ac() {
  ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  return ctx;
}
export function playStamp() {
  try {
    const a = ac(); const t = a.currentTime;
    const buf = a.createBuffer(1, a.sampleRate * 0.25, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6);
    const src = a.createBufferSource(); src.buffer = buf;
    const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = a.createGain(); g.gain.setValueAtTime(1.2, t);
    src.connect(f).connect(g).connect(a.destination); src.start(t);
    const o = a.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.15);
    const og = a.createGain(); og.gain.setValueAtTime(0.8, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(og).connect(a.destination); o.start(t); o.stop(t + 0.2);
  } catch { /* audio not available */ }
}
export function playChime(good = true) {
  try {
    const a = ac(); const t = a.currentTime;
    const notes = good ? [659, 988] : [330, 262];
    notes.forEach((n, i) => {
      const o = a.createOscillator(); o.type = 'sine'; o.frequency.value = n;
      const g = a.createGain(); g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.12 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.35);
      o.connect(g).connect(a.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.4);
    });
  } catch { /* audio not available */ }
}
