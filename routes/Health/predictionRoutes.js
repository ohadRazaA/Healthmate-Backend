import express from "express";
import { authMiddleware } from "../../middlewares/auth.js";
import {
    triggerPrediction,
    getLatestPrediction,
    getRiskChatHistory,
    queryRiskChat,
} from "../../controllers/predictionController.js";

const router = express.Router();

router.post("/predict", authMiddleware, triggerPrediction);
router.get("/predict/latest", authMiddleware, getLatestPrediction);

router.get("/risk-chat/history", authMiddleware, getRiskChatHistory);
router.post("/risk-chat/query", authMiddleware, queryRiskChat);

export default router;
