/**
 * Authentication for company clients.
 *
 * - Passwords are stored as scrypt hashes (Node builtin crypto; no extra deps).
 * - Login issues a random session token stored in the client_sessions table.
 * - `requireClient` middleware resolves the session to the user + company and
 *   attaches them to the request; every data endpoint then scopes by company.
 */
const crypto = require('crypto');

const SESSION_DAYS = 7;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}

function verifyPassword(password, stored) {
  try {
    const [salt, hash] = String(stored).split(':');
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch (err) {
    return false;
  }
}

function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

/** Create a session row for the given user; returns the token. */
async function createSession(run, query, userId) {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000).toISOString();
  await run('INSERT INTO client_sessions (token, user_id, expires_at) VALUES (?,?,?)', [token, userId, expires]);
  return token;
}

/** Create a company and its first client user as one atomic operation. */
async function registerClient(db, data) {
  const tx = await db.transaction('write');
  try {
    const company = await tx.execute({
      sql: 'INSERT INTO companies (name) VALUES (?)',
      args: [data.company]
    });
    const companyId = Number(company.lastInsertRowid);
    const user = await tx.execute({
      sql: `INSERT INTO client_users (username, password_hash, full_name, position, company_id)
            VALUES (?,?,?,?,?)`,
      args: [data.username, hashPassword(data.password), data.full_name, data.position, companyId]
    });
    await tx.commit();
    return {
      user: {
        id: Number(user.lastInsertRowid), username: data.username,
        full_name: data.full_name, position: data.position, role: 'client'
      },
      company: { id: companyId, name: data.company }
    };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

/** Resolve a bearer token to { user, company } or null. */
async function resolveSession(query, token) {
  if (!token) return null;
  const rows = await query(
    `SELECT s.token, s.expires_at, u.id AS user_id, u.username, u.full_name, u.position, u.role,
            u.company_id, c.name AS company_name
       FROM client_sessions s
       JOIN client_users u ON u.id = s.user_id
       JOIN companies c ON c.id = u.company_id
      WHERE s.token = ?`,
    [token]
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  if (row.expires_at && new Date(row.expires_at) < new Date()) {
    await run0('DELETE FROM client_sessions WHERE token = ?', [token]);
    return null;
  }
  return {
    user: {
      id: row.user_id, username: row.username, full_name: row.full_name,
      position: row.position, role: row.role, company_id: row.company_id
    },
    company: { id: row.company_id, name: row.company_name }
  };
}

// run0 is injected to avoid a circular import; set once at app init.
let run0 = async () => { throw new Error('auth not initialized'); };
function setRun(fn) { run0 = fn; }

/** Express middleware: 401 when no valid session. */
function requireClient(req, res, next) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  resolveSession(require('./db').query, token)
    .then(session => {
      if (!session) return res.status(401).json({ success: false, error: 'Invalid or expired session' });
      req.user = session.user;
      req.company = session.company;
      next();
    })
    .catch(err => {
      console.error('Session error:', err.message);
      res.status(500).json({ success: false, error: 'Session lookup failed' });
    });
}

module.exports = { hashPassword, verifyPassword, createSession, registerClient, resolveSession, requireClient, setRun };
