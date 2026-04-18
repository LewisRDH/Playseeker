const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const defaultDb = {
  submissions: []
};

async function ensureDb() {
  try {
    await fs.access(DB_PATH);
  } catch {
    await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
    await fs.writeFile(DB_PATH, JSON.stringify(defaultDb, null, 2));
  }
}

async function readDb() {
  await ensureDb();
  const content = await fs.readFile(DB_PATH, 'utf-8');
  return JSON.parse(content || '{}');
}

async function writeDb(payload) {
  await fs.writeFile(DB_PATH, JSON.stringify(payload, null, 2));
}

function normalizeAmenities(amenities = {}) {
  const keys = [
    'toilets',
    'drinkingWater',
    'shade',
    'fence',
    'restrooms',
    'wheelchair',
    'picnicTables',
    'swings',
    'slides',
    'sandbox'
  ];

  const normalized = {};
  for (const key of keys) {
    normalized[key] = Boolean(amenities[key]);
  }

  return normalized;
}

app.get('/api/submissions', async (req, res) => {
  const db = await readDb();
  res.json(db.submissions || []);
});

app.post('/api/submissions', async (req, res) => {
  const {
    sourceId,
    name,
    lat,
    lon,
    notes = '',
    minAge,
    maxAge,
    amenities = {}
  } = req.body;

  if ((!sourceId && !name) || typeof lat !== 'number' || typeof lon !== 'number') {
    return res.status(400).json({
      error: 'Please provide sourceId or name, plus valid lat/lon coordinates.'
    });
  }

  const parsedMin = Number(minAge);
  const parsedMax = Number(maxAge);

  if (Number.isNaN(parsedMin) || Number.isNaN(parsedMax) || parsedMin < 0 || parsedMax < parsedMin) {
    return res.status(400).json({
      error: 'Please provide a valid age range (0+ and max >= min).'
    });
  }

  const db = await readDb();
  const next = {
    id: `sub_${Date.now()}`,
    sourceId: sourceId || null,
    name: String(name || 'Unnamed Playground').trim(),
    lat,
    lon,
    notes: String(notes).trim(),
    minAge: parsedMin,
    maxAge: parsedMax,
    amenities: normalizeAmenities(amenities),
    createdAt: new Date().toISOString()
  };

  db.submissions = [next, ...(db.submissions || [])];
  await writeDb(db);

  res.status(201).json(next);
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Playseeker running on http://localhost:${PORT}`);
});
