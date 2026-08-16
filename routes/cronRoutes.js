import express from 'express';
import { cleanupExpiredDrops } from '../controllers/cronController.js';
import { optionalAuth } from '../middleware/auth.js';

const router = express.Router();

// Support both GET and POST for Vercel Cron and HTTP schedulers
router.get('/cleanup', optionalAuth, cleanupExpiredDrops);
router.post('/cleanup', optionalAuth, cleanupExpiredDrops);

export default router;
