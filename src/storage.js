const fs = require('fs');
const path = require('path');
const config = require('./config');

const dbPath = path.resolve(__dirname, '..', config.paths.dbFile);

function loadDatabase() {
  if (!fs.existsSync(dbPath)) {
    return { lastRun: null, subscribers: [], ilanlar: [] };
  }
  try {
    const raw = fs.readFileSync(dbPath, 'utf8');
    const data = JSON.parse(raw);
    if (!data.subscribers) data.subscribers = [];
    if (!data.ilanlar) data.ilanlar = [];
    return data;
  } catch (err) {
    console.error('Veritabanı okunamadı, sıfırlanıyor:', err.message);
    return { lastRun: null, subscribers: [], ilanlar: [] };
  }
}

function saveDatabase(data) {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Veritabanı kaydedilemedi:', err.message);
  }
}

function addSubscriber(chatId) {
  const db = loadDatabase();
  if (!db.subscribers.includes(chatId)) {
    db.subscribers.push(chatId);
    saveDatabase(db);
    return true;
  }
  return false;
}

function removeSubscriber(chatId) {
  const db = loadDatabase();
  db.subscribers = db.subscribers.filter(id => id !== chatId);
  saveDatabase(db);
}

function getSubscribers() {
  const db = loadDatabase();
  const list = [...db.subscribers];
  if (config.telegram.adminChatId && !list.includes(config.telegram.adminChatId)) {
    list.push(config.telegram.adminChatId);
  }
  return list;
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
  getSuitableJobs
};
