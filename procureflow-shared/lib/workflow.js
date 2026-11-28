// Shared vocabulary of the request workflow plus the two append-only tables every
// service writes to (status_history and request_messages).
const STATUS = Object.freeze({
  PENDING_MANAGER: 'PENDING_MANAGER',
  PENDING_FINANCE: 'PENDING_FINANCE',
  NEEDS_INFO: 'NEEDS_INFO',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
});
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const PRIORITY_RANK_SQL = "CASE %s WHEN 'URGENT' THEN 4 WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 ELSE 1 END";
const priorityRank = (col) => PRIORITY_RANK_SQL.replace('%s', col);

// Budget periods are calendar months in Cairo time, e.g. "2026-11".
function currentPeriod(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  return `${y}-${m}`;
}

// Working days (Sunday-Thursday, the Egyptian work week) between a date and now.
function workingDaysSince(from, now = new Date()) {
  const start = new Date(from);
  let days = 0;
  const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay(); // 5 = Friday, 6 = Saturday
    if (wd !== 5 && wd !== 6) days += 1;
  }
  return days;
}
const SLA_WORKING_DAYS = 3;

async function addHistory(client, { requestId, from, to, actor, note }) {
  await client.query(
    `INSERT INTO status_history (request_id, from_status, to_status, actor_id, actor_role, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [requestId, from, to, actor.id, actor.role, note || null],
  );
}

async function addMessage(client, { requestId, author, recipientRole, body }) {
  const r = await client.query(
    `INSERT INTO request_messages (request_id, author_id, author_role, recipient_role, body)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
    [requestId, author.id, author.role, recipientRole, body],
  );
  return r.rows[0];
}

// Reads the timeline of a request (messages + history) for detail pages.
async function timeline(q, requestId) {
  const [messages, history] = await Promise.all([
    q(`SELECT m.id, m.author_role, u.name AS author_name, m.recipient_role, m.body, m.created_at
         FROM request_messages m JOIN users u ON u.id = m.author_id
        WHERE m.request_id = $1 ORDER BY m.created_at`, [requestId]),
    q(`SELECT h.from_status, h.to_status, h.actor_role, u.name AS actor_name, h.note, h.created_at
         FROM status_history h JOIN users u ON u.id = h.actor_id
        WHERE h.request_id = $1 ORDER BY h.created_at`, [requestId]),
  ]);
  return { messages: messages.rows, history: history.rows };
}

module.exports = { STATUS, PRIORITIES, priorityRank, currentPeriod, workingDaysSince, SLA_WORKING_DAYS, addHistory, addMessage, timeline };
