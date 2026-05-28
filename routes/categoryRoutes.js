const express = require('express');
const {
  createCategory,
  getAllCategories,
  getCategory,
  updateCategory,
  deleteCategory,
  inUseByCategory,
} = require('../controllers/categoryController');
const { protect } = require('../controllers/authEmployeeController');

const router = express.Router();

router.route('/').get(getAllCategories);
router.route('/:id').get(getCategory);

router.use(protect);

router.route('/').post(createCategory);
router
  .route('/:id')
  .patch(updateCategory)
  .delete(inUseByCategory, deleteCategory);

module.exports = router;
