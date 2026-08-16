import { Drop } from '../models/Drop.js';
import { User } from '../models/User.js';
import { SystemMetric } from '../models/SystemMetric.js';
import { batchDeleteObjectsFromB2 } from '../utils/s3Client.js';

// Default 10GB storage limit (Backblaze B2 Free Tier Cap: 10,737,418,240 bytes)
const DEFAULT_MAX_STORAGE_LIMIT_BYTES = 10 * 1024 * 1024 * 1024; 

/**
 * Get Comprehensive Admin Dashboard Telemetry & Quota Status
 */
export async function getDashboardStats(req, res) {
  try {
    const maxStorageLimitBytes = parseInt(
      process.env.MAX_STORAGE_LIMIT_BYTES || DEFAULT_MAX_STORAGE_LIMIT_BYTES, 
      10
    );

    // Aggregate storage used across all active (non-deleted) drops
    const storageAgg = await Drop.aggregate([
      { $match: { isDeleted: false } },
      {
        $group: {
          _id: null,
          totalBytes: { $sum: '$totalSizeBytes' },
          totalDrops: { $sum: 1 },
          fileDrops: {
            $sum: { $cond: [{ $eq: ['$type', 'files'] }, 1, 0] }
          },
          textDrops: {
            $sum: { $cond: [{ $eq: ['$type', 'text'] }, 1, 0] }
          },
          totalFilesCount: { $sum: { $size: { $ifNull: ['$files', []] } } }
        }
      }
    ]);

    const stats = storageAgg[0] || {
      totalBytes: 0,
      totalDrops: 0,
      fileDrops: 0,
      textDrops: 0,
      totalFilesCount: 0
    };

    const totalUsers = await User.countDocuments();
    const metricDoc = await SystemMetric.findOne().sort({ createdAt: -1 });

    const totalStorageUsedBytes = stats.totalBytes;
    const remainingStorageBytes = Math.max(0, maxStorageLimitBytes - totalStorageUsedBytes);
    const storageUsagePercentage = ((totalStorageUsedBytes / maxStorageLimitBytes) * 100).toFixed(2);

    return res.status(200).json({
      success: true,
      data: {
        storage: {
          maxLimitBytes: maxStorageLimitBytes,
          usedBytes: totalStorageUsedBytes,
          remainingBytes: remainingStorageBytes,
          usagePercentage: parseFloat(storageUsagePercentage),
          maxLimitGB: (maxStorageLimitBytes / (1024 * 1024 * 1024)).toFixed(2),
          usedGB: (totalStorageUsedBytes / (1024 * 1024 * 1024)).toFixed(3),
          remainingGB: (remainingStorageBytes / (1024 * 1024 * 1024)).toFixed(3)
        },
        telemetry: {
          totalActiveDrops: stats.totalDrops,
          totalFileDrops: stats.fileDrops,
          totalTextDrops: stats.textDrops,
          totalIndividualFiles: stats.totalFilesCount,
          totalUsers,
          totalReclaimedBytesAllTime: metricDoc?.totalReclaimedBytesAllTime || 0,
          lastCronRunAt: metricDoc?.lastCronRunAt || null,
          lastCronReclaimedBytes: metricDoc?.lastCronReclaimedBytes || 0
        },
        auditLogs: metricDoc?.auditLogs?.slice(-10).reverse() || []
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch admin telemetry.',
      error: error.message
    });
  }
}

/**
 * Get all registered users with storage usage and roles.
 */
export async function getAllUsers(req, res) {
  try {
    const { page = 1, limit = 20, search = '' } = req.query;

    const query = {};
    if (search) {
      query.$or = [
        { username: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }

    const totalUsers = await User.countDocuments(query);
    const users = await User.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit, 10));

    return res.status(200).json({
      success: true,
      pagination: {
        total: totalUsers,
        page: parseInt(page, 10),
        pages: Math.ceil(totalUsers / limit)
      },
      users: users.map(u => ({
        id: u._id,
        username: u.username,
        email: u.email,
        role: u.role,
        storageUsedBytes: u.storageUsedBytes,
        storageUsedMB: (u.storageUsedBytes / (1024 * 1024)).toFixed(2),
        isBanned: u.isBanned,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt
      }))
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch users.',
      error: error.message
    });
  }
}

/**
 * Change user role (Admin promotion/demotion)
 */
export async function updateUserRole(req, res) {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid role. Role must be 'user' or 'admin'."
      });
    }

    const user = await User.findByIdAndUpdate(id, { role }, { new: true });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    return res.status(200).json({
      success: true,
      message: `User ${user.username} role updated to '${role}'.`,
      user: { id: user._id, username: user.username, role: user.role }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to update user role.',
      error: error.message
    });
  }
}

/**
 * Toggle user ban status.
 */
export async function toggleUserBan(req, res) {
  try {
    const { id } = req.params;
    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    user.isBanned = !user.isBanned;
    await user.save();

    return res.status(200).json({
      success: true,
      message: `User ${user.username} has been ${user.isBanned ? 'banned' : 'unbanned'}.`,
      isBanned: user.isBanned
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to toggle ban status.',
      error: error.message
    });
  }
}

/**
 * Get all drops in the system (Search, filter, view size & expiration).
 */
export async function getAllDrops(req, res) {
  try {
    const { page = 1, limit = 20, search = '', type } = req.query;

    const query = { isDeleted: false };
    if (type && ['files', 'text'].includes(type)) {
      query.type = type;
    }
    if (search) {
      query.$or = [
        { pin: { $regex: search, $options: 'i' } },
        { textTitle: { $regex: search, $options: 'i' } },
        { 'files.originalName': { $regex: search, $options: 'i' } }
      ];
    }

    const totalDrops = await Drop.countDocuments(query);
    const drops = await Drop.find(query)
      .populate('owner', 'username email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit, 10));

    return res.status(200).json({
      success: true,
      pagination: {
        total: totalDrops,
        page: parseInt(page, 10),
        pages: Math.ceil(totalDrops / limit)
      },
      drops: drops.map(d => ({
        id: d._id,
        pin: d.pin,
        type: d.type,
        textTitle: d.textTitle,
        owner: d.owner ? d.owner.username : 'Anonymous (Guest)',
        totalSizeBytes: d.totalSizeBytes,
        totalSizeMB: (d.totalSizeBytes / (1024 * 1024)).toFixed(2),
        filesCount: d.files?.length || 0,
        files: d.files?.map(f => ({ originalName: f.originalName, size: f.size, mimeType: f.mimeType })),
        burnAfterRead: d.burnAfterRead,
        downloadCount: d.downloadCount,
        expiresAt: d.expiresAt,
        createdAt: d.createdAt
      }))
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch drops.',
      error: error.message
    });
  }
}

/**
 * Administrative permanent purge of any drop.
 */
export async function adminPurgeDrop(req, res) {
  try {
    const { id } = req.params;
    const drop = await Drop.findById(id);

    if (!drop) {
      return res.status(404).json({ success: false, message: 'Drop not found.' });
    }

    // Delete files from Backblaze B2
    if (drop.type === 'files' && drop.files.length > 0) {
      const keys = drop.files.map(f => f.key);
      await batchDeleteObjectsFromB2(keys);
    }

    drop.isDeleted = true;
    await drop.save();

    // Adjust user storage metric if owned
    if (drop.owner) {
      await User.findByIdAndUpdate(drop.owner, {
        $inc: { storageUsedBytes: -drop.totalSizeBytes }
      });
    }

    return res.status(200).json({
      success: true,
      message: `Payload [PIN: ${drop.pin}] permanently purged from the network.`
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to purge drop.',
      error: error.message
    });
  }
}
