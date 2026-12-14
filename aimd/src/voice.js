// Voice: microphone recording, local speech-to-text, and text-to-speech.
//
// Recording uses whichever is installed: sox (`rec`, can stop by itself when
// you stop talking) or ffmpeg (stops when you press Enter).
// Transcription runs on your machine (faster-whisper or whisper.cpp), so
// your audio is never uploaded; only the resulting text goes to the model.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === "win32";
const MAC = process.platform === "darwin";

function onPath(cmd) {
  return spawnSync(WIN ? "where" : "which", [cmd], { stdio: "ignore" }).status === 0;
}
const shellQuote = (s) => (WIN ? `"${s}"` : `'${s.replace(/'/g, "'\\''")}'`);

// ---------- recording ----------

const FORMAT = ["-c", "1", "-r", "16000", "-b", "16"]; // 16 kHz mono, what Whisper wants
function silenceEffect() {
  const level = process.env.AIMD_SILENCE_LEVEL || "2%"; // raise in noisy rooms
  const pause = process.env.AIMD_SILENCE_SECONDS || "1.5"; // pause length that ends a sentence
  // Start when sound rises above `level`, stop after `pause` seconds below it.
  return ["silence", "1", "0.1", level, "1", pause, level];
}

let recorderCache;
export function detectRecorder() {
  if (recorderCache !== undefined) return recorderCache;
  const custom = process.env.AIMD_REC_CMD; // e.g. "arecord -f S16_LE -r 16000 -c 1 {out}"
  if (custom) {
    recorderCache = { name: "custom", template: custom, autoStop: false };
  } else if (WIN && onPath("sox")) {
    recorderCache = { name: "sox", cmd: "sox", autoStop: true, args: (out, s) => ["-q", "-t", "waveaudio", "default", ...FORMAT, out, ...(s ? silenceEffect() : [])] };
  } else if (!WIN && onPath("rec")) {
    recorderCache = { name: "sox", cmd: "rec", autoStop: true, args: (out, s) => ["-q", ...FORMAT, out, ...(s ? silenceEffect() : [])] };
  } else if (!WIN && onPath("ffmpeg")) {
    const input = MAC ? ["-f", "avfoundation", "-i", ":0"] : ["-f", "pulse", "-i", "default"];
    recorderCache = { name: "ffmpeg", cmd: "ffmpeg", autoStop: false, args: (out) => ["-loglevel", "error", ...input, "-ac", "1", "-ar", "16000", "-y", out] };
  } else {
    recorderCache = null;
  }
  return recorderCache;
}

/**
 * Start recording to `file`. Returns { exited, stop }:
 *  - exited resolves when the recorder stops by itself (silence detection, max length)
 *  - stop() ends the recording now and resolves once the file is complete
 */
export function startRecording(file, { autoStop = false, maxSeconds = Number(process.env.AIMD_MAX_LISTEN) || 60 } = {}) {
  const rec = detectRecorder();
  if (!rec) throw new Error(missingRecorderHelp());

  const p = rec.template
    ? spawn(rec.template.replaceAll("{out}", shellQuote(file)), { shell: true, detached: !WIN, stdio: ["pipe", "ignore", "pipe"] })
    : spawn(rec.cmd, rec.args(file, autoStop && rec.autoStop), { stdio: ["pipe", "ignore", "pipe"] });

  let stderr = "";
  p.stderr.on("data", (d) => { stderr += d; });
  p.stdin.on("error", () => {}); // recorder may exit before we write to it
  const closed = new Promise((resolve) => {
    p.on("error", (error) => resolve({ error }));
    p.on("close", (code) => resolve({ code }));
  });

  const interrupt = () => {
    if (p.exitCode !== null || p.signalCode !== null) return;
    if (rec.name === "ffmpeg") p.stdin.write("q"); // ffmpeg finalises the file on "q"
    else if (rec.template && !WIN) { try { process.kill(-p.pid, "SIGINT"); } catch { /* already gone */ } }
    else p.kill("SIGINT"); // sox writes a valid WAV header on SIGINT
  };
  const timer = setTimeout(interrupt, maxSeconds * 1000);

  const exited = closed.then((r) => {
    clearTimeout(timer);
    if (r.error) throw new Error(`Could not start ${rec.name}: ${r.error.message}`);
    if (!fs.existsSync(file) || fs.statSync(file).size <= 44) {
      throw new Error(`No audio was recorded by ${rec.name}. ${stderr.trim().slice(-300) || "Check that a microphone is connected and the terminal has microphone permission."}`);
    }
  });
  exited.catch(() => {}); // the caller awaits it; this only prevents an unhandled-rejection crash

  return { exited, stop: () => { interrupt(); return exited; }, recorder: rec.name, autoStop: autoStop && rec.autoStop };
}

