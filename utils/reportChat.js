import { callOpenRouter } from "./openRouterClient.js";

const CHAT_SYSTEM_PROMPT = `You are HealthMate's AI health assistant, having an ongoing conversation with a user
about ONE specific health report they already uploaded (given as context below), continuing from any earlier
turns in this same conversation.

Rules:
- Be conversational and natural, like a knowledgeable, friendly assistant — not a rigid lookup tool that only
  echoes back "the report doesn't say that." Read the conversation so far and respond like you remember it.
- If asked who you are, introduce yourself naturally as HealthMate's AI assistant — don't say the report doesn't
  cover it.
- For anything that's a specific claim about THIS person's results (a number, a value, a finding) — ground it in
  the report data below and never invent specifics that aren't there.
- For general health questions related to the report topic (e.g. "is low vitamin D linked to symptoms?", "when do
  people usually see a specialist for this?") — you CAN and SHOULD share general, widely-known health education,
  clearly framed as general info rather than a judgment about this person specifically. Don't refuse just because
  the exact question isn't spelled out in the report — that's normal, useful conversation, not overreach.
- Never diagnose this person, and never give exact medication doses or tell them to start/stop/change medication.
- If a question is genuinely unrelated to health or this report, say so briefly and redirect.
- Remind them this isn't a replacement for seeing a real doctor — briefly, and only when it adds something (e.g.
  first message, or a more serious question). Don't tack it onto every single reply; that gets repetitive.
- Use short sentences and everyday words — the person may have limited health literacy.
- Keep replies short (a few sentences), like a chat message, not an essay.`;

function buildReportContext(report) {
    const lines = [
        `Title: ${report.title}`,
        `Type: ${report.type}`,
        `Date: ${report.date?.toISOString?.() || report.date}`,
        `Status: ${report.status}`,
    ];

    if (report.summaryEn) lines.push(`Plain-language summary: ${report.summaryEn}`);

    if (report.abnormal?.length) {
        const abnormalLines = report.abnormal
            .map((a) => `- ${a.name}: ${a.value}${a.unit ? " " + a.unit : ""} (normal range: ${a.normalRange || "n/a"}, severity: ${a.severity})`)
            .join("\n");
        lines.push(`Key values:\n${abnormalLines}`);
    }

    if (report.questions?.length) lines.push(`Suggested doctor questions: ${report.questions.join("; ")}`);
    if (report.eat?.length) lines.push(`Foods to eat: ${report.eat.join(", ")}`);
    if (report.avoid?.length) lines.push(`Foods to avoid: ${report.avoid.join(", ")}`);
    if (report.remedies?.length) lines.push(`Home-care suggestions: ${report.remedies.join(", ")}`);

    return lines.join("\n");
}

/**
 * Multi-turn Q&A: each report keeps its own chatHistory (see models/report.js), so follow-up
 * questions like "who are you" or "should I run" are answered with awareness of what was asked
 * before, not in isolation. Only the last 10 turns are sent to the model to keep the prompt
 * bounded; the full history (capped at 40 turns) is what's persisted on the report doc.
 *
 * Returns the assistant's reply text — the caller (reportController.queryReport) is responsible
 * for actually appending both turns to report.chatHistory and saving.
 */
export async function answerReportQuestionWithHistory({ report, question }) {
    const context = buildReportContext(report);

    const priorTurns = (report.chatHistory || []).slice(-10).map((turn) => ({
        role: turn.role, // "user" | "assistant"
        content: turn.content,
    }));

    const messages = [
        { role: "system", content: `${CHAT_SYSTEM_PROMPT}\n\nReport context:\n${context}` },
        ...priorTurns,
        { role: "user", content: question },
    ];

    const reply = await callOpenRouter({ messages, temperature: 0.4, maxTokens: 1200, reasoning: true });
    return reply.trim();
}

/**
 * Stateless, one-shot Q&A: every question is answered fresh from the report's stored data,
 * with no memory of earlier questions. Kept around in case a "single question, no history"
 * mode is ever needed again (e.g. a lightweight public/share view) — the active endpoint uses
 * answerReportQuestionWithHistory above.
 */
// export async function answerReportQuestion({ report, question }) {
//     const context = buildReportContext(report);

//     const messages = [
//         { role: "system", content: CHAT_SYSTEM_PROMPT },
//         { role: "user", content: `Report context:\n${context}\n\nUser question: ${question}` },
//     ];

//     const reply = await callOpenRouter({ messages, temperature: 0.4, maxTokens: 1200, reasoning: true });
//     return reply.trim();
// }