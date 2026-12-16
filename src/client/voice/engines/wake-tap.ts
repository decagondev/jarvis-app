// The wake word's audio tap (S21): an AudioWorklet that turns the microphone into 16 kHz audio in 80 ms chunks
// and posts them straight to the wake word's Web Worker through a MessagePort, so the audio never passes through
// the page's main thread.

/** Averages the input down to `to` Hz (a box filter): exact for 48 kHz → 16 kHz, close enough for 44.1 kHz. */
export class Downsampler {
  ratio: number;
  t = 0;
  acc = 0;
  n = 0;
  constructor(from: number, to: number) {
    this.ratio = from / to;
  }
  process(input: Float32Array): Float32Array {
    if (this.ratio === 1) return input.slice();
    const out = new Float32Array(Math.ceil(input.length / this.ratio) + 1);
    let k = 0;
    for (let i = 0; i < input.length; i++) {
      this.acc += input[i];
      this.n++;
      this.t += 1;
      if (this.t >= this.ratio) {
        out[k++] = this.acc / this.n;
        this.t -= this.ratio;
        this.acc = 0;
        this.n = 0;
      }
    }
    return out.slice(0, k);
  }
}

export const WAKE_TAP_NAME = "jarvis-wake-tap";

/** The worklet module's source; the Downsampler above is inlined, so it is the code the tests check. */
export const WAKE_TAP_SOURCE = `
const Downsampler = (${Downsampler.toString()});
class WakeTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.out = null;
    this.ds = new Downsampler(sampleRate, 16000);
    this.buf = new Float32Array(1280);
    this.n = 0;
    this.port.onmessage = (e) => { this.out = e.data.port; };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && this.out) {
      const s = this.ds.process(ch);
      for (let i = 0; i < s.length; i++) {
        this.buf[this.n++] = s[i];
        if (this.n === 1280) {
          this.out.postMessage(this.buf, [this.buf.buffer]);
          this.buf = new Float32Array(1280);
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor(${JSON.stringify(WAKE_TAP_NAME)}, WakeTap);
`;
