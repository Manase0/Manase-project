// Pretends to be a microphone recorder: writes a short WAV, keeps "recording"
// until interrupted (SIGINT) or for AUTO_STOP_MS if set.
import fs from "node:fs";
const out = process.argv[2];
const header = Buffer.alloc(44); header.write("RIFF", 0); header.write("WAVE", 8);
fs.writeFileSync(out, Buffer.concat([header, Buffer.alloc(3200)]));
const stop = () => process.exit(0);
process.on("SIGINT", stop);
if (process.env.AUTO_STOP_MS) setTimeout(stop, Number(process.env.AUTO_STOP_MS));
else setInterval(() => {}, 1000);
