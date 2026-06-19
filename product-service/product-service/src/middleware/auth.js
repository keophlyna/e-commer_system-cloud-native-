const jwt = require("jsonwebtoken");

// ─── Verify JWT token (independently — no call back to Auth Service) ─────────
// Since the token was signed with a shared JWT_SECRET, any service can
// verify it locally without a network round-trip to Auth Service.
const protect = (req, res, next) => {
  try {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer ")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }

    // Also accept identity forwarded by the API Gateway as a fallback
    if (!token && req.headers["x-user-id"]) {
      req.user = {
        id: req.headers["x-user-id"],
        role: req.headers["x-user-role"],
        email: req.headers["x-user-email"],
      };
      return next();
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. No token provided.",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    req.user = {
      id: decoded.id,
      role: decoded.role,
    };

    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Token has expired. Please log in again.",
      });
    }
    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        message: "Invalid token.",
      });
    }
    next(error);
  }
};

// ─── Role-based access control ────────────────────────────────────────────────
const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role: ${roles.join(" or ")}. Your role: ${req.user.role}`,
      });
    }

    next();
  };
};

module.exports = { protect, requireRole };
