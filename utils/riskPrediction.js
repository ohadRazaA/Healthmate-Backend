import predictionModel from "../models/prediction.js";
import { predictRisk } from "./riskModelClient.js";

const SEX_MAP = { male: 1, female: 0 };

/**
 * Normalizes vitals coming from either the Vital model (sex: "male"/"female") or a raw request
 * body into the exact shape the model API expects: { age, sex(0|1), weight, systolic, diastolic,
 * sugar, bmi }.
 */
export function normalizeVitalsForModel(raw) {
    const sex = typeof raw.sex === "number" ? raw.sex : SEX_MAP[String(raw.sex).toLowerCase()];

    const vitals = {
        age: Number(raw.age),
        sex: Number(sex),
        weight: Number(raw.weight),
        systolic: Number(raw.systolic),
        diastolic: Number(raw.diastolic),
        sugar: Number(raw.sugar),
        bmi: Number(raw.bmi),
    };

    const missing = Object.entries(vitals)
        .filter(([, v]) => v === undefined || v === null || Number.isNaN(v))
        .map(([k]) => k);

    if (missing.length) {
        const err = new Error(`Missing/invalid vitals for prediction: ${missing.join(", ")}`);
        err.code = "INVALID_VITALS";
        throw err;
    }

    return vitals;
}

/**
 * Runs the model call for an already-created (status: "pending") Prediction doc and writes the
 * outcome back onto it. Safe to run either awaited-inline (fast path) or detached via
 * runInBackground (slow path) — see predictionController.js for how the two are chosen.
 */
export async function runPrediction(predictionId) {
    const record = await predictionModel.findById(predictionId);
    if (!record) return null;

    try {
        const result = await predictRisk(record.vitals);

        record.status = "completed";
        record.prediction = result.prediction;
        record.level = result.level;
        record.message = result.message;
        record.completedAt = new Date();
        record.error = "";
        await record.save();
        return record;
    } catch (error) {
        console.error(`Risk prediction failed for ${predictionId}:`, error.message);
        record.status = "failed";
        record.error = error.message ? String(error.message).slice(0, 500) : "Prediction failed.";
        await record.save().catch(() => {});
        return record;
    }
}
