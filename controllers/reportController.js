import { Readable } from "stream";
import { cloudinaryUploader } from "../config/cloudinary.js";
import reportModel from "../models/report.js";
import userModel from "../models/userModel.js";
import { extractPdfText } from "../utils/pdfText.js";
import { analyzeReport as runReportAnalysis } from "../utils/reportAnalysis.js";
import { answerReportQuestionWithHistory } from "../utils/reportChat.js";
import { runInBackground } from "../utils/backgroundTask.js";

const REPORT_TYPES = ["Lab", "X-ray", "Ultrasound", "Prescription", "Other"];

// How long we hold the request open waiting for analysis before switching to "accepted, poll for
// it" mode — same idea as predictionController's INLINE_WAIT_MS. AI report analysis is an LLM
// call (can genuinely take 5-15s), so this is more likely to hit than the risk-model one is.
const INLINE_WAIT_MS = 8000;

function timeoutAfter(ms) {
    return new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), ms));
}

const uploadBufferToCloudinary = (buffer, options) =>
    new Promise((resolve, reject) => {
        const uploadStream = cloudinaryUploader.upload_stream(options, (error, result) => {
            if (error) return reject(error);
            resolve(result);
        });
        Readable.from(buffer).pipe(uploadStream);
    });

// POST /api/health/upload-report
export const uploadReport = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                message: "No file uploaded. Attach a file under the 'file' field.",
            });
        }

        const { reportType, date, notes, title } = req.body;

        if (reportType && !REPORT_TYPES.includes(reportType)) {
            return res.status(400).json({
                message: "Validation failed.",
                errors: { reportType: `Must be one of: ${REPORT_TYPES.join(", ")}` },
            });
        }

        const parsedDate = date ? new Date(date) : new Date();
        if (isNaN(parsedDate.getTime())) {
            return res.status(400).json({
                message: "Validation failed.",
                errors: { date: "Could not parse the provided date." },
            });
        }

        // PDFs are stored as Cloudinary "raw" resources; images as "image" resources.
        const isPdf = req.file.mimetype === "application/pdf";
        const resourceType = isPdf ? "raw" : "image";

        // For PDFs, pull out the text now (from the buffer we already have in memory) so it's
        // ready to hand to OpenRouter — no need to re-download the file from Cloudinary later.
        const { text: extractedText, usable: pdfTextUsable } = isPdf
            ? await extractPdfText(req.file.buffer)
            : { text: "", usable: false };

        const result = await uploadBufferToCloudinary(req.file.buffer, {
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

        await userModel.findByIdAndUpdate(req.user.id, { $push: { reports: saved._id } });

        return res.status(201).json({
            message: "Report uploaded successfully.",
            data: saved,
        });
    } catch (error) {
        if (error.name === "ValidationError") {
            const errors = {};
            Object.keys(error.errors).forEach((field) => {
                errors[field] = error.errors[field].message;
            });
            return res.status(400).json({ message: "Validation failed.", errors });
        }
        return res.status(500).json({
            message: "Server error. Could not upload report.",
            errors: error.message,
        });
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
            return res.status(404).json({ message: "Report not found." });
        }
        if (report.status === "processing") {
            return res.status(409).json({ message: "This report is already being analyzed." });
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
            return res.status(202).json({
                message: "Analysis started. Poll GET /health/file/:id for the result.",
                data: { _id: report._id, status: "processing" },
            });
        }

        const updated = await reportModel.findById(report._id);
        return res.status(updated.status === "failed" ? 502 : 200).json({
            message: updated.status === "failed" ? "Analysis failed." : "Analysis complete.",
            data: updated,
        });
    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({ message: "Invalid report id." });
        }
        return res.status(500).json({
            message: "Server error. Could not analyze report.",
            errors: error.message,
        });
    }
};

// GET /api/health/file/:id
export const getFileInsights = async (req, res) => {
    try {
        const report = await reportModel.findOne({ _id: req.params.id, user: req.user.id });
        if (!report) {
            return res.status(404).json({ message: "Report not found." });
        }
        return res.status(200).json({
            message: "Report retrieved successfully.",
            data: report,
        });
    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({ message: "Invalid report id." });
        }
        return res.status(500).json({
            message: "Server error. Could not retrieve report.",
            errors: error.message,
        });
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
            return res.status(400).json({ message: "A question is required." });
        }

        const report = await reportModel.findOne({ _id: req.params.id, user: req.user.id });
        if (!report) {
            return res.status(404).json({ message: "Report not found." });
        }

        if (report.status === "processing") {
            return res.status(409).json({ message: "This report is still being analyzed. Try again in a moment." });
        }
        if (report.status === "failed") {
            return res.status(409).json({ message: "This report couldn't be analyzed, so it can't be discussed yet." });
        }

        const reply = await answerReportQuestionWithHistory({ report, question: question.trim() });

        report.chatHistory = [
            ...(report.chatHistory || []),
            { role: "user", content: question.trim(), at: new Date() },
            { role: "assistant", content: reply, at: new Date() },
        ].slice(-40); // cap history length so the doc doesn't grow unbounded
        await report.save();

        return res.status(200).json({ message: "OK", reply });
    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({ message: "Invalid report id." });
        }
        return res.status(500).json({
            message: "Server error. Could not answer the question.",
            errors: error.message,
        });
    }
};