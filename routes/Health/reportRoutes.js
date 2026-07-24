import express from "express";
import { authMiddleware } from "../../middlewares/auth.js";
import upload from "../../middlewares/multer.js";
import { uploadReport, getFileInsights, queryReport, analyzeReport } from "../../controllers/reportController.js";

const router = express.Router();

// Wrapped so multer errors (bad file type, file too large) come back as clean JSON
// instead of Express's default HTML error page / an unhandled exception.
const uploadSingle = (req, res, next) => {
    upload.single("file")(req, res, (err) => {
        if (err) {
            return res.status(400).json({ message: err.message || "File upload error." });
        }
        next();
    });
};

router.post("/upload-report", authMiddleware, uploadSingle, uploadReport);
router.get("/file/:id", authMiddleware, getFileInsights);
router.post("/file/:id/analyze", authMiddleware, analyzeReport);
router.post("/file/:id/query", authMiddleware, queryReport);

export default router;
