const express = require('express');
const { protect } = require('../controllers/authCustomerController');
const { getMyPoints } = require('../controllers/pointsController');

const router = express.Router();

router.use(protect);
router.get('/me', getMyPoints);

module.exports = router;
