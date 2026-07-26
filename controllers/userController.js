import userModel from "../models/userModel.js";
import reportModel from "../models/report.js";
import vitalModel from "../models/vital.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";
import { configDotenv } from "dotenv";
configDotenv();

// How much history the dashboard actually needs on screen: the latest vitals card + a small
// trend chart, and a "recent reports" list capped at a few items. Counts (below) cover the
// "Reports uploaded: N" style stats without pulling every record into memory.
const DASHBOARD_VITALS_LIMIT = 30;
const DASHBOARD_REPORTS_LIMIT = 25;

// Was previously `userModel.findById(...).populate([{path:'vitals'},{path:'reports'}])`, which
// pulled a user's ENTIRE vitals/reports history into memory on every dashboard load (and the
// underlying arrays on the user doc grew unbounded toward Mongo's 16MB document limit — see
// models/userModel.js). Vitals/reports now live purely in their own collections and are queried
// directly here, indexed on `user` + sorted/limited at the DB level — bounded I/O regardless of
// how long the account has existed.
//
// Trade-off worth flagging: this still returns the *N most recent* reports/vitals, not a fully
// paginated list. That's enough for the dashboard (which only ever shows a handful), but a page
// that needs to browse a user's *entire* history (all reports, not just recent ones) should get
// its own paginated endpoint rather than raising these limits.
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

export const getTimeline = async (req, res) => {
    try {
        const reports = await reportModel.find({ user: req.user.id }).sort({ date: -1 });
        // NOTE: vitalModel has no `date` field (only `when` + timestamps) — sorting by `date`
        // here was a no-op (Mongo treats the missing field as null for every doc, so this
        // effectively returned insertion order, not newest-first). Sort by `createdAt` instead.
        const vitals = await vitalModel.find({ user: req.user.id }).sort({ createdAt: -1 });

        return successResponse(res, 200, "Timeline retrieved successfully.", { reports, vitals });
    } catch (error) {
        return errorResponse(res, 500, "Server error. Could not retrieve timeline.", error.message);
    }
};
