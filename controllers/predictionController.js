import predictionModel from "../models/prediction.js";
import vitalModel from "../models/vital.js";
import reportModel from "../models/report.js";
import riskChatModel from "../models/riskChat.js";
import { normalizeVitalsForModel, runPrediction } from "../utils/riskPrediction.js";
import { answerRiskQuestionWithHistory } from "../utils/riskChat.js";
import { runInBackground } from "../utils/backgroundTask.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";

// How long we're willing to hold the request open waiting for the model before we give up on
// the synchronous path and switch to "accepted, poll for it" mode. Comfortably under Vercel's
// default 10s hobby-tier function timeout even with one retry inside predictRisk.
const INLINE_WAIT_MS = 7000;

function timeoutAfter(ms) {
    return new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), ms));
}

// POST /api/health/predict
// Body: { vitalId? }  — if omitted, uses the user's most recently saved vital.
//
// *** This answers "when should prediction run" ***
// Prediction is triggered explicitly, as its own request, right after a vitals save succeeds —
// NOT bundled into the addVital response, and NOT a silent behind-the-scenes job that just
// happens on a timer. Two reasons:
//   1. addVital must stay small and fast regardless of whether the model is slow/down — the vital
//      is the source of truth and must save even if prediction fails entirely.
//   2. Unlike the OpenRouter report analysis (which can take 5-15s and MUST be async), this model
//      is a lightweight XGBoost classifier — inference is sub-second. The dominant risk is a cold
//      start on the model's own Vercel deployment, not the compute itself. So we don't need a full
//      fire-and-forget job for the common case; we can usually just answer inline.
//
// The endpoint is a HYBRID, so it's safe under Vercel regardless of how slow the model is on any
// given call:
//   - Try to finish within INLINE_WAIT_MS. If the model responds in time -> return the completed
//     result directly (200), no extra round trip needed for the normal case.
//   - If it's still running past INLINE_WAIT_MS (cold start, slow network) -> respond immediately
//     with 202 + the pending prediction id, and hand the still-running promise to `waitUntil` so
//     Vercel keeps the function alive until it finishes writing the result to the DB. The
//     frontend then polls GET /predict/latest (same refetchInterval-while-pending pattern already
//     used for report analysis) until status flips to completed/failed.
export const triggerPrediction = async (req, res) => {
    try {
        let vital;
        if (req.body?.vitalId) {
            vital = await vitalModel.findOne({ _id: req.body.vitalId, user: req.user.id });
            if (!vital) return errorResponse(res, 404, "Vital record not found.");
        } else {
            vital = await vitalModel.findOne({ user: req.user.id }).sort({ createdAt: -1 });
            if (!vital) {
                return errorResponse(res, 400, "No vitals on file yet. Add vitals before requesting a prediction.");
            }
        }

        let normalized;
        try {
            normalized = normalizeVitalsForModel(vital.toObject());
        } catch (err) {
            return errorResponse(res, 400, err.message);
        }

        const record = await predictionModel.create({
            user: req.user.id,
            vitals: normalized,
            sourceVital: vital._id,
            status: "pending",
        });

        const work = runPrediction(record._id);
        const outcome = await Promise.race([work, timeoutAfter(INLINE_WAIT_MS)]);

        if (outcome?.timedOut) {
            // Keep it alive past this response (Vercel-safe) or just let it run (local server).
            await runInBackground(work);
            return successResponse(
                res,
                202,
                "Prediction started. Poll GET /health/predict/latest for the result.",
                { _id: record._id, status: "pending" }
            );
        }

        return outcome.status === "failed"
            ? errorResponse(res, 502, "Prediction failed.", outcome.error, { data: outcome })
            : successResponse(res, 201, "Prediction complete.", outcome);
    } catch (error) {
        return errorResponse(res, 500, "Server error. Could not start prediction.", error.message);
    }
};

// GET /api/health/predict/latest
// Cached per-user: always the newest Prediction document for req.user.id. The frontend polls
// this (refetchInterval while status === "pending") instead of re-triggering /predict, mirroring
// how ReportViewer polls GET /health/file/:id while a report is "processing".
export const getLatestPrediction = async (req, res) => {
    try {
        const record = await predictionModel.findOne({ user: req.user.id }).sort({ createdAt: -1 });
        if (!record) {
            return successResponse(res, 200, "No prediction yet.", null);
        }
        return successResponse(res, 200, "OK", record);
    } catch (error) {
        return errorResponse(res, 500, "Server error. Could not retrieve prediction.", error.message);
    }
};

