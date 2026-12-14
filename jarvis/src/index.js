#!/usr/bin/env node
// Terminal front end: owner unlock, a morning-style briefing, then chat.
import readline from "node:readline/promises";
import { spawn } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { getOwner, createOwner, verifyPassphrase } from "./owner.js";
import { createAgent } from "./agent.js";
import { load, dataDir } from "./store.js";
import { loadMemory } from "./tools.js";

const NAME = process.env.JARVIS_NAME || "Jarvis";
const VOICE = process.argv.includes("--voice");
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
  const a = await rl.question(`\n${cyan("?")} ${question} [y/N] `);
  return /^y(es)?$/i.test(a.trim());
}

function speak(text) {
  if (!VOICE || !text.trim()) return;
  const clean = text.replace(/[*_`#>]/g, "");
  const [cmd, args] =
    process.platform === "darwin" ? ["say", [clean]]
    : process.platform === "win32" ? ["powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak([Console]::In.ReadToEnd())"]]
    : ["espeak", [clean]];
  const p = spawn(cmd, args, { stdio: ["pipe", "ignore", "ignore"] });
  p.on("error", () => {}); // no TTS engine installed: stay silent
  if (process.platform === "win32") p.stdin.end(clean);
  else p.stdin.end();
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
  speak(text);
}

const HELP = `Commands: /tasks  /memory  /help  /exit   (anything else goes to ${NAME})
Start with --voice to hear replies (uses say / espeak / Windows speech).`;

async function main() {
  const owner = await unlock();
  rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  briefing(owner);
  console.log(dim(HELP));

  let reply = "";
  const agent = createAgent({
    owner,
    assistantName: NAME,
    confirm,
    onText: (t) => { reply += t; process.stdout.write(t); },
  });

  while (true) {
    let input;
    try {
      input = (await rl.question(`\n${owner.title} › `)).trim();
    } catch { break; } // Ctrl+D / closed input
    if (!input) continue;
    if (input === "/exit" || input === "/quit") break;
    if (input === "/help") { console.log(HELP); continue; }
    if (input === "/tasks") { console.log(JSON.stringify(load("tasks", []).filter((t) => !t.done), null, 2)); continue; }
    if (input === "/memory") { console.log(loadMemory().map((m) => `#${m.id} ${m.fact}`).join("\n") || "(empty)"); continue; }

    process.stdout.write(`\n${cyan(NAME + ":")} `);
    reply = "";
    try {
      await agent.ask(input);
      speak(reply);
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
}

main();
