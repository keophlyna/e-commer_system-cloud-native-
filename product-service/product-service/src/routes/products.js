const express = require("express");
const { body } = require("express-validator");
const {
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  deleteProduct,
} = require("../controllers/productController");
const { protect, requireRole } = require("../middleware/auth");

const router = express.Router();

// ─── Validation rules ─────────────────────────────────────────────────────────
const productValidation = [
  body("name")
    .trim()
    .notEmpty().withMessage("Product name is required")
    .isLength({ min: 2, max: 120 }).withMessage("Name must be 2-120 characters"),

  body("description")
    .trim()
    .notEmpty().withMessage("Description is required")
    .isLength({ max: 2000 }).withMessage("Description too long"),

  body("price")
    .notEmpty().withMessage("Price is required")
    .isFloat({ min: 0 }).withMessage("Price must be a positive number"),

  body("stock")
    .optional()
    .isInt({ min: 0 }).withMessage("Stock must be a non-negative integer"),

  body("category")
    .optional()
    .trim(),

  body("images")
    .optional()
    .isArray().withMessage("Images must be an array of URLs"),
];

// ─── Routes ───────────────────────────────────────────────────────────────────

// Public — anyone can browse/search products
router.get("/", getProducts);
router.get("/:id", getProductById);

// Protected — only sellers can create/update/delete
router.post("/", protect, requireRole("seller"), productValidation, createProduct);
router.put("/:id", protect, requireRole("seller"), updateProduct);
router.delete("/:id", protect, requireRole("seller"), deleteProduct);

module.exports = router;
