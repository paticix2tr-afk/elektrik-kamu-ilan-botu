const fs = require('fs');
const path = require('path');
const config = require('./config');

const dbPath = path.resolve(__dirname, '..', config.paths.dbFile);

let defaultData = null;
try {
  defaultData = require('../ilanlar.json');
} catch (e) {
  defaultData = { lastRun: null, subscribers: [], ilanlar: [] };
}

let cachedRemoteDb = null;
let lastRemoteFetch = 0;

async function syncRemoteDatabase() {
  const now = Date.now();
  if (cachedRemoteDb && (now - lastRemoteFetch < 60000)) {
    return cachedRemoteDb;
  }
  try {
    const pat = process.env.GITHUB_PAT || process.env.GH_TOKEN;
    if (pat) {
      const res = await fetch('https://api.github.com/repos/paticix2tr-afk/elektrik-kamu-ilan-botu/contents/ilanlar.json', {
        headers: {
          'Authorization': `token ${pat}`,
          'Accept': 'application/vnd.github.v3.raw',
          'User-Agent': 'Node-Bot'
        }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.ilanlar) && data.ilanlar.length > 0) {
          cachedRemoteDb = data;
          lastRemoteFetch = now;
          return cachedRemoteDb;
        }
      }
    }

    const res = await fetch('https://raw.githubusercontent.com/paticix2tr-afk/elektrik-kamu-ilan-botu/main/ilanlar.json');
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.ilanlar) && data.ilanlar.length > 0) {
        cachedRemoteDb = data;
        lastRemoteFetch = now;
        return cachedRemoteDb;
      }
    }
  } catch (e) {
    console.warn('GitHub senkronizasyon uyarısı:', e.message);
  }
  return cachedRemoteDb || defaultData;
}

function loadDatabase() {
  if (cachedRemoteDb && cachedRemoteDb.ilanlar && cachedRemoteDb.ilanlar.length > 0) {
    return cachedRemoteDb;
  }
  if (fs.existsSync(dbPath)) {
    try {
      const raw = fs.readFileSync(dbPath, 'utf8');
      const data = JSON.parse(raw);
      if (data.ilanlar && data.ilanlar.length > 0) return data;
    } catch (err) {}
  }
  if (defaultData && defaultData.ilanlar && defaultData.ilanlar.length > 0) {
    return defaultData;
  }
  return { lastRun: null, subscribers: [], ilanlar: [] };
}

function saveDatabase(data) {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Veritabanı kaydedilemedi:', err.message);
  }
}

function addSubscriber(chatId) {
  if (!chatId) return false;
  const idStr = chatId.toString();
  const db = loadDatabase();
  if (!Array.isArray(db.subscribers)) {
    db.subscribers = [];
  }
  if (!db.subscribers.includes(idStr)) {
    db.subscribers.push(idStr);
    saveDatabase(db);
    return true;
  }
  return false;
}

function removeSubscriber(chatId) {
  const db = loadDatabase();
  if (Array.isArray(db.subscribers)) {
    db.subscribers = db.subscribers.filter(id => id.toString() !== chatId.toString());
    saveDatabase(db);
  }
}

function getSubscribers() {
  const adminId = (config.telegram.adminChatId || '5204394626').toString();
  const db = loadDatabase();
  const list = new Set();
  if (adminId) list.add(adminId);
  if (Array.isArray(db.subscribers)) {
    db.subscribers.forEach(id => list.add(id.toString()));
  }
  return Array.from(list);
}

function normalizeTitle(t = '') {
  return String(t)
    .toLowerCase()
    .replace(/[^a-z0-9ğüşıöç]/gi, '')
    .trim()
    .slice(0, 45);
}

function isAlreadyProcessed(id, title = '') {
  const db = loadDatabase();
  const norm = normalizeTitle(title);
  return db.ilanlar.some(item => item.id === id || (norm && normalizeTitle(item.title) === norm));
}

function addOrUpdateIlan(ilan) {
  const db = loadDatabase();
  const norm = normalizeTitle(ilan.title);
  const index = db.ilanlar.findIndex(item => item.id === ilan.id || (norm && normalizeTitle(item.title) === norm));
  
  if (index >= 0) {
    db.ilanlar[index] = { ...db.ilanlar[index], ...ilan, updatedAt: new Date().toISOString() };
  } else {
    db.ilanlar.push({ ...ilan, createdAt: new Date().toISOString(), notifiedTelegram: false });
  }
  db.lastRun = new Date().toISOString();
  saveDatabase(db);
}

function markAsNotified(id) {
  const db = loadDatabase();
  const item = db.ilanlar.find(i => i.id === id);
  if (item) {
    item.notifiedTelegram = true;
    saveDatabase(db);
  }
}

function getSuitableJobs() {
  const db = loadDatabase();
  const seen = new Set();
  const result = [];

  for (const item of db.ilanlar) {
    if (item.isSuitable) {
      const norm = normalizeTitle(item.title);
      if (!seen.has(norm)) {
        seen.add(norm);
        result.push(item);
      }
    }
  }
  return result;
}

module.exports = {
  loadDatabase,
  saveDatabase,
  addSubscriber,
  removeSubscriber,
  getSubscribers,
  isAlreadyProcessed,
  addOrUpdateIlan,
  markAsNotified,
  getSuitableJobs,
  syncRemoteDatabase
};
