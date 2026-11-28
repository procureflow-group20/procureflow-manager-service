// Lambda entry point (handler = lambda.handler). serverless-http turns the API Gateway
// event into an Express request and the Express response back into a Lambda response.
const serverless = require('serverless-http');
const app = require('./src/app');

module.exports.handler = serverless(app);
