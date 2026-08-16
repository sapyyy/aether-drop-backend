import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { S3Client } from '@aws-sdk/client-s3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

/**
 * Backblaze B2 S3-Compatible Storage Client
 */
const keyId = process.env.B2_APPLICATION_KEY_ID || process.env.B2_KEY_ID;
const applicationKey = process.env.B2_APPLICATION_KEY || process.env.B2_APP_KEY;
const region = process.env.B2_REGION || 'us-east-005';
const endpoint = process.env.B2_ENDPOINT || `https://s3.${region}.backblazeb2.com`;

export const b2BucketName = process.env.B2_BUCKET_NAME || 'aether-drop-storage';
export const b2DownloadUrl = process.env.B2_DOWNLOAD_URL || '';

export const b2Client = new S3Client({
  region: region,
  endpoint: endpoint,
  credentials: {
    accessKeyId: keyId || 'mock_b2_key_id',
    secretAccessKey: applicationKey || 'mock_b2_app_key'
  }
});
