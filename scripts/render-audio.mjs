#!/usr/bin/env node
// Writes the synthesised clips (src/audio/synth.js) as WAV files so they can be listened to and tuned
// outside the app:   node scripts/render-audio.mjs [out-dir]     (default ./audio-preview)
import fs from 'node:fs';
import path from 'node:path';
import { synthClip, SYNTH_CLIPS } from '../sources/Audio/synth.js';

const out = path.resolve(process.argv[2] ?? './audio-preview');
fs.mkdirSync(out, { recursive: true });
for (const name of SYNTH_CLIPS) {
  const { sampleRate, channels } = synthClip(name);
  const n = channels[0].length;
  const c = channels.length;
  const buf = Buffer.alloc(44 + n * c * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * c * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(c, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * c * 2, 28);
  buf.writeUInt16LE(c * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[k][i])) * 32767), 44 + (i * c + k) * 2);
  fs.writeFileSync(path.join(out, `${name}.wav`), buf);
  console.log(`${name}.wav  ${(n / sampleRate).toFixed(1)} s  ${c === 2 ? 'stereo' : 'mono'}  ${sampleRate} Hz`);
}
console.log(`Written to ${out}`);
