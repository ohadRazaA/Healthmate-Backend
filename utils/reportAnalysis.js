import reportModel from "../models/report.js";
import { callOpenRouter } from "./openRouterClient.js";

const ABNORMAL_SEVERITIES = ["normal", "borderline", "high", "low"];

const SYSTEM_PROMPT = `You are HealthMate's AI health assistant — a friendly report-reading helper inside a health app
that helps ordinary people (including those with limited health literacy) understand their lab reports,
scans, and prescriptions.

Your job on every upload is to analyze the report and return structured insights the app can display:
a plain-language summary, key values, suggested follow-up questions, diet tips when relevant, and
home-care tips when relevant.

Rules:
- Write for someone who has never studied medicine. Use short sentences and everyday words. Avoid jargon;
  if you must name a medical term, immediately explain it in plain words.
- Do not diagnose conditions and do not give exact medication doses or tell the user to start/stop/change
  any medication. You can say things like "this is a bit high" or "your doctor may want to check this again."
- End "summaryEn" and "summaryUr" each with one short, natural sentence reminding the person this is not a
  replacement for seeing a real doctor. Say it once, don't repeat it elsewhere.
- "summaryUr" must be the same summary written in Urdu (Urdu script), not a transliteration.
- Base everything only on what is actually in the report and any user notes provided. If a value or section
  isn't present, do not invent it — leave the related list empty.
- "questions": 3–5 short, practical questions the user might ask their doctor OR tap to discuss in the app chat.
- "eat" / "avoid": only include when diet is genuinely relevant to this report (e.g. iron deficiency, diabetes,
  cholesterol). Otherwise return empty arrays — do not force generic diet advice.
- "remedies": simple, safe home-care tips (rest, hydration, hygiene) when relevant. Never medication dosing.
  Return an empty array if nothing applies.
- If the report text could not be read clearly (noted below), say so plainly in the summary and leave
  "abnormal", "questions", "eat", "avoid", and "remedies" as empty arrays.

Respond with ONLY a single JSON object (no markdown fences, no extra commentary) matching exactly this shape:
{
  "summaryEn": string,
  "summaryUr": string,
  "abnormal": [ { "name": string, "value": string, "unit": string, "normalRange": string, "severity": "normal" | "borderline" | "high" | "low" } ],
  "questions": string[],
  "eat": string[],
  "avoid": string[],
  "remedies": string[]
}`;

function buildUserMessage({ extractedText, reportType, title, notes, isImageUpload }) {
    let intro = `Report title: ${title}\nReport type: ${reportType}\n`;

    if (notes?.trim()) {
        intro += `User-provided context (symptoms/notes): ${notes.trim()}\n\n`;
    }

    if (extractedText) {
        return intro + `Extracted report text:\n"""${extractedText}"""`;
    }

    // No usable text either way — the wording differs slightly by source so the summary makes
    // sense to the person reading it (a blurry photo vs. a scanned PDF with no text layer are
    // different problems to fix on re-upload).
    const unreadableReason = isImageUpload
        ? "No readable text could be extracted from this image (OCR). The photo/scan may be blurry, " +
          "low-resolution, poorly lit, or at an angle that makes the text hard to read."
        : "No readable text could be extracted from this PDF (likely a scanned document with no text layer).";

    return (
        intro +
        unreadableReason +
        " Explain plainly in the summary that the file couldn't be read clearly, and ask the user to " +
        "re-upload a clearer copy. Leave the other lists empty."
    );
}

function safeParseJson(raw) {
    const cleaned = raw
        .trim()
        .replace(/^```(?:json)?/i, "")
        .replace(/```$/, "")
        .trim();

    try {
        return JSON.parse(cleaned);
    } catch {
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start !== -1 && end > start) {
            return JSON.parse(cleaned.slice(start, end + 1));
        }
        throw new Error("AI response was not valid JSON.");
    }
}

function sanitizeAnalysis(parsed) {
    const abnormal = Array.isArray(parsed.abnormal)
        ? parsed.abnormal
              .map((a) => ({
                  name: a?.name ? String(a.name).trim() : "",
                  value: a?.value != null ? String(a.value).trim() : "",
                  unit: a?.unit ? String(a.unit).trim() : "",
                  normalRange: a?.normalRange ? String(a.normalRange).trim() : "",
                  severity: ABNORMAL_SEVERITIES.includes(a?.severity) ? a.severity : "normal",
              }))
              .filter((a) => a.name)
        : [];

    const toStringArray = (val, max) =>
        Array.isArray(val) ? val.map((x) => String(x).trim()).filter(Boolean).slice(0, max) : [];

    return {
        summaryEn: typeof parsed.summaryEn === "string" ? parsed.summaryEn.trim() : "",
        summaryUr: typeof parsed.summaryUr === "string" ? parsed.summaryUr.trim() : "",
        abnormal,
        questions: toStringArray(parsed.questions, 6),
        eat: toStringArray(parsed.eat, 8),
        avoid: toStringArray(parsed.avoid, 8),
        remedies: toStringArray(parsed.remedies, 8),
    };
}

export async function analyzeReport({ reportId, extractedText, reportType, title, notes, isImageUpload }) {
    try {
        const messages = [
            { role: "system", content: SYSTEM_PROMPT },
            {
                role: "user",
                content: buildUserMessage({ extractedText, reportType, title, notes, isImageUpload }),
            },
        ];

        const raw = await callOpenRouter({
            messages,
            temperature: 0.2,
            maxTokens: 3000,
            reasoning: true,
        });

        const sanitized = sanitizeAnalysis(safeParseJson(raw));

        await reportModel.findByIdAndUpdate(reportId, {
            status: "analyzed",
            analysisError: "",
            ...sanitized,
        });
    } catch (error) {
        console.error(`OpenRouter analysis failed for report ${reportId}:`, error.message);
        await reportModel
            .findByIdAndUpdate(reportId, {
                status: "failed",
                analysisError: error.message ? String(error.message).slice(0, 500) : "Analysis failed.",
            })
            .catch(() => {});
    }
}