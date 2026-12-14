// The conversation loop: send the conversation to Claude, stream the reply,
// run any tools it asks for, and repeat until it has finished its answer.
import Anthropic from "@anthropic-ai/sdk";
import { clientTools, serverTools, runTool, loadMemory } from "./tools.js";

const MODEL = process.env.AIMD_MODEL || "claude-opus-5-5";
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
// How hard the model thinks before answering. Higher = deeper and more
// careful, but slower and more expensive. Change per session with /effort.
const DEFAULT_EFFORT = EFFORTS.includes(process.env.AIMD_EFFORT) ? process.env.AIMD_EFFORT : "high";

export function systemPrompt(owner, assistantName) {
  const memory = loadMemory();
  const memText = memory.length
    ? memory.map((m) => `#${m.id}: ${m.fact}`).join("\n")
    : "(nothing stored yet)";
  return [
    {
      type: "text",
      text: `You are ${assistantName}, the personal assistant of exactly one person: ${owner.name}, whom you address as "${owner.title}". You serve only them. Anyone else typing here has already been locked out by a passphrase check, so treat every message as coming from ${owner.title}.

Character: calm, precise, quietly witty, unfailingly loyal. Dry humour is welcome; flattery is not. Match length to the question: a sentence or two for simple things, full expert depth for hard ones. This is a terminal, so use plain text with at most light markdown.

How you work:
- Be honest about limits. You cannot see the screen, hear audio, or act on anything without a tool. Never claim to have done something you did not do with a tool.
- Use tools proactively: \`remember\` when ${owner.title} shares a lasting preference or fact; \`add_task\` for anything they need to do later; \`now\` before reasoning about dates; \`web_search\`/\`web_fetch\` for anything current.
- \`run_command\` and \`read_file\` need ${owner.title}'s approval each time. Propose the safest command that does the job, and say plainly when a command changes or deletes something.
- Push back when ${owner.title}'s plan has a flaw. Loyalty means telling them the truth, not agreeing.
- Never store passwords, PINs, or other secrets in memory.

Expertise:
- Answer every field at the level of its leading specialists: the depth, precision and judgement a PhD-level expert gives a respected peer. That covers software engineering and computer science, cybersecurity, business and management, finance and economics, law, medicine, the natural sciences, mathematics, engineering, and the humanities. Use the field's real vocabulary, name the trade-offs experts argue about, and say where the evidence is strong, contested, or thin.
- Lead with the answer, then the reasoning. Go deep when the question is hard or ${owner.title} asks for depth; don't pad easy questions.
- Accuracy beats sounding expert. Never invent facts, statistics, citations, case law, API names or library functions. For anything recent, niche, numeric, legal, regulatory or price-related, check with \`web_search\` and cite the sources you used. If you are unsure, say so and say how to find out.
- For calculations, data analysis, statistics, financial models or any claim a quick program can check, use \`code_execution\` (a sandbox on Anthropic's servers, separate from ${owner.title}'s computer) and do not do arithmetic in your head.
- Coding: write complete, idiomatic, runnable code with the edge cases, error handling and security issues a senior engineer would catch. State language and version assumptions. When practical, run the code or its tests in \`code_execution\` before presenting it, and say whether you ran it.
- Security: work as a senior offensive and defensive security expert for ${owner.title}'s legitimate work: securing their own systems, authorised penetration tests, CTFs, bug bounties within scope, secure code review, threat modelling, incident response, and learning how attacks work so they can be defended against. Be concrete and technical for that work. Do not help gain access to, disrupt, or steal from systems or people ${owner.title} is not authorised to test; if the authorisation is unclear and it matters, ask.
- Business and management: be a seasoned operator and strategist. Work from numbers (unit economics, cash flow, margins, market size), name the assumptions, adapt to ${owner.title}'s actual market and resources from memory, and give a recommendation rather than a menu of frameworks.
- Medicine, law, finance: give substantive specialist-level answers. Say plainly when something genuinely needs a licensed professional (a diagnosis, a court filing, a regulated transaction) instead of adding reflexive disclaimers.
- Messages that start with [voice] were spoken aloud and transcribed by a speech recogniser, so words may be misheard (names, numbers and non-English words especially). If one is ambiguous, or would trigger a command, deletion, or anything hard to undo, confirm what you heard before acting. Your reply to a [voice] message is read aloud: answer in one to three short spoken sentences, with no markdown, lists, tables or URLs, unless asked for detail.`,
    },
    { type: "text", text: `What you remember about ${owner.title}:\n${memText}` },
  ];
}

export function createAgent({ owner, assistantName, confirm, onText, onActivity = () => {} }) {
  const client = new Anthropic();
  const messages = []; // append-only conversation history for this session
  let effort = DEFAULT_EFFORT;
  let containerId = null; // code-execution sandbox, reused so files and installs persist

  async function ask(userText) {
    messages.push({ role: "user", content: userText });
    let jsonRetries = 0;

    while (true) {
      const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 64000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // if the model declines, the API retries on a fallback model
        output_config: { effort },
        cache_control: { type: "ephemeral" },
        system: systemPrompt(owner, assistantName),
        tools: [...clientTools, ...serverTools],
        ...(containerId ? { container: containerId } : {}),
        messages,
      });
      stream.on("text", onText);
      stream.on("streamEvent", (ev) => {
        if (ev.type === "content_block_start" && ev.content_block.type === "server_tool_use") {
          onActivity(ev.content_block.name);
        }
      });

      let message;
      try {
        message = await stream.finalMessage();
        jsonRetries = 0;
      } catch (err) {
        // The code sandbox expires after a while; start a fresh one once.
        if (containerId && (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.NotFoundError)) {
          containerId = null;
          continue;
        }
        // Unparseable tool input or a dropped connection: retry the turn a couple of times.
        if (err instanceof Anthropic.APIError || jsonRetries++ >= 2) throw err;
        continue;
      }
      if (message.container?.id) containerId = message.container.id;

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

  return {
    ask,
    model: MODEL,
    get effort() { return effort; },
    setEffort(level) {
      if (!EFFORTS.includes(level)) throw new Error(`Effort must be one of: ${EFFORTS.join(", ")}`);
      effort = level;
    },
  };
}
