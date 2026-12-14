/**
 * Integration with HRWorkspace for leave and ticket synchronization.
 * 
 * This module handles:
 * - Queuing events to send to HRWorkspace
 * - Processing incoming events from HRWorkspace
 * - Webhook delivery with retry logic
 */

const crypto = require('crypto');
const db = require('./db');
const { applyHrEvent } = require('./ticket-sync');

// Configuration
const HRWORKSPACE_URL = process.env.HRWORKSPACE_URL;
const HR_LEAVE_SYNC_SECRET = process.env.HR_LEAVE_SYNC_SECRET;

/**
 * Flush the integration outbox by sending queued events to HRWorkspace.
 * @param {number} maxEvents - Maximum number of events to process in one batch
 * @returns {Promise<number>} Number of events processed
 */
async function flushOutbox(maxEvents = 10) {
  if (!HRWORKSPACE_URL || !HR_LEAVE_SYNC_SECRET) {
    console.log('HRWorkspace integration not configured');
    return 0;
  }

  // Get queued events
  const rows = await db.query(
    `SELECT id, event_type, payload FROM integration_outbox 
     WHERE processed = 0 
     ORDER BY created_at ASC 
     LIMIT ?`,
    [maxEvents]
  );

  if (rows.length === 0) {
    return 0;
  }

  let processedCount = 0;

  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload);
      
      // Prepare webhook payload
      const webhookData = {
        event_type: row.event_type,
        data: payload,
        timestamp: new Date().toISOString(),
        source: 'madacan-client'
      };

      // Send to HRWorkspace
      const response = await fetch(`${HRWORKSPACE_URL}/api/integrations/client/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${HR_LEAVE_SYNC_SECRET}`
        },
        body: JSON.stringify(webhookData)
      });

      if (response.ok) {
        // Mark as processed
        await db.run('UPDATE integration_outbox SET processed = 1, processed_at = datetime(\'now\') WHERE id = ?', [row.id]);
        processedCount++;
      } else {
        console.error(`Failed to send event ${row.id}:`, response.status, response.statusText);
        // Don't mark as processed - will retry later
        break;
      }
    } catch (error) {
      console.error(`Error processing event ${row.id}:`, error.message);
      // Don't mark as processed - will retry later
      break;
    }
  }

  return processedCount;
}

/**
 * Apply an HR event received from HRWorkspace.
 * @param {Object} event - The event data from HRWorkspace
 */
async function applyHrEvent(event) {
  console.log('Applying HR event:', event.event_type, event.data);
  
  switch (event.event_type) {
    case 'ticket_created':
    case 'ticket_updated':
      await handleTicketEvent(event.data);
      break;
      
    case 'leave_request':
      await handleLeaveRequest(event.data);
      break;
      
    default:
      console.warn('Unknown event type:', event.event_type);
  }
}

/**
 * Handle ticket events from HRWorkspace
 * @param {Object} ticketData - Ticket data
 */
async function handleTicketEvent(ticketData) {
  const { ticket_id, employee_id, type, title, description, status, priority } = ticketData;
  
  if (!ticket_id || !employee_id) {
    throw new Error('ticket_id and employee_id are required');
  }

  // Check if ticket already exists
  const existing = await db.query(
    'SELECT id FROM hr_tickets WHERE ticket_id = ?',
    [ticket_id]
  );

  if (existing.length > 0) {
    // Update existing ticket
    await db.run(
      `UPDATE hr_tickets 
       SET type = ?, title = ?, description = ?, status = ?, priority = ?, updated_at = datetime('now')
       WHERE ticket_id = ?`,
      [type, title, description, status, priority, ticket_id]
    );
  } else {
    // Create new ticket
    await db.run(
      `INSERT INTO hr_tickets 
       (ticket_id, employee_id, type, title, description, status, priority, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
      [ticket_id, employee_id, type, title, description, status, priority]
    );
  }
}

/**
 * Handle leave requests from HRWorkspace
 * @param {Object} leaveData - Leave request data
 */
async function handleLeaveRequest(leaveData) {
  const { employee_id, leave_type, start_date, end_date, reason, status } = leaveData;
  
  if (!employee_id || !leave_type || !start_date || !end_date) {
    throw new Error('employee_id, leave_type, start_date and end_date are required');
  }

  // Create leave record
  await db.run(
    `INSERT INTO employee_leaves 
     (employee_id, leave_type, start_date, end_date, reason, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    [employee_id, leave_type, start_date, end_date, reason, status || 'pending']
  );

  // Create HR ticket for the leave request
  await db.run(
    `INSERT INTO hr_tickets 
     (employee_id, type, title, description, status, priority, created_at, updated_at)
     VALUES (?, 'leave_request', ?, ?, 'pending', 'normal', datetime('now'), datetime('now'))`,
    [employee_id, `${leave_type} Request`, `${leave_type} from ${start_date} to ${end_date}`]
  );
}

module.exports = {
  flushOutbox,
  applyHrEvent
};