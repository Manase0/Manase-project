// Tools AIMD can use. Each one has a JSON schema (sent to the model) and a
// zod schema (used to validate what the model actually sent before running it).
// Anything that touches your machine beyond AIMD's own data folder
// (running commands, reading files) asks you for a yes/no first.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { load, save } from "./store.js";

const MAX_OUTPUT = 12_000;
const clip = (s) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n…[truncated ${s.length - MAX_OUTPUT} chars]` : s);
const nextId = (items) => items.reduce((m, i) => Math.max(m, i.id), 0) + 1;

// ---- memory (long-term facts about the owner) ----
export function loadMemory() {
  return load("memory", []);
}

// ---- definitions ----
const defs = [
  {
    name: "remember",
    description:
      "Store a durable fact about the owner (preferences, people, projects, routines). Use when the owner tells you something worth knowing next time, or explicitly asks you to remember. Do not store secrets such as passwords or PINs.",
    schema: z.object({ fact: z.string().min(1) }),
    properties: { fact: { type: "string", description: "One self-contained fact, written in third person." } },
    required: ["fact"],
    run({ fact }) {
      const mem = loadMemory();
      const item = { id: nextId(mem), fact, at: new Date().toISOString() };
      mem.push(item);
      save("memory", mem);
      return `Stored memory #${item.id}.`;
    },
  },
  {
    name: "forget",
    description: "Delete a stored memory by its id (ids are listed in the system prompt).",
    schema: z.object({ id: z.number().int() }),
    properties: { id: { type: "integer" } },
    required: ["id"],
    run({ id }) {
      const mem = loadMemory();
      const kept = mem.filter((m) => m.id !== id);
      if (kept.length === mem.length) return `No memory #${id}.`;
      save("memory", kept);
      return `Forgot memory #${id}.`;
    },
  },
  {
    name: "now",
    description: "Get the current local date, time, weekday and timezone.",
    schema: z.object({}),
    properties: {},
    required: [],
    run() {
      const d = new Date();
      return JSON.stringify({
        iso: d.toISOString(),
        local: d.toLocaleString(),
        weekday: d.toLocaleDateString(undefined, { weekday: "long" }),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    },
  },
  {
    name: "add_task",
    description: "Add a task or reminder to the owner's list, optionally with a due date/time.",
    schema: z.object({ text: z.string().min(1), due: z.string().optional() }),
    properties: {
      text: { type: "string" },
      due: { type: "string", description: "ISO 8601 date or date-time in the owner's local time, e.g. 2026-12-20 or 2026-12-20T09:00. Call `now` first if you need today's date." },
    },
    required: ["text"],
    run({ text, due }) {
      if (due && Number.isNaN(Date.parse(due))) return `Invalid due date "${due}". Use ISO 8601.`;
      const tasks = load("tasks", []);
      const task = { id: nextId(tasks), text, due: due ?? null, done: false, createdAt: new Date().toISOString() };
      tasks.push(task);
      save("tasks", tasks);
      return `Added task #${task.id}${due ? ` due ${due}` : ""}.`;
    },
  },
  {
    name: "list_tasks",
    description: "List the owner's tasks. By default only open tasks.",
    schema: z.object({ include_done: z.boolean().optional() }),
    properties: { include_done: { type: "boolean" } },
    required: [],
    run({ include_done }) {
      const tasks = load("tasks", []).filter((t) => include_done || !t.done);
      return tasks.length ? JSON.stringify(tasks) : "No tasks.";
    },
  },
  {
    name: "complete_task",
    description: "Mark a task done by id.",
    schema: z.object({ id: z.number().int() }),
    properties: { id: { type: "integer" } },
    required: ["id"],
    run({ id }) {
      const tasks = load("tasks", []);
      const t = tasks.find((x) => x.id === id);
      if (!t) return `No task #${id}.`;
      t.done = true;
      t.doneAt = new Date().toISOString();
      save("tasks", tasks);
      return `Task #${id} done.`;
    },
  },
  {
    name: "add_note",
    description: "Save a free-form note (ideas, meeting notes, snippets).",
    schema: z.object({ text: z.string().min(1), tags: z.array(z.string()).optional() }),
    properties: { text: { type: "string" }, tags: { type: "array", items: { type: "string" } } },
    required: ["text"],
    run({ text, tags }) {
      const notes = load("notes", []);
      const note = { id: nextId(notes), text, tags: tags ?? [], at: new Date().toISOString() };
      notes.push(note);
      save("notes", notes);
      return `Saved note #${note.id}.`;
    },
  },
  {
    name: "search_notes",
    description: "Search saved notes by case-insensitive keyword (matches text and tags). Empty query returns the 20 most recent.",
    schema: z.object({ query: z.string() }),
    properties: { query: { type: "string" } },
    required: ["query"],
    run({ query }) {
      const q = query.toLowerCase();
      const notes = load("notes", []);
      const hits = q ? notes.filter((n) => n.text.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q))) : notes;
      return hits.length ? JSON.stringify(hits.slice(-20)) : "No matching notes.";
    },
  },
  {
    name: "run_command",
    description:
      "Run a shell command on the owner's computer (bash on macOS/Linux, cmd on Windows). The owner must approve every command before it runs. Prefer read-only commands; explain what a command does before proposing anything that changes or deletes data.",
    schema: z.object({ command: z.string().min(1), reason: z.string().min(1) }),
    properties: {
      command: { type: "string" },
      reason: { type: "string", description: "One short sentence, shown to the owner, saying why." },
    },
    required: ["command", "reason"],
    async run({ command, reason }, ctx) {
      const ok = await ctx.confirm(`Run this command?\n  ${command}\n  (${reason})`);
      if (!ok) return "The owner declined to run this command.";
      const [shell, flag] = process.platform === "win32" ? ["cmd.exe", "/c"] : ["bash", "-c"];
      return new Promise((resolve) => {
        execFile(shell, [flag, command], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024, cwd: os.homedir() }, (err, stdout, stderr) => {
          const code = err ? (err.code ?? "error") : 0;
          resolve(clip(`exit: ${code}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`));
        });
      });
    },
  },
  {
    name: "read_file",
    description: "Read a text file from the owner's computer. The owner must approve each read. Paths may start with ~.",
    schema: z.object({ path: z.string().min(1) }),
    properties: { path: { type: "string" } },
    required: ["path"],
    async run({ path: p }, ctx) {
      const full = path.resolve(p.replace(/^~(?=$|[\\/])/, os.homedir()));
      const ok = await ctx.confirm(`Let AIMD read ${full}? (its contents are sent to the model)`);
      if (!ok) return "The owner declined this file read.";
      try {
        return clip(fs.readFileSync(full, "utf8"));
      } catch (err) {
        return `Could not read file: ${err.message}`;
      }
    },
  },
];

