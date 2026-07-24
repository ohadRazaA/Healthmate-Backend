import predictionModel from "../models/prediction.js";
import vitalModel from "../models/vital.js";
import reportModel from "../models/report.js";
import riskChatModel from "../models/riskChat.js";
import { normalizeVitalsForModel, runPrediction } from "../utils/riskPrediction.js";
import { answerRiskQuestionWithHistory } from "../utils/riskChat.js";
import { runInBackground } from "../utils/backgroundTask.js";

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
            if (!vital) return res.status(404).json({ message: "Vital record not found." });
        } else {
            vital = await vitalModel.findOne({ user: req.user.id }).sort({ createdAt: -1 });
            if (!vital) {
                return res.status(400).json({ message: "No vitals on file yet. Add vitals before requesting a prediction." });
            }
        }

        let normalized;
        try {
            normalized = normalizeVitalsForModel(vital.toObject());
        } catch (err) {
            return res.status(400).json({ message: err.message });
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
            return res.status(202).json({
                message: "Prediction started. Poll GET /health/predict/latest for the result.",
                data: { _id: record._id, status: "pending" },
            });
        }

        return res.status(outcome.status === "failed" ? 502 : 201).json({
            message: outcome.status === "failed" ? "Prediction failed." : "Prediction complete.",
            data: outcome,
        });
    } catch (error) {
        return res.status(500).json({ message: "Server error. Could not start prediction.", errors: error.message });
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
            return res.status(200).json({ message: "No prediction yet.", data: null });
        }
        return res.status(200).json({ message: "OK", data: record });
    } catch (error) {
        return res.status(500).json({ message: "Server error. Could not retrieve prediction.", errors: error.message });
    }
};

// GET /api/health/risk-chat/history
export const getRiskChatHistory = async (req, res) => {
    try {
        const chat = await riskChatModel.findOne({ user: req.user.id });
        return res.status(200).json({ message: "OK", data: chat?.chatHistory || [] });
    } catch (error) {
        return res.status(500).json({ message: "Server error. Could not retrieve chat history.", errors: error.message });
    }
};

// POST /api/health/risk-chat/query
// Body: { question, reportId? }
// Dual context: latest vitals (always) + the selected report (optional). If reportId is omitted,
// missing, or fails to load, we gracefully degrade to vitals-only — chat still works.
export const queryRiskChat = async (req, res) => {
    try {
        const { question, reportId } = req.body;
        if (!question || !question.trim()) {
            return res.status(400).json({ message: "A question is required." });
        }

        const [latestVital, latestPrediction] = await Promise.all([
            vitalModel.findOne({ user: req.user.id }).sort({ createdAt: -1 }),
            predictionModel.findOne({ user: req.user.id }).sort({ createdAt: -1 }),
        ]);

        if (!latestPrediction || latestPrediction.status !== "completed") {
            // Key requirement: don't allow chat without prediction context.
            return res.status(409).json({
                message: "A completed risk prediction is required before chatting. Add vitals and try again.",
            });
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

        let chat = await riskChatModel.findOne({ user: req.user.id });
        if (!chat) chat = new riskChatModel({ user: req.user.id, chatHistory: [] });

        const reply = await answerRiskQuestionWithHistory({
            vitals: latestVital,
            prediction: latestPrediction,
            report,
            chatHistory: chat.chatHistory,
            question: question.trim(),
        });

        chat.chatHistory = [
            ...chat.chatHistory,
            { role: "user", content: question.trim(), reportId: report?._id || null, at: new Date() },
            { role: "assistant", content: reply, reportId: report?._id || null, at: new Date() },
        ].slice(-40);
        await chat.save();

        return res.status(200).json({ message: "OK", reply, usedReportFallback: reportFallback });
    } catch (error) {
        return res.status(500).json({ message: "Server error. Could not answer the question.", errors: error.message });
    }
};
