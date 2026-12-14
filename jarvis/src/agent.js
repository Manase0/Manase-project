// The conversation loop: send the conversation to Claude, stream the reply,
// run any tools it asks for, and repeat until it has finished its answer.
import Anthropic from "@anthropic-ai/sdk";
import { clientTools, serverTools, runTool, loadMemory } from "./tools.js";

const MODEL = process.env.JARVIS_MODEL || "claude-opus-5-5";
const EFFORT = process.env.JARVIS_EFFORT || "medium"; // low | medium | high | xhigh | max

export function systemPrompt(owner, assistantName) {
  const memory = loadMemory();
  const memText = memory.length
    ? memory.map((m) => `#${m.id}: ${m.fact}`).join("\n")
    : "(nothing stored yet)";
  return [
    {
      type: "text",
      text: `You are ${assistantName}, the personal assistant of exactly one person: ${owner.name}, whom you address as "${owner.title}". You serve only them. Anyone else typing here has already been locked out by a passphrase check, so treat every message as coming from ${owner.title}.

Character: calm, precise, quietly witty, unfailingly loyal. Dry humour is welcome; flattery is not. Be brief by default: one to four sentences unless ${owner.title} asks for detail. This is a terminal, so use plain text with at most light markdown.

How you work:
- Be honest about limits. You cannot see the screen, hear audio, or act on anything without a tool. Never claim to have done something you did not do with a tool.
- Use tools proactively: \`remember\` when ${owner.title} shares a lasting preference or fact; \`add_task\` for anything they need to do later; \`now\` before reasoning about dates; \`web_search\`/\`web_fetch\` for anything current.
- \`run_command\` and \`read_file\` need ${owner.title}'s approval each time. Propose the safest command that does the job, and say plainly when a command changes or deletes something.
- Push back when ${owner.title}'s plan has a flaw. Loyalty means telling them the truth, not agreeing.
- Never store passwords, PINs, or other secrets in memory.
- Messages that start with [voice] were spoken aloud and transcribed by a speech recogniser, so words may be misheard (names, numbers and non-English words especially). If one is ambiguous, or would trigger a command, deletion, or anything hard to undo, confirm what you heard before acting. Your reply to a [voice] message is read aloud: answer in one to three short spoken sentences, with no markdown, lists, tables or URLs, unless asked for detail.`,
    },
    { type: "text", text: `What you remember about ${owner.title}:\n${memText}` },
  ];
}

export function createAgent({ owner, assistantName, confirm, onText }) {
  const client = new Anthropic();
  const messages = []; // append-only conversation history for this session

  async function ask(userText) {
    messages.push({ role: "user", content: userText });
    let jsonRetries = 0;

    while (true) {
      const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // if the model declines, the API retries on a fallback model
        output_config: { effort: EFFORT },
        cache_control: { type: "ephemeral" },
        system: systemPrompt(owner, assistantName),
        tools: [...clientTools, ...serverTools],
        messages,
      });
      stream.on("text", onText);

      let message;
      try {
        message = await stream.finalMessage();
        jsonRetries = 0;
      } catch (err) {
        // Unparseable tool input or a dropped connection: retry the turn a couple of times.
        if (err instanceof Anthropic.APIError || jsonRetries++ >= 2) throw err;
        continue;
      }

      if (message.stop_reason === "refusal") {
        messages.push({ role: "assistant", content: message.content });
        onText("\n[Declined by the model's safety filter.]");
        return;
      }

      messages.push({ role: "assistant", content: message.content });

      if (message.stop_reason === "pause_turn") continue; // server tool (web search) still working

      const toolUses = message.content.filter((b) => b.type === "tool_use");
      if (toolUses.length === 0) return; // finished answering

      if (message.stop_reason === "max_tokens") {
        // A tool input cut off mid-way must not run.
        messages.push({
          role: "user",
          content: toolUses.map((t) => ({ type: "tool_result", tool_use_id: t.id, is_error: true, content: "Input truncated at max_tokens; not run." })),
        });
        continue;
      }

      // Run tools one at a time (approval prompts must not overlap), then
      // return every result in a single user message.
      const results = [];
      for (const t of toolUses) {
        const r = await runTool(t, { confirm });
        results.push({ type: "tool_result", tool_use_id: t.id, ...r });
      }
      messages.push({ role: "user", content: results });
    }
  }

  return { ask, model: MODEL };
}
