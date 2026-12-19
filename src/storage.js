const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const dbPath = path.resolve(__dirname, '..', config.paths.dbFile);

const FALLBACK_PAT = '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';
const GITHUB_PAT = process.env.GITHUB_PAT || process.env.GH_TOKEN || FALLBACK_PAT;
const GITHUB_REPO = 'paticix2tr-afk/elektrik-kamu-ilan-botu';

let defaultData = null;
try {
  defaultData = require('../ilanlar.json');
} catch (e) {
  defaultData = { lastRun: null, subscribers: [], ilanlar: [] };
}

let cachedRemoteDb = null;
let lastRemoteFetch = 0;
let isSyncing = false;

function getShortId(id) {
  if (!id) return '';
  return crypto.createHash('md5').update(String(id)).digest('hex').slice(0, 10);
}

function getTurkeyDateStr(date = new Date()) {
  return new Date(date).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
}

function getTurkeyTimeStr(date = new Date()) {
  return new Date(date).toLocaleString('tr-TR', { 
    timeZone: 'Europe/Istanbul',
    dateStyle: 'short',
    timeStyle: 'medium'
  });
}

async function syncRemoteDatabase(force = false) {
  const now = Date.now();
  if (!force && cachedRemoteDb && (now - lastRemoteFetch < 300000)) {
    return cachedRemoteDb;
  }
  if (isSyncing) {
    return cachedRemoteDb || loadDatabase();
  }
  isSyncing = true;
  try {
    const pat = GITHUB_PAT;
    if (pat) {
      const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/ilanlar.json?ref=main`, {
        headers: {
          'Authorization': `token ${pat}`,
          'Accept': 'application/vnd.github.v3.raw',
          'User-Agent': 'Node-Bot',
          'Cache-Control': 'no-cache'
        }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.ilanlar) && data.ilanlar.length > 0) {
          cachedRemoteDb = data;
          lastRemoteFetch = now;
          try {
            fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
          } catch (err) {}
          return cachedRemoteDb;
        }
      }
    }
  } catch (e) {
    console.warn('GitHub senkronizasyon uyarısı:', e.message);
  } finally {
    isSyncing = false;
  }
  return cachedRemoteDb || loadDatabase();
}


function normalizeKurumName(name = '') {
  return String(name)
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\b(t\.?c\.?|rektorlugu|mudurlugu|genel|baskanligi|bakanligi|kalkinma|ajansi|universitesi|belediyesi|ilan|personel|sozlesmeli|alacak|memur)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function getSourceScore(source = '') {
  const s = String(source).toLowerCase();
  if (s.includes('kariyer kap')) return 100;
  if (s.includes('resm')) return 90;
  if (s.includes('kamuilan')) return 80;
  if (s.includes('ilan.gov.tr')) return 70;
  if (s.includes('işkur') || s.includes('iskur')) return 60;
  if (s.includes('memurlar')) return 50;
  return 40;
}

function isJobExpired(job, customTodayStr = null) {
  if (!job) return false;
  const todayStr = customTodayStr || getTurkeyDateStr();

  // 1. Explicit AI flag or previous expiration
  if (job.aiResult?.sonTarihGecti === true) return true;
  if (job.isExpired === true && job.isSuitable === false) return true;

  // 2. Strict historical year detection in dates and title
  const dateSource = (job.aiResult?.basvuruTarihleri || '') + ' ' + 
                     (job.date || '') + ' ' + 
                     (job.basvuruTarihleri || '') + ' ' + 
                     (job.title || '');
  
  const oldYearMatch = dateSource.match(/\b(201[0-9]|202[0-5])\b/);
  const currentOrFutureYearMatch = dateSource.match(/\b(202[6-9]|203[0-9])\b/);
  if (oldYearMatch && !currentOrFutureYearMatch) {
    return true;
  }

  // 3. Extracted deadline comparison
  const dates = extractDates(dateSource);
  if (dates && dates.endDate && dates.endDate < todayStr) {
    return true;
  }

  // 4. URL / ID historical year check
  const linkOrId = (job.link || '') + ' ' + (job.id || '');
  const oldYearInUrl = linkOrId.match(/\b(201[0-9]|202[0-5])\b/);
  const newYearInUrl = linkOrId.match(/\b(202[6-9])\b/);
  if (oldYearInUrl && !newYearInUrl && !linkOrId.includes('2026')) {
    return true;
  }

  return false;
}

function deduplicateJobs(jobsList) {
  if (!Array.isArray(jobsList)) return 0;

  let dupsFound = 0;
  const suitableJobs = jobsList.filter(j => j.isSuitable && !j.isExpired);

  for (let i = 0; i < suitableJobs.length; i++) {
    const jobA = suitableJobs[i];
    if (jobA.isDuplicate || !jobA.isSuitable) continue;

    const kurumA = normalizeKurumName(jobA.aiResult?.kurumAdi || jobA.kurumAdi || jobA.title);
    const dateSourceA = (jobA.aiResult?.basvuruTarihleri || '') + ' ' + (jobA.date || '');
    const datesA = extractDates(dateSourceA);

    for (let j = i + 1; j < suitableJobs.length; j++) {
      const jobB = suitableJobs[j];
      if (jobB.isDuplicate || !jobB.isSuitable) continue;

      const kurumB = normalizeKurumName(jobB.aiResult?.kurumAdi || jobB.kurumAdi || jobB.title);
      const dateSourceB = (jobB.aiResult?.basvuruTarihleri || '') + ' ' + (jobB.date || '');
      const datesB = extractDates(dateSourceB);

      const kurumMatch = (kurumA === kurumB) || 
                         (kurumA.length >= 6 && kurumB.length >= 6 && (kurumA.includes(kurumB) || kurumB.includes(kurumA)));

      if (kurumMatch) {
        const dateMatch = (datesA.endDate && datesB.endDate && datesA.endDate === datesB.endDate) ||
                          (!datesA.endDate && !datesB.endDate) ||
                          (datesA.endDate && datesB.endDate && Math.abs(new Date(datesA.endDate) - new Date(datesB.endDate)) <= 86400000 * 2);

        const numbersA = (jobA.title.match(/\d+/g) || []).join('');
        const numbersB = (jobB.title.match(/\d+/g) || []).join('');
        const contentMatch = numbersA && numbersB && numbersA === numbersB;

        if (dateMatch || contentMatch) {
          const scoreA = getSourceScore(jobA.source);
          const scoreB = getSourceScore(jobB.source);
          const primary = scoreA >= scoreB ? jobA : jobB;
          const secondary = scoreA >= scoreB ? jobB : jobA;

          if (!secondary.isDuplicate || secondary.isSuitable) {
            secondary.isDuplicate = true;
            secondary.isSuitable = false;
            secondary.duplicateOf = primary.id;
            dupsFound++;
          }

          // Merge notification flags so we don't re-notify
          if (secondary.notifiedTelegram && !primary.notifiedTelegram) {
            primary.notifiedTelegram = true;
            dupsFound++;
          }
          if (Array.isArray(secondary.notifiedChatIds)) {
            primary.notifiedChatIds = Array.from(new Set([...(primary.notifiedChatIds || []), ...secondary.notifiedChatIds]));
          }
        }
      }
    }
  }

  return dupsFound;
}

function sanitizeDatabase(db) {
  if (!db || !Array.isArray(db.ilanlar)) return db;

  const todayStr = getTurkeyDateStr();
  let changed = false;

  // 1. Filter out expired jobs, internal announcements, and validate kadroTuru
  for (const job of db.ilanlar) {
    if (isJobExpired(job, todayStr)) {
      if (job.isSuitable !== false || job.isExpired !== true) {
        job.isSuitable = false;
        job.isExpired = true;
        changed = true;
      }
    }

    if (job.isSuitable) {
      const fullText = `${job.title || ''} ${job.description || ''} ${job.aiResult?.uygunlukNedeni || ''} ${job.aiResult?.pozisyonAdi || ''}`;
      const normText = fullText.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();

      // Check internal-only announcements (SPK yurt dışı eğitim, görevde yükselme, unvan değişikliği vb.)
      const isInternal = /(kurum\s*personeli|personeli\s*yurt\s*dışı|yurt\s*dışı\s*(?:eğitim|öğrenim|lisansüstü)|görevde\s*yükselme|unvan\s*değişikliği|kurum\s*içi|personeline\s*yönelik|kurum(?:umuz)?(?:un)?da\s*(?:en\s*az\s*)?\d+\s*yıl|hizmeti\s*bulunan\s*personel|kurum\s*çalışan)/i.test(normText);
      if (isInternal) {
        job.isSuitable = false;
        job.isInternalOnly = true;
        if (job.aiResult) {
          job.aiResult.uygunMu = false;
          job.aiResult.uygunlukNedeni = 'Yalnızca kurum içi personele / çalışanlara yönelik duyurudur. Genel başvuruya açık değildir.';
        }
        changed = true;
        continue;
      }

      // Check TÜBA / specific graduate degrees miscategorized as TUM_LISANS_4001
      const isGraduateOrSpecificFaculty = /(tüba|tuba|bilimler\s*akademisi|doktora|fen\s*ve\s*mühendislik)/i.test(normText);
      if (job.kadroTuru === 'TUM_LISANS_4001' && isGraduateOrSpecificFaculty) {
        job.kadroTuru = 'EEM';
        if (job.aiResult) job.aiResult.kadroTuru = 'EEM';
        changed = true;
      }

      // Ensure kadroTuru is defined
      if (!job.kadroTuru || !['EEM', 'TUM_LISANS_4001', 'EEM_VE_4001'].includes(job.kadroTuru)) {
        if (job.aiResult?.kadroTuru && ['EEM', 'TUM_LISANS_4001', 'EEM_VE_4001'].includes(job.aiResult.kadroTuru)) {
          job.kadroTuru = job.aiResult.kadroTuru;
        } else {
          // Infer from text or default to EEM
          if (/(4001|tüm lisans|herhangi bir lisans|zabıt|kâtip|katip|yurt yönetim|pomem)/i.test(normText)) {
            job.kadroTuru = 'TUM_LISANS_4001';
          } else {
            job.kadroTuru = 'EEM';
          }
          if (job.aiResult) job.aiResult.kadroTuru = job.kadroTuru;
        }
        changed = true;
      }
    }
  }

  // 2. Deduplicate cross-source duplicates
  const dupsFound = deduplicateJobs(db.ilanlar);
  if (dupsFound > 0) changed = true;

  if (changed) {
    saveDatabase(db);
  }

  return db;
}

function loadDatabase() {
  let db = null;
  if (cachedRemoteDb && cachedRemoteDb.ilanlar && cachedRemoteDb.ilanlar.length > 0) {
    db = cachedRemoteDb;
  } else if (fs.existsSync(dbPath)) {
    try {
      const raw = fs.readFileSync(dbPath, 'utf8');
      const data = JSON.parse(raw);
      if (data.ilanlar && data.ilanlar.length > 0) db = data;
    } catch (err) {}
  }
  if (!db && defaultData && defaultData.ilanlar && defaultData.ilanlar.length > 0) {
    db = defaultData;
  }
  if (!db) {
    db = { lastRun: null, subscribers: [], ilanlar: [], reminders: [], sentJobIds: [], notifiedJobs: [] };
  }

  if (!Array.isArray(db.sentJobIds)) {
    db.sentJobIds = [];
  }
  if (!Array.isArray(db.notifiedJobs)) {
    db.notifiedJobs = [];
  }

  // Ensure every job has shortId and seed sentJobIds if already notified
  if (Array.isArray(db.ilanlar)) {
    for (const job of db.ilanlar) {
      if (!job.shortId) {
        job.shortId = getShortId(job.id);
      }
      if (job.notifiedTelegram) {
        if (!db.sentJobIds.includes(job.id)) db.sentJobIds.push(job.id);
        if (job.shortId && !db.sentJobIds.includes(job.shortId)) db.sentJobIds.push(job.shortId);
      }
    }
  }

  // Ensure every reminder has shortId and proper id
  if (Array.isArray(db.reminders)) {
    for (const rem of db.reminders) {
      if (!rem.shortId) {
        rem.shortId = getShortId(rem.jobId || rem.id);
      }
    }
  }

  return db;
}

function saveDatabase(data) {
  try {
    cachedRemoteDb = data;
    lastRemoteFetch = Date.now();
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Veritabanı kaydedilemedi:', err.message);
  }
}

function findJob(identifier) {
  if (!identifier) return null;
  if (typeof identifier === 'object' && identifier !== null && identifier.id) {
    return identifier;
  }
  const db = loadDatabase();
  const target = String(identifier).trim();
  return (db.ilanlar || []).find(j => 
    j.id === target || 
    j.shortId === target || 
    getShortId(j.id) === target
  ) || null;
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
    pushDatabaseToGitHub(db).catch(() => {});
    return true;
  }
  return false;
}

function removeSubscriber(chatId) {
  const db = loadDatabase();
  if (Array.isArray(db.subscribers)) {
    db.subscribers = db.subscribers.filter(id => id.toString() !== chatId.toString());
    saveDatabase(db);
    pushDatabaseToGitHub(db).catch(() => {});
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
    .slice(0, 100);
}

function isAlreadyProcessed(id, title = '') {
  const db = loadDatabase();
  const norm = normalizeTitle(title);
  const shortId = id ? getShortId(id) : null;
  return db.ilanlar.some(item => {
    if (id && item.id === id) return true;
    if (shortId && (item.shortId === shortId || item.id === shortId)) return true;
    if (norm && normalizeTitle(item.title) === norm) return true;
    return false;
  });
}

function isJobNotified(id, chatId = null) {
  if (!id) return false;
  const db = loadDatabase();
  const idStr = String(id).trim();
  const shortId = getShortId(idStr);

  // 1. Check in persistent sentJobIds
  if (Array.isArray(db.sentJobIds)) {
    if (db.sentJobIds.includes(idStr) || db.sentJobIds.includes(shortId)) {
      if (!chatId) return true;
    }
  }

  // 2. Check in db.notifiedJobs log
  if (Array.isArray(db.notifiedJobs)) {
    const entry = db.notifiedJobs.find(n => n.id === idStr || n.shortId === shortId);
    if (entry) {
      if (!chatId) return true;
      if (Array.isArray(entry.recipients) && entry.recipients.includes(String(chatId))) {
        return true;
      }
    }
  }

  // 3. Check directly on the job object
  const item = (db.ilanlar || []).find(i => i.id === idStr || i.shortId === idStr || getShortId(i.id) === idStr);
  if (item) {
    if (item.notifiedTelegram) {
      if (!chatId) return true;
      if (Array.isArray(item.notifiedChatIds) && item.notifiedChatIds.includes(String(chatId))) {
        return true;
      }
      if (!item.notifiedChatIds || item.notifiedChatIds.length === 0) {
        return true;
      }
    }
  }

  return false;
}

function addOrUpdateIlan(ilan) {
  const db = loadDatabase();
  const norm = normalizeTitle(ilan.title);
  const index = db.ilanlar.findIndex(item => item.id === ilan.id || (norm && normalizeTitle(item.title) === norm));
  
  const shortId = getShortId(ilan.id);
  const fullIlan = { ...ilan, shortId };

  if (isJobExpired(fullIlan)) {
    fullIlan.isSuitable = false;
    fullIlan.isExpired = true;
  }

  if (index >= 0) {
    const existing = db.ilanlar[index];
    const wasNotified = existing.notifiedTelegram || (Array.isArray(db.sentJobIds) && (db.sentJobIds.includes(ilan.id) || db.sentJobIds.includes(shortId)));
    const chatIds = existing.notifiedChatIds || [];
    db.ilanlar[index] = { 
      ...existing, 
      ...fullIlan, 
      notifiedTelegram: wasNotified,
      notifiedChatIds: chatIds,
      updatedAt: new Date().toISOString() 
    };
  } else {
    const isSent = Array.isArray(db.sentJobIds) && (db.sentJobIds.includes(ilan.id) || db.sentJobIds.includes(shortId));
    db.ilanlar.push({ 
      ...fullIlan, 
      createdAt: new Date().toISOString(), 
      notifiedTelegram: isSent,
      notifiedChatIds: [] 
    });
  }
  
  sanitizeDatabase(db);
  db.lastRun = new Date().toISOString();
  saveDatabase(db);
}

function markAsNotified(id, chatId = null) {
  const db = loadDatabase();
  const idStr = String(id).trim();
  const shortId = getShortId(idStr);

  if (!Array.isArray(db.sentJobIds)) db.sentJobIds = [];
  if (!db.sentJobIds.includes(idStr)) db.sentJobIds.push(idStr);
  if (!db.sentJobIds.includes(shortId)) db.sentJobIds.push(shortId);

  if (!Array.isArray(db.notifiedJobs)) db.notifiedJobs = [];
  let logEntry = db.notifiedJobs.find(n => n.id === idStr || n.shortId === shortId);
  if (!logEntry) {
    logEntry = {
      id: idStr,
      shortId: shortId,
      sentAt: new Date().toISOString(),
      recipients: []
    };
    db.notifiedJobs.push(logEntry);
  }
  if (chatId) {
    const cStr = String(chatId);
    if (!logEntry.recipients.includes(cStr)) {
      logEntry.recipients.push(cStr);
    }
  }

  const item = (db.ilanlar || []).find(i => i.id === idStr || i.shortId === idStr || getShortId(i.id) === idStr);
  if (item) {
    item.notifiedTelegram = true;
    item.notifiedAt = item.notifiedAt || new Date().toISOString();
    if (!Array.isArray(item.notifiedChatIds)) item.notifiedChatIds = [];
    if (chatId) {
      const cStr = String(chatId);
      if (!item.notifiedChatIds.includes(cStr)) item.notifiedChatIds.push(cStr);
    }
  }

  saveDatabase(db);
}

function getSuitableJobs(options = {}) {
  const includeExpired = options.includeExpired || false;
  const todayStr = getTurkeyDateStr();
  const db = loadDatabase();
  
  // First ensure in-memory database is sanitized
  sanitizeDatabase(db);

  const seen = new Set();
  const result = [];

  for (const item of (db.ilanlar || [])) {
    if (item.isSuitable && !item.isDuplicate) {
      const norm = normalizeTitle(item.title);
      if (!seen.has(norm)) {
        seen.add(norm);
        if (!item.shortId) item.shortId = getShortId(item.id);

        const dateSource = (item.aiResult?.basvuruTarihleri || '') + ' ' + (item.date || '') + ' ' + (item.basvuruTarihleri || '');
        const dates = extractDates(dateSource);
        const expired = isJobExpired(item, todayStr) || (dates.endDate && dates.endDate < todayStr);

        if (!expired || includeExpired) {
          result.push({
            ...item,
            extractedDates: dates,
            isExpired: !!expired
          });
        }
      }
    }
  }

  // En yakın son başvuru tarihi en üstte olacak şekilde sırala (acil olanlar önce)
  result.sort((a, b) => {
    const endA = a.extractedDates?.endDate || '9999-99-99';
    const endB = b.extractedDates?.endDate || '9999-99-99';
    return endA.localeCompare(endB);
  });

  return result;
}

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

async function pushDatabaseToGitHub(customDb = null) {
  try {
    const dbToPush = customDb || loadDatabase();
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
    const updatedContent = Buffer.from(JSON.stringify(dbToPush, null, 2), 'utf8').toString('base64');
    
    await fetch('https://api.github.com/repos/' + GITHUB_REPO + '/contents/ilanlar.json', {
      method: 'PUT',
      headers: {
        'Authorization': 'token ' + GITHUB_PAT,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
        'User-Agent': 'Node-Bot'
      },
      body: JSON.stringify({
        message: 'chore: ilan ve bildirim durumu guncellendi',
        content: updatedContent,
        sha,
        branch: 'main'
      })
    });
  } catch (e) {
    console.warn('GitHub db senkronizasyon hatasi:', e.message);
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

function addReminder(chatId, jobOrId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) {
    db.reminders = [];
  }
  const job = (typeof jobOrId === 'object' && jobOrId !== null && jobOrId.id) 
    ? jobOrId 
    : findJob(jobOrId);

  const actualJobId = job ? job.id : (typeof jobOrId === 'string' ? jobOrId : '');
  if (!actualJobId) return null;

  const shortId = job ? (job.shortId || getShortId(job.id)) : getShortId(actualJobId);
  const dateSource = (job?.aiResult?.basvuruTarihleri || '') + ' ' + (job?.date || '') + ' ' + (job?.basvuruTarihleri || '');
  const dates = extractDates(dateSource);
  
  const id = chatId.toString() + '_' + shortId;
  const existingIdx = db.reminders.findIndex(r => 
    r.chatId === chatId.toString() && (r.id === id || r.jobId === actualJobId || r.shortId === shortId)
  );

  const kurum = (job?.aiResult?.kurumAdi || job?.kurumAdi || job?.title || 'Kamu Kurumu').replace(/^\s*\d{1,2}[:.]\d{2}\s*/, '').trim();
  const pozisyon = job?.aiResult?.pozisyonAdi || job?.pozisyon || 'Elektrik-Elektronik Mühendisi';
  const basvuruTarihleri = job?.aiResult?.basvuruTarihleri || job?.date || 'Belirtilmemiş';

  const reminderObj = {
    id,
    shortId,
    chatId: chatId.toString(),
    jobId: actualJobId,
    kurumAdi: kurum,
    pozisyonAdi: pozisyon,
    link: job?.link || '',
    basvuruTarihleri,
    startDate: dates.startDate,
    endDate: dates.endDate,
    applied: false,
    lastNotifiedDate: null,
    createdAt: new Date().toISOString()
  };

  if (existingIdx >= 0) {
    db.reminders[existingIdx] = { ...db.reminders[existingIdx], ...reminderObj, applied: false };
  } else {
    db.reminders.push(reminderObj);
  }

  saveDatabase(db);
  pushDatabaseToGitHub(db).catch(() => {});
  return reminderObj;
}

function removeReminder(chatId, jobOrId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return false;
  const targetId = (typeof jobOrId === 'object' && jobOrId !== null && jobOrId.id) ? jobOrId.id : String(jobOrId);
  const shortId = getShortId(targetId);
  const id = chatId.toString() + '_' + shortId;
  const prevLen = db.reminders.length;
  db.reminders = db.reminders.filter(r => 
    !(r.chatId === chatId.toString() && (
      r.id === id || 
      r.jobId === targetId || 
      r.shortId === shortId || 
      r.shortId === targetId || 
      r.jobId === jobOrId
    ))
  );
  if (db.reminders.length !== prevLen) {
    saveDatabase(db);
    pushDatabaseToGitHub(db).catch(() => {});
    return true;
  }
  return false;
}

function hasReminder(chatId, jobOrId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return false;
  const targetId = (typeof jobOrId === 'object' && jobOrId !== null && jobOrId.id) ? jobOrId.id : String(jobOrId);
  const shortId = getShortId(targetId);
  const id = chatId.toString() + '_' + shortId;
  const rem = db.reminders.find(r => 
    r.chatId === chatId.toString() && 
    (r.id === id || r.jobId === targetId || r.shortId === shortId || r.shortId === targetId)
  );
  return !!(rem && !rem.applied);
}

function getUserReminders(chatId) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return [];
  const todayStr = getTurkeyDateStr();
  return db.reminders.filter(r => 
    r.chatId === chatId.toString() && 
    !r.applied && 
    (!r.endDate || todayStr <= r.endDate)
  ).map(r => ({
    ...r,
    shortId: r.shortId || getShortId(r.jobId || r.id)
  }));
}

function getAllReminders() {
  const db = loadDatabase();
  return Array.isArray(db.reminders) ? db.reminders : [];
}

function markReminderApplied(identifier) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return null;
  const shortId = getShortId(identifier);
  const rem = db.reminders.find(r => 
    r.id === identifier || 
    r.shortId === identifier || 
    r.jobId === identifier || 
    r.shortId === shortId
  );
  if (rem) {
    rem.applied = true;
    saveDatabase(db);
    pushDatabaseToGitHub(db).catch(() => {});
    return rem;
  }
  return null;
}

function markReminderNotifiedToday(identifier, todayStr = null) {
  const db = loadDatabase();
  if (!Array.isArray(db.reminders)) return;
  const shortId = getShortId(identifier);
  const rem = db.reminders.find(r => 
    r.id === identifier || 
    r.shortId === identifier || 
    r.jobId === identifier || 
    r.shortId === shortId
  );
  if (rem) {
    rem.lastNotifiedDate = todayStr || getTurkeyDateStr();
    saveDatabase(db);
    pushDatabaseToGitHub(db).catch(() => {});
  }
}

function getDueReminders(targetDateStr = null) {
  const db = loadDatabase();
  const reminders = Array.isArray(db.reminders) ? db.reminders : [];
  if (reminders.length === 0) return [];

  const todayStr = targetDateStr || getTurkeyDateStr();
  const dueList = [];

  for (const r of reminders) {
    // Başvurulduysa gönderme
    if (r.applied) continue;

    // Son başvuru tarihi geçmişse gönderme
    if (r.endDate && todayStr > r.endDate) continue;

    // Başvuru henüz başlamadıysa gönderme
    if (r.startDate && todayStr < r.startDate) continue;

    // Bugün zaten bildirim gönderildiyse tekrar gönderme (günde 1 kez)
    if (r.lastNotifiedDate === todayStr) continue;

    const shortId = r.shortId || getShortId(r.jobId || r.id);

    let daysLeftText = '';
    if (r.endDate) {
      const diffDays = Math.round((new Date(r.endDate + 'T00:00:00Z') - new Date(todayStr + 'T00:00:00Z')) / (1000 * 60 * 60 * 24));
      if (diffDays === 0) {
        daysLeftText = '🚨 <b>DİKKAT: BUGÜN SON BAŞVURU GÜNÜ!</b>\n';
      } else if (diffDays === 1) {
        daysLeftText = '⏳ <b>DİKKAT: Son başvuruya 1 GÜN kaldı (Yarın son gün)!</b>\n';
      } else if (diffDays > 1) {
        daysLeftText = '⏳ <b>Son başvuruya ' + diffDays + ' gün kaldı!</b>\n';
      }
    }

    const message = '🔔 <b>GÜNLÜK BAŞVURU HATIRLATMASI</b>\n\n' +
      '🏛️ <b>Kurum:</b> <b>' + r.kurumAdi + '</b>\n' +
      '💼 <b>Pozisyon:</b> ' + (r.pozisyonAdi || 'Elektrik-Elektronik Mühendisi') + '\n' +
      '📅 <b>Son Başvuru Tarihi:</b> <b>' + (r.endDate || r.basvuruTarihleri) + '</b>\n\n' +
      daysLeftText +
      '❓ <b>Bu ilana başvurunuzu tamamladınız mı?</b>\n' +
      '<i>(Başvurduysanız aşağıdaki butondan bildiriniz, hatırlatıcı kapatılacaktır.)</i>';

    const buttons = {
      inline_keyboard: [
        [
          { text: '✅ Başvurdum (Hatırlatmayı Kapat)', callback_data: 'applied_' + shortId },
          { text: '⏳ Henüz Başvurmadım', callback_data: 'notapplied_' + shortId }
        ],
        ...(r.link ? [[{ text: '🌐 Başvuru / İlan Sayfası', url: r.link }]] : [])
      ]
    };

    dueList.push({
      reminder: r,
      message,
      buttons
    });
  }

  return dueList;
}

function markReminderNotified(id, type = null) {
  return markReminderNotifiedToday(id);
}

module.exports = {
  isJobExpired,
  deduplicateJobs,
  sanitizeDatabase,
  normalizeKurumName,
  getShortId,
  getTurkeyDateStr,
  getTurkeyTimeStr,
  findJob,
  loadDatabase,
  saveDatabase,
  addSubscriber,
  removeSubscriber,
  getSubscribers,
  isAlreadyProcessed,
  isJobNotified,
  addOrUpdateIlan,
  markAsNotified,
  getSuitableJobs,
  syncRemoteDatabase,
  pushDatabaseToGitHub,
  extractDates,
  addReminder,
  removeReminder,
  hasReminder,
  getUserReminders,
  getAllReminders,
  getDueReminders,
  markReminderNotified,
  markReminderApplied,
  markReminderNotifiedToday
};
