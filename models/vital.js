import mongoose from "mongoose";

const vitalSchema = new mongoose.Schema(
  {
    systolic: { type: Number },
    diastolic: { type: Number },
    sugar: { type: Number },
    weight: { type: Number },
    when: { type: String },
    note: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true, index: true },
  },
  { timestamps: true },
);

const vitalModel = mongoose.model("Vital", vitalSchema);
export default vitalModel;
