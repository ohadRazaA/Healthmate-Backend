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

        // populate() returns docs in the order of the ObjectId refs stored on the user doc,
        // which is insertion/push order (oldest first) — NOT newest first. The frontend assumes
        // index 0 is the most recent (e.g. Dashboard.jsx's `latest = vitals[0]`), so without this
        // sort it was showing the oldest vital/report as "latest" instead of the newest.
        const sortedUser = user.toObject();
        sortedUser.vitals = [...sortedUser.vitals].sort(
            (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
        );
        sortedUser.reports = [...sortedUser.reports].sort(
            (a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt)
        );

        res.status(200).json({
            data: sortedUser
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