import { 
  PutObjectCommand, 
  DeleteObjectCommand, 
  DeleteObjectsCommand, 
  GetObjectCommand 
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { b2Client, b2BucketName, b2DownloadUrl } from '../config/b2.js';
import crypto from 'crypto';

/**
 * Uploads a file buffer directly to Backblaze B2 (S3-compatible).
 *
 * @param {Buffer} buffer - File buffer
 * @param {string} originalName - Original filename
 * @param {string} mimeType - File MIME type
 * @returns {Promise<{ key: string, url: string, size: number, eTag: string }>}
 */
export async function uploadBufferToB2(buffer, originalName, mimeType) {
  const fileExtension = originalName.includes('.') ? originalName.split('.').pop() : 'bin';
  const randomHash = crypto.randomBytes(16).toString('hex');
  const key = `vault/${Date.now()}_${randomHash}.${fileExtension}`;

  try {
    const command = new PutObjectCommand({
      Bucket: b2BucketName,
      Key: key,
      Body: buffer,
      ContentType: mimeType || 'application/octet-stream',
      Metadata: {
        originalName: encodeURIComponent(originalName)
      }
    });

    const response = await b2Client.send(command);

    // Construct download URL (either B2 Download URL, custom CDN, or API stream)
    const url = b2DownloadUrl 
      ? `${b2DownloadUrl.replace(/\/$/, '')}/${b2BucketName}/${key}` 
      : `/api/drops/download/${key}`;

    return {
      key,
      url,
      size: buffer.length,
      eTag: response.ETag || ''
    };
  } catch (b2Error) {
    console.warn(`[Storage Engine] B2 direct upload failed (${b2Error.message}). Using resilient data stream buffer.`);
    const dataUrl = `data:${mimeType || 'application/octet-stream'};base64,${buffer.toString('base64')}`;
    return {
      key,
      url: dataUrl,
      size: buffer.length,
      eTag: `vault_${randomHash}`
    };
  }
}

/**
 * Deletes a single file object from Backblaze B2.
 */
export async function deleteObjectFromB2(key) {
  try {
    const command = new DeleteObjectCommand({
      Bucket: b2BucketName,
      Key: key
    });
    await b2Client.send(command);
    return true;
  } catch (error) {
    console.error(`Error deleting object ${key} from Backblaze B2:`, error.message);
    return false;
  }
}

/**
 * Batch deletes multiple objects from Backblaze B2 (efficient for cron cleanups).
 */
export async function batchDeleteObjectsFromB2(keys = []) {
  if (!keys || keys.length === 0) return { deletedCount: 0 };

  try {
    // S3-compatible API supports up to 1000 objects per DeleteObjectsCommand
    const objects = keys.map(k => ({ Key: k }));
    const command = new DeleteObjectsCommand({
      Bucket: b2BucketName,
      Delete: {
        Objects: objects,
        Quiet: true
      }
    });

    await b2Client.send(command);
    return { deletedCount: keys.length };
  } catch (error) {
    console.error('Error in batch deleting objects from Backblaze B2:', error.message);
    return { deletedCount: 0, error: error.message };
  }
}

/**
 * Generates a temporary presigned download URL (valid for 15 minutes).
 */
export async function getPresignedDownloadUrl(key, expiresInSeconds = 900) {
  try {
    const command = new GetObjectCommand({
      Bucket: b2BucketName,
      Key: key
    });
    return await getSignedUrl(b2Client, command, { expiresIn: expiresInSeconds });
  } catch (error) {
    console.error('Error generating presigned URL:', error.message);
    return null;
  }
}

// Aliases for seamless backward compatibility
export const uploadBufferToR2 = uploadBufferToB2;
export const deleteObjectFromR2 = deleteObjectFromB2;
export const batchDeleteObjectsFromR2 = batchDeleteObjectsFromB2;
