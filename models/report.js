import mongoose from "mongoose";

const abnormalValueSchema = new mongoose.Schema(
    {
        name: { type: String, trim: true },
        value: { type: String, trim: true },
        unit: { type: String, trim: true },
        normalRange: { type: String, trim: true },
        severity: {
            type: String,
            enum: ["normal", "borderline", "high", "low"],
            default: "normal",
        },
    },
    { _id: false }
);

const reportSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },

        title: { type: String, required: true, trim: true },
        type: {
            type: String,
            enum: ["Lab", "X-ray", "Ultrasound", "Prescription", "Other"],
            default: "Other",
        },
        date: { type: Date, required: true },
        notes: { type: String, trim: true, default: "" },

        fileUrl: { type: String, required: true },
        filePublicId: { type: String, required: true },
        fileType: { type: String }, // cloudinary resource_type: "image" | "raw"
        originalFileName: { type: String, trim: true },

        // Persisted at upload time so analysis can be triggered later, independently, without
        // re-fetching/re-parsing the file — see controllers/reportController.js (analyzeReport).
        extractedText: { type: String, default: "" },
        pdfTextUsable: { type: Boolean, default: false },
        isImageUpload: { type: Boolean, default: false },

        status: {
            type: String,
            enum: ["uploaded", "processing", "analyzed", "failed"],
            default: "uploaded",
        },

        summaryEn: { type: String, default: "" },
        summaryUr: { type: String, default: "" },
        abnormal: { type: [abnormalValueSchema], default: [] },
        questions: { type: [String], default: [] },
        eat: { type: [String], default: [] },
        avoid: { type: [String], default: [] },
        remedies: { type: [String], default: [] },

        analysisError: { type: String, default: "" },

        chatHistory: {
            type: [{ role: { type: String, enum: ["user", "assistant"] }, content: String, at: Date }],
            default: [],
        },
    },
    { timestamps: true }
);

reportSchema.index({ user: 1, date: -1, createdAt: -1 });

const reportModel = mongoose.model("Report", reportSchema);
export default reportModel;