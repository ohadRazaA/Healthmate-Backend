import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true, select: false },
    dateOfBirth: { type: Date },
    sex: {
      type: String,
      enum: ["male", "female"],
      default: "male",
    },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: "Member" }],
    type: {
      type: String,
      enum: ["user", "admin", "vendor"],
      default: "user",
    },
    isVerified: { type: Boolean, default: false },
    TwoFAEnabled: { type: Boolean, default: false },
    passwordChangedAt: { type: Date },
    avatar: {
      type: String,
      default: "https://res.cloudinary.com/doxunnujg/image/upload/v1766140938/hi_fk5gyf.png",
      set: v => (v === '' ? undefined : v),
    },
    // NOTE: vitals/reports are intentionally NOT stored as arrays here. Every vital/report doc
    // already has a `user` ref (see models/vital.js, models/report.js) — querying those
    // collections directly (as userController.getDashboard/getTimeline do) scales to any amount
    // of history. An array here would grow forever and risk hitting MongoDB's 16MB document
    // limit for long-lived accounts, and would force every dashboard load to pull the user's
    // *entire* history into memory just to read the last few records.
  },
  { timestamps: true }
);

userSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 172800, partialFilterExpression: { isVerified: false } }
);

const userModel = mongoose.model("user", userSchema);
export default userModel;
