import express from 'express';
import { signupController, loginController, OTPVerifyController, changePasswordController, forgotPasswordController, resetPasswordController, getUser } from '../controllers/authController.js';
import { authMiddleware } from '../middlewares/auth.js';
// import { otpLimiter } from '../middlewares/rateLimiter.js';
const router = express.Router();

router.post('/signup', signupController);
router.post('/login', loginController);
router.post('/otp-verify', OTPVerifyController);
router.put('/change-password', authMiddleware, changePasswordController);
router.post('/forgot-password', forgotPasswordController);
router.post('/reset-password', resetPasswordController);
router.get('/me', authMiddleware, getUser);
export default router;