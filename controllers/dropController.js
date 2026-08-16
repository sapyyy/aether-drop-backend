import bcrypt from 'bcryptjs';
import { Drop } from '../models/Drop.js';
import { User } from '../models/User.js';
import { generateUniquePin } from '../utils/pinGenerator.js';
import { calculateExpirationDate } from '../utils/retention.js';
import { uploadBufferToB2, deleteObjectFromB2, batchDeleteObjectsFromB2 } from '../utils/s3Client.js';

/**
 * Create a new Drop (Files to Backblaze B2 or Text snippet to MongoDB)
 */
export async function createDrop(req, res) {
  try {
    const { 
      type = 'files', 
      textContent, 
      textTitle, 
      syntax, 
      burnAfterRead = false, 
      pinLock, 
      visibility = 'public',
      userRequestedSeconds
    } = req.body;

    let totalSizeBytes = 0;
    let uploadedFiles = [];

    // 1. Process File Uploads (Backblaze B2)
    if (type === 'files') {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'No files provided for upload.'
        });
      }

      for (const file of req.files) {
        if (file.size > 50 * 1024 * 1024) {
          return res.status(400).json({
            success: false,
            message: `File ${file.originalname} exceeds the 50MB universal capacity limit.`
          });
        }

        totalSizeBytes += file.size;

        // Stream buffer to Backblaze B2
        const b2Result = await uploadBufferToB2(file.buffer, file.originalname, file.mimetype);

        uploadedFiles.push({
          originalName: file.originalname,
          key: b2Result.key,
          url: b2Result.url,
          size: file.size,
          mimeType: file.mimetype,
          r2ETag: b2Result.eTag
        });
      }
    } 
    // 2. Process Text Snippets (MongoDB)
    else if (type === 'text') {
      if (!textContent || !textContent.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Text content cannot be empty.'
        });
      }
      totalSizeBytes = Buffer.byteLength(textContent, 'utf8');
    } else {
      return res.status(400).json({
        success: false,
        message: "Invalid drop type. Must be 'files' or 'text'."
      });
    }

    // 3. Dynamic Size-Weighted Retention Date (Maintains >= 15 Days Buffer)
    const expiresAt = calculateExpirationDate(
      totalSizeBytes, 
      userRequestedSeconds ? parseInt(userRequestedSeconds, 10) : null
    );

    // 4. Generate Unique 6-Digit PIN
    const pin = await generateUniquePin();

    // 5. Optional PIN Lock Hash
    let pinLockHash = null;
    if (pinLock && pinLock.trim()) {
      const salt = await bcrypt.genSalt(10);
      pinLockHash = await bcrypt.hash(pinLock.trim(), salt);
    }

    // 6. Save Drop to MongoDB
    const newDrop = await Drop.create({
      pin,
      type,
      visibility: req.user ? visibility : 'public',
      owner: req.user ? req.user._id : null,
      files: uploadedFiles,
      textContent: type === 'text' ? textContent : '',
      textTitle: textTitle || (type === 'text' ? 'Untitled Snippet' : `${uploadedFiles.length} File(s)`),
      syntax: syntax || 'plaintext',
      totalSizeBytes,
      burnAfterRead: Boolean(burnAfterRead === 'true' || burnAfterRead === true),
      pinLockHash,
      expiresAt
    });

    // 7. Update User Storage Usage Metric if authenticated
    if (req.user) {
      await User.findByIdAndUpdate(req.user._id, {
        $inc: { storageUsedBytes: totalSizeBytes }
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Drop payload created and relayed successfully.',
      drop: {
        id: newDrop._id,
        pin: newDrop.pin,
        type: newDrop.type,
        textTitle: newDrop.textTitle,
        totalSizeBytes: newDrop.totalSizeBytes,
        filesCount: newDrop.files.length,
        burnAfterRead: newDrop.burnAfterRead,
        expiresAt: newDrop.expiresAt,
        files: newDrop.files.map(f => ({
          originalName: f.originalName,
          size: f.size,
          mimeType: f.mimeType,
          url: f.url
        }))
      }
    });

  } catch (error) {
    console.error('Error creating drop:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to create drop.',
      error: error.message
    });
  }
}

/**
 * Retrieve a Drop by its 6-digit PIN.
 * Handles password checks, download counter, and ephemeral burn-on-read.
 */
