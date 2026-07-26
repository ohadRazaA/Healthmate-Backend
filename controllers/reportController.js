import fs from "fs/promises";
import { cloudinaryUploader } from "../config/cloudinary.js";
import reportModel from "../models/report.js";
import { extractPdfText } from "../utils/pdfText.js";
import { analyzeReport as runReportAnalysis } from "../utils/reportAnalysis.js";
import { answerReportQuestionWithHistory } from "../utils/reportChat.js";
import { runInBackground } from "../utils/backgroundTask.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";

const REPORT_TYPES = ["Lab", "X-ray", "Ultrasound", "Prescription", "Other"];

// How long we hold the request open waiting for analysis before switching to "accepted, poll for
// it" mode — same idea as predictionController's INLINE_WAIT_MS. AI report analysis is an LLM
// call (can genuinely take 5-15s), so this is more likely to hit than the risk-model one is.
const INLINE_WAIT_MS = 8000;

function timeoutAfter(ms) {
    return new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), ms));
}

// POST /api/health/upload-report
//
// Uses disk-backed multer (see middlewares/multer.js) instead of memoryStorage — the incoming
// file streams to a temp path on disk as multer parses it, instead of accumulating as a Buffer
// in process heap. Under concurrent uploads or large PDFs, memoryStorage's peak RSS scales with
// (concurrent uploads × file size); disk storage's does not, since the OS/filesystem — not the
// Node heap — absorbs the data in flight. `cloudinaryUploader.upload(path, ...)` streams straight
// from that temp file too, rather than us re-reading it into a buffer for the upload step.
//
// The one place we still read the whole file into memory is PDF text extraction below, because
// pdf-parse's API takes a Buffer — but that's a single bounded read (capped at multer's 10MB file
// limit) for the one request being handled, not the systemic "N concurrent uploads all buffered
// at once before the controller even runs" problem this change fixes.
//
// Works unchanged on Vercel: `os.tmpdir()` (what multer's diskStorage below writes to) resolves
// to `/tmp`, which is writable in Vercel's Node runtime (ephemeral per invocation, several hundred
// MB available) — this is the standard place to stage a file before shipping it elsewhere.
export const uploadReport = async (req, res) => {
    let tempFilePath = null;
    try {
        if (!req.file) {
            return errorResponse(res, 400, "No file uploaded. Attach a file under the 'file' field.");
        }
        tempFilePath = req.file.path;

        const { reportType, date, notes, title } = req.body;

        if (reportType && !REPORT_TYPES.includes(reportType)) {
            return errorResponse(res, 400, "Validation failed.", { reportType: `Must be one of: ${REPORT_TYPES.join(", ")}` });
        }

        const parsedDate = date ? new Date(date) : new Date();
        if (isNaN(parsedDate.getTime())) {
            return errorResponse(res, 400, "Validation failed.", { date: "Could not parse the provided date." });
        }

        // PDFs are stored as Cloudinary "raw" resources; images as "image" resources.
        const isPdf = req.file.mimetype === "application/pdf";
        const resourceType = isPdf ? "raw" : "image";

        // For PDFs, pull out the text now so it's ready to hand to OpenRouter later — no need to
        // re-download the file from Cloudinary when /file/:id/analyze runs.
        const { text: extractedText, usable: pdfTextUsable } = isPdf
            ? await extractPdfText(await fs.readFile(tempFilePath))
            : { text: "", usable: false };

        const result = await cloudinaryUploader.upload(tempFilePath, {
            folder: `healthmate/reports/${req.user.id}`,
            resource_type: resourceType,
            use_filename: true,
            unique_filename: true,
        });

        const newReport = new reportModel({
            user: req.user.id,
            title: title?.trim() || req.file.originalname,
            type: reportType || "Other",
            date: parsedDate,
            notes: notes?.trim() || "",
            fileUrl: result.secure_url,
            filePublicId: result.public_id,
            fileType: result.resource_type,
            originalFileName: req.file.originalname,
            // Persisted now so /file/:id/analyze can run later without re-touching Cloudinary or
            // re-parsing the PDF — upload and analysis are two independent requests/failure
            // domains (see analyzeReport below).
            extractedText: isPdf && pdfTextUsable ? extractedText : "",
            pdfTextUsable: isPdf ? pdfTextUsable : false,
            isImageUpload: !isPdf,
            // Upload is done as soon as this saves — analysis is a separate step the frontend
            // triggers right after (or the user retries later), not something kicked off here.
            status: "uploaded",
        });

        const saved = await newReport.save();

        // NOTE: no longer $push-ing this id onto user.reports — that array was removed from
        // userModel (unbounded growth risk, see models/userModel.js). reportModel already
        // carries `user`, which is all getDashboard/getTimeline need to query it directly.

        return successResponse(res, 201, "Report uploaded successfully.", saved);
    } catch (error) {
        if (error.name === "ValidationError") {
            const errors = {};
            Object.keys(error.errors).forEach((field) => {
                errors[field] = error.errors[field].message;
            });
            return errorResponse(res, 400, "Validation failed.", errors);
        }
        return errorResponse(res, 500, "Server error. Could not upload report.", error.message);
    } finally {
        // /tmp is ephemeral and cleaned up between Vercel invocations regardless, but on a plain
        // long-running Node server this directory would otherwise accumulate every upload ever
        // made — always clean up explicitly rather than relying on the platform.
        if (tempFilePath) {
            await fs.unlink(tempFilePath).catch(() => {});
        }
    }
};

