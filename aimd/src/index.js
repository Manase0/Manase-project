#!/usr/bin/env node
// Terminal front end: owner unlock, a morning-style briefing, then chat.
import readline from "node:readline/promises";
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { getOwner, createOwner, verifyPassphrase } from "./owner.js";
import { createAgent } from "./agent.js";
import { load, dataDir } from "./store.js";
import { loadMemory } from "./tools.js";
import * as voice from "./voice.js";

const NAME = process.env.AIMD_NAME || "AIMD";
const TALK = process.argv.includes("--talk"); // hands-free: listen, answer aloud, listen again
const MIC = TALK || process.argv.includes("--mic"); // Enter on an empty line = speak
let speakReplies = TALK || process.argv.includes("--voice");
let talkMode = TALK;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const cyan = (s) => `\x1b[36m${s}\x1b[0m`;

let rl; // main prompt, created after unlock

// Ask one visible question with a short-lived readline (used before `rl` exists).
async function askOnce(prompt) {
  const tmp = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return await tmp.question(prompt); } finally { tmp.close(); }
}

// Read a line without echoing it (for the passphrase). Uses raw mode directly
// rather than readline internals, which change between Node versions.
function askHidden(prompt) {
  const stdin = process.stdin;
  if (!stdin.isTTY) return askOnce(prompt); // piped input: nothing to hide from
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let buf = "";
    stdin.setRawMode(true);
    stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          return resolve(buf);
        }
        if (ch === "\u0003") { process.stdout.write("\n"); process.exit(130); } // Ctrl+C
        if (ch === "\u007f" || ch === "\b") buf = buf.slice(0, -1);
        else if (ch >= " ") buf += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function confirm(question) {
  if (talkMode) await voice.speak("I need your approval on screen.");
  const a = await rl.question(`\n${cyan("?")} ${question} [y/N] `);
  return /^y(es)?$/i.test(a.trim());
}

function speak(text) {
  return speakReplies ? voice.speak(text) : Promise.resolve();
}

// Record one utterance and return its text ("" if nothing was said).
// With sox in hands-free mode recording stops when you stop talking;
// otherwise (or any time) pressing Enter stops it.
async function listen({ handsFree }) {
  const file = voice.tempWav();
  const rec = voice.startRecording(file, { autoStop: handsFree });
  const hint = rec.autoStop ? "listening… (stops when you pause; Enter = stop and type instead)" : "listening… press Enter when you're done";
  const ac = new AbortController();
  const enter = rl.question(`\n${dim(`🎙  ${hint} `)}`, { signal: ac.signal }).then(() => true, () => false);
  let pressedEnter = false;
  try {
    pressedEnter = await Promise.race([enter, rec.exited.then(() => false)]);
    if (pressedEnter) await rec.stop();
    else { ac.abort(); process.stdout.write("\n"); await rec.exited; }
    process.stdout.write(dim("transcribing…"));
    const text = (await voice.transcribe(file)).trim();
    process.stdout.write("\r\x1b[K");
    return { text, pressedEnter };
  } catch (err) {
    ac.abort();
    await rec.stop().catch(() => {});
    throw err;
  } finally {
    fs.rm(file, { force: true }, () => {});
  }
}

async function unlock() {
  let owner = getOwner();
  if (!owner) {
    console.log(`${NAME}: first-time setup. This binds me to you alone.\n`);
    const name = (await askOnce("Your name: ")).trim() || "Owner";
    const title = (await askOnce('How should I address you? (e.g. "sir", "boss", your first name): ')).trim() || name;
    let pass;
    while (true) {
      pass = await askHidden("Choose a passphrase (8+ chars): ");
      if (pass.length < 8) { console.log("Too short."); continue; }
      if ((await askHidden("Repeat passphrase: ")) === pass) break;
      console.log("They didn't match. Again.");
    }
    owner = createOwner({ name, title, passphrase: pass });
    console.log(dim(`Owner profile saved in ${dataDir()}`));
    return owner;
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (verifyPassphrase(await askHidden("Passphrase: "), owner)) return owner;
    console.log("Not recognised.");
  }
  console.log(`${NAME}: Three failed attempts. Shutting down.`);
  process.exit(1);
}