export async function getDropByPin(req, res) {
  try {
    const { pin } = req.params;
    const { pinLock } = req.body;

    if (!pin || pin.length !== 6) {
      return res.status(400).json({
        success: false,
        message: 'Invalid PIN. Please provide a 6-digit numeric punch code.'
      });
    }

    const drop = await Drop.findOne({
      pin,
      isDeleted: false,
      expiresAt: { $gt: new Date() }
    });

    if (!drop) {
      return res.status(404).json({
        success: false,
        message: 'Payload not found or has expired from the relay network.'
      });
    }

    // Enforce Personal Vault Access Policy: Private vault drops cannot be accessed by guests
    if (drop.visibility === 'private' || (drop.owner && drop.visibility !== 'public')) {
      if (!req.user) {
        return res.status(403).json({
          success: false,
          isPrivateVault: true,
          message: 'This payload belongs to a private personal vault and cannot be accessed by guests. Please sign in with the authorized account.'
        });
      }

      const isOwner = drop.owner && drop.owner.toString() === req.user._id.toString();
      const isAdmin = req.user.role === 'admin';
      if (!isOwner && !isAdmin) {
        return res.status(403).json({
          success: false,
          isPrivateVault: true,
          message: 'Access Denied: You do not have authorization to access this private personal vault payload.'
        });
      }
    }

    // Check optional custom PIN lock
    if (drop.pinLockHash) {
      if (!pinLock) {
        return res.status(403).json({
          success: false,
          requiresPassword: true,
          message: 'This payload is protected by a secondary password lock.'
        });
      }
      const isLockMatch = await bcrypt.compare(pinLock, drop.pinLockHash);
      if (!isLockMatch) {
        return res.status(403).json({
          success: false,
          requiresPassword: true,
          message: 'Incorrect password for this payload.'
        });
      }
    }

    // Increment download count
    drop.downloadCount += 1;

    // Handle Ephemeral Burn-After-Read
    if (drop.burnAfterRead) {
      drop.isDeleted = true;
      await drop.save();

      // Asynchronously purge from Backblaze B2 if it has files
      if (drop.type === 'files' && drop.files.length > 0) {
        const keys = drop.files.map(f => f.key);
        batchDeleteObjectsFromB2(keys).catch(err => console.error('Burn purge error:', err));
      }
    } else {
      await drop.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Payload decrypted successfully.',
      drop: {
        id: drop._id,
        pin: drop.pin,
        type: drop.type,
        textTitle: drop.textTitle,
        textContent: drop.textContent,
        syntax: drop.syntax,
        files: drop.files.map(f => ({
          originalName: f.originalName,
          size: f.size,
          mimeType: f.mimeType,
          url: f.url
        })),
        totalSizeBytes: drop.totalSizeBytes,
        burnAfterRead: drop.burnAfterRead,
        expiresAt: drop.expiresAt,
        createdAt: drop.createdAt
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve payload.',
      error: error.message
    });
  }
}

/**
 * Get drops created by the authenticated user.
 */
export async function getUserDrops(req, res) {
  try {
    const drops = await Drop.find({
      owner: req.user._id,
      isDeleted: false
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: drops.length,
      drops: drops.map(d => ({
        id: d._id,
        pin: d.pin,
        type: d.type,
        textTitle: d.textTitle,
        totalSizeBytes: d.totalSizeBytes,
        filesCount: d.files.length,
        burnAfterRead: d.burnAfterRead,
        downloadCount: d.downloadCount,
        expiresAt: d.expiresAt,
        createdAt: d.createdAt
      }))
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch user drops.',
      error: error.message
    });
  }
}

/**
 * Delete / Purge user's own drop.
 */
export async function deleteDrop(req, res) {
  try {
    const { id } = req.params;

    const drop = await Drop.findOne({
      _id: id,
      owner: req.user._id,
      isDeleted: false
    });

    if (!drop) {
      return res.status(404).json({
        success: false,
        message: 'Drop not found or you do not have permission to delete it.'
      });
    }

    // Delete files from Backblaze B2
    if (drop.type === 'files' && drop.files.length > 0) {
      const keys = drop.files.map(f => f.key);
      await batchDeleteObjectsFromB2(keys);
    }

    drop.isDeleted = true;
    await drop.save();

    // Reclaim storage count
    await User.findByIdAndUpdate(req.user._id, {
      $inc: { storageUsedBytes: -drop.totalSizeBytes }
    });

    return res.status(200).json({
      success: true,
      message: 'Drop permanently purged from the relay network.'
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to delete drop.',
      error: error.message
    });
  }
}
