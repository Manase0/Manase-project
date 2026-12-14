// Local JSON storage. Everything Jarvis knows about you lives in one folder on
// your machine (default ~/.jarvis, override with JARVIS_HOME). Nothing is
// synced anywhere except what is sent to the model during a conversation.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function dataDir() {
  const dir = process.env.JARVIS_HOME || path.join(os.homedir(), ".jarvis");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function load(name, fallback) {
  const file = path.join(dataDir(), `${name}.json`);
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return structuredClone(fallback);
    throw new Error(`Could not read ${file}: ${err.message}`);
  }
}

export function save(name, value) {
  const file = path.join(dataDir(), `${name}.json`);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file); // atomic replace so a crash can't corrupt the file
}
