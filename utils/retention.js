/**
 * Size-Weighted Retention Algorithm for AetherDrop
 *
 * Requirements:
 * 1. Maintain a minimum safety buffer of 15 days (360 hours).
 * 2. Larger files scale proportionally closer to deletion to preserve server & storage quotas.
 * 3. Text and lightweight files retain up to 30 days.
 *
 * Formula:
 * - Base Buffer = 15 Days
 * - Max Retention = 30 Days
 * - Size Decay = (fileSizeBytes / 50MB) * 15 Days
 * - Retention Days = Max Retention - Size Decay
 */

const MIN_BUFFER_DAYS = 15;
const MAX_RETENTION_DAYS = 30;
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50MB

/**
 * Calculates the exact expiration Date for a given payload size and optional user preference.
 *
 * @param {number} sizeInBytes - Total payload size in bytes
 * @param {number|null} userRequestedSeconds - Optional user specified lifespan (e.g., 900 for 15m, 3600 for 1h)
 * @returns {Date} Expiration timestamp
 */
export function calculateExpirationDate(sizeInBytes = 0, userRequestedSeconds = null) {
  const now = Date.now();

  // If user explicitly picked an ephemeral shorter lifetime (e.g., 15m, 1h, 12h, 24h)
  if (userRequestedSeconds && userRequestedSeconds > 0) {
    const userExpiry = new Date(now + userRequestedSeconds * 1000);
    return userExpiry;
  }

  // Calculate size-weighted retention days
  const clampedSize = Math.min(Math.max(0, sizeInBytes), MAX_FILE_SIZE_BYTES);
  const sizeRatio = clampedSize / MAX_FILE_SIZE_BYTES;
  const decayDays = sizeRatio * (MAX_RETENTION_DAYS - MIN_BUFFER_DAYS);
  const calculatedDays = MAX_RETENTION_DAYS - decayDays;

  // Guarantee at least 15 days
  const finalRetentionDays = Math.max(MIN_BUFFER_DAYS, calculatedDays);
  const finalMillis = finalRetentionDays * 24 * 60 * 60 * 1000;

  return new Date(now + finalMillis);
}

/**
 * Formats milliseconds remaining into a readable string.
 */
export function formatTimeRemaining(expiresAt) {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 'Expired';

  const days = Math.floor(ms / (24 * 3600 * 1000));
  const hours = Math.floor((ms % (24 * 3600 * 1000)) / (3600 * 1000));
  const minutes = Math.floor((ms % (3600 * 1000)) / (60 * 1000));

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
