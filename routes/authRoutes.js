import express from 'express';
import { signupController, loginController, resendOtpController, OTPVerifyController, changePasswordController, forgotPasswordController, resetPasswordController, getUser, logoutController } from '../controllers/authController.js';
import { authMiddleware } from '../middlewares/auth.js';
import { authLimiter } from '../middlewares/rateLimiter.js';
const router = express.Router();

router.post('/signup', authLimiter, signupController);
router.post('/login', authLimiter, loginController);
router.post('/otp-verify', authLimiter, OTPVerifyController);
router.post('/resend-otp', resendOtpController);
router.put('/change-password', authMiddleware, changePasswordController);
router.post('/forgot-password', authLimiter, forgotPasswordController);
router.post('/reset-password', authLimiter, resetPasswordController);
router.post('/logout', authMiddleware, logoutController);
router.get('/me', authMiddleware, authLimiter, getUser);
export default router;