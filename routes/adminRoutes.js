import express from 'express';
import { 
  getDashboardStats, 
  getAllUsers, 
  updateUserRole, 
  toggleUserBan, 
  getAllDrops, 
  adminPurgeDrop 
} from '../controllers/adminController.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { apiLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

// Enforce authentication, rate limiting, and admin role on all admin routes
router.use(apiLimiter);
router.use(requireAuth);
router.use(requireRole(['admin']));

// 1. Dashboard Telemetry & Quota Status
router.get('/dashboard', getDashboardStats);

// 2. User Management
router.get('/users', getAllUsers);
router.patch('/users/:id/role', updateUserRole);
router.patch('/users/:id/ban', toggleUserBan);

// 3. Drop Management & Global Purge
router.get('/drops', getAllDrops);
router.delete('/drops/:id', adminPurgeDrop);

export default router;
