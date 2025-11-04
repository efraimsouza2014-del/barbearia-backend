const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const { DateTime } = require('luxon');
const path = require('path');
const jwt = require('jsonwebtoken'); // para login do admin

const app = express();
app.use(cors());
app.use(bodyParser.json());

const DB_PATH = path.join(__dirname, 'agendamentos.db');
const db = new sqlite3.Database(DB_PATH);

const SLOTS = [
  '1º horário',
  '2º horário',
  '3º horário',
  '4º horário',
  '5º horário',
  '6º horário',
  '7º horário',
  '8º horário',
  '9º horário',
  '10º horário',
  '11º horário',
  '12º horário',
  '13º horário',
  '14º horário',
  '15º horário'
];


db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      service TEXT NOT NULL,
      slot_index INTEGER NOT NULL,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
});

function nowRecife() {
  return DateTime.now().setZone('America/Recife');
}

function canBookForDate(dateStr) {
  const now = nowRecife();
  const tomorrow = now.plus({ days: 1 }).toISODate();
  if (dateStr !== tomorrow)
    return { ok: false, reason: 'Apenas agendamentos para o dia seguinte são permitidos.' };
  
  // Forçar liberação agora
  // if (now.hour < 21)
  //   return { ok: false, reason: 'Agendamentos para o dia seguinte só são liberados a partir das 21:00.' };
  
  return { ok: true };
}

app.get('/slots', (req, res) => {
  const date = req.query.date;
  if (!date) return res.status(400).json({ error: 'date query required (YYYY-MM-DD)' });

  db.all('SELECT slot_index FROM bookings WHERE date = ?', [date], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const taken = new Set(rows.map(r => r.slot_index));
    const slots = SLOTS.map((label, idx) => ({
      index: idx,
      label,
      available: !taken.has(idx)
    }));
    res.json({ date, slots });
  });
});

app.post('/book', (req, res) => {
  const { name, phone, service, slot_index, date } = req.body;
  if (!name || !phone || !service || typeof slot_index !== 'number' || !date) {
    return res.status(400).json({ error: 'name, phone, service, slot_index (number) e date são obrigatórios' });
  }

  if (slot_index < 0 || slot_index >= SLOTS.length) {
    return res.status(400).json({ error: 'slot_index inválido' });
  }

  const allowed = canBookForDate(date);
  if (!allowed.ok) return res.status(400).json({ error: allowed.reason });

  db.get('SELECT COUNT(*) as cnt FROM bookings WHERE date = ? AND slot_index = ?', [date, slot_index], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (row.cnt > 0) return res.status(409).json({ error: 'Horário já reservado' });

    const created_at = nowRecife().toISO();
    db.run(
      'INSERT INTO bookings (name, phone, service, slot_index, date, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [name, phone, service, slot_index, date, created_at],
      function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, name, phone, service, slot_index, date, created_at });
      }
    );
  });
});

app.get('/bookings', (req, res) => {
  const date = req.query.date;
  const sql = date ? 'SELECT * FROM bookings WHERE date = ? ORDER BY slot_index' : 'SELECT * FROM bookings ORDER BY date, slot_index';
  const params = date ? [date] : [];
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const mapped = rows.map(r => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      service: r.service,
      slot_index: r.slot_index,
      slot_label: SLOTS[r.slot_index],
      date: r.date,
      created_at: r.created_at
    }));
    res.json(mapped);
  });
});

// ---------------- LOGIN DO ADMIN ----------------
const SECRET_KEY = 'segredo123';

app.post('/login', (req, res) => {
  const { usuario, senha } = req.body;
  if (usuario === 'admin' && senha === '1234') {
    const token = jwt.sign({ usuario }, SECRET_KEY, { expiresIn: '2h' });
    return res.json({ sucesso: true, token });
  }
  return res.status(401).json({ sucesso: false, mensagem: 'Usuário ou senha inválidos' });
});

function autenticar(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ mensagem: 'Token ausente' });

  try {
    jwt.verify(token, SECRET_KEY);
    next();
  } catch (err) {
    res.status(403).json({ mensagem: 'Token inválido ou expirado' });
  }
}

app.get('/admin/agendamentos', autenticar, (req, res) => {
  db.all('SELECT * FROM bookings ORDER BY date, slot_index', (err, rows) => {
    if (err) return res.status(500).json({ erro: err.message });
    res.json(rows);
  });
});

app.delete('/admin/agendamentos/:id', autenticar, (req, res) => {
  const { id } = req.params;
  db.run('DELETE FROM bookings WHERE id = ?', [id], (err) => {
    if (err) return res.status(500).json({ erro: err.message });
    res.json({ sucesso: true });
  });
});

const PORT = process.env.PORT || 3333;
app.listen(PORT, () => console.log(`✅ Barbearia backend rodando na porta ${PORT}`));
