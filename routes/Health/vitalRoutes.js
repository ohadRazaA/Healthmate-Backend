import express from 'express';
const router = express.Router();
import { authMiddleware } from '../../middlewares/auth.js'
import { addVital, getVitals } from '../../controllers/vitalController.js'

router.post('/add-vitals', authMiddleware, addVital);
router.get('/get-vitals', authMiddleware, getVitals);
export default router;