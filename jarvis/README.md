# Jarvis: a personal, single-owner assistant

A terminal assistant in the spirit of the Iron Man AI: one owner, persistent memory, tasks, notes, live web search, and controlled access to your computer. Powered by Claude (`claude-opus-5-5`).

## What it can do
- **Serve only you.** First run asks for your name, how to address you, and a passphrase (stored as a salted scrypt hash). Every later session needs it, and three wrong attempts shut it down.
- **Remember you.** It saves facts you tell it ("I prefer meetings after 10am") to `~/.jarvis/memory.json` and loads them into every conversation. `/memory` lists them; ask it to forget one.
- **Briefing on launch.** Greets you with what's overdue and due today. This is computed locally, with no API call.
- **Tasks and notes.** "Remind me to pay rent on the 28th", "note: idea for the shop…", "what's on my list?"
- **Web search and fetch** for anything current (news, prices, docs).
- **Your computer, with your permission.** It can run shell commands and read files, but asks **y/N every time**, showing the exact command.
- **Voice output** (optional): `--voice` speaks replies through `say` (macOS), `espeak` (Linux) or Windows speech.

## Setup
```bash
cd jarvis
npm install
ant auth login        # or: export ANTHROPIC_API_KEY=sk-ant-...
npm start             # or: node src/index.js --voice
```
Sign in with `ant auth login` (Claude Console account, browser sign-in), or create an API key in the Claude Console. API usage is billed per token. It is separate from a claude.ai subscription.

Settings (environment variables): `JARVIS_NAME` (default `Jarvis`), `JARVIS_MODEL` (default `claude-opus-5-5`), `JARVIS_EFFORT` (`low`…`max`, default `medium`; use `low` for snappier, cheaper replies), `JARVIS_HOME` (data folder, default `~/.jarvis`).

## Honest limits
- **"Solely serves me" means the local passphrase plus your own API key.** Anyone with your unlocked computer account can still read `~/.jarvis/*.json` (memory, tasks and notes are plain JSON with 0600 permissions, not encrypted). Use full-disk encryption and lock your screen.
- **Your conversations go to Anthropic's API** to be processed. Don't feed it things you wouldn't send to a cloud service.
- **No speech input, no wake word, no always-on listening.** You type, and it can talk back. Speech-to-text needs either a cloud STT service or a local model like Whisper. That's the natural next step.
- **Reminders only fire when Jarvis is open** (shown in the launch briefing). Push notifications need a background service.
- Memory is a flat list placed in the prompt. It's fine for hundreds of facts. For thousands it would need search instead.
- Conversation history lasts one session. Only memory, tasks and notes persist.

## Structure
- `src/index.js`: terminal UI, owner unlock, briefing, voice
- `src/agent.js`: the Claude conversation and tool loop, and the persona and system prompt
- `src/tools.js`: tools (memory, tasks, notes, approved shell and file access) plus web search and fetch
- `src/owner.js`: passphrase hashing and verification
- `src/store.js`: local JSON storage
- `test/`: `npm test`
