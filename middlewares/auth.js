import jwt from "jsonwebtoken"
import userModel from "../models/userModel.js"
import tokenBlacklistModel from "../models/tokenBlacklist.js"
import { hashToken } from "../utils/tokenHash.js"
import { configDotenv } from "dotenv";
configDotenv();

const verifyAndAuthorize = async (req) => {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) {
        const err = new Error("unAuthorized user");
        err.status = 401;
        throw err;
    }

    const decoded = jwt.verify(token, process.env.JWT_PRIVATE_KEY);
    if (!decoded?.id) {
        const err = new Error("unAuthorized user");
        err.status = 401;
        throw err;
    }

    const [isBlacklisted, user] = await Promise.all([
        tokenBlacklistModel.exists({ tokenHash: hashToken(token) }),
        userModel.findById(decoded.id),
    ]);

    if (isBlacklisted) {
        const err = new Error("Session has been logged out. Please log in again.");
        err.status = 401;
        throw err;
    }

    if (!user) {
        const err = new Error("unAuthorized user");
        err.status = 401;
        throw err;
    }

    if (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime()) {
        const err = new Error("Your password was changed. Please log in again.");
        err.status = 401;
        throw err;
    }

    return { decoded, user };
};

export const authMiddleware = async (req, res, next) => {
    try {
        const { decoded } = await verifyAndAuthorize(req);
        req.user = decoded;
        next();
    } catch (error) {
        res.status(error.status || 401).json({
            message: error.status ? error.message : "unAuthorized user",
            ...(error.status ? {} : { error: error.message }),
        });
    }
}


export const adminAuthMiddleware = async (req, res, next) => {
    try {
        const { decoded, user } = await verifyAndAuthorize(req);

        if (user.type !== "admin") {
            return res.status(403).json({
                message: "Only Admin can access this API!"
            })
        }
        req.user = decoded;
        next()
    } catch (error) {
        res.status(error.status || 401).json({
            message: error.status ? error.message : "unAuthorized user",
        })
    }
}