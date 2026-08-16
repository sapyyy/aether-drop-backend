import { S3Client } from '@aws-sdk/client-s3';

/**
 * Cloudflare R2 S3-Compatible Storage Client
 * Cloudflare R2 endpoints use https://<ACCOUNT_ID>.r2.cloudflarestorage.com
 */
const accountId = process.env.CLOUDFLARE_R2_ACCOUNT_ID;
const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;

export const r2BucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME || 'aetherdrop-vault';
export const r2PublicUrl = process.env.CLOUDFLARE_R2_PUBLIC_URL || '';

export const r2Client = new S3Client({
  region: 'auto',
  endpoint: accountId ? `https://${accountId}.r2.cloudflarestorage.com` : 'https://mock.r2.cloudflarestorage.com',
  credentials: {
    accessKeyId: accessKeyId || 'mock_access_key',
    secretAccessKey: secretAccessKey || 'mock_secret_key'
  }
});
