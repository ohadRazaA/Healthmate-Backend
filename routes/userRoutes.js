import express from 'express';
import { getDashboard, getTimeline } from '../controllers/userController.js';
import { authMiddleware } from '../middlewares/auth.js';
// import { otpLimiter } from '../middlewares/rateLimiter.js';
const router = express.Router();

router.get('/dashboard', authMiddleware, getDashboard);
router.get("/timeline", authMiddleware, getTimeline);

export default router;