// Publishes business events to the EventBridge bus "procureflow-events".
// The database is the source of truth, so a failed publish is logged but does not fail the request.
const { EventBridgeClient, PutEventsCommand } = require('@aws-sdk/client-eventbridge');
const logger = require('./logger');
const { isLambda } = require('./config');

let client;

async function publish(detailType, detail) {
  const source = `procureflow.${(process.env.SERVICE_NAME || 'unknown').replace(/-service$/, '')}`;
  const bus = process.env.EVENT_BUS || 'procureflow-events';
  try {
    client = client || new EventBridgeClient({});
    const out = await client.send(new PutEventsCommand({
      Entries: [{ Source: source, DetailType: detailType, Detail: JSON.stringify(detail), EventBusName: bus }],
    }));
    if (out.FailedEntryCount) throw new Error(`EventBridge rejected the entry: ${JSON.stringify(out.Entries)}`);
    logger.info('EVENT_PUBLISHED', { detailType, requestId: detail.requestId });
  } catch (e) {
    logger.error('EVENT_PUBLISH_FAILED', { detailType, requestId: detail.requestId, message: e.message });
  }
  // Local development only (never inside Lambda): forward the event to local service handlers,
  // because EventBridge rules cannot invoke processes running on a laptop.
  if (!isLambda() && process.env.LOCAL_EVENT_FORWARD) {
    const event = { source, 'detail-type': detailType, detail, time: new Date().toISOString() };
    await Promise.all(process.env.LOCAL_EVENT_FORWARD.split(',').map((url) => fetch(url.trim(), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event),
    }).catch((e) => logger.warn('LOCAL_EVENT_FORWARD_FAILED', { url, message: e.message }))));
  }
}

module.exports = { publish };
