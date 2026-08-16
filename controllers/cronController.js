import { Drop } from '../models/Drop.js';
import { User } from '../models/User.js';
import { SystemMetric } from '../models/SystemMetric.js';
import { batchDeleteObjectsFromB2 } from '../utils/s3Client.js';

const CRON_SECRET = process.env.CRON_SECRET;

/**
 * Serverless Cleanup Cron Job for Expired Drops & Large Files
 *
 * Can be triggered via:
 * 1. Vercel Cron Job (configured in vercel.json)
 * 2. External Cron Trigger (e.g. GitHub Actions, cron-job.org)
 * 3. Manual Admin Trigger from Admin Dashboard
 */
export async function cleanupExpiredDrops(req, res) {
  try {
    // Verify Cron Secret if configured
    if (CRON_SECRET) {
      const authHeader = req.headers.authorization;
      const customCronHeader = req.headers['x-cron-secret'];
      const querySecret = req.query?.secret;
      const token = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

      const isAuthorized = token === CRON_SECRET || customCronHeader === CRON_SECRET || querySecret === CRON_SECRET;
      
      // Allow authenticated admin users to trigger cron manually
      const isAdminUser = req.user && req.user.role === 'admin';

      if (!isAuthorized && !isAdminUser) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized cron invocation. Invalid or missing CRON_SECRET.'
        });
      }
    }

    const now = new Date();

    // 1. Find all expired and active drops
    const expiredDrops = await Drop.find({
      isDeleted: false,
      expiresAt: { $lte: now }
    });

    if (expiredDrops.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'Cleanup scan completed. No expired payloads found.',
        purgedCount: 0,
        reclaimedBytes: 0,
        timestamp: now
      });
    }

    let totalReclaimedBytes = 0;
    let b2KeysToDelete = [];
    let userStorageAdjustments = {};

    for (const drop of expiredDrops) {
      totalReclaimedBytes += drop.totalSizeBytes;

      // Collect B2 keys
      if (drop.type === 'files' && drop.files && drop.files.length > 0) {
        for (const f of drop.files) {
          if (f.key) b2KeysToDelete.push(f.key);
        }
      }

      // Track user storage adjustments
      if (drop.owner) {
        const ownerId = drop.owner.toString();
        userStorageAdjustments[ownerId] = (userStorageAdjustments[ownerId] || 0) + drop.totalSizeBytes;
      }
    }

    // 2. Batch Delete Objects from Backblaze B2
    if (b2KeysToDelete.length > 0) {
      await batchDeleteObjectsFromB2(b2KeysToDelete);
    }

    // 3. Mark all expired drops as deleted in MongoDB
    const dropIds = expiredDrops.map(d => d._id);
    await Drop.updateMany(
      { _id: { $in: dropIds } },
      { $set: { isDeleted: true } }
    );

    // 4. Adjust storage metrics for registered users
    for (const [userId, bytesToReclaim] of Object.entries(userStorageAdjustments)) {
      await User.findByIdAndUpdate(userId, {
        $inc: { storageUsedBytes: -bytesToReclaim }
      });
    }

    // 5. Update System Metric Telemetry
    let systemMetric = await SystemMetric.findOne().sort({ createdAt: -1 });
    if (!systemMetric) {
      systemMetric = new SystemMetric();
    }

    systemMetric.totalReclaimedBytesAllTime = (systemMetric.totalReclaimedBytesAllTime || 0) + totalReclaimedBytes;
    systemMetric.lastCronRunAt = now;
    systemMetric.lastCronReclaimedBytes = totalReclaimedBytes;
    systemMetric.lastCronPurgedCount = expiredDrops.length;

    systemMetric.auditLogs.push({
      action: 'CRON_CLEANUP',
      details: `Purged ${expiredDrops.length} expired drops (${(totalReclaimedBytes / (1024 * 1024)).toFixed(2)} MB reclaimed, ${b2KeysToDelete.length} Backblaze B2 files deleted).`,
      actorRole: req.user ? req.user.role : 'cron-worker',
      actorId: req.user ? req.user._id : null,
      ipAddress: req.ip || 'serverless-runner'
    });

    // Keep only latest 100 logs
    if (systemMetric.auditLogs.length > 100) {
      systemMetric.auditLogs = systemMetric.auditLogs.slice(-100);
    }

    await systemMetric.save();

    return res.status(200).json({
      success: true,
      message: 'Serverless size-weighted cleanup completed successfully.',
      purgedCount: expiredDrops.length,
      b2FilesDeleted: b2KeysToDelete.length,
      reclaimedBytes: totalReclaimedBytes,
      reclaimedMB: (totalReclaimedBytes / (1024 * 1024)).toFixed(2),
      timestamp: now
    });

  } catch (error) {
    console.error('Error running cleanup cron:', error);
    return res.status(500).json({
      success: false,
      message: 'Cleanup cron execution failed.',
      error: error.message
    });
  }
}
