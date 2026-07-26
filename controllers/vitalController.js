import vitalModel from "../models/vital.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";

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

    // NOTE: no longer $push-ing this id onto user.vitals — that array was removed from
    // userModel (see models/userModel.js). vitalModel already carries `user`, which is all
    // getDashboard/getTimeline/predictionController need to query it directly.

    return successResponse(res, 201, "Vital signs added successfully.", savedVital);
  } catch (error) {
    if (error.name === "ValidationError") {
      const errors = {};
      Object.keys(error.errors).forEach((field) => {
        errors[field] = error.errors[field].message;
      });
      return errorResponse(res, 400, "Validation failed.", errors);
    }
    return errorResponse(res, 500, "Server error. Could not add vital signs.", error.message);
  }
};

// Get all vitals
export const getVitals = async (req, res) => {
  try {
    const vitals = await vitalModel.find({ user: req.user.id }).sort({ createdAt: -1 });
    return successResponse(res, 200, "Vital signs retrieved successfully.", vitals);
  } catch (error) {
    return errorResponse(res, 500, "Server error. Could not retrieve vital signs.", { general: error.message });
  }
};