function briefing(owner) {
  const now = new Date();
  const hour = now.getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const open = load("tasks", []).filter((t) => !t.done);
  const endOfToday = new Date(now); endOfToday.setHours(23, 59, 59, 999);
  const overdue = open.filter((t) => t.due && new Date(t.due) < now);
  const today = open.filter((t) => t.due && new Date(t.due) >= now && new Date(t.due) <= endOfToday);
  const lines = [`${greet}, ${owner.title}. It's ${now.toLocaleString()}.`];
  if (overdue.length) lines.push(`Overdue: ${overdue.map((t) => `#${t.id} ${t.text}`).join("; ")}.`);
  if (today.length) lines.push(`Due today: ${today.map((t) => `#${t.id} ${t.text}`).join("; ")}.`);
  if (!overdue.length && !today.length) lines.push(open.length ? `${open.length} open task(s), nothing due today.` : "Your task list is clear.");
  const text = lines.join(" ");
  console.log(`\n${cyan(NAME + ":")} ${text}`);
  return speak(text);
}

const HELP = `Commands: /v (speak once)  /talk (hands-free)  /effort [level]  /tasks  /memory  /help  /exit
Flags: --voice (read replies aloud)  --mic (Enter on an empty line = speak)  --talk (hands-free conversation)
In hands-free mode say "stop listening", or press Enter without speaking, to go back to typing.`;

async function main() {
  const owner = await unlock();
  rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (MIC) {
    // Load the speech model while the briefing plays, so the first reply is quick.
    voice.warmUpTranscriber().catch((err) => console.log(`\n${dim("Voice input unavailable: " + err.message)}`));
  }
  const briefingSpoken = briefing(owner);
  console.log(dim(HELP));

  let reply = "";
  const agent = createAgent({
    owner,
    assistantName: NAME,
    confirm,
    onText: (t) => { reply += t; process.stdout.write(t); },
    onActivity: (tool) => {
      const label = { web_search: "searching the web", web_fetch: "reading a page", code_execution: "running code" }[tool] || tool;
      process.stdout.write(dim(` [${label}…] `));
    },
  });

  let quietMisses = 0;
  if (talkMode) await briefingSpoken; // don't let the mic hear the briefing
  while (true) {
    let input;
    let spoken = false;

    if (talkMode) {
      try {
        const heard = await listen({ handsFree: true });
        if (!heard.text) {
          // Enter with nothing said = "let me type"; repeated noise-only captures also drop out.
          if (heard.pressedEnter || ++quietMisses >= 3) {
            talkMode = false;
            quietMisses = 0;
            console.log(dim("Back to typing. /talk to resume."));
          }
          continue;
        }
        quietMisses = 0;
        if (/^\W*(stop listening|stop talking)\b/i.test(heard.text)) {
          talkMode = false;
          console.log(dim("Back to typing. /talk to resume."));
          continue;
        }
        input = heard.text;
        spoken = true;
      } catch (err) {
        console.log(`\n${err.message}`);
        talkMode = false;
        continue;
      }
    } else {
      try {
        input = (await rl.question(`\n${owner.title} › `)).trim();
      } catch { break; } // Ctrl+D / closed input
      if (input === "/talk") { talkMode = true; speakReplies = true; continue; }
      if (input === "/v" || (input === "" && MIC)) {
        try {
          input = (await listen({ handsFree: false })).text;
        } catch (err) {
          console.log(`\n${err.message}`);
          continue;
        }
        if (!input) { console.log(dim("I didn't catch anything.")); continue; }
        spoken = true;
      }
    }

    if (!input) continue;
    if (spoken) console.log(`${owner.title} ${dim("(voice)")} › ${input}`);
    if (input === "/exit" || input === "/quit") break;
    if (input === "/help") { console.log(HELP); continue; }
    if (input === "/effort" || input.startsWith("/effort ")) {
      const level = input.split(/\s+/)[1];
      if (level) {
        try { agent.setEffort(level); } catch (err) { console.log(err.message); continue; }
      }
      console.log(`Thinking effort: ${agent.effort}  (low · medium · high · xhigh · max; higher = deeper, slower, costlier)`);
      continue;
    }
    if (input === "/tasks") { console.log(JSON.stringify(load("tasks", []).filter((t) => !t.done), null, 2)); continue; }
    if (input === "/memory") { console.log(loadMemory().map((m) => `#${m.id} ${m.fact}`).join("\n") || "(empty)"); continue; }

    process.stdout.write(`\n${cyan(NAME + ":")} `);
    reply = "";
    try {
      await agent.ask(spoken ? `[voice] ${input}` : input);
      // In hands-free mode wait for speech to finish, or the mic would hear AIMD.
      if (talkMode) await speak(reply);
      else speak(reply);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        console.log("\nI can't reach my model: no valid credentials. Run `ant auth login` or set ANTHROPIC_API_KEY.");
      } else if (err instanceof Anthropic.RateLimitError) {
        console.log("\nRate limited. Give me a moment and try again.");
      } else if (err instanceof Anthropic.APIError) {
        console.log(`\nAPI error ${err.status}: ${err.message}`);
      } else {
        console.log(`\nSomething went wrong: ${err.message}`);
      }
    }
  }
  console.log(`\n${NAME}: Standing by, ${owner.title}.`);
  rl.close();
  voice.shutdownVoice();
}

main();
