const jwt    = require("jsonwebtoken");
const crypto = require("crypto");

// ─── protect ─────────────────────────────────────────────────────────────────
// Verifies the JWT on customer/seller-facing routes.
// The token was signed by auth-service using the shared JWT_SECRET so we
// can verify it locally without a network call back to auth-service.
const protect = (req, res, next) => {
  try {
    let token;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer ")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }

    // Accept identity forwarded by the API Gateway as a fallback
    if (!token && req.headers["x-user-id"]) {
      req.user = {
        id:    req.headers["x-user-id"],
        role:  req.headers["x-user-role"],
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
    req.user = { id: decoded.id, role: decoded.role };
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Token has expired. Please log in again.",
      });
    }
    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({ success: false, message: "Invalid token." });
    }
    next(error);
  }
};

// ─── requireRole ─────────────────────────────────────────────────────────────
// Guards routes that only certain roles can access e.g. requireRole("seller")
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

// ─── protectInternal ─────────────────────────────────────────────────────────
// Guards the internal routes that only orders-service is allowed to call.
// orders-service signs every internal request body with HMAC-SHA256 using
// the shared INTERNAL_SERVICE_SECRET. We recompute the HMAC here and compare
// it against the header — if they don't match, the request is rejected.
//
// This prevents:
//   - External traffic from calling internal endpoints directly
//   - Other services that don't know the secret from calling these routes
const protectInternal = (req, res, next) => {
  try {
    const receivedHmac = req.headers["x-internal-secret"];

    if (!receivedHmac) {
      return res.status(401).json({
        success: false,
        message: "Missing internal service signature.",
      });
    }

    // Recompute the HMAC from the raw request body using the shared secret.
    // The body must be parsed as a string here — that's why we use
    // express.json() before this middleware so req.body is already available,
    // and we re-stringify it to match exactly what orders-service sent.
    const body          = JSON.stringify(req.body);
    const expectedHmac  = crypto
      .createHmac("sha256", process.env.INTERNAL_SERVICE_SECRET)
      .update(body)
      .digest("hex");

    // Use timingSafeEqual to prevent timing attacks —
    // a regular === comparison leaks information about how many characters match
    const received = Buffer.from(receivedHmac, "hex");
    const expected = Buffer.from(expectedHmac, "hex");

    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(received, expected)
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid internal service signature.",
      });
    }

    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { protect, requireRole, protectInternal };