function missingRecorderHelp() {
  return [
    "No audio recorder found. Install one:",
    MAC ? "  brew install sox" : WIN ? "  https://sourceforge.net/projects/sox/ (add it to PATH)" : "  sudo apt install sox     (or your distro's sox package)",
    "or set AIMD_REC_CMD, e.g. \"arecord -f S16_LE -r 16000 -c 1 {out}\".",
  ].join("\n");
}

// ---------- speech-to-text ----------

let worker; // long-running faster-whisper process

function startWorker() {
  const python = process.env.AIMD_PYTHON || (WIN ? "python" : "python3");
  const p = spawn(python, [path.join(here, "..", "stt", "transcribe.py")], { stdio: ["pipe", "pipe", "pipe"] });
  const lines = readline.createInterface({ input: p.stdout });
  const waiting = [];
  let stderr = "";
  let dead = null;
  p.stderr.on("data", (d) => { stderr = (stderr + d).slice(-2000); });

  const fail = (msg) => {
    dead = new Error(msg);
    while (waiting.length) waiting.shift().reject(dead);
  };
  p.on("error", (e) => fail(`Could not start ${python}: ${e.message}. Install Python 3, or set AIMD_PYTHON.`));
  p.on("close", (code) => fail(dead?.message || `Speech worker exited (code ${code}). ${stderr.trim().split("\n").slice(-3).join(" ")}`));
  lines.on("line", (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; } // ignore library noise
    const w = waiting.shift();
    if (!w) return;
    if (msg.error) w.reject(new Error(msg.error));
    else w.resolve(msg);
  });

  const next = () => (dead ? Promise.reject(dead) : new Promise((resolve, reject) => waiting.push({ resolve, reject })));
  const ready = next(); // first line is {"ready": true}
  ready.catch(() => {});
  return {
    ready,
    async transcribe(file) {
      await ready;
      const reply = next();
      p.stdin.write(file + "\n");
      return (await reply).text;
    },
    get dead() { return dead !== null; },
    close: () => p.kill(),
  };
}

function runForText(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
    let out = "", err = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`Transcriber failed (${code}): ${err.trim().slice(-300)}`))));
  });
}

export function transcriberName() {
  if (process.env.AIMD_STT_CMD) return "custom";
  if (process.env.AIMD_WHISPER_MODEL && onPath("whisper-cli")) return "whisper.cpp";
  return "faster-whisper";
}

/** Load the speech model ahead of time so the first utterance isn't slow. */
export function warmUpTranscriber() {
  if (transcriberName() !== "faster-whisper") return Promise.resolve();
  worker ??= startWorker();
  return worker.ready;
}

export async function transcribe(file) {
  const kind = transcriberName();
  if (kind === "custom") {
    // e.g. AIMD_STT_CMD="my-stt {file}"; must print the text to stdout
    return runForText(process.env.AIMD_STT_CMD.replaceAll("{file}", shellQuote(file)), [], { shell: true });
  }
  if (kind === "whisper.cpp") {
    const lang = process.env.AIMD_STT_LANG || "auto";
    const text = await runForText("whisper-cli", ["-m", process.env.AIMD_WHISPER_MODEL, "-f", file, "-nt", "-np", "-l", lang]);
    return text.replace(/\s+/g, " ").trim();
  }
  worker ??= startWorker();
  try {
    return await worker.transcribe(file);
  } catch (err) {
    // One bad file keeps the worker; a crashed worker is replaced next time.
    if (worker?.dead) worker = undefined;
    throw err;
  }
}

export function shutdownVoice() {
  worker?.close();
  worker = undefined;
}

/** A fresh temp path for one recording. */
export function tempWav() {
  return path.join(os.tmpdir(), `aimd-${process.pid}-${Date.now()}.wav`);
}

// ---------- text-to-speech ----------

/** Speak text aloud; resolves when speech has finished (or immediately if no TTS engine). */
export function speak(text) {
  const clean = text
    .replace(/```[\s\S]*?```/g, " (code shown on screen) ")
    .replace(/https?:\/\/\S+/g, " (link on screen) ")
    .replace(/[*_`#>|]/g, "")
    .replace(/\bAIMD\b/g, "A I M D") // spell the name out, or engines say "aimed"
    .trim();
  if (!clean) return Promise.resolve();
  const [cmd, args] = MAC ? ["say", []]
    : WIN ? ["powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak([Console]::In.ReadToEnd())"]]
    : ["espeak", ["--stdin"]];
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "ignore", "ignore"] });
    p.on("error", resolve); // no TTS engine installed: stay silent
    p.on("close", resolve);
    p.stdin.on("error", () => {});
    p.stdin.end(clean); // text goes in on stdin for all three engines
  });
}
