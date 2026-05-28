const express = require('express');
const {
  getAllSubcategories,
  createSubcategory,
  updateSubcategory,
  deleteSubcategory,
} = require('../controllers/subcategoryController');
const { protect } = require('../controllers/authEmployeeController');

const router = express.Router();

router.route('/').get(getAllSubcategories);

router.use(protect);

router.route('/').post(createSubcategory);

router.route('/:id').patch(updateSubcategory).delete(deleteSubcategory);

module.exports = router;
