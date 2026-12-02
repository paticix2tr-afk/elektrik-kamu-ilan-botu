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

const GITHUB_PAT = process.env.GITHUB_PAT || process.env.GH_TOKEN || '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';
const GITHUB_REPO = 'paticix2tr-afk/elektrik-kamu-ilan-botu';

async function pushRemindersToGitHub(reminders) {
  try {
    const getRes = await fetch('https://api.github.com/repos/' + GITHUB_REPO + '/contents/ilanlar.json', {
      headers: {
        'Authorization': 'token ' + GITHUB_PAT,
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'Node-Bot'
      }
    });
    if (!getRes.ok) return;
    const fileData = await getRes.json();
    const sha = fileData.sha;
    const currentJson = JSON.parse(Buffer.from(fileData.content, 'base64').toString('utf8'));
    currentJson.reminders = reminders;
    const updatedContent = Buffer.from(JSON.stringify(currentJson, null, 2), 'utf8').toString('base64');
    
    await fetch('https://api.github.com/repos/' + GITHUB_REPO + '/contents/ilanlar.json', {
      method: 'PUT',
      headers: {
        'Authorization': 'token ' + GITHUB_PAT,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
        'User-Agent': 'Node-Bot'
      },
      body: JSON.stringify({
        message: 'chore: hatirlatici listesi guncellendi',
        content: updatedContent,
        sha,
        branch: 'main'
      })
    });
  } catch (e) {
    console.warn('GitHub hatirlatici senkronizasyon hatasi:', e.message);
  }
}

const monthMap = {
  ocak: '01', subat: '02', şubat: '02', mart: '03', nisan: '04',
  mayis: '05', mayıs: '05', haziran: '06', temmuz: '07', agustos: '08', ağustos: '08',
  eylul: '09', eylül: '09', ekim: '10', kasim: '11', kasım: '11', aralik: '12', aralık: '12'
};

function extractDates(text = '') {
  if (!text) return { startDate: null, endDate: null };
  
  const numRegex = /(\d{1,2})[./](\d{1,2})[./](\d{4})/g;
  const numMatches = [...text.matchAll(numRegex)].map(m => {
    const day = m[1].padStart(2, '0');
    const month = m[2].padStart(2, '0');
    const year = m[3];
    return year + '-' + month + '-' + day;
  });

  const wordRegex = /(\d{1,2})\s+([a-zA-ZğüşıöçĞÜŞİÖÇ]+)\s+(\d{4})/g;
  const wordMatches = [...text.matchAll(wordRegex)].map(m => {
    const day = m[1].padStart(2, '0');
    const monthName = m[2].toLowerCase();
    const month = monthMap[monthName];
    const year = m[3];
    if (month) return year + '-' + month + '-' + day;
    return null;
  }).filter(Boolean);

  const all = [...numMatches, ...wordMatches];
  all.sort();

  return {
    startDate: all[0] || null,
    endDate: all.length > 1 ? all[all.length - 1] : all[0] || null
  };
}

function addReminder(chatId, jobId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) {
    db.reminders = [];
  }
  const job = (db.ilanlar || []).find(j => j.id === jobId);
  const dates = extractDates(job?.aiResult?.basvuruTarihleri || '');
  
  const id = chatId.toString() + '_' + jobId;
  const existingIdx = db.reminders.findIndex(r => r.id === id);
  
  const reminderObj = {
    id,
    chatId: chatId.toString(),
    jobId,
    kurumAdi: job?.aiResult?.kurumAdi || job?.title || 'Kamu Kurumu',
    pozisyonAdi: job?.aiResult?.pozisyonAdi || 'Elektrik-Elektronik Mühendisi',
    link: job?.link || '',
    basvuruTarihleri: job?.aiResult?.basvuruTarihleri || 'Belirtilmemiş',
    startDate: dates.startDate,
    endDate: dates.endDate,
    createdAt: new Date().toISOString(),
    notifiedStart: false,
    notifiedEnd: false
  };

  if (existingIdx >= 0) {
    db.reminders[existingIdx] = { ...db.reminders[existingIdx], ...reminderObj };
  } else {
    db.reminders.push(reminderObj);
  }

  saveDatabase(db);
  pushRemindersToGitHub(db.reminders).catch(() => {});
  return reminderObj;
}

