import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
process.env.JARVIS_REC_CMD = `node ${path.join(fixtures, "fake-recorder.js")} {out}`;
process.env.PYTHONPATH = fixtures; // stub faster_whisper module
const voice = await import("../src/voice.js");

test("recording stops on demand and leaves a WAV file", async () => {
  const file = voice.tempWav();
  const rec = voice.startRecording(file);
  await new Promise((r) => setTimeout(r, 300));
  await rec.stop();
  assert.ok(fs.statSync(file).size > 44);
  fs.rmSync(file);
});

test("recording that produces no audio reports a clear error", async () => {
  const saved = process.env.JARVIS_REC_CMD;
  process.env.JARVIS_REC_CMD = "true";
  const { detectRecorder } = await import(`../src/voice.js?fresh=${Date.now()}`);
  assert.equal(detectRecorder().name, "custom");
  const fresh = await import(`../src/voice.js?fresh=${Date.now()}`);
  const rec = fresh.startRecording(voice.tempWav());
  await assert.rejects(rec.exited, /No audio was recorded/);
  process.env.JARVIS_REC_CMD = saved;
});

test("faster-whisper worker: loads once, transcribes several files", async () => {
  await voice.warmUpTranscriber();
  for (const name of ["a.wav", "b.wav"]) {
    const file = path.join(fixtures, name);
    fs.writeFileSync(file, "x");
    assert.equal(await voice.transcribe(file), `heard ${name}`);
    fs.rmSync(file);
  }
  await assert.rejects(voice.transcribe("/nope/missing.wav"), /missing\.wav/);
  // the worker survives a failed file
  const ok = path.join(fixtures, "c.wav"); fs.writeFileSync(ok, "x");
  assert.equal(await voice.transcribe(ok), "heard c.wav");
  fs.rmSync(ok);
  voice.shutdownVoice();
});

test("custom STT command", async () => {
  process.env.JARVIS_STT_CMD = "echo hello jarvis";
  assert.equal(await voice.transcribe("/tmp/whatever.wav"), "hello jarvis");
  delete process.env.JARVIS_STT_CMD;
});

test("speak never throws without a TTS engine", async () => {
  await voice.speak("**hello** see https://example.com");
});
