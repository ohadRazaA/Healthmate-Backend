import userModel from "../models/userModel.js";
import reportModel from "../models/report.js";
import vitalModel from "../models/vital.js";
import { configDotenv } from "dotenv";
configDotenv();

export const getDashboard = async (req, res) => {
    try {
        const user = await userModel
            .findById(req.user.id).populate([{ path: 'vitals' }, { path: 'reports' }]);

        if (!user) {
            return res.status(404).json({
                message: "User not found"
            });
        }
        res.status(200).json({
            data: user
        });
    } catch (error) {
        console.error('Get user error:', error);
        res.status(500).json({ 
            message: 'Server error. Please try again later.' 
        });
    }
};

export const getTimeline = async (req, res) => {
    try {
        const reports = await reportModel.find({ user: req.user.id }).sort({ date: -1 });
        const vitals = await vitalModel.find({ user: req.user.id }).sort({ date: -1 });

        return res.status(200).json({
            message: "Timeline retrieved successfully.",
            data: {
                reports,
                vitals,
            },
        });
    } catch (error) {
        return res.status(500).json({
            message: "Server error. Could not retrieve timeline.",
            errors: error.message,
        });
    }
};