function removeReminder(chatId, jobId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return false;
  const id = chatId.toString() + '_' + jobId;
  const prevLen = db.reminders.length;
  db.reminders = db.reminders.filter(r => r.id !== id);
  if (db.reminders.length !== prevLen) {
    saveDatabase(db);
    pushRemindersToGitHub(db.reminders).catch(() => {});
    return true;
  }
  return false;
}

function hasReminder(chatId, jobId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return false;
  const id = chatId.toString() + '_' + jobId;
  return db.reminders.some(r => r.id === id);
}

function getUserReminders(chatId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return [];
  return db.reminders.filter(r => r.chatId === chatId.toString());
}

function getAllReminders() {
  const db = loadDatabase();
  return Array.isArray(db.reminders) ? db.reminders : [];
}

function getDueReminders(targetDateStr = null) {
  const db = loadDatabase();
  const reminders = Array.isArray(db.reminders) ? db.reminders : [];
  if (reminders.length === 0) return [];

  const todayStr = targetDateStr || new Date().toISOString().slice(0, 10);
  
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().slice(0, 10);

  const dueList = [];

  for (const r of reminders) {
    // 1. Başvuru başladı bildirimi
    if (r.startDate && r.startDate === todayStr && !r.notifiedStart) {
      dueList.push({
        reminder: r,
        type: 'start',
        message: '🔔 <b>BAŞVURU HATIRLATMASI: Başvurular Başladı!</b>\n\n' +
                 '🏛️ <b>' + r.kurumAdi + '</b> için başvuru süreci bugün başladı!\n' +
                 '💼 <b>Pozisyon:</b> ' + (r.pozisyonAdi || 'Elektrik-Elektronik Mühendisi') + '\n' +
                 '⏳ <b>Son Başvuru Tarihi:</b> <b>' + (r.endDate || r.basvuruTarihleri) + '</b>\n' +
                 (r.link ? '\n🔗 <a href="' + r.link + '">Resmî Başvuru / İlan Sayfası</a>' : '')
      });
    }

    // 2. Son gün / Yaklaşan son gün bildirimi
    if (r.endDate && (r.endDate === todayStr || r.endDate === tomorrowStr) && !r.notifiedEnd) {
      const isToday = r.endDate === todayStr;
      const titlePrefix = isToday ? '🚨 <b>DİKKAT: Bugün Son Başvuru Günü!</b>' : '⏳ <b>DİKKAT: Son Başvuru Günü Yaklaştı (Yarın Son Gün)!</b>';
      
      dueList.push({
        reminder: r,
        type: 'end',
        message: titlePrefix + '\n\n' +
                 '🏛️ <b>' + r.kurumAdi + '</b>\n' +
                 '💼 <b>Pozisyon:</b> ' + (r.pozisyonAdi || 'Elektrik-Elektronik Mühendisi') + '\n' +
                 '⏳ <b>Son Başvuru:</b> <b>' + r.endDate + '</b>\n\n' +
                 'Fırsatı kaçırmamak için başvurunuzu tamamlamayı unutmayın!' +
                 (r.link ? '\n\n🔗 <a href="' + r.link + '">Hemen Başvur / İlan Sayfası</a>' : '')
      });
    }
  }

  return dueList;
}

function markReminderNotified(id, type) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return;
  const rem = db.reminders.find(r => r.id === id);
  if (rem) {
    if (type === 'start') rem.notifiedStart = true;
    if (type === 'end') rem.notifiedEnd = true;
    saveDatabase(db);
    pushRemindersToGitHub(db.reminders).catch(() => {});
  }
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
  syncRemoteDatabase,
  extractDates,
  addReminder,
  removeReminder,
  hasReminder,
  getUserReminders,
  getAllReminders,
  getDueReminders,
  markReminderNotified
};
