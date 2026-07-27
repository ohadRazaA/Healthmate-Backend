import mongoose from "mongoose";

const vitalSchema = new mongoose.Schema(
  {
    systolic: { type: Number },
    diastolic: { type: Number },
    sugar: { type: Number },
    weight: { type: Number },
    bmi: { type: Number },
    age: { type: Number },
    sex: { type: String },
    when: { type: String },
    note: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true, index: true },
  },
  { timestamps: true },
);

vitalSchema.index({ user: 1, createdAt: -1 });

const vitalModel = mongoose.model("Vital", vitalSchema);
export default vitalModel;
