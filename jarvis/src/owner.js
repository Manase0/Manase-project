// Single-owner lock. The first run asks for your name and a passphrase; every
// later run must present that passphrase before Jarvis will answer.
// The passphrase is stored only as a salted scrypt hash.
import crypto from "node:crypto";
import { load, save } from "./store.js";

const KEYLEN = 64;

export function hashPassphrase(passphrase, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(passphrase, salt, KEYLEN).toString("hex");
  return { salt, hash };
}

export function verifyPassphrase(passphrase, record) {
  const { hash } = hashPassphrase(passphrase, record.salt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(record.hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function getOwner() {
  return load("owner", null);
}

export function createOwner({ name, title, passphrase }) {
  if (passphrase.length < 8) throw new Error("Passphrase must be at least 8 characters.");
  const owner = { name, title, ...hashPassphrase(passphrase), createdAt: new Date().toISOString() };
  save("owner", owner);
  return owner;
}
