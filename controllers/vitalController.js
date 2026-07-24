import vitalModel from "../models/vital.js";
import userModel from "../models/userModel.js";

export const addVital = async (req, res) => {
  try {
    const { systolic, diastolic, sugar, weight, bmi, age, sex, when, note } = req.body;

    const newVital = new vitalModel({
      user: req.user?.id,
      systolic,
      diastolic,
      sugar,
      weight,
      bmi,
      age,
      sex,
      when,
      note,
    });

    const savedVital = await newVital.save();

    await userModel.findByIdAndUpdate(req.user.id, {
      $push: { vitals: savedVital._id },
    });

    return res.status(201).json({
      message: "Vital signs added successfully.",
      data: savedVital,
    });
  } catch (error) {
    let errors = {};
    if (error.name === "ValidationError") {
      Object.keys(error.errors).forEach((field) => {
        errors[field] = error.errors[field].message;
      });
      return res.status(400).json({
        message: "Validation failed.",
        errors,
      });
    }
    return res.status(500).json({
      message: "Server error. Could not add vital signs.",
      errors: error.message,
    });
  }
}

// Get all vitals
export const getVitals = async (req, res) => {
  try {
    const vitals = await vitalModel.find({ user: req.user.id }).sort({ createdAt: -1 });

    return res.status(200).json({
      message: "Vital signs retrieved successfully.",
      data: vitals,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Server error. Could not retrieve vital signs.",
      errors: { general: error.message },
    });
  }
};


