# AIMD: a personal, single-owner assistant

A terminal assistant in the spirit of the Iron Man AI: one owner, persistent memory, tasks, notes, live web search, and controlled access to your computer. Powered by Claude (`claude-opus-5-5`).

## What it can do
- **Serve only you.** First run asks for your name, how to address you, and a passphrase (stored as a salted scrypt hash). Every later session needs it, and three wrong attempts shut it down.
- **Remember you.** It saves facts you tell it ("I prefer meetings after 10am") to `~/.aimd/memory.json` and loads them into every conversation. `/memory` lists them; ask it to forget one.
- **Briefing on launch.** Greets you with what's overdue and due today. This is computed locally, with no API call.
- **Tasks and notes.** "Remind me to pay rent on the 28th", "note: idea for the shop…", "what's on my list?"
- **Expert-level answers in every field**, especially coding, cybersecurity and business, at the depth a PhD-level specialist gives a peer. It thinks hard by default (`high` effort), checks recent or numeric facts on the web and cites sources, and runs code to verify maths, data analysis and its own programs instead of guessing.
- **Web search and fetch** for anything current (news, prices, docs).
- **A code sandbox** (on Anthropic's servers, not your computer) for running Python and shell code, analysing data and testing code it writes. Files and installed packages persist across a session.
- **Your computer, with your permission.** It can run shell commands and read files, but asks **y/N every time**, showing the exact command.
- **Talk to it.** Push-to-talk (`--mic`, or `/v`) or a hands-free conversation (`--talk`). Speech is transcribed **on your own computer** with Whisper, so your audio is never uploaded. Only the text goes to the model.
- **It talks back** (`--voice`, on automatically with `--talk`) through `say` (macOS), `espeak` (Linux) or Windows speech.

## Setup
```bash
cd aimd
npm install
ant auth login        # or: export ANTHROPIC_API_KEY=sk-ant-...
npm start             # or: node src/index.js --voice
```
Sign in with `ant auth login` (Claude Console account, browser sign-in), or create an API key in the Claude Console. API usage is billed per token. It is separate from a claude.ai subscription.

Settings (environment variables): `AIMD_NAME` (default `AIMD`), `AIMD_MODEL` (default `claude-opus-5-5`), `AIMD_EFFORT` (`low`…`max`, default `high`), `AIMD_HOME` (data folder, default `~/.aimd`).

### Thinking effort
`/effort` shows the current level and `/effort max` changes it for the session.
| Level | Use for |
|---|---|
| `low` / `medium` | quick questions, chat, reminders. Fast and cheap |
| `high` (default) | most real questions: code, analysis, advice |
| `xhigh` | hard debugging, architecture, complex strategy or proofs |
| `max` | the hardest problems, when correctness matters more than time or cost |

Higher levels are slower and use more tokens. `max` can take minutes and cost several times as much as `high` on a hard question.

## Voice setup
You need a recorder and a speech-to-text engine.

| | macOS | Ubuntu/Debian | Windows |
|---|---|---|---|
| Recorder | `brew install sox` | `sudo apt install sox libsox-fmt-all` | [SoX](https://sourceforge.net/projects/sox/) on PATH |
| Speech-to-text | `pip3 install faster-whisper` | `pip3 install faster-whisper` | `pip install faster-whisper` |
| Voice output | built in | `sudo apt install espeak` | built in |

```bash
npm start -- --mic    # press Enter on an empty line, speak, press Enter
npm start -- --talk   # hands-free: it listens, answers aloud, listens again
```
- Use **sox**. With sox, hands-free mode stops recording when you pause. With ffmpeg (used if sox is missing, macOS/Linux) you press Enter to stop each time.
- The first voice use downloads the Whisper model (`small` is about 480 MB). After that it works offline.
- In hands-free mode, say **"stop listening"** or press Enter without speaking to go back to typing.
- Approvals for commands and file reads must still be **typed**. A spoken "yes" could come from the TV or from someone else in the room.
- macOS asks for microphone permission for your terminal app the first time.

Voice settings: `AIMD_STT_MODEL` (`tiny`/`base`/`small`/`medium`/`large-v3`, default `small`), `AIMD_STT_LANG` (`en`, `sw`… empty = auto-detect), `AIMD_SILENCE_LEVEL` (default `2%`; raise it in a noisy room), `AIMD_SILENCE_SECONDS` (pause that ends a sentence, default `1.5`), `AIMD_MAX_LISTEN` (seconds, default 60), `AIMD_PYTHON`.
Using whisper.cpp instead: set `AIMD_WHISPER_MODEL=/path/to/ggml-small.bin` with `whisper-cli` on PATH. Any other engine: `AIMD_STT_CMD="your-command {file}"`, which must print the text. Any other recorder: `AIMD_REC_CMD="arecord -f S16_LE -r 16000 -c 1 {out}"`.

## Honest limits
- **"Solely serves me" means the local passphrase plus your own API key.** Anyone with your unlocked computer account can still read `~/.aimd/*.json` (memory, tasks and notes are plain JSON with 0600 permissions, not encrypted). Use full-disk encryption and lock your screen.
- **Your conversations go to Anthropic's API** to be processed. Don't feed it things you wouldn't send to a cloud service.
- **No wake word.** You start listening with Enter, `/v` or `--talk`. There's no "Hey AIMD" running in the background.
- **Voice doesn't identify you.** Once AIMD is unlocked, anyone near the mic can talk to it. That's why risky actions need a typed approval.
- **Accuracy depends on the model and your hardware.** `small` handles clear English well on a laptop CPU, taking a second or two per sentence. Swahili and mixed Swahili/English are noticeably weaker. Try `medium` or `large-v3` (slower; a GPU helps). Whisper may also mishear names and numbers, so AIMD is told to confirm anything risky it "heard".
- **Noisy rooms confuse hands-free mode.** AIMD waits until it has finished speaking before it listens again, so it won't hear itself. But background noise can stop sox from noticing that you've finished talking. Raise `AIMD_SILENCE_LEVEL`, or press Enter to stop.
- Voice is tested here with a simulated microphone and transcriber. Real Whisper and SoX behaviour on your machine is the part to check first. Windows recording is untested.
- **Reminders only fire when AIMD is open** (shown in the launch briefing). Push notifications need a background service.
- **"PhD in everything" is a goal for how it answers, not a guarantee.** AIMD's knowledge is the model's. A prompt can't add knowledge, only depth, rigour and checking. It's strong across fields but can still be confidently wrong, especially on niche or very recent facts, exact figures, and local law or regulation (for example Tanzanian tax or licensing rules). It's told to verify those on the web and cite sources. Check citations before you rely on them.
- **Security help covers legitimate work**: your own systems, authorised pentests, CTFs, bug bounties, code review and defence. It won't help break into systems you aren't authorised to test, and the model's own safety checks apply whatever the prompt says.
- **The code sandbox and web search are billed** in addition to tokens. The sandbox starts fresh when it expires (AIMD handles that automatically, but its files are gone).
- Memory is a flat list placed in the prompt. It's fine for hundreds of facts. For thousands it would need search instead.
- Conversation history lasts one session. Only memory, tasks and notes persist.

## Structure
- `src/index.js`: terminal UI, owner unlock, briefing, voice
- `src/agent.js`: the Claude conversation and tool loop, and the persona and system prompt
- `src/voice.js`: recording, local speech-to-text, text-to-speech
- `stt/transcribe.py`: faster-whisper worker (loads the model once, then transcribes on request)
- `src/tools.js`: tools (memory, tasks, notes, approved shell and file access) plus web search and fetch
- `src/owner.js`: passphrase hashing and verification
- `src/store.js`: local JSON storage
- `test/`: `npm test`
