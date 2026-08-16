import express from 'express';
import { register, login, getMe } from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

// Apply general rate limiting to auth endpoints
router.use(apiLimiter);

router.post('/register', register);
router.post('/login', login);
router.get('/me', requireAuth, getMe);

export default router;
