import mongoose from "mongoose";

const schema = new mongoose.Schema({
    otp: String,
    email: String,
    isUsed: {
        type: Boolean,
        default: false
    },
    createAt: {
        type: Date,
        default: Date.now()
    },
}, { timestamps: true });

schema.index({ createdAt: 1 }, { expireAfterSeconds: 900 });

schema.index({ email: 1, otp: 1, isUsed: 1 });

const OTPModel = mongoose.model("otp", schema);

export default OTPModel;