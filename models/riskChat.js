import mongoose from "mongoose";

// A single ongoing chat thread per user for the risk-assessment panel. Unlike report chat
// (one thread per report), this thread persists across report-selector changes — the report
// used as *context* can change turn to turn, but the conversation itself is continuous.
const riskChatSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, unique: true, index: true },
        chatHistory: {
            type: [
                {
                    role: { type: String, enum: ["user", "assistant"] },
                    content: String,
                    // Which report (if any) was used as context when this turn was answered —
                    // shown in the UI so users understand what the assistant "saw".
                    reportId: { type: mongoose.Schema.Types.ObjectId, ref: "Report", default: null },
                    at: Date,
                },
            ],
            default: [],
        },
    },
    { timestamps: true }
);

const riskChatModel = mongoose.model("RiskChat", riskChatSchema);
export default riskChatModel;
