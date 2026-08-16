import express from 'express';
import { 
  createDrop, 
  getDropByPin, 
  getUserDrops, 
  deleteDrop,
  streamFileDownload
} from '../controllers/dropController.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { uploadLimiter, pinBruteForceLimiter, apiLimiter } from '../middleware/rateLimiter.js';
import { uploadMiddleware } from '../middleware/upload.js';

const router = express.Router();

// 1. Create Drop (Files up to 50MB to Cloudflare R2 or Text snippets to MongoDB)
router.post(
  '/create',
  uploadLimiter,
  optionalAuth,
  uploadMiddleware.array('files', 10),
  createDrop
);

// 2. Lookup & Decrypt Payload by 6-Digit PIN
router.post(
  '/lookup/:pin',
  pinBruteForceLimiter,
  optionalAuth,
  getDropByPin
);

// 3. Binary Stream Download Endpoint
router.get(
  '/download/*',
  streamFileDownload
);

// 4. User's Personal Drop History & Vault
router.get(
  '/my-drops',
  apiLimiter,
  requireAuth,
  getUserDrops
);

// 5. Delete / Purge User's Drop
router.delete(
  '/:id',
  apiLimiter,
  requireAuth,
  deleteDrop
);

export default router;
