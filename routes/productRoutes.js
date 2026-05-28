const express = require('express');
const {
  getAllProducts,
  createProduct,
  uploadProductImages,
  processProductImages,
  getProduct,
  getProductBySlug,
  updateProduct,
  deleteProduct,
  getProductBySubcategoryName,
  incrementProductClicksBySlug,
} = require('../controllers/productController');
const { protect } = require('../controllers/authEmployeeController');

const router = express.Router();

router.post('/slug/:slug/click', incrementProductClicksBySlug);
router
  .route('/')
  .get(getAllProducts)
  .post(protect, uploadProductImages, processProductImages, createProduct);

// router.get('/categories', getAllProductCategories);

router.route('/slug/:slug').get(getProductBySlug);

router
  .route('/id/:id')
  .get(getProduct)
  .patch(protect, uploadProductImages, processProductImages, updateProduct)
  .delete(protect, deleteProduct);

router
  .route('/category-id/:categoryId/subcategory-name/:subcategoryName')
  .get(getProductBySubcategoryName);

module.exports = router;
