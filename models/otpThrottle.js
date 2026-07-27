import mongoose from "mongoose";

// One doc per email, reused across resend attempts (not one per attempt) — we need to read+update
// a running count, not just log history. `windowStart` anchors a fixed 10-minute window: once
// `count` hits MAX_RESENDS, no more resends are allowed until `windowStart` is more than 10
// minutes in the past, at which point the window (and count) resets. See
// controllers/authController.js (resendOtpController) for the actual limit values.
const otpThrottleSchema = new mongoose.Schema(
    {
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        count: { type: Number, default: 0 },
        windowStart: { type: Date, default: Date.now },
    },
    { timestamps: true }
);

otpThrottleSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 3600 });

const otpThrottleModel = mongoose.model("OtpThrottle", otpThrottleSchema);
export default otpThrottleModel;
