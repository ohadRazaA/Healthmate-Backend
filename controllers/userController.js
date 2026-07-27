import userModel from "../models/userModel.js";
import reportModel from "../models/report.js";
import vitalModel from "../models/vital.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";
import { configDotenv } from "dotenv";
configDotenv();

const DASHBOARD_VITALS_LIMIT = 30;
const DASHBOARD_REPORTS_LIMIT = 25;

export const getDashboard = async (req, res) => {
    try {
        const [user, vitals, reports, vitalsCount, reportsCount, analyzedReportsCount] = await Promise.all([
            userModel.findById(req.user.id),
            vitalModel.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(DASHBOARD_VITALS_LIMIT),
            reportModel.find({ user: req.user.id }).sort({ date: -1, createdAt: -1 }).limit(DASHBOARD_REPORTS_LIMIT),
            vitalModel.countDocuments({ user: req.user.id }),
            reportModel.countDocuments({ user: req.user.id }),
            reportModel.countDocuments({ user: req.user.id, status: "analyzed" }),
        ]);

        if (!user) {
            return errorResponse(res, 404, "User not found");
        }

        const data = {
            ...user.toObject(),
            vitals,
            reports,
            vitalsCount,
            reportsCount,
            analyzedReportsCount,
        };

        return successResponse(res, 200, "Dashboard retrieved successfully.", data);
    } catch (error) {
        console.error('Get dashboard error:', error);
        return errorResponse(res, 500, 'Server error. Please try again later.');
    }
};

function parsePagination(query, defaultLimit) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
    return { page, limit, skip: (page - 1) * limit };
}

export const getTimeline = async (req, res) => {
    try {
        const { page: reportsPage, limit: reportsLimit, skip: reportsSkip } = parsePagination(
            { page: req.query.reportsPage, limit: req.query.reportsLimit },
            100
        );
        const { page: vitalsPage, limit: vitalsLimit, skip: vitalsSkip } = parsePagination(
            { page: req.query.vitalsPage, limit: req.query.vitalsLimit },
            100
        );

        const [reports, vitals, reportsTotal, vitalsTotal] = await Promise.all([
            reportModel.find({ user: req.user.id }).sort({ date: -1 }).skip(reportsSkip).limit(reportsLimit),
            vitalModel.find({ user: req.user.id }).sort({ createdAt: -1 }).skip(vitalsSkip).limit(vitalsLimit),
            reportModel.countDocuments({ user: req.user.id }),
            vitalModel.countDocuments({ user: req.user.id }),
        ]);

        return successResponse(res, 200, "Timeline retrieved successfully.", {
            reports,
            vitals,
            reportsPagination: { page: reportsPage, limit: reportsLimit, total: reportsTotal, hasMore: reportsSkip + reports.length < reportsTotal },
            vitalsPagination: { page: vitalsPage, limit: vitalsLimit, total: vitalsTotal, hasMore: vitalsSkip + vitals.length < vitalsTotal },
        });
    } catch (error) {
        return errorResponse(res, 500, "Server error. Could not retrieve timeline.", error.message);
    }
};