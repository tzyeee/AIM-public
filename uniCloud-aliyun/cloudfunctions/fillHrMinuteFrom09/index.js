'use strict'
const db = uniCloud.database()
const { createHrMinuteHandler } = require('aim-owner-labels')
const { withOwnerAuth } = require('aim-account-auth')
exports.main = withOwnerAuth(db, createHrMinuteHandler(db), { write: true })