const byName = new Map(defs.map((d) => [d.name, d]));

// Tool definitions sent to the API. eager_input_streaming lets long inputs
// stream as they are generated; we validate every input ourselves below.
export const clientTools = defs.map((d) => ({
  name: d.name,
  description: d.description,
  eager_input_streaming: true,
  input_schema: { type: "object", properties: d.properties, required: d.required, additionalProperties: false },
}));

// Anthropic-hosted tools: run on Anthropic's side, no local code needed.
export const serverTools = [
  { type: "web_search_20260318", name: "web_search", max_uses: 8 },
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 8 },
  // Sandboxed Python/bash on Anthropic's servers (not your computer): lets
  // AIMD run code, check maths and analyse data instead of guessing.
  { type: "code_execution_20260521", name: "code_execution" },
];

export async function runTool(block, ctx) {
  const def = byName.get(block.name);
  if (!def) return { content: `Unknown tool ${block.name}`, is_error: true };
  const parsed = def.schema.safeParse(block.input);
  if (!parsed.success) {
    // Input may be truncated or malformed; hand it back so the model retries.
    return { content: JSON.stringify({ INVALID_JSON: JSON.stringify(block.input), error: parsed.error.message }), is_error: true };
  }
  try {
    return { content: String(await def.run(parsed.data, ctx)) };
  } catch (err) {
    return { content: `Tool failed: ${err.message}`, is_error: true };
  }
}
