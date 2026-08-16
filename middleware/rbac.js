/**
 * Role-Based Access Control (RBAC) Middleware
 *
 * Roles:
 * - 'guest': Anonymous public uploads / retrieval
 * - 'user': Authenticated standard user (public & private drops, custom PIN locks)
 * - 'admin': Superuser (dashboard metrics, telemetry, user management, global drop purge)
 */
export function requireRole(allowedRoles = []) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required to access this resource.'
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: Required role [${allowedRoles.join(', ')}], your role is '${req.user.role}'.`
      });
    }

    next();
  };
}
