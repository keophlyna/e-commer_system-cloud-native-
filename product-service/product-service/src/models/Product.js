const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Product name is required"],
      trim: true,
      minlength: [2, "Name must be at least 2 characters"],
      maxlength: [120, "Name cannot exceed 120 characters"],
    },
    description: {
      type: String,
      required: [true, "Description is required"],
      trim: true,
      maxlength: [2000, "Description cannot exceed 2000 characters"],
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0, "Price cannot be negative"],
    },
    stock: {
      type: Number,
      required: [true, "Stock quantity is required"],
      min: [0, "Stock cannot be negative"],
      default: 0,
    },
    category: {
      type: String,
      trim: true,
      default: "uncategorized",
    },
    images: {
      type: [String], // array of image URLs
      default: [],
    },

    // ─── Ownership — links product back to the seller who created it ────────
    // Stored as the user's MongoDB _id from the Auth Service (not a ref,
    // since Product Service has its own DB — services don't share databases)
    sellerId: {
      type: String,
      required: [true, "Seller ID is required"],
      index: true,
    },
    sellerEmail: {
      type: String, // denormalized for convenience/display
      required: true,
    },

    isActive: {
      type: Boolean,
      default: true, // soft-delete flag — false means "removed" without hard delete
    },
  },
  {
    timestamps: true,
  }
);

// Index for search/browse performance
productSchema.index({ name: "text", description: "text", category: 1 });

const Product = mongoose.model("Product", productSchema);

module.exports = Product;
