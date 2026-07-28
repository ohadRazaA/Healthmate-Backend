import userModel from "../models/userModel.js";
import bcrypt from 'bcrypt';
import jwt from "jsonwebtoken";
import OTPModel from "../models/otp.js";
import otpThrottleModel from "../models/otpThrottle.js";
import tokenBlacklistModel from "../models/tokenBlacklist.js";
import { hashToken } from "../utils/tokenHash.js";
import { sendMail, sendPasswordResetMail } from "../utils/sendEmail.js";
import { successResponse, errorResponse } from "../utils/apiResponse.js";
import { configDotenv } from "dotenv";
configDotenv();

const JWT_PRIVATE_KEY = process.env.JWT_PRIVATE_KEY;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const BCRYPT_SALT_ROUNDS = 12;
const OTP_EXPIRY_MINUTES = 5;
const OTP_RESEND_MAX = 2;
const OTP_RESEND_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const generateToken = (userId) => {
    return jwt.sign(
        { id: userId },
        JWT_PRIVATE_KEY,
        { expiresIn: JWT_EXPIRES_IN }
    );
};

const validateSignupInput = (firstName, lastName, email, password, dateOfBirth, sex) => {
    const errors = [];
    if (!firstName?.trim()) errors.push('First name is required');
    if (!lastName?.trim()) errors.push('Last name is required');
    if (!email?.trim()) errors.push('Email is required');
    if (!password) errors.push('Password is required');
    if (dateOfBirth && Number.isNaN(new Date(dateOfBirth).getTime())) {
        errors.push('Invalid date of birth');
    }

    if (sex && !['male', 'female', 'other', 'prefer_not_to_say'].includes(sex)) {
        errors.push('Invalid sex value');
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email && !emailRegex.test(email)) {
        errors.push('Invalid email format');
    }
    if (password && password.length < 8) {
        errors.push('Password must be at least 8 characters long');
    }
    return errors;
};

const signupController = async (req, res) => {
    try {
        const { firstName, lastName, email, password, dateOfBirth, sex } = req.body;

        const validationErrors = validateSignupInput(firstName, lastName, email, password, dateOfBirth, sex);
        if (validationErrors.length > 0) {
            return errorResponse(res, 400, "Validation failed", validationErrors);
        }

        const normalizedEmail = email.toLowerCase().trim();

        const isExist = await userModel.findOne({ email: normalizedEmail });
        if (isExist) {
            return errorResponse(res, 409, "Email already registered");
        }

        const hashedPassword = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

        const user = await userModel.create({
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            email: normalizedEmail,
            password: hashedPassword,
            dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : undefined,
            sex: sex || 'prefer_not_to_say',
            type: 'user',
            isVerified: false
        });
        try {
            await sendMail(normalizedEmail, user);
        } catch (emailError) {
            console.error('Signup verification email failed:', emailError);
        }

        return successResponse(res, 201, "User registered successfully! Please check your email for verification.", user);

    } catch (error) {
        console.error('Signup error:', error);
        if (error.code === 11000) {
            return errorResponse(res, 409, "Email already registered");
        }
        return errorResponse(res, 500, "Registration failed. Please try again later.");
    }
};

const loginController = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email?.trim() || !password) {
            return errorResponse(res, 400, "Email and password are required");
        }

        const normalizedEmail = email.toLowerCase().trim();
        const user = await userModel.findOne({ email: normalizedEmail }).select('+password');

        if (!user) {
            return errorResponse(res, 401, "Invalid email or password");
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return errorResponse(res, 401, "Invalid email or password");
        }

        if (!user.isVerified || user.TwoFAEnabled) {
            try {
                await sendMail(normalizedEmail, user);
            } catch (emailError) {
                console.error('OTP email sending failed:', emailError);
                return errorResponse(res, 502, "Failed to send 2FA email. Please try again.");
            }

            return successResponse(
                res,
                200,
                user.isVerified ? "2FA code sent to your email" : "Please verify your email. OTP sent.",
                user,
                { requiresVerification: true }
            );
        }

        await userModel.findByIdAndUpdate(user._id, {
            lastLoginAt: new Date()
        });

        const token = generateToken(user._id);

        const userResponse = user.toObject();
        delete userResponse.password;

        return successResponse(res, 200, "Login successful", userResponse, { token });

    } catch (error) {
        console.error('Login error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

const resendOtpController = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email?.trim()) {
            return errorResponse(res, 400, "Email is required");
        }

        const normalizedEmail = email.toLowerCase().trim();

        const user = await userModel.findOne({ email: normalizedEmail });
        if (!user) {
            return errorResponse(res, 404, "No account found with this email.");
        }

        const now = Date.now();
        let throttle = await otpThrottleModel.findOne({ email: normalizedEmail });
        if (!throttle) {
            throttle = new otpThrottleModel({ email: normalizedEmail, count: 0, windowStart: new Date(now) });
        }

        // Window expired — reset the count and start a fresh 10-minute window.
        if (now - throttle.windowStart.getTime() > OTP_RESEND_WINDOW_MS) {
            throttle.count = 0;
            throttle.windowStart = new Date(now);
        }

        if (throttle.count >= OTP_RESEND_MAX) {
            const retryAfterMs = OTP_RESEND_WINDOW_MS - (now - throttle.windowStart.getTime());
            const retryAfterMin = Math.max(1, Math.ceil(retryAfterMs / 60000));
            return errorResponse(
                res,
                429,
                `Too many resend attempts. Please try again in ${retryAfterMin} minute${retryAfterMin === 1 ? "" : "s"}.`,
                null,
                { retryAfterMs, resendsRemaining: 0 }
            );
        }

        try {
            await sendMail(normalizedEmail, user);
        } catch (emailError) {
            console.error('Resend OTP email failed:', emailError);
            return errorResponse(res, 502, "Failed to send OTP email. Please try again.");
        }

        throttle.count += 1;
        await throttle.save();

        const resendsRemaining = Math.max(0, OTP_RESEND_MAX - throttle.count);
        return successResponse(res, 200, "A new OTP has been sent to your email.", null, {
            resendsRemaining,
            cooldownMs: resendsRemaining === 0 ? OTP_RESEND_WINDOW_MS : null,
        });
    } catch (error) {
        console.error('Resend OTP error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

const OTPVerifyController = async (req, res) => {
    try {
        const { otp, email, id } = req.body;

        if (!otp || !email || !id) {
            return errorResponse(res, 400, "OTP, email, and user ID are required");
        }

        const normalizedEmail = email.toLowerCase().trim();

        const otpDoc = await OTPModel.findOne({
            email: normalizedEmail,
            otp: otp.trim(),
            isUsed: false
        });

        if (!otpDoc) {
            return errorResponse(res, 401, "Invalid or expired OTP");
        }

        const otpAge = Date.now() - otpDoc.createdAt.getTime();
        const otpExpiryMs = OTP_EXPIRY_MINUTES * 60 * 1000;

        if (otpAge > otpExpiryMs) {
            return errorResponse(res, 401, "OTP has expired. Please request a new one.");
        }

        otpDoc.isUsed = true;
        await otpDoc.save();

        const user = await userModel.findOneAndUpdate(
            { email: normalizedEmail, _id: id },
            { isVerified: true },
            { new: true }
        );

        if (!user) {
            return errorResponse(res, 404, "User not found");
        }

        const token = generateToken(user._id);

        const userResponse = user.toObject();
        delete userResponse.password;

        return successResponse(res, 200, "Account verified successfully", userResponse, { token });

    } catch (error) {
        console.error('OTP verification error:', error);
        return errorResponse(res, 500, "Verification failed. Please try again later.");
    }
};

const forgotPasswordController = async (req, res) => {
    try {
        const { email } = req.body;

        if (!email?.trim()) {
            return errorResponse(res, 400, "Email is required");
        }

        const normalizedEmail = email.toLowerCase().trim();

        const user = await userModel.findOne({ email: normalizedEmail });
        if (!user) {
            return errorResponse(res, 404, "No account found with this email.");
        }

        await sendPasswordResetMail(normalizedEmail);

        return successResponse(res, 200, "Password reset OTP sent to your email.");
    } catch (error) {
        console.error('Forgot password error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

const changePasswordController = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return errorResponse(res, 400, "Current password and new password are required");
        }

        if (newPassword.length < 8) {
            return errorResponse(res, 400, "New password must be at least 8 characters long");
        }

        const user = await userModel.findById(req.user.id).select("+password");
        if (!user) {
            return errorResponse(res, 404, "User not found");
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            return errorResponse(res, 401, "Current password is incorrect");
        }

        if (currentPassword === newPassword) {
            return errorResponse(res, 400, "New password must be different from the current password");
        }

        user.password = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
        // Invalidates any token issued before now (see authMiddleware) — so this
        // password change also signs the user out of any other device/tab.
        user.passwordChangedAt = new Date();
        await user.save();

        return successResponse(res, 200, "Password changed successfully.");
    } catch (error) {
        console.error('Change password error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

const resetPasswordController = async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;

        if (!email?.trim() || !otp?.toString().trim() || !newPassword) {
            return errorResponse(res, 400, "Email, OTP, and new password are required");
        }

        if (newPassword.length < 8) {
            return errorResponse(res, 400, "Password must be at least 8 characters long");
        }

        const normalizedEmail = email.toLowerCase().trim();

        const otpDoc = await OTPModel.findOne({
            email: normalizedEmail,
            otp: otp.toString().trim(),
            isUsed: false
        });

        if (!otpDoc) {
            return errorResponse(res, 401, "Invalid or expired OTP");
        }

        const otpAge = Date.now() - otpDoc.createdAt.getTime();
        const otpExpiryMs = OTP_EXPIRY_MINUTES * 60 * 1000;

        if (otpAge > otpExpiryMs) {
            return errorResponse(res, 401, "OTP has expired. Please request a new one.");
        }

        const user = await userModel.findOne({ email: normalizedEmail });
        if (!user) {
            return errorResponse(res, 404, "User not found");
        }

        const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
        user.password = hashedPassword;
        // Same as change-password: invalidates any token issued before now.
        user.passwordChangedAt = new Date();
        await user.save();

        otpDoc.isUsed = true;
        await otpDoc.save();

        return successResponse(res, 200, "Password reset successfully.");
    } catch (error) {
        console.error('Reset password error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

const getUser = async (req, res) => {
    try {
        const user = await userModel.findById(req.user.id);

        if (!user) {
            return errorResponse(res, 404, "User not found");
        }
        return successResponse(res, 200, "OK", user);
    } catch (error) {
        console.error('Get user error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

const logoutController = async (req, res) => {
    try {
        const token = req.headers.authorization?.split(" ")[1];
        if (!token) {
            return errorResponse(res, 400, "No token provided");
        }

        // Already verified by authMiddleware, so this is just reading the claims back out —
        // no need to verify the signature again.
        const decoded = jwt.decode(token);

        await tokenBlacklistModel.create({
            tokenHash: hashToken(token),
            user: req.user.id,
            expiresAt: new Date(decoded.exp * 1000),
        });

        return successResponse(res, 200, "Logged out successfully.");
    } catch (error) {
        if (error.code === 11000) {
            return successResponse(res, 200, "Logged out successfully.");
        }
        console.error('Logout error:', error);
        return errorResponse(res, 500, "Server error. Please try again later.");
    }
};

export {
    signupController,
    loginController,
    resendOtpController,
    OTPVerifyController,
    changePasswordController,
    forgotPasswordController,
    resetPasswordController,
    getUser,
    logoutController
};