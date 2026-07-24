import { callOpenRouter } from "./openRouterClient.js";

const CHAT_SYSTEM_PROMPT = `You are HealthMate's AI health assistant, discussing a user's overall risk
assessment inside the app's risk panel. You have their latest recorded vitals and, when available, one
uploaded report they've chosen as extra context.

Rules:
- Be conversational and natural, continuing from earlier turns in this same conversation.
- Ground any specific claim about THIS person's numbers in the vitals/report context below — never invent
  specifics that aren't there.
- For general health education related to their risk level or vitals, you CAN share general, widely-known
  information, clearly framed as general info rather than a judgment about this person specifically.
- Never diagnose, and never give exact medication doses or tell them to start/stop/change medication.
- If no report is attached, just use the vitals — don't apologize for missing a report, that's a normal state.
- Remind them this isn't a replacement for seeing a real doctor — briefly, only when it adds something.
- Use short sentences and everyday words. Keep replies short, like a chat message, not an essay.`;

function buildVitalsContext(vitals) {
    if (!vitals) return "No vitals on file yet.";
    return [
        `Age: ${vitals.age}`,
        `Sex: ${vitals.sex}`,
        `Weight: ${vitals.weight} kg`,
        `Blood pressure: ${vitals.systolic}/${vitals.diastolic} mmHg`,
        `Blood sugar: ${vitals.sugar} mg/dL`,
        `BMI: ${vitals.bmi}`,
    ].join("\n");
}

function buildPredictionContext(prediction) {
    if (!prediction || prediction.status !== "completed") return "No completed risk prediction yet.";
    return `Risk level: ${prediction.level}\nModel message: ${prediction.message}`;
}

function buildReportContext(report) {
    if (!report) return "No report selected — use vitals only.";
    const lines = [`Title: ${report.title}`, `Type: ${report.type}`, `Status: ${report.status}`];
    if (report.summaryEn) lines.push(`Plain-language summary: ${report.summaryEn}`);
    if (report.abnormal?.length) {
        lines.push(
            "Key values:\n" +
                report.abnormal
                    .map((a) => `- ${a.name}: ${a.value}${a.unit ? " " + a.unit : ""} (severity: ${a.severity})`)
                    .join("\n")
        );
    }
    return lines.join("\n");
}

/**
 * Multi-turn Q&A for the risk panel. Context is rebuilt fresh on every call from the *current*
 * vitals/prediction/report, so switching the report selector mid-conversation changes what the
 * next answer is grounded in, while chatHistory keeps the conversational thread intact.
 */
export async function answerRiskQuestionWithHistory({ vitals, prediction, report, chatHistory, question }) {
    const context = [
        `Latest vitals:\n${buildVitalsContext(vitals)}`,
        `Risk prediction:\n${buildPredictionContext(prediction)}`,
        `Selected report:\n${buildReportContext(report)}`,
    ].join("\n\n");

    const priorTurns = (chatHistory || []).slice(-10).map((turn) => ({
        role: turn.role,
        content: turn.content,
    }));

    const messages = [
        { role: "system", content: `${CHAT_SYSTEM_PROMPT}\n\nContext:\n${context}` },
        ...priorTurns,
        { role: "user", content: question },
    ];

    const reply = await callOpenRouter({ messages, temperature: 0.4, maxTokens: 1200, reasoning: true });
    return reply.trim();
}
