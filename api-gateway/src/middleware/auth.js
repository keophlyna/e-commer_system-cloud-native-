const jwt = require("jsonwebtoken");

// ─── Routes that do NOT require a token ──────────────────────────────────────
const PUBLIC_ROUTES = [
  { method: "POST", path: "/auth/register" },
  { method: "POST", path: "/auth/login" },
  { method: "GET",  path: "/health" },
];

// ─── Check if the current request is a public route ──────────────────────────
const isPublicRoute = (req) => {
  return PUBLIC_ROUTES.some(
    (route) =>
      route.method === req.method &&
      req.path.toLowerCase() === route.path.toLowerCase()
  );
};

// ─── Main JWT validation middleware ──────────────────────────────────────────
const validateToken = (req, res, next) => {
  // Allow public routes through without a token
  if (isPublicRoute(req)) {
    return next();
  }

  try {
    // Extract token from Authorization header
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        service: "api-gateway",
        message: "Access denied. No token provided.",
      });
    }

    const token = authHeader.split(" ")[1];

    // Verify token using the shared secret
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Attach decoded payload to request headers so downstream
    // services can read the user identity without re-validating
    req.headers["x-user-id"]   = decoded.id;
    req.headers["x-user-role"] = decoded.role;
    req.headers["x-user-email"] = decoded.email || "";

    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        service: "api-gateway",
        message: "Token has expired. Please log in again.",
      });
    }

    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        service: "api-gateway",
        message: "Invalid token.",
      });
    }

    return res.status(500).json({
      success: false,
      service: "api-gateway",
      message: "Token validation error.",
    });
  }
};

module.exports = { validateToken };
