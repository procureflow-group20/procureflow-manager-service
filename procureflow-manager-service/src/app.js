
/*
 * ProcureFlow Manager Service
 * Handles all manager-related operations in the procurement workflow.
 */

// Import shared utilities used across ProcureFlow services
const {
  express,
  createApp,
  ah,
  db,
  validate,
  validateId,
  pageParams,
  verifyJwt,
  requireRole,
  publish,
  logger,
  AppError,
  notFound,
  forbidden,
  conflict,
  camel,
  camelAll,
  workflow,
} = require('procureflow-lib');

// Import shared workflow constants and helper functions
const {
  STATUS,
  PRIORITIES,
  addHistory,
  addMessage,
  timeline,
  workingDaysSince,
  SLA_WORKING_DAYS,
} = workflow;

// Create the manager API router
const router = express.Router();

// Protect all manager endpoints using JWT authentication
router.use(verifyJwt());

// Allow managers only to access these endpoints
router.use(requireRole('MANAGER'));


/*
 * GET /api/manager/summary
 * Returns dashboard statistics for the manager's department.
 */
router.get('/summary', ah(async (req, res) => {
  // Get department ID from the authenticated user's token
  const departmentId = req.user.departmentId;

  // Retrieve dashboard statistics in parallel
  const [pending, withFinance, approved, rejected, overdue] = await Promise.all([
    db.query(
      `SELECT count(*)::int AS count
       FROM purchase_requests
       WHERE department_id = $1 AND status = 'PENDING_MANAGER'`,
      [departmentId]
    ),
    db.query(
      `SELECT count(*)::int AS count
       FROM purchase_requests
       WHERE department_id = $1 AND status = 'PENDING_FINANCE'`,
      [departmentId]
    ),
    db.query(
      `SELECT count(*)::int AS count
       FROM purchase_requests
       WHERE department_id = $1 AND status = 'APPROVED'`,
      [departmentId]
    ),
    db.query(
      `SELECT count(*)::int AS count
       FROM purchase_requests
       WHERE department_id = $1 AND status = 'REJECTED'`,
      [departmentId]
    ),
    db.query(
      `SELECT count(*)::int AS count
       FROM purchase_requests
       WHERE department_id = $1
         AND status = 'PENDING_MANAGER'
         AND created_at < now() - interval '3 days'`,
      [departmentId]
    ),
  ]);

  // Send dashboard statistics to the frontend
  const financeQuestions = await db.query(
    `SELECT count(*)::int AS count FROM purchase_requests
     WHERE department_id = $1 AND info_pending_manager = true`,
    [departmentId]
  );
  res.json({
    pending: pending.rows[0].count,
    approved: approved.rows[0].count,
    rejected: rejected.rows[0].count,
    overdue: overdue.rows[0].count,
    financeQuestions: financeQuestions.rows[0].count,
    slaWorkingDays: SLA_WORKING_DAYS,
  });
}));


/*
 * GET /api/manager/requests
 * Returns department requests with search, filtering and pagination.
 */
