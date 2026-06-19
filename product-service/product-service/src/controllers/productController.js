const { validationResult } = require("express-validator");
const Product = require("../models/Product");

const sendValidationErrors = (res, errors) => {
  return res.status(400).json({
    success: false,
    message: "Validation failed",
    errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
  });
};

// ─── POST /products — seller creates a listing ───────────────────────────────
const createProduct = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return sendValidationErrors(res, errors);

    const { name, description, price, stock, category, images } = req.body;

    const product = await Product.create({
      name,
      description,
      price,
      stock,
      category,
      images,
      sellerId: req.user.id,
      sellerEmail: req.user.email || "unknown",
    });

    res.status(201).json({
      success: true,
      message: "Product listed successfully.",
      data: { product },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET /products — browse/search all listings ──────────────────────────────
// Supports query params: ?search=keyword&category=electronics&minPrice=10&maxPrice=100&page=1&limit=20
const getProducts = async (req, res, next) => {
  try {
    const {
      search,
      category,
      minPrice,
      maxPrice,
      sellerId,
      page = 1,
      limit = 20,
    } = req.query;

    const filter = { isActive: true };

    if (search) {
      filter.$text = { $search: search };
    }
    if (category) {
      filter.category = category;
    }
    if (sellerId) {
      filter.sellerId = sellerId;
    }
    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit))); // cap at 100
    const skip = (pageNum - 1) * limitNum;

    const [products, total] = await Promise.all([
      Product.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
      Product.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      message: "Products fetched successfully.",
      data: {
        products,
        pagination: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET /products/:id — fetch single product ─────────────────────────────────
const getProductById = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    res.status(200).json({
      success: true,
      data: { product },
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID format.",
      });
    }
    next(error);
  }
};

// ─── PUT /products/:id — update a listing ─────────────────────────────────────
const updateProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    // Ownership check — sellers can only edit their own products
    if (product.sellerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You can only update your own products.",
      });
    }

    const allowedFields = [
      "name",
      "description",
      "price",
      "stock",
      "category",
      "images",
    ];
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        product[field] = req.body[field];
      }
    });

    await product.save();

    res.status(200).json({
      success: true,
      message: "Product updated successfully.",
      data: { product },
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID format.",
      });
    }
    next(error);
  }
};

// ─── DELETE /products/:id — remove a listing (soft delete) ───────────────────
const deleteProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product || !product.isActive) {
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    if (product.sellerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own products.",
      });
    }

    // Soft delete — keeps records for order history integrity
    product.isActive = false;
    await product.save();

    res.status(200).json({
      success: true,
      message: "Product removed successfully.",
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID format.",
      });
    }
    next(error);
  }
};

module.exports = {
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  deleteProduct,
};
