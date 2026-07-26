import memberModel from "../models/member.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";

export const addMember = async (req, res) => {
  try {
    const { name, relation, age, avatar, email, phone } = req.body;

    if (!name || !relation || typeof age === "undefined") {
      return errorResponse(res, 400, "Name, relation, and age are required fields.");
    }

    const newMember = new memberModel({
      name,
      relation,
      age,
      avatar: avatar ? avatar.trim() : '',
      email: email ? email.trim() : '',
      phone: phone ? phone.trim() : ''
    });

    const savedMember = await newMember.save();

    return successResponse(res, 201, "Family member added successfully.", savedMember);
  } catch (error) {
    if (error.name === "ValidationError") {
      const errors = {};
      Object.keys(error.errors).forEach((field) => {
        errors[field] = error.errors[field].message;
      });
      return errorResponse(res, 400, "Validation failed.", errors);
    }
    return errorResponse(res, 500, "Server error. Could not add member.", error.message);
  }
};

// Get all members
export const getAllMembers = async (req, res) => {
  try {
    const members = await memberModel.find().sort({ createdAt: -1 });
    return successResponse(res, 200, "Family members retrieved successfully.", members);
  } catch (error) {
    return errorResponse(res, 500, "Server error. Could not retrieve members.", { general: error.message });
  }
};

export const getSingleMember = async (req, res) => {
  try {
    const member = await memberModel.findById(req.params.id);
    if (!member) {
      return errorResponse(res, 404, "Member not found");
    }
    return successResponse(res, 200, "Member retrieved successfully.", member);
  } catch (error) {
    return errorResponse(res, 500, "Error retrieving member", error.message);
  }
};
