const express = require("express");
const { body } = require("express-validator");
const {
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  batchGetProducts,
  decrementStock,
  incrementStock,
} = require("../controllers/productController");
const { protect, requireRole, protectInternal } = require("../middleware/auth");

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

// ─── Public routes — anyone can browse/search products ───────────────────────
router.get("/view", getProducts);
router.get("/view/:id", getProductById);

// ─── Seller-protected routes — only sellers can manage their own listings ────
router.post("/add", protect, requireRole("vendor"), productValidation, createProduct);
router.put("/update/:id", protect, requireRole("vendor"), updateProduct);
router.delete("/remove/:id", protect, requireRole("vendor"), deleteProduct);

// ─── Internal routes — only orders-service can call these ────────────────────
// These are NOT exposed through the API Gateway's public route table.
// Only protectInternal guards them — no customer or seller JWT involved.
// orders-service signs every request with HMAC-SHA256 using the shared
// INTERNAL_SERVICE_SECRET, and protectInternal verifies that signature
// before any of these handlers run.

// Called when a customer places an order — orders-service needs current
// price, stock, and active status for each product in the cart
router.post("/internal/batch", protectInternal, batchGetProducts);

// Called after an order is successfully created — reduces stock by the
// quantity ordered. orders-service has read-only access to products;
// this is the only path that can actually reduce stock.
router.patch("/internal/decrement-stock", protectInternal, decrementStock);

// Called when a customer cancels their order — restores stock that was
// previously decremented
router.patch("/internal/increment-stock", protectInternal, incrementStock);

module.exports = router;