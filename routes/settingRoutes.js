const express = require('express');
const {
  createSetting,
  getSetting,
  updateSetting,
} = require('../controllers/settingController');
const { protect } = require('../controllers/authEmployeeController');

const router = express.Router();

router.post('/', protect, createSetting);
router.route('/:id').get(getSetting).patch(protect, updateSetting);

module.exports = router;