// GET /api/health/risk-chat/history?vitalId=...
// One chat thread per vital, not per user — pass ?vitalId= to load an older vital's
// conversation; omit it to get the thread for the user's most recent vitals (the common case,
// e.g. on dashboard load). Returns `vitalId` alongside the history so the frontend knows which
// vital the returned messages actually belong to.
export const getRiskChatHistory = async (req, res) => {
    try {
        let vitalId = req.query.vitalId;
        if (!vitalId) {
            const latestVital = await vitalModel.findOne({ user: req.user.id }).sort({ createdAt: -1 });
            if (!latestVital) {
                return successResponse(res, 200, "No vitals yet.", [], { vitalId: null });
            }
            vitalId = latestVital._id;
        }

        const chat = await riskChatModel.findOne({ user: req.user.id, vital: vitalId });
        return successResponse(res, 200, "OK", chat?.chatHistory || [], { vitalId });
    } catch (error) {
        return errorResponse(res, 500, "Server error. Could not retrieve chat history.", error.message);
    }
};

// POST /api/health/risk-chat/query
// Body: { question, reportId? }
// Dual context: latest vitals (always) + the selected report (optional). If reportId is omitted,
// missing, or fails to load, we gracefully degrade to vitals-only — chat still works.
//
// The chat thread is scoped to the user's *current* latest vital record — every new vitals entry
// gets its own RiskChat doc (created lazily, on first message against it), so a fresh set of
// vitals always starts a fresh conversation instead of carrying old context forward.
export const queryRiskChat = async (req, res) => {
    try {
        const { question, reportId } = req.body;
        if (!question || !question.trim()) {
            return errorResponse(res, 400, "A question is required.");
        }

        const [latestVital, latestPrediction] = await Promise.all([
            vitalModel.findOne({ user: req.user.id }).sort({ createdAt: -1 }),
            predictionModel.findOne({ user: req.user.id }).sort({ createdAt: -1 }),
        ]);

        if (!latestVital) {
            return errorResponse(res, 400, "Add vitals before chatting about your risk assessment.");
        }
        if (!latestPrediction || latestPrediction.status !== "completed") {
            // Key requirement: don't allow chat without prediction context.
            return errorResponse(res, 409, "A completed risk prediction is required before chatting. Add vitals and try again.");
        }

        let report = null;
        let reportFallback = false;
        if (reportId) {
            try {
                report = await reportModel.findOne({ _id: reportId, user: req.user.id });
                if (!report) reportFallback = true;
            } catch {
                reportFallback = true; // bad id, treat as "no report" rather than erroring the chat
            }
        }

        // Read prior turns for context only — NOT as the basis for the write below. Reading
        // then unconditionally overwriting `chatHistory` via .save() is a classic lost-update
        // race: two rapid messages (or two tabs) both read the same starting array, and whichever
        // .save() lands second silently discards the other's turn. The read here only feeds the
        // AI prompt; the actual append is a single atomic $push further down, so concurrent
        // requests each append their own turns instead of overwriting one another.
        const existingChat = await riskChatModel.findOne({ user: req.user.id, vital: latestVital._id });

        const reply = await answerRiskQuestionWithHistory({
            vitals: latestVital,
            prediction: latestPrediction,
            report,
            chatHistory: existingChat?.chatHistory || [],
            question: question.trim(),
        });

        await riskChatModel.findOneAndUpdate(
            { user: req.user.id, vital: latestVital._id },
            {
                $push: {
                    chatHistory: {
                        $each: [
                            { role: "user", content: question.trim(), reportId: report?._id || null, at: new Date() },
                            { role: "assistant", content: reply, reportId: report?._id || null, at: new Date() },
                        ],
                        $slice: -40, // cap history length so the doc doesn't grow unbounded
                    },
                },
            },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        return successResponse(res, 200, "OK", null, {
            reply,
            vitalId: latestVital._id,
            usedReportFallback: reportFallback,
        });
    } catch (error) {
        return errorResponse(res, 500, "Server error. Could not answer the question.", error.message);
    }
};
