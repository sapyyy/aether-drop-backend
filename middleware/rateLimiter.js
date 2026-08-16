import rateLimit from 'express-rate-limit';

/**
 * General API Limiter (Protects general endpoints from excessive polling & scraping)
 */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 120, // 120 requests per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests from this IP. Please try again after 15 minutes.'
  }
});

/**
 * Strict Upload Limiter (Prevents DDoS & storage exhaustion)
 */
export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // max 20 upload attempts per 15 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Upload rate limit exceeded. You can only initiate 20 drops per 15 minutes.'
  }
});

/**
 * Strict PIN Brute-Force Limiter (Prevents guessing 6-digit punch codes)
 */
export const pinBruteForceLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 10, // max 10 failed/consecutive PIN lookups per 10 minutes per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many PIN lookup attempts. Security lockout active for 10 minutes.'
  }
});
