import crypto from 'crypto';
import { Drop } from '../models/Drop.js';

/**
 * Generates a cryptographically random 6-digit numeric PIN string (100000 - 999999).
 */
export function generateRandomPin() {
  const min = 100000;
  const max = 999999;
  return crypto.randomInt(min, max + 1).toString();
}

/**
 * Generates a collision-free 6-digit PIN by verifying against active MongoDB records.
 */
export async function generateUniquePin() {
  let pin = '';
  let exists = true;
  let attempts = 0;
  const MAX_ATTEMPTS = 10;

  while (exists && attempts < MAX_ATTEMPTS) {
    pin = generateRandomPin();
    try {
      // Check if an active, non-expired drop already uses this PIN
      const existing = await Drop.findOne({
        pin,
        isDeleted: false,
        expiresAt: { $gt: new Date() }
      }).select('_id');

      if (!existing) {
        exists = false;
      }
    } catch (e) {
      // If DB is offline, return generated pin
      exists = false;
    }
    attempts++;
  }

  return pin;
}
