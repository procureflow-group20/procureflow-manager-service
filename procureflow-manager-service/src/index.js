// Manager Review Service - ProcureFlow

const { createApp } = require('@vendia/serverless-express');
const express = require('express');
const cors = require('cors');

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    service: 'manager-review-service',
    status: 'running'
  });
});

module.exports = app;