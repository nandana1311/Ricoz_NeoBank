const express = require('express');
const { createAuthRouter } = require('./auth.routes');
const { createWorkspaceRouter } = require('./workspace.routes');

const router = express.Router();

router.use('/auth', createAuthRouter());
router.use('/workspaces', createWorkspaceRouter());

module.exports = router;
