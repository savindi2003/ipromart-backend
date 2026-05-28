const express = require('express');
const {
  getAllHeroSlides,
  createHeroSlide,
  uploadHeroImage,
  processHeroImage,
  countCheck,
  updateHeroSlide,
  deleteHeroSlide,
} = require('../controllers/heroSlideController');
const { protect } = require('../controllers/authEmployeeController');

const router = express.Router();

router
  .route('/')
  .get(getAllHeroSlides)
  .post(
    protect,
    countCheck,
    uploadHeroImage,
    processHeroImage,
    createHeroSlide,
  );

router
  .route('/id/:id')
  .patch(protect, updateHeroSlide)
  .delete(protect, deleteHeroSlide);

module.exports = router;
