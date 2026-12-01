// Sound for WILDROOT: tiny synthesized blips through WebAudio, no audio files.
// Everything is lazy (the AudioContext only starts on the first user gesture),
// and every call is a no-op outside a browser, so Node can import this safely.

let ctx = null;
let muted = false;

function audio() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq, dur, type, vol, slideTo) {
  const ac = audio();
  if (!ac || muted) return;
  try {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
    gain.gain.setValueAtTime(vol || 0.12, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur);
  } catch {
    // Sound is garnish; a failure here must never break the game.
  }
}

function noiseBurst(dur, vol, low) {
  const ac = audio();
  if (!ac || muted) return;
  try {
    const len = Math.floor(ac.sampleRate * dur);
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = low || 1200;
    const gain = ac.createGain();
    gain.gain.value = vol || 0.15;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start();
  } catch {
    // Sound is garnish.
  }
}

// Named game moments. Each is one or two short tones, never a file.
export function playSound(name) {
  switch (name) {
    case 'chop': tone(180, 0.09, 'triangle', 0.16, 90); noiseBurst(0.06, 0.1, 900); break;
    case 'pickup': tone(660, 0.1, 'sine', 0.12, 990); break;
    case 'craft': tone(440, 0.08, 'square', 0.07); setTimeout(() => tone(660, 0.1, 'square', 0.07), 80); break;
    case 'hurt': tone(220, 0.18, 'sawtooth', 0.14, 110); break;
    case 'bite': tone(140, 0.15, 'sawtooth', 0.16, 70); break;
    case 'kill': tone(330, 0.12, 'triangle', 0.12, 165); break;
    case 'eat': tone(520, 0.08, 'sine', 0.1, 700); break;
    case 'fire': noiseBurst(0.35, 0.08, 600); tone(90, 0.3, 'sine', 0.08, 60); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.12), i * 130)); break;
    case 'lose': [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.1), i * 150)); break;
    case 'click': tone(800, 0.05, 'sine', 0.08); break;
    case 'wolf': tone(98, 0.7, 'sawtooth', 0.05, 130); break;
    case 'dawn': [392, 523].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'sine', 0.08), i * 120)); break;
    default: break;
  }
}

export function toggleMute() {
  muted = !muted;
  return muted;
}
