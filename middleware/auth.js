import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';

const JWT_SECRET = process.env.JWT_SECRET || 'aetherdrop_super_secret_jwt_key_2026';

/**
 * Mandatory authentication middleware for private drops and user actions.
 */
export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please provide a valid Bearer token.'
      });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);

    const user = await User.findById(decoded.userId).select('+role +isBanned');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User account not found or session expired.'
      });
    }

    if (user.isBanned) {
      return res.status(403).json({
        success: false,
        message: 'Account suspended. Access to the relay network is restricted.'
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token.',
      error: error.message
    });
  }
}

/**
 * Optional authentication middleware for public endpoints.
 * Allows anonymous users while capturing user context if a token is present.
 */
export async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = await User.findById(decoded.userId).select('+role +isBanned');
      if (user && !user.isBanned) {
        req.user = user;
      } else {
        req.user = null;
      }
    } else {
      req.user = null;
    }
  } catch (e) {
    req.user = null;
  }
  next();
}