// POST /api/health/file/:id/analyze
// Separated from uploadReport on purpose:
//   - Upload (Cloudinary + DB write) and analysis (LLM call) are different failure domains — a
//     slow/down AI provider should never make the file upload itself fail or time out.
//   - It's re-triggerable: a "failed" or still-"uploaded" report can be retried from the UI
//     without re-uploading the file.
//   - Same Vercel-safe hybrid pattern as POST /predict (see predictionController.js): race the
//     analysis against INLINE_WAIT_MS. If it finishes first, respond with the completed report
//     directly. If not, hand the still-running promise to `waitUntil` and respond 202 so the
//     frontend can poll GET /file/:id (it already polls while status === "processing").
export const analyzeReport = async (req, res) => {
    try {
        const report = await reportModel.findOne({ _id: req.params.id, user: req.user.id });
        if (!report) {
            return errorResponse(res, 404, "Report not found.");
        }
        if (report.status === "processing") {
            return errorResponse(res, 409, "This report is already being analyzed.");
        }

        report.status = "processing";
        report.analysisError = "";
        await report.save();

        const work = runReportAnalysis({
            reportId: report._id,
            extractedText: report.extractedText,
            reportType: report.type,
            title: report.title,
            notes: report.notes,
            isImageUpload: report.isImageUpload,
        });

        const outcome = await Promise.race([work, timeoutAfter(INLINE_WAIT_MS)]);

        if (outcome?.timedOut) {
            await runInBackground(work);
            return successResponse(
                res,
                202,
                "Analysis started. Poll GET /health/file/:id for the result.",
                { _id: report._id, status: "processing" }
            );
        }

        const updated = await reportModel.findById(report._id);
        return updated.status === "failed"
            ? errorResponse(res, 502, "Analysis failed.", updated.analysisError, { data: updated })
            : successResponse(res, 200, "Analysis complete.", updated);
    } catch (error) {
        if (error.name === "CastError") {
            return errorResponse(res, 400, "Invalid report id.");
        }
        return errorResponse(res, 500, "Server error. Could not analyze report.", error.message);
    }
};

// GET /api/health/file/:id
export const getFileInsights = async (req, res) => {
    try {
        const report = await reportModel.findOne({ _id: req.params.id, user: req.user.id });
        if (!report) {
            return errorResponse(res, 404, "Report not found.");
        }
        return successResponse(res, 200, "Report retrieved successfully.", report);
    } catch (error) {
        if (error.name === "CastError") {
            return errorResponse(res, 400, "Invalid report id.");
        }
        return errorResponse(res, 500, "Server error. Could not retrieve report.", error.message);
    }
};

// POST /api/health/file/:id/query
// Multi-turn Q&A about one report — each report keeps its own chatHistory (see
// utils/reportChat.js / models/report.js), so follow-up questions have context from
// earlier turns in the same conversation.
export const queryReport = async (req, res) => {
    try {
        const { question } = req.body;
        if (!question || !question.trim()) {
            return errorResponse(res, 400, "A question is required.");
        }

        const report = await reportModel.findOne({ _id: req.params.id, user: req.user.id });
        if (!report) {
            return errorResponse(res, 404, "Report not found.");
        }

        if (report.status === "processing") {
            return errorResponse(res, 409, "This report is still being analyzed. Try again in a moment.");
        }
        if (report.status === "failed") {
            return errorResponse(res, 409, "This report couldn't be analyzed, so it can't be discussed yet.");
        }

        // Read for context only — the write below is a single atomic $push, not a read-mutate-
        // save on this same document, so two concurrent questions against the same report can't
        // silently overwrite one another's turns (see predictionController.queryRiskChat for the
        // identical fix applied there).
        const reply = await answerReportQuestionWithHistory({ report, question: question.trim() });

        await reportModel.updateOne(
            { _id: report._id },
            {
                $push: {
                    chatHistory: {
                        $each: [
                            { role: "user", content: question.trim(), at: new Date() },
                            { role: "assistant", content: reply, at: new Date() },
                        ],
                        $slice: -40, // cap history length so the doc doesn't grow unbounded
                    },
                },
            }
        );

        return successResponse(res, 200, "OK", null, { reply });
    } catch (error) {
        if (error.name === "CastError") {
            return errorResponse(res, 400, "Invalid report id.");
        }
        return errorResponse(res, 500, "Server error. Could not answer the question.", error.message);
    }
};
