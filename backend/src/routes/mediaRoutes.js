const express = require('express');
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/mediaController');

const router = express.Router();
router.use(authenticate);
router.post('/', controller.createValidation, controller.create);
router.get('/', controller.list);
router.delete('/:id', controller.remove);

module.exports = router;
