import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.JARVIS_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-test-"));

const { createOwner, getOwner, verifyPassphrase } = await import("../src/owner.js");
const { runTool, clientTools, loadMemory } = await import("../src/tools.js");
const { systemPrompt } = await import("../src/agent.js");

const call = (name, input, confirm = async () => true) => runTool({ name, input }, { confirm });

test("owner passphrase is hashed and verified", () => {
  assert.throws(() => createOwner({ name: "A", title: "boss", passphrase: "short" }));
  createOwner({ name: "Manase", title: "boss", passphrase: "correct horse" });
  const owner = getOwner();
  assert.ok(!JSON.stringify(owner).includes("correct horse"));
  assert.equal(verifyPassphrase("correct horse", owner), true);
  assert.equal(verifyPassphrase("wrong horse", owner), false);
});

test("memory: remember, appear in system prompt, forget", async () => {
  await call("remember", { fact: "Prefers tea over coffee." });
  assert.equal(loadMemory().length, 1);
  const sys = systemPrompt(getOwner(), "Jarvis").map((b) => b.text).join("\n");
  assert.match(sys, /#1: Prefers tea/);
  assert.match(sys, /boss/);
  await call("forget", { id: 1 });
  assert.equal(loadMemory().length, 0);
});

test("tasks: add, reject bad date, complete", async () => {
  assert.match((await call("add_task", { text: "Call bank", due: "2026-12-20T09:00" })).content, /#1/);
  assert.match((await call("add_task", { text: "x", due: "next tuesday-ish" })).content, /Invalid due date/);
  await call("complete_task", { id: 1 });
  assert.equal((await call("list_tasks", {})).content, "No tasks.");
});

test("notes: add and search", async () => {
  await call("add_note", { text: "Idea: solar water pump", tags: ["farm"] });
  assert.match((await call("search_notes", { query: "FARM" })).content, /solar/);
});

test("invalid tool input is returned as an error, not run", async () => {
  const r = await call("add_task", { due: "2026-01-01" });
  assert.equal(r.is_error, true);
  assert.match(r.content, /INVALID_JSON/);
});

test("run_command does nothing without approval", async () => {
  const marker = path.join(process.env.JARVIS_HOME, "should-not-exist");
  const r = await call("run_command", { command: `touch ${marker}`, reason: "test" }, async () => false);
  assert.match(r.content, /declined/);
  assert.equal(fs.existsSync(marker), false);
});

test("run_command runs after approval", async () => {
  const r = await call("run_command", { command: "echo hello", reason: "test" });
  assert.match(r.content, /exit: 0[\s\S]*hello/);
});

test("tool schemas are strict objects", () => {
  for (const t of clientTools) assert.equal(t.input_schema.additionalProperties, false);
});
