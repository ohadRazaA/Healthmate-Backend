import mongoose from "mongoose";

// One document per prediction *attempt*. We keep the history (instead of upserting a single
// row per user) so the timeline/dashboard can show how risk has trended over time, and so a
// failed attempt doesn't clobber the last good result. `GET /predict/latest` always reads the
// newest doc for the user, which is effectively "cached per-user" — see predictionController.js.
const predictionSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },

        // The exact vitals sent to the model for this prediction — kept alongside the result so
        // the record is self-contained (what was predicted *from* is as important as the result).
        vitals: {
            age: { type: Number, required: true },
            sex: { type: Number, required: true }, // 1 = male, 0 = female (matches model contract)
            weight: { type: Number, required: true },
            systolic: { type: Number, required: true },
            diastolic: { type: Number, required: true },
            sugar: { type: Number, required: true },
            bmi: { type: Number, required: true },
        },

        // Source vital record this prediction was generated from, if any (manual/backfilled
        // predictions may not have one).
        sourceVital: { type: mongoose.Schema.Types.ObjectId, ref: "Vital" },

        status: {
            type: String,
            enum: ["pending", "completed", "failed"],
            default: "pending",
            index: true,
        },

        // --- filled in once the model responds ---
        prediction: { type: Number }, // raw class index (0-3) from the model
        level: { type: String, default: "" },
        message: { type: String, default: "" },
        confidence: { type: Number, default: null }, // reserved: model doesn't return this today

        error: { type: String, default: "" },
        completedAt: { type: Date },
    },
    { timestamps: true }
);

predictionSchema.index({ user: 1, createdAt: -1 });

const predictionModel = mongoose.model("Prediction", predictionSchema);
export default predictionModel;