router.get('/requests', ah(async (req, res) => {
  // Validate the optional search and status filters
  const q = validate({
    status: { type: 'enum', values: ['ALL', ...Object.values(STATUS)] },
    q: { type: 'string', max: 60 },
  }, req.query);

  // Get pagination values from the request
  const { limit, offset, page, size } = pageParams(req.query);

  // Restrict the results to the manager's department
  const params = [req.user.departmentId];
  let where = 'p.department_id = $1';

  // Add status filtering when requested
  if (q.status && q.status !== 'ALL') {
    params.push(q.status);
    where += ` AND p.status = $${params.length}`;
  }

  // Optional overdue filter used by the manager dashboard.
  if (req.query.overdue === 'true') {
    where += ` AND p.status = 'PENDING_MANAGER' AND p.created_at < now() - interval '3 days'`;
  }

  // Add search filtering for request titles
  if (q.q) {
    params.push(`%${q.q.replace(/[%_\\]/g, '\\$&')}%`);
    where += ` AND p.title ILIKE $${params.length}`;
  }

  // Fetch request records and total count in parallel
  const [rows, count] = await Promise.all([
    db.query(
      `SELECT p.id, p.title, p.status, p.suggested_priority,
              p.final_priority, p.total_amount_egp,
              p.created_at, p.updated_at,
              u.name AS requester_name,
              p.info_pending_manager AS info_pending_manager,
              (SELECT v.name FROM request_quotes q JOIN vendors v ON v.id = q.vendor_id
                WHERE q.request_id = p.id AND q.is_selected LIMIT 1) AS vendor_name,
              (p.status = 'PENDING_MANAGER' AND p.created_at < now() - interval '3 days') AS overdue,
              0 AS waiting_working_days
       FROM purchase_requests p
       JOIN users u ON u.id = p.requester_id
       WHERE ${where}
       ORDER BY p.created_at DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    ),
    db.query(
      `SELECT count(*)::int AS count
       FROM purchase_requests p
       WHERE ${where}`,
      params
    ),
  ]);

  // Return requests and pagination metadata
  res.json({
    items: camelAll(rows.rows).map((item) => ({ ...item, waitingWorkingDays: workingDaysSince(item.createdAt) })),
    page,
    size,
    total: count.rows[0].count,
  });
}));


/*
 * GET /api/manager/requests/:id
 * Returns the full details of a specific request.
 */
router.get('/requests/:id', ah(async (req, res) => {
  // Validate the request ID
  const id = validateId(req.params.id);

  // Retrieve the request within the manager's department
  const r = await db.query(
    `SELECT p.*, u.name AS requester_name
     FROM purchase_requests p
     JOIN users u ON u.id = p.requester_id
     WHERE p.id = $1 AND p.department_id = $2`,
    [id, req.user.departmentId]
  );

  // Return 404 if the request is not found
  if (!r.rowCount) throw notFound('Request');

  const row = r.rows[0];

  // Retrieve quotes, messages, history and finance decision in parallel
  const [quotes, tl, decision] = await Promise.all([
    db.query(
      `SELECT q.id, q.vendor_id, v.name AS vendor_name,
              q.quote_number, q.amount, q.currency, q.fx_rate,
              q.fx_date, q.amount_egp, q.valid_until,
              q.is_selected, q.file_type,
              (q.file_key IS NOT NULL) AS has_file
       FROM request_quotes q
       JOIN vendors v ON v.id = q.vendor_id
       WHERE q.request_id = $1
       ORDER BY q.created_at`,
      [id]
    ),
    timeline(db.query, id),
    db.query(
      `SELECT decision, amount_egp, reason, decided_at
       FROM decisions
       WHERE request_id = $1`,
      [id]
    ),
  ]);

  // Return the request details and related information
  res.json({
    request: camel(row),
    quotes: camelAll(quotes.rows),
    messages: camelAll(tl.messages),
    history: camelAll(tl.history),
    decision: camel(decision.rows[0]) || null,
  });
}));


/*
 * POST /api/manager/requests/:id/forward
 * Forwards a manager-approved request to Finance.
 */
router.post('/requests/:id/forward', ah(async (req, res) => {
  // Validate the request ID
  const id = validateId(req.params.id);

  // Validate the manager's selected priority and optional note
  const body = validate({
    finalPriority: {
      type: 'enum',
      required: true,
      values: PRIORITIES,
    },
    note: { type: 'string', max: 1000 },
  }, req.body);

  // Perform database updates inside a transaction
  const result = await db.tx(async (c) => {
    // Lock the request and ensure it belongs to the manager's department
    const r = await c.query(
      `SELECT * FROM purchase_requests
       WHERE id = $1 AND department_id = $2
       FOR UPDATE`,
      [id, req.user.departmentId]
    );

    // Ensure the request exists
    if (!r.rowCount) throw notFound('Request');

    const row = r.rows[0];

    // Ensure the request is waiting for manager review
    if (row.status !== STATUS.PENDING_MANAGER) {
      throw conflict('INVALID_STATUS', 'Request is not waiting for manager review');
    }

    // Update priority and forward the request to Finance
    await c.query(
      `UPDATE purchase_requests
       SET final_priority = $2,
           status = 'PENDING_FINANCE',
           updated_at = now()
       WHERE id = $1`,
      [id, body.finalPriority]
    );

    // Record the workflow status change
    await addHistory(c, {
      requestId: id,
      from: row.status,
      to: STATUS.PENDING_FINANCE,
      actor: req.user,
      note: body.note || 'Forwarded to finance',
    });

    // Return the new request state
    return {
      id,
      status: STATUS.PENDING_FINANCE,
      finalPriority: body.finalPriority,
    };
  });

  // Publish an event so other services can react to forwarding
  await publish('RequestForwarded', {
    requestId: id,
    departmentId: req.user.departmentId,
    finalPriority: body.finalPriority,
  });

  // Return the forwarding result
  res.json(result);
}));


/*
 * POST /api/manager/requests/:id/ask
 * Requests additional information from the employee.
 */
router.post('/requests/:id/ask', ah(async (req, res) => {
  // Validate the request ID
  const id = validateId(req.params.id);

  // Validate the message sent to the employee
  const { body } = validate({
    body: { type: 'string', required: true, max: 1000 },
  }, req.body);

  // Perform request updates inside a transaction
  const result = await db.tx(async (c) => {
    // Lock the request and check its department
    const r = await c.query(
      `SELECT * FROM purchase_requests
       WHERE id = $1 AND department_id = $2
       FOR UPDATE`,
      [id, req.user.departmentId]
    );

    // Ensure the request exists
    if (!r.rowCount) throw notFound('Request');

    const row = r.rows[0];

    // Only allow information requests for active review statuses
    if (![STATUS.PENDING_MANAGER, STATUS.PENDING_FINANCE].includes(row.status)) {
      throw conflict('INVALID_STATUS', 'Cannot ask for information in current status');
    }

    // Move the request to NEEDS_INFO
    await c.query(
      `UPDATE purchase_requests
       SET status = 'NEEDS_INFO',
           info_pending_employee = true,
           info_pending_manager = false,
           info_asked_by = 'MANAGER',
           updated_at = now()
       WHERE id = $1`,
      [id]
    );

    // Save the message for the employee
    const message = await addMessage(c, {
      requestId: id,
      author: req.user,
      recipientRole: 'EMPLOYEE',
      body,
    });

    // Record the status change in history
    await addHistory(c, {
      requestId: id,
      from: row.status,
      to: STATUS.NEEDS_INFO,
      actor: req.user,
      note: 'Manager requested information',
    });

    // Return the new status and message
    return { id, status: STATUS.NEEDS_INFO, message: camel(message) };
  });

  // Send the response to the frontend
  res.status(201).json(result);
}));


/*
 * POST /api/manager/requests/:id/reject
 * Rejects a request and records the reason.
 */
router.post('/requests/:id/reject', ah(async (req, res) => {
  // Validate the request ID
  const id = validateId(req.params.id);

  // Validate the rejection reason
  const { reason } = validate({
    reason: { type: 'string', required: true, min: 3, max: 1000 },
  }, req.body);

  // Execute rejection in a transaction
  const result = await db.tx(async (c) => {
    // Lock the request and check department ownership
    const r = await c.query(
      `SELECT * FROM purchase_requests
       WHERE id = $1 AND department_id = $2
       FOR UPDATE`,
      [id, req.user.departmentId]
    );

    // Ensure the request exists
    if (!r.rowCount) throw notFound('Request');

    const row = r.rows[0];

    // Only reject requests currently under review
    if (![STATUS.PENDING_MANAGER, STATUS.PENDING_FINANCE].includes(row.status)) {
      throw conflict('INVALID_STATUS', 'Request cannot be rejected in current status');
    }

    // Update request status to REJECTED
    await c.query(
      `UPDATE purchase_requests
       SET status = 'REJECTED',
           updated_at = now()
       WHERE id = $1`,
      [id]
    );

    // Record rejection in request history
    await addHistory(c, {
      requestId: id,
      from: row.status,
      to: STATUS.REJECTED,
      actor: req.user,
      note: reason,
    });

    // Return rejection result
    return { id, status: STATUS.REJECTED };
  });

  // Publish a request rejection event
  await publish('RequestRejected', {
    requestId: id,
    departmentId: req.user.departmentId,
  });

  // Return the result to the frontend
  res.json(result);
}));


/*
 * POST /api/manager/requests/:id/answer
 * Answers a question from Finance and updates the request workflow.
 */
router.post('/requests/:id/answer', ah(async (req, res) => {
  // Validate the request ID
  const id = validateId(req.params.id);

  // Validate the manager's answer
  const { body } = validate({
    body: { type: 'string', required: true, max: 1000 },
  }, req.body);

  // Execute the answer and status update inside a transaction
  const result = await db.tx(async (c) => {
    // Lock the request and verify department ownership
    const r = await c.query(
      `SELECT * FROM purchase_requests
       WHERE id = $1 AND department_id = $2
       FOR UPDATE`,
      [id, req.user.departmentId]
    );

    // Ensure the request exists
    if (!r.rowCount) throw notFound('Request');

    const row = r.rows[0];

    // Verify that Finance is waiting for the manager's response
    if (!(row.status === STATUS.NEEDS_INFO && row.info_pending_manager)) {
      throw conflict('NO_FINANCE_QUESTION', 'There is no finance question waiting for the manager');
    }

    // Save the manager's answer for Finance
    const msg = await addMessage(c, {
      requestId: id,
      author: req.user,
      recipientRole: 'FINANCE',
      body,
    });

    // Update information flags and workflow status
    await c.query(
      `UPDATE purchase_requests
       SET info_pending_manager = false,
           status = CASE WHEN info_pending_employee THEN 'NEEDS_INFO' ELSE 'PENDING_FINANCE' END,
           updated_at = now()
       WHERE id = $1`,
      [id]
    );

    // Retrieve the updated request status
    const newStatus = (await c.query(
      'SELECT status FROM purchase_requests WHERE id = $1',
      [id]
    )).rows[0].status;

    // Record the status change
    await addHistory(c, {
      requestId: id,
      from: row.status,
      to: newStatus,
      actor: req.user,
      note: 'Manager answered finance question',
    });

    // Return the response and new status
    return { id, status: newStatus, message: camel(msg) };
  });

  // Publish an event indicating the Finance question was answered
  await publish('InfoAnswered', {
    requestId: id,
    by: 'MANAGER',
    newStatus: result.status,
  });

  // Return the result
  res.json(result);
}));


// Mount all manager endpoints under /api/manager
module.exports = createApp('manager-service', [['/api/manager', router]]);
