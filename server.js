require('dotenv').config();
const path = require('path');
const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: 3306,
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 10000
});

// Health check
app.get('/health', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT 1 AS ok');
    res.json({ status: 'ok', db: rows[0].ok === 1 ? 'connected' : 'error' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// Column list of USER_INFO (used by the page to build the form)
app.get('/api/columns', async (req, res) => {
  try {
    const [cols] = await pool.query('SHOW COLUMNS FROM USER_INFO');
    res.json(cols.map(c => ({
      name: c.Field,
      type: c.Type,
      nullable: c.Null === 'YES',
      auto: /auto_increment|DEFAULT_GENERATED/i.test(c.Extra || '')
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List rows
const listRows = async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM USER_INFO');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Insert row (only real column names are accepted)
const addRow = async (req, res) => {
  try {
    const [cols] = await pool.query('SHOW COLUMNS FROM USER_INFO');
    const allowed = cols.map(c => c.Field);
    const nullable = {};
    cols.forEach(c => { nullable[c.Field] = c.Null === 'YES'; });

    const data = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!allowed.includes(k)) continue;
      data[k] = (v === '' && nullable[k]) ? null : v;
    }
    const keys = Object.keys(data);
    if (keys.length === 0) {
      return res.status(400).json({ error: 'No valid data provided' });
    }
    const sql = `INSERT INTO USER_INFO (${keys.map(k => '`' + k + '`').join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
    const [result] = await pool.query(sql, Object.values(data));
    res.status(201).json({ insertId: result.insertId, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

app.get('/api/userinfo', listRows);
app.post('/api/userinfo', addRow);
app.get('/userinfo', listRows);   // old curl paths still work
app.post('/userinfo', addRow);

const PORT = process.env.PORT || 3000;
pool.query('SELECT 1')
  .then(() => {
    console.log('Database connected');
    app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
  })
  .catch(err => {
    console.error('DB connection failed:', err.message);
    process.exit(1);
  });
