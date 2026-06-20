const express = require("express");
const { body } = require("express-validator");
const {
  register,
  login,
  getProfile,
  verifyToken,
} = require("../controllers/authController");
const { protect } = require("../middleware/auth");

const router = express.Router();

// ─── Validation rules ─────────────────────────────────────────────────────────
const registerValidation = [
  body("name")
    .trim()
    .notEmpty().withMessage("Name is required")
    .isLength({ min: 2, max: 50 }).withMessage("Name must be 2–50 characters"),

  body("email")
    .trim()
    .notEmpty().withMessage("Email is required")
    .isEmail().withMessage("Must be a valid email address")
    .normalizeEmail(),

  body("password")
    .notEmpty().withMessage("Password is required")
    .isLength({ min: 6 }).withMessage("Password must be at least 6 characters")
    .matches(/\d/).withMessage("Password must contain at least one number"),

  body("role")
    .optional()
    .isIn(["customer", "vendor"]).withMessage("Role must be customer or vendor"),
];

const loginValidation = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email is required")
    .isEmail().withMessage("Must be a valid email address")
    .normalizeEmail(),

  body("password")
    .notEmpty().withMessage("Password is required"),
];

// ─── Routes ───────────────────────────────────────────────────────────────────

// Public routes
router.post("/register", registerValidation, register);
router.post("/login", loginValidation, login);

// Protected routes (require valid JWT)
router.get("/profile", protect, getProfile);
router.get("/verify-token", protect, verifyToken); // For API Gateway use

module.exports = router;
