const express = require('express');
const promoController = require('../controllers/promoController');

const router = express.Router();

router.get('/p/:token', promoController.activatePromo);

module.exports = router;
