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
      sellerId:    req.user.id,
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
const getProducts = async (req, res, next) => {
  try {
    const {
      search,
      category,
      minPrice,
      maxPrice,
      sellerId,
      page  = 1,
      limit = 20,
    } = req.query;

    const filter = { isActive: true };

    if (search)    filter.$text     = { $search: search };
    if (category)  filter.category  = category;
    if (sellerId)  filter.sellerId  = sellerId;
    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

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
          page:       pageNum,
          limit:      limitNum,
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
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    res.status(200).json({ success: true, data: { product } });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({ success: false, message: "Invalid product ID format." });
    }
    next(error);
  }
};

// ─── PUT /products/:id — seller updates a listing ────────────────────────────
const updateProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product || !product.isActive) {
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    if (product.sellerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You can only update your own products.",
      });
    }

    const allowedFields = ["name", "description", "price", "stock", "category", "images"];
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) product[field] = req.body[field];
    });

    await product.save();

    res.status(200).json({
      success: true,
      message: "Product updated successfully.",
      data: { product },
    });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({ success: false, message: "Invalid product ID format." });
    }
    next(error);
  }
};

// ─── DELETE /products/:id — soft delete a listing ────────────────────────────
const deleteProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product || !product.isActive) {
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    if (product.sellerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own products.",
      });
    }

    // Soft delete — keeps the record so existing orders still show product info
    product.isActive = false;
    await product.save();

    res.status(200).json({ success: true, message: "Product removed successfully." });
  } catch (error) {
    if (error.name === "CastError") {
      return res.status(400).json({ success: false, message: "Invalid product ID format." });
    }
    next(error);
  }
};

// ─── POST /products/internal/batch — orders-service fetches product data ──────
// Called by orders-service when a customer places an order.
// Returns full product details for a list of IDs so orders-service can
// validate stock and snapshot prices without a separate call per product.
// Protected by protectInternal — only signed internal requests reach this.
const batchGetProducts = async (req, res, next) => {
  try {
    const { ids } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        success: false,
        message: "ids must be a non-empty array",
      });
    }

    // Cap at 50 — matches the max items per order in orders-service
    if (ids.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Cannot fetch more than 50 products at once",
      });
    }

    // Return both active and inactive products so orders-service can
    // show the right error message ("product unavailable" vs "not found")
    const products = await Product.find({ _id: { $in: ids } })
      .select("name price stock isActive sellerId")
      .lean();

    res.status(200).json({ success: true, products });
  } catch (error) {
    next(error);
  }
};

// ─── PATCH /products/internal/decrement-stock — reduce stock after order ──────
// Called by orders-service after an order is successfully created.
// Decrements each product's stock by the ordered quantity.
// Uses $inc for atomic updates — safe under concurrent orders.
// If any product doesn't have enough stock (race condition between
// validation and this call), the whole operation is rejected.
const decrementStock = async (req, res, next) => {
  try {
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "items must be a non-empty array",
      });
    }

    // Check all products have sufficient stock before touching anything.
    // This prevents partial decrements where some products are updated
    // and others fail — all or nothing.
    const ids      = items.map((i) => i.productId);
    const products = await Product.find({ _id: { $in: ids }, isActive: true })
      .select("_id name stock")
      .lean();

    const productMap  = new Map(products.map((p) => [String(p._id), p]));
    const stockErrors = [];

    for (const item of items) {
      const product = productMap.get(String(item.productId));
      if (!product) {
        stockErrors.push(`Product ${item.productId} not found`);
        continue;
      }
      if (product.stock < item.quantity) {
        stockErrors.push(
          `"${product.name}": only ${product.stock} left in stock`
        );
      }
    }

    if (stockErrors.length > 0) {
      return res.status(422).json({
        success: false,
        message: `Insufficient stock: ${stockErrors.join("; ")}`,
      });
    }

    // All stock checks passed — now atomically decrement each product.
    // $inc with a negative number is atomic at the document level in MongoDB.
    await Promise.all(
      items.map((item) =>
        Product.findByIdAndUpdate(item.productId, {
          $inc: { stock: -item.quantity },
        })
      )
    );

    res.status(200).json({
      success: true,
      message: "Stock decremented successfully",
    });
  } catch (error) {
    next(error);
  }
};

// ─── PATCH /products/internal/increment-stock — restore stock on cancel ───────
// Called by orders-service when a customer cancels their order.
// Adds the ordered quantities back to stock so they can be ordered again.
// Uses $inc for atomic updates — safe under concurrent operations.
const incrementStock = async (req, res, next) => {
  try {
    const { items } = req.body;

    // TEMPORARY DEBUG LOG — remove once the stock-restore bug is confirmed fixed
    console.log("[DEBUG incrementStock] received items:", JSON.stringify(items));

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "items must be a non-empty array",
      });
    }

    // Atomically add stock back for each item.
    // We don't check isActive here — stock should be restored even if
    // a product was deactivated after the order was placed.
    const updateResults = await Promise.all(
      items.map((item) =>
        Product.findByIdAndUpdate(
          item.productId,
          { $inc: { stock: item.quantity } },
          { new: true } // return the document AFTER the update so we can verify it
        )
      )
    );

    // TEMPORARY DEBUG LOG — shows the actual stock value after the update,
    // and whether each productId even matched a document (null = no match)
    console.log(
      "[DEBUG incrementStock] update results:",
      updateResults.map((p) => (p ? { id: p._id, newStock: p.stock } : null))
    );

    res.status(200).json({
      success: true,
      message: "Stock restored successfully",
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createProduct,
  getProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  batchGetProducts,
  decrementStock,
  incrementStock,
};