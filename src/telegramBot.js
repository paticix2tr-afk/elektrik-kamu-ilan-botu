const { Telegraf, Markup } = require('telegraf');
const config = require('./config');
const storage = require('./storage');
const { scrapeKariyerKapisi } = require('./scrapers/kariyerKapisi');
const { scrapeKamuilan } = require('./scrapers/kamuilan');
const { scrapeMemurlarNet } = require('./scrapers/memurlarNet');
const { scrapeResmiGazete } = require('./scrapers/resmiGazete');
const { scrapeIskur } = require('./scrapers/iskur');
const { scrapeIlanGovTr } = require('./scrapers/ilanGovTr');
const { scrapeYerelYonetimler } = require('./scrapers/yerelYonetimler');
const { checkAllSourcesHealth, formatSourceHealthMessage } = require('./sourceHealth');
const { evaluateJob } = require('./aiService');
const { saveReports } = require('./reporter');

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getYdsStatusInfo(ai = {}) {
  const text = (ai?.yabanciDil || '').toLowerCase().trim();
  
  const isNoYds = !text ||
                  text.includes('aranmamakta') || 
                  text.includes('yok') || 
                  text.includes('muaf') || 
                  text.includes('aranmıyor') || 
                  text.includes('aranmiyor') ||
                  text.includes('ibraz etmeyen') ||
                  text.includes('şart aranmaz') ||
                  text.includes('sart aranmaz');

  const hasYds = !isNoYds && (
    text.includes('yds') || 
    text.includes('puan') || 
    text.includes('düzey') || 
    text.includes('seviye') || 
    text.includes('ingilizce') ||
    text.includes('yabancı dil') ||
    text.includes('yabanci dil')
  );

  if (isNoYds) {
    return {
      badge: '🟢 YDS Yok',
      isYdsRequired: false,
      statusHtml: '✅ <b>YDS Şartı:</b> <b>Aranmıyor</b>'
    };
  } else if (hasYds) {
    return {
      badge: '🟡 YDS Var',
      isYdsRequired: true,
      statusHtml: `⚠️ <b>YDS Şartı:</b> <b>Aranıyor</b> (${escapeHtml(ai.yabanciDil)})`
    };
  } else {
    return {
      badge: '🟢 YDS Yok',
      isYdsRequired: false,
      statusHtml: '✅ <b>YDS Şartı:</b> <b>Aranmıyor</b>'
    };
  }
}

function isGenericText(str) {
  if (!str) return true;
  const s = String(str).trim().toLowerCase();
  return s.includes('detay') || s.includes('kılavuz') || s.includes('belirtilmemiş') || s.includes('bakınız') || s.includes('kontrol edilmeli');
}

function formatJobDetail(job, chatId = null) {
  const ai = job.aiResult || {};
  const content = job.content || '';
  const fullText = (job.title + '\n' + content).toLowerCase();

  // 1. Kurum Adı
  let rawKurum = ai.kurumAdi || job.kurumAdi || job.title;
  rawKurum = rawKurum.replace(/Rekt[oöOÖ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?$/i, 'Rektörlüğü')
                     .replace(/M[uüUÜ]d[uüUÜ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?$/i, 'Müdürlüğü')
                     .replace(/Ba[sşSŞ]kanl[ıiIİ][gğGĞ][ıiIİ]ndan:?$/i, 'Başkanlığı')
                     .replace(/\(\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*\)/g, '')
                     .trim();
  const kurum = escapeHtml(rawKurum);

  // 2. Pozisyon
  let pozisyon = ai.pozisyonAdi || 'Elektrik-Elektronik Mühendisi (Lisans)';
  if (isGenericText(pozisyon)) {
    pozisyon = 'Elektrik-Elektronik Mühendisi (Lisans)';
  }

  // 3. Kontenjan
  let kontenjan = ai.kontenjan;
  if (isGenericText(kontenjan)) {
    const qMatch = job.title.match(/(\d+)\s*(?:adet|uzman|personel|mühendis)/i) ||
                   content.match(/(\d+)\s*(?:adet\s*)?mühendis/i) ||
                   content.match(/kontenjan[^\d]*(\d+)/i);
    kontenjan = qMatch ? `${qMatch[1]} Kişi` : '1 Kişi';
  }

  // 4. KPSS / Sınav Şartı
  let kpss = ai.kpssSarti;
  if (isGenericText(kpss)) {
    if (/kpss\s*şartı\s*aranmamakta/i.test(content) || /kpss\s*aranmaz/i.test(content)) {
      kpss = 'KPSS şartı aranmıyor (YDS / Mesleki değerlendirme)';
    } else if (/ales/i.test(content) && /(araştırma görevlisi|öğretim)/i.test(fullText)) {
      const alesM = content.match(/ales[^\d]*(\d{2})/i);
      kpss = `ALES en az ${alesM ? alesM[1] : '70'} puan (Akademik Kadro)`;
    } else {
      const p3Match = content.match(/kpssp3[^\d]*en\s*az\s*(\d{2})/i) ||
                      content.match(/kpss\s*\(b\)[^\d]*p3[^\d]*(\d{2})/i) ||
                      content.match(/p3\s*puan\s*türünden[^\d]*(\d{2})/i) ||
                      content.match(/kpss[^\d]*en\s*az\s*(\d{2})/i);
      if (p3Match) {
        kpss = `2026 KPSS (B) Lisans KPSSP3 en az ${p3Match[1]} puan`;
      } else {
        kpss = '2026 KPSS Lisans P3 Puanı';
      }
    }
  }

  // 5. YDS / Yabancı Dil
  const yds = getYdsStatusInfo(ai);

  // 6. Yayın Tarihi
  let yayinTarihi = 'Güncel';
  if (job.date && !isGenericText(job.date)) {
    yayinTarihi = job.date.length > 25 ? job.date.slice(0, 16) : job.date;
  } else if (job.title && job.title.includes('2026')) {
    const match = job.title.match(/(\d{2}\.\d{2}\.\d{4})/);
    if (match) yayinTarihi = match[1];
  } else if (job.createdAt) {
    yayinTarihi = new Date(job.createdAt).toLocaleDateString('tr-TR');
  }

  // 7. Başvuru Tarihleri
  let basvuruTarihleri = ai.basvuruTarihleri;
  if (isGenericText(basvuruTarihleri)) {
    const sonMatch = content.match(/son\s*başvuru\s*tarihi\s*[:\s]*(\d{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+\s+\d{4})/i) ||
                     content.match(/son\s*başvuru\s*tarihi\s*[:\s]*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
    const rangeMatch = content.match(/(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*(?:-|ile|\/)\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
    if (sonMatch) {
      basvuruTarihleri = `Son Başvuru: ${sonMatch[1]}`;
    } else if (rangeMatch) {
      basvuruTarihleri = `${rangeMatch[1]} - ${rangeMatch[2]}`;
    } else if (job.date && !isGenericText(job.date)) {
      basvuruTarihleri = job.date;
    } else {
      basvuruTarihleri = 'Resmî ilan takvimi geçerlidir';
    }
  }

  // 8. Başvuru Yeri
  let basvuruYeri = ai.basvuruYeri;
  if (isGenericText(basvuruYeri)) {
    if (content.includes('isealimkariyerkapisi') || content.includes('kariyerkapisi')) {
      basvuruYeri = 'Kariyer Kapısı Kamu İşe Alım (isealimkariyerkapisi.cbiko.gov.tr)';
    } else if (job.source && job.source.includes('Kariyer Kapısı')) {
      basvuruYeri = 'Kariyer Kapısı Platformu (kariyerkapisi.gov.tr)';
    } else {
      basvuruYeri = 'Kurum Resmî İlan / Başvuru Kanalı';
    }
  }

  // 9. Yaş
  let yas = '';
  if (ai.yasSiniri && !isGenericText(ai.yasSiniri)) {
    yas = `\n🎂 <b>Yaş Şartı:</b> ${escapeHtml(ai.yasSiniri)}`;
  } else {
    const ageM = content.match(/(\d{2})\s*yaş(?:ını)?\s*(?:doldurmamış|bitirmemiş)/i);
    if (ageM) {
      yas = `\n🎂 <b>Yaş Şartı:</b> ${ageM[1]} yaşını doldurmamış olmak`;
    }
  }

  // 10. Tecrübe / Özel Şartlar
  let tecrubeHtml = '';
  if (ai.tecrubeVeSertifika && !isGenericText(ai.tecrubeVeSertifika)) {
    tecrubeHtml = `\n🎓 <b>Özel Şartlar:</b> ${escapeHtml(ai.tecrubeVeSertifika)}`;
  }

  const notlar = ai.onemliNotlar ? `\n💡 <b>Önemli Not:</b> ${escapeHtml(ai.onemliNotlar)}` : '';
  const aciklama = ai.uygunlukNedeni ? `\nℹ️ <b>Yapay Zeka Analizi:</b> <i>${escapeHtml(ai.uygunlukNedeni)}</i>` : '';

  const isReminded = chatId ? storage.hasReminder(chatId, job) : false;
  const hatirlaticiHtml = isReminded ? `\n🔔 <b>Başvuru Hatırlatıcısı:</b> <b>Aktif</b> ✅ (Tarih yaklaşınca bildirim alacaksınız)\n` : '';

  // Kalan gün hesabı
  let kalanGunHtml = '';
  const dateSource = basvuruTarihleri + ' ' + (job.date || '');
  const dates = storage.extractDates(dateSource);
  const todayStr = storage.getTurkeyDateStr();

  if (dates.endDate) {
    const diffDays = Math.round((new Date(dates.endDate + 'T00:00:00Z') - new Date(todayStr + 'T00:00:00Z')) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) {
      kalanGunHtml = ' 🚨 <b>(BUGÜN SON GÜN!)</b>';
    } else if (diffDays === 1) {
      kalanGunHtml = ' ⚠️ <b>(YARIN SON GÜN!)</b>';
    } else if (diffDays > 1) {
      kalanGunHtml = ` ⏳ <i>(${diffDays} gün kaldı)</i>`;
    } else if (diffDays < 0) {
      kalanGunHtml = ' ❌ <i>(Başvuru süresi doldu)</i>';
    }
  }

  let headerTitle = '⚡ <b>İLAN DETAYI</b>';
  let kadroText = '⚡ <b>Kadro Türü:</b> Elektrik-Elektronik Mühendisliği (EEM)';
  if (ai.kadroTuru === 'TUM_LISANS_4001') {
    headerTitle = '🌐 <b>İLAN DETAYI (TÜM LİSANS - 4001)</b>';
    kadroText = '🌐 <b>Kadro Türü:</b> Tüm Lisans Mezunları (4001 / Genel Lisans)';
  } else if (ai.kadroTuru === 'EEM_VE_4001') {
    headerTitle = '⚡🌐 <b>İLAN DETAYI (EEM & 4001 LİSANS)</b>';
    kadroText = '⚡🌐 <b>Kadro Türü:</b> EEM & Tüm Lisans (4001)';
  }

  return `${headerTitle}\n\n` +
         `🏛️ <b>Kurum:</b> <b>${kurum}</b>\n` +
         `💼 <b>Pozisyon:</b> ${escapeHtml(pozisyon)}\n` +
         `${kadroText}\n` +
         `👥 <b>Kontenjan:</b> <b>${escapeHtml(kontenjan)}</b>\n\n` +
         `🎯 <b>KPSS / Sınav Şartı:</b> ${escapeHtml(kpss)}\n` +
         `${yds.statusHtml}\n` +
         `${yas}` +
         `${tecrubeHtml}\n` +
         `📅 <b>Yayın Tarihi:</b> ${escapeHtml(yayinTarihi)}\n` +
         `⏳ <b>Başvuru Tarihleri:</b> <b>${escapeHtml(basvuruTarihleri)}</b>${kalanGunHtml}\n` +
         `📍 <b>Başvuru Kanalı:</b> ${escapeHtml(basvuruYeri)}\n` +
         `${hatirlaticiHtml}` +
         `🌐 <b>Kaynak:</b> ${escapeHtml(job.source)}\n` +
         (job.link ? `🔗 <b>Resmî Belge:</b> <a href="${job.link}">${job.link.endsWith('.pdf') ? '📄 Resmî PDF İlan Belgesi' : '🌐 Resmî İlan Sayfası'}</a>\n` : '') +
         `${aciklama}${notlar}\n`;
}

function buildJobDetailButtons(job, chatId = null, currentFilter = 'all', page = 1) {
  const keyboard = [];
  const isPdf = job.link && job.link.endsWith('.pdf');
  const label = isPdf ? '📄 Resmî PDF Belgesini Aç' : '🌐 Resmî İlana / Başvuruya Git';

  if (job.link) {
    keyboard.push([{ text: label, url: job.link }]);
  }

  const shortId = job.shortId || storage.getShortId(job.id);
  const isReminded = chatId ? storage.hasReminder(chatId, job) : false;
  const pageNum = parseInt(page, 10) || 1;
  const filterKey = currentFilter || 'all';
  const filterSuffix = `:${filterKey}:${pageNum}`;

  if (isReminded) {
    keyboard.push([{ text: '🔕 Hatırlatıcıyı Kapat', callback_data: `unremind_${shortId}${filterSuffix}` }]);
  } else {
    keyboard.push([{ text: '🔔 Başvuru Hatırlatıcısı Kur', callback_data: `remind_${shortId}${filterSuffix}` }]);
  }

  const backFilter = filterKey;
  const filterLabels = {
    'all': '🔙 İlan Listesine Dön',
    'eem': '🔙 ⚡ EEM Listesine Dön',
    '4001': '🔙 🌐 4001 Listesine Dön',
    'noyds': '🔙 🟢 YDS Şartsızlara Dön',
    'withyds': '🔙 🟡 YDS Listesine Dön'
  };
  const backText = filterLabels[backFilter] || '🔙 İlan Listesine Dön';
  const pageParam = pageNum > 1 ? `:${pageNum}` : '';
  keyboard.push([{ text: backText, callback_data: `filter_${backFilter}${pageParam}` }]);
  return Markup.inlineKeyboard(keyboard);
}

function buildJobsListMenu(jobs, filterType = 'all', page = 1) {
  let filtered = jobs;

  if (filterType === 'noyds') {
    filtered = jobs.filter(j => !getYdsStatusInfo(j.aiResult).isYdsRequired);
  } else if (filterType === 'withyds') {
    filtered = jobs.filter(j => getYdsStatusInfo(j.aiResult).isYdsRequired);
  } else if (filterType === 'eem') {
    filtered = jobs.filter(j => {
      const kt = j.kadroTuru || j.aiResult?.kadroTuru || 'EEM';
      return kt === 'EEM' || kt === 'EEM_VE_4001';
    });
  } else if (filterType === '4001') {
    filtered = jobs.filter(j => {
      const kt = j.kadroTuru || j.aiResult?.kadroTuru || 'EEM';
      return kt === 'TUM_LISANS_4001' || kt === 'EEM_VE_4001';
    });
  }

  const PAGE_SIZE = 10;
  const total = jobs.length;
  const filteredTotal = filtered.length;
  const totalPages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const pageJobs = filtered.slice(startIndex, startIndex + PAGE_SIZE);

  const eemCount = jobs.filter(j => {
    const kt = j.kadroTuru || j.aiResult?.kadroTuru || 'EEM';
    return kt === 'EEM' || kt === 'EEM_VE_4001';
  }).length;
  const lisans4001Count = jobs.filter(j => {
    const kt = j.kadroTuru || j.aiResult?.kadroTuru || 'EEM';
    return kt === 'TUM_LISANS_4001' || kt === 'EEM_VE_4001';
  }).length;
  const noYdsCount = jobs.filter(j => !getYdsStatusInfo(j.aiResult).isYdsRequired).length;

  let pageInfoText = '';
  if (totalPages > 1) {
    pageInfoText = ` <i>(Sayfa ${currentPage}/${totalPages} • ${startIndex + 1}-${Math.min(startIndex + PAGE_SIZE, filteredTotal)} arası)</i>`;
  }

  let headerText = `📋 <b>GÜNCEL KAMU PERSONEL İLANLARI</b>${pageInfoText}\n\n`;
  headerText += `Şu anda sistemde <b>${total}</b> aktif ilan var (⚡ <b>${eemCount}</b> EEM • 🌐 <b>${lisans4001Count}</b> 4001 Lisans • 🟢 <b>${noYdsCount}</b> YDS Şartsız).\n\n`;
  headerText += `İncelemek istediğiniz ilanın butonuna dokununuz:\n`;

  const inlineKeyboard = [];

  // 1. Satır: Kadro Türü Filtreleri (filtre değiştirilince sayfa 1'e döner)
  inlineKeyboard.push([
    { text: filterType === 'all' ? `🔘 Tümü (${total})` : `⚪ Tümü (${total})`, callback_data: 'filter_all' },
    { text: filterType === 'eem' ? `🔘 ⚡ EEM (${eemCount})` : `⚪ ⚡ EEM (${eemCount})`, callback_data: 'filter_eem' },
    { text: filterType === '4001' ? `🔘 🌐 4001 (${lisans4001Count})` : `⚪ 🌐 4001 (${lisans4001Count})`, callback_data: 'filter_4001' }
  ]);

  // 2. Satır: Dil Şartı Filtresi
  inlineKeyboard.push([
    { text: filterType === 'noyds' ? `🔘 🟢 YDS Yok (${noYdsCount})` : `⚪ 🟢 YDS Yok (${noYdsCount})`, callback_data: 'filter_noyds' },
    { text: filterType === 'withyds' ? '🔘 🟡 YDS Var' : '⚪ 🟡 YDS Var', callback_data: 'filter_withyds' }
  ]);

  if (filtered.length === 0) {
    headerText += `\n<i>Bu filtreye uygun ilan bulunamadı.</i>`;
  } else {
    pageJobs.forEach((job, idx) => {
      const realIndex = startIndex + idx + 1;
      const ai = job.aiResult || {};
      const kurumFull = (ai.kurumAdi || job.kurumAdi || job.title).replace(/^\s*\d{1,2}[:.]\d{2}\s*/, '').trim();
      const kurum = kurumFull.length > 17 ? kurumFull.slice(0, 16) + '…' : kurumFull;
      const poz = (ai.pozisyonAdi || 'Mühendis').slice(0, 15);
      const yds = getYdsStatusInfo(ai);
      const shortId = job.shortId || storage.getShortId(job.id);
      const kadroIcon = (ai.kadroTuru === 'TUM_LISANS_4001') ? '🌐' : '⚡';
      const filterSuffix = `:${filterType}:${currentPage}`;

      const btnText = `${realIndex}. [${kadroIcon}][${yds.badge.split(' ')[0]}] ${kurum} - ${poz}`;
      inlineKeyboard.push([{ text: btnText, callback_data: `job_${shortId}${filterSuffix}` }]);
    });

    // Sayfalama Satırı (Toplam sayfa sayısı 1'den büyükse)
    if (totalPages > 1) {
      const pageRow = [];
      if (currentPage > 1) {
        pageRow.push({ text: `◀️ Önceki (${currentPage - 1}/${totalPages})`, callback_data: `page_${filterType}_${currentPage - 1}` });
      }
      pageRow.push({ text: `📄 ${currentPage} / ${totalPages} (${filteredTotal} İlan)`, callback_data: 'noop_page' });
      if (currentPage < totalPages) {
        pageRow.push({ text: `Sonraki (${currentPage + 1}/${totalPages}) ▶️`, callback_data: `page_${filterType}_${currentPage + 1}` });
      }
      inlineKeyboard.push(pageRow);
    }
  }

  inlineKeyboard.push([
    { text: '🔄 İlanları Yenile / Tara', callback_data: 'action_refresh_scan' },
    { text: '🔔 Hatırlatıcılarım', callback_data: 'action_my_reminders' }
  ]);

  return { text: headerText, keyboard: Markup.inlineKeyboard(inlineKeyboard) };
}

const mainMenu = Markup.keyboard([
  ['📋 İlan Listesi', '⚡ Sadece EEM'],
  ['🌐 Tüm Lisans (4001)', '🟢 YDS Şartsızlar'],
  ['🔔 Hatırlatıcılarım', '🔄 Şimdi Tara'],
  ['⚙️ Bot Durumu', '📡 Kaynak Durumları'],
  ['❓ Yardım']
]).resize();

async function triggerCloudScan(chatId = '') {
  try {
    const pat = process.env.GITHUB_PAT || process.env.GH_TOKEN || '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';
    if (pat) {
      const body = {
        ref: 'main'
      };
      if (chatId) {
        body.inputs = {
          triggered_by_chat_id: String(chatId),
          trigger_source: 'telegram_button'
        };
      }
      const res = await fetch('https://api.github.com/repos/paticix2tr-afk/elektrik-kamu-ilan-botu/actions/workflows/scheduled-bot.yml/dispatches', {
        method: 'POST',
        headers: {
          'Authorization': `token ${pat}`,
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'TelegramBot',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      console.log(`Cloud scan dispatched (status ${res.status}), target chatId: ${chatId || 'none'}`);
    }
  } catch (err) {
    console.warn('triggerCloudScan error:', err.message);
  }
}

async function executeScanAndNotify(bot, targetChatId = null) {
  const token = config.telegram.token;
  const startTime = Date.now();
  await storage.syncRemoteDatabase(true);

  const rawJobs = [];
  const kk = await scrapeKariyerKapisi();
  const kamu = await scrapeKamuilan();
  const mem = await scrapeMemurlarNet();
  const rg = await scrapeResmiGazete(3);
  const iskur = await scrapeIskur();
  const ilanGov = await scrapeIlanGovTr();
  const yerel = await scrapeYerelYonetimler();
  rawJobs.push(...kk, ...kamu, ...mem, ...rg, ...iskur, ...ilanGov, ...yerel);

  const newlyMatchedJobs = [];
  for (const job of rawJobs) {
    const db = storage.loadDatabase();
    const existing = db.ilanlar.find(i => i.id === job.id);
    let processed = existing;

    if (!existing || !existing.aiResult) {
      const aiResult = await evaluateJob(job.title, job.content, job.source, job.kurumAdi);
      const kadroTuru = aiResult.kadroTuru || job.kadroTuru || 'EEM';
      processed = {
        ...job,
        kurumAdi: aiResult.kurumAdi || job.kurumAdi,
        kadroTuru: kadroTuru,
        aiResult: {
          ...aiResult,
          kadroTuru: kadroTuru
        },
        isSuitable: aiResult.uygunMu,
        notifiedTelegram: false
      };
      storage.addOrUpdateIlan(processed);
      await new Promise(r => setTimeout(r, 200));
    }

    if (processed && processed.isSuitable) {
      if (!existing || !storage.isJobNotified(processed.id)) {
        newlyMatchedJobs.push(processed);
      }
    }
  }

  // Veritabanı son çalışma zamanını kesin olarak güncelle ve kaydet
  const currentDb = storage.loadDatabase();
  currentDb.lastRun = new Date().toISOString();
  storage.saveDatabase(currentDb);
  await storage.pushDatabaseToGitHub(currentDb);

  const allSuitable = storage.getSuitableJobs();
  saveReports(allSuitable, rawJobs.length);

  if (targetChatId && bot) {
    const turkeyTime = storage.getTurkeyTimeStr(currentDb.lastRun);
    const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
    let eemCount = 0;
    let lisansCount = 0;
    for (const job of allSuitable) {
      const kt = job.kadroTuru || job.aiResult?.kadroTuru || 'EEM';
      if (kt === 'TUM_LISANS_4001') lisansCount++;
      else if (kt === 'EEM_VE_4001') { eemCount++; lisansCount++; }
      else eemCount++;
    }

    const totalInDb = currentDb.ilanlar ? currentDb.ilanlar.length : 350;
    const summaryMsg =
      `✅ <b>TARAMA BAŞARIYLA TAMAMLANDI!</b>\n\n` +
      `🕒 <b>Tamamlanma Saati (TSİ):</b> <b>${turkeyTime}</b>\n` +
      `⏱️ <b>Geçen Süre:</b> <b>${elapsedSec} saniye</b>\n` +
      `📡 <b>Taranan 7 Kaynak:</b> İŞKUR, Kariyer Kapısı, Kamuilan SBB, Memurlar.net, Resmî Gazete, İlan.gov.tr, Yerel Yönetimler GM\n\n` +
      `🌐 <b>Kontrol Edilen İlan Havuzu:</b> <b>${totalInDb}+ ilan</b>\n` +
      `🔍 <b>Bu Taramada Yeni İncelenen Aday:</b> <b>${rawJobs.length} adet</b>\n` +
      `🎯 <b>Aktif Başvuruya Açık Uygun İlan:</b> <b>${allSuitable.length} adet</b>\n` +
      `   ⚡ <b>EEM Mühendisliği:</b> <b>${eemCount}</b> ilan\n` +
      `   🌐 <b>Tüm Lisans (4001):</b> <b>${lisansCount}</b> ilan\n` +
      `🆕 <b>Yeni Keşfedilen & Bildirilen:</b> <b>${newlyMatchedJobs.length} adet</b>\n\n` +
      (newlyMatchedJobs.length > 0
        ? `✨ <i>Yeni bulunan ${newlyMatchedJobs.length} ilanın bildirimleri gönderilmiştir.</i>\n\n`
        : `ℹ️ <i>Tüm resmî kaynaklar kontrol edildi; yeni eklenen uygun ilan bulunmuyor.</i>\n\n`) +
      `💡 <i>İlanları incelemek için menüyü veya aşağıdaki butonları kullanabilirsiniz:</i>`;

    const summaryButtons = Markup.inlineKeyboard([
      [
        Markup.button.callback(`📋 İlan Listesi (${allSuitable.length})`, 'action_list_all'),
        Markup.button.callback(`⚡ Sadece EEM (${eemCount})`, 'filter_eem')
      ],
      [
        Markup.button.callback(`🌐 Tüm Lisans 4001 (${lisansCount})`, 'filter_4001'),
        Markup.button.callback(`🔄 Şimdi Tekrar Tara`, 'action_refresh_scan')
      ]
    ]);

    try {
      await bot.telegram.sendMessage(targetChatId, summaryMsg, { parse_mode: 'HTML', ...summaryButtons });
    } catch (e) {
      console.error('Target chat notification error:', e.message);
    }
  }

  return newlyMatchedJobs;
}

function renderRemindersView(chatId) {
  const reminders = storage.getUserReminders(chatId);

  if (reminders.length === 0) {
    return {
      text: '🔔 <b>Kayıtlı Aktif Hatırlatıcınız Yok</b>\n\n' +
            'İlan detayındaki <b>"🔔 Başvuru Hatırlatıcısı Kur"</b> butonuna basarak başvuru sürecini kaçırmamak için hatırlatma ekleyebilirsiniz.',
      keyboard: Markup.inlineKeyboard([
        [{ text: '📋 İlan Listesine Git', callback_data: 'filter_all' }]
      ])
    };
  }

  let text = `🔔 <b>AKTİF BAŞVURU HATIRLATICILARINIZ (${reminders.length})</b>\n\n`;
  const buttons = [];
  const todayStr = storage.getTurkeyDateStr();

  reminders.forEach((r, idx) => {
    let kalanGun = '';
    if (r.endDate) {
      const diffDays = Math.round((new Date(r.endDate + 'T00:00:00Z') - new Date(todayStr + 'T00:00:00Z')) / (1000 * 60 * 60 * 24));
      if (diffDays === 0) kalanGun = ' 🚨 <b>(BUGÜN SON GÜN!)</b>';
      else if (diffDays === 1) kalanGun = ' ⚠️ <b>(YARIN SON GÜN!)</b>';
      else if (diffDays > 1) kalanGun = ` ⏳ <i>(${diffDays} gün kaldı)</i>`;
      else if (diffDays < 0) kalanGun = ' ❌ <i>(Süresi doldu)</i>';
    }

    text += `${idx + 1}. 🏛️ <b>${escapeHtml(r.kurumAdi)}</b>\n`;
    text += `   💼 ${escapeHtml(r.pozisyonAdi || 'Mühendis')}\n`;
    text += `   ⏳ Son Başvuru: <b>${escapeHtml(r.endDate || r.basvuruTarihleri)}</b>${kalanGun}\n\n`;

    const shortId = r.shortId || storage.getShortId(r.jobId || r.id);
    buttons.push([
      { text: `✅ Başvurdum: ${r.kurumAdi.slice(0, 14)}`, callback_data: `applied_${shortId}` },
      { text: `🔕 Kapat`, callback_data: `unremind_${shortId}` }
    ]);
  });

  buttons.push([{ text: '🔙 İlan Listesine Dön', callback_data: 'filter_all' }]);
  return { text, keyboard: Markup.inlineKeyboard(buttons) };
}

function initBotHandlers(bot) {
  // /start
  bot.start(async (ctx) => {
    const chatId = ctx.chat.id.toString();
    storage.addSubscriber(chatId);
    await storage.syncRemoteDatabase();

    const welcomeMsg = `👋 <b>Merhaba ${escapeHtml(ctx.from?.first_name || 'Mühendis')}!</b>\n\n` +
      `⚡ <b>Elektrik-Elektronik Mühendisliği Kamu İlanları Takip Botu</b>na hoş geldiniz.\n\n` +
      `🔍 Bot; <b>İŞKUR, Kariyer Kapısı, İlan.gov.tr, Kamuilan SBB, Memurlar.net ve Resmî Gazete</b>yi 24 saat tarayarak yapay zeka ile sadece size uygun ilanları filtreler.\n\n` +
      `Aşağıdaki menüden tüm ilanları listeleyebilir, YDS şartsız olanları filtreleyebilir, kaynakların canlı sağlık durumunu sorgulayabilir veya son başvuru tarihi için hatırlatıcı kurabilirsiniz.`;

    await ctx.replyWithHTML(welcomeMsg, mainMenu);

    const suitable = storage.getSuitableJobs();
    const listMenu = buildJobsListMenu(suitable, 'all');
    await ctx.replyWithHTML(listMenu.text, listMenu.keyboard);
  });

  // İlan Listesi
  bot.hears(['📋 İlan Listesi', '📋 İlanlar', '/ilanlar', '/list'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'all');
    await ctx.replyWithHTML(menu.text, menu.keyboard);
  });

  // YDS Şartsızlar
  bot.hears(['🟢 YDS Şartsızlar', '🟢 YDS Yok', '/noyds'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'noyds');
    await ctx.replyWithHTML(menu.text, menu.keyboard);
  });

  // Sadece EEM
  bot.hears(['⚡ Sadece EEM', '⚡ EEM İlanları', '/eem'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'eem');
    await ctx.replyWithHTML(menu.text, menu.keyboard);
  });

  // Tüm Lisans (4001)
  bot.hears(['🌐 Tüm Lisans (4001)', '🌐 4001 Lisans', '/4001', '/lisans'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, '4001');
    await ctx.replyWithHTML(menu.text, menu.keyboard);
  });

  // Hatırlatıcılarım
  bot.hears(['🔔 Hatırlatıcılarım', '/hatirlaticilar'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const chatId = ctx.chat.id.toString();
    const view = renderRemindersView(chatId);
    await ctx.replyWithHTML(view.text, view.keyboard);
  });

  // Hatırlatıcılarım Buton Callback'i (sohbet içindeki inline buton)
  bot.action('action_my_reminders', async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const chatId = ctx.chat.id.toString();
    const view = renderRemindersView(chatId);
    try {
      await ctx.editMessageText(view.text, { parse_mode: 'HTML', ...view.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(view.text, view.keyboard);
    }
  });

  // Şimdi Tara
  bot.hears(['🔄 Şimdi Tara', '🔄 Tara', '/tara', '/scan'], async (ctx) => {
    await storage.syncRemoteDatabase(true);
    const suitable = storage.getSuitableJobs();
    const turkeyNow = storage.getTurkeyTimeStr();

    let eemCount = 0;
    let lisansCount = 0;
    for (const j of suitable) {
      const kt = j.aiResult?.kadroTuru;
      if (kt === 'TUM_LISANS_4001') lisansCount++;
      else if (kt === 'EEM_VE_4001') { eemCount++; lisansCount++; }
      else eemCount++;
    }

    await ctx.replyWithHTML(
      `🚀 <b>Otomatik Tarama Bulutta Başlatıldı!</b>\n\n` +
      `🕒 <b>Başlangıç Saati (TSİ):</b> <b>${turkeyNow}</b>\n` +
      `☁️ <b>Çalışma Modu:</b> GitHub Actions Yüksek Hızlı Bulut Sunucusu\n` +
      `📡 <b>Taranan 7 Resmî Kaynak:</b>\n` +
      `• İŞKUR (Kamu & Meslek İlanları)\n` +
      `• Kariyer Kapısı (CBİKO)\n` +
      `• Kamuilan (SBB)\n` +
      `• Memurlar.net (Tüm İlanlar)\n` +
      `• Resmî Gazete (Son Sayılar)\n` +
      `• İlan.gov.tr (Akademik & Kamu)\n` +
      `• Yerel Yönetimler GM (Belediyeler)\n\n` +
      `🎯 <b>Mevcut Uygun İlan:</b> <b>${suitable.length} adet</b> (⚡ ${eemCount} EEM • 🌐 ${lisansCount} 4001)\n\n` +
      `⏳ <i>Tüm 7 resmî kaynak taranıyor ve yapay zeka ile hem EEM hem de Tüm Lisans (4001) şartları inceleniyor (~35-40 sn)...</i>\n\n` +
      `🔔 <b>Tarama bittiğinde bu sohbetten anında detaylı sonuç raporu iletilecektir.</b>`
    );

    triggerCloudScan(ctx.chat.id).catch((err) => console.warn('triggerCloudScan error:', err.message));
  });

  function parseJobActionPayload(raw) {
    let jobIdentifier = raw;
    let currentFilter = 'all';
    let currentPage = 1;
    const knownFilters = ['all', 'eem', '4001', 'noyds', 'withyds'];

    const parts = raw.split(':');
    if (parts.length >= 3 && knownFilters.includes(parts[parts.length - 2])) {
      currentPage = parseInt(parts[parts.length - 1], 10) || 1;
      currentFilter = parts[parts.length - 2];
      jobIdentifier = parts.slice(0, parts.length - 2).join(':');
    } else if (parts.length >= 2 && knownFilters.includes(parts[parts.length - 1])) {
      currentFilter = parts[parts.length - 1];
      currentPage = 1;
      jobIdentifier = parts.slice(0, parts.length - 1).join(':');
    } else if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
      currentPage = parseInt(parts[parts.length - 1], 10) || 1;
      jobIdentifier = parts.slice(0, parts.length - 1).join(':');
    }

    return { jobIdentifier, currentFilter, currentPage };
  }

  // Filtre ve Sayfalama callback'leri (filter_all, filter_all:2, filter_eem:2 vb.)
  bot.action(/^filter_([a-zA-Z0-9_-]+)(?::(\d+))?$/, async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const filterType = ctx.match[1] || 'all';
    const page = parseInt(ctx.match[2], 10) || 1;
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, filterType, page);
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  // Sayfalama doğrudan Butonu: page_${filterType}_${page}
  bot.action(/^page_([a-zA-Z0-9_-]+)_(\d+)$/, async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const filterType = ctx.match[1] || 'all';
    const page = parseInt(ctx.match[2], 10) || 1;
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, filterType, page);
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  bot.action('noop_page', async (ctx) => {
    await ctx.answerCbQuery('📄 Sayfa bilgisi').catch(() => {});
  });

  // İlan Detay Callback (Aktif filtre ve sayfa parametresi destekli)
  bot.action(/^job_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const { jobIdentifier, currentFilter, currentPage } = parseJobActionPayload(ctx.match[1]);

    const job = storage.findJob(jobIdentifier);
    if (!job) {
      return ctx.replyWithHTML('❌ İlan bulunamadı veya süresi dolmuş olabilir.');
    }

    const detailText = formatJobDetail(job, ctx.chat.id);
    const detailButtons = buildJobDetailButtons(job, ctx.chat.id, currentFilter, currentPage);

    try {
      await ctx.editMessageText(detailText, { parse_mode: 'HTML', ...detailButtons, disable_web_page_preview: true });
    } catch (e) {
      await ctx.replyWithHTML(detailText, { ...detailButtons, disable_web_page_preview: true });
    }
  });

  // Hatırlatıcı Kur (Filtre ve sayfa korumalı)
  bot.action(/^remind_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery('🔔 Hatırlatıcı işleniyor...').catch(() => {});
    const { jobIdentifier, currentFilter, currentPage } = parseJobActionPayload(ctx.match[1]);

    const job = storage.findJob(jobIdentifier);
    if (!job) {
      await ctx.answerCbQuery('❌ İlan bulunamadı veya süresi dolmuş.').catch(() => {});
      return;
    }

    storage.addReminder(ctx.chat.id, job);
    await ctx.answerCbQuery('🔔 Başvuru hatırlatıcısı başarıyla kuruldu!').catch(() => {});

    const detailText = formatJobDetail(job, ctx.chat.id);
    const detailButtons = buildJobDetailButtons(job, ctx.chat.id, currentFilter, currentPage);

    try {
      await ctx.editMessageText(detailText, { parse_mode: 'HTML', ...detailButtons, disable_web_page_preview: true });
    } catch (e) {}
  });

  // Hatırlatıcı Kapat (Filtre ve sayfa korumalı)
  bot.action(/^unremind_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery('🔕 Hatırlatıcı kapatılıyor...').catch(() => {});
    const { jobIdentifier, currentFilter, currentPage } = parseJobActionPayload(ctx.match[1]);

    storage.removeReminder(ctx.chat.id, jobIdentifier);
    await ctx.answerCbQuery('🔕 Hatırlatıcı kapatıldı.').catch(() => {});

    const job = storage.findJob(jobIdentifier);
    if (job) {
      const detailText = formatJobDetail(job, ctx.chat.id);
      const detailButtons = buildJobDetailButtons(job, ctx.chat.id, currentFilter, currentPage);
      try {
        await ctx.editMessageText(detailText, { parse_mode: 'HTML', ...detailButtons, disable_web_page_preview: true });
      } catch (e) {}
    } else {
      const suitable = storage.getSuitableJobs();
      const menu = buildJobsListMenu(suitable, currentFilter, currentPage);
      try {
        await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
      } catch (e) {}
    }
  });

  // Başvurdum Butonu
  bot.action(/^applied_(.+)$/, async (ctx) => {
    const identifier = ctx.match[1];
    storage.markReminderApplied(identifier);
    await ctx.answerCbQuery('🎉 Tebrikler! Başvurunuz kaydedildi.').catch(() => {});
    await ctx.replyWithHTML('🎉 <b>Tebrikler!</b> Başvurunuz başarıyla kaydedildi ve bu ilanın günlük hatırlatıcıları kapatıldı. Sınav/mülakat sürecinde başarılar dileriz!');
  });

  // Henüz Başvurmadım Butonu
  bot.action(/^notapplied_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery('⏳ Anlaşıldı. Başvuru süreci yaklaştıkça hatırlatmaya devam edeceğim.').catch(() => {});
  });

  // Yenile / Tara Butonu
  bot.action('action_refresh_scan', async (ctx) => {
    await ctx.answerCbQuery('🔄 Canlı tarama başlatıldı! Bittiğinde sonuç iletilecektir.').catch(() => {});
    triggerCloudScan(ctx.chat.id).catch(() => {});
    await ctx.replyWithHTML(
      `🚀 <b>Canlı Tarama Başlatıldı!</b>\n\n` +
      `🕒 <b>Başlangıç Saati (TSİ):</b> <b>${storage.getTurkeyTimeStr()}</b>\n` +
      `📡 7 resmî kaynak taranıyor ve yapay zeka ile inceleniyor.\n\n` +
      `🔔 <b>Tarama tamamlandığında detaylı sonuç raporu bu sohbete gönderilecektir.</b>`
    );
  });

  bot.action(['action_list_all', 'action_open_filter'], async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'all');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  bot.action(/^action_list_([a-zA-Z0-9_-]+)$/, async (ctx) => {
    const filterType = ctx.match[1] || 'all';
    await ctx.answerCbQuery().catch(() => {});
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, filterType);
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  // /durum
  bot.hears(['⚙️ Bot Durumu', '⚙️ Durum', '/durum'], async (ctx) => {
    await storage.syncRemoteDatabase(true);
    const db = storage.loadDatabase();
    const suitable = storage.getSuitableJobs();
    const subscribers = storage.getSubscribers();
    const activeReminders = storage.getAllReminders().filter(r => !r.applied);

    const turkeyNow = storage.getTurkeyTimeStr();
    const lastRunFormatted = db.lastRun ? storage.getTurkeyTimeStr(db.lastRun) : 'Az önce';

    const statusMsg = `⚙️ <b>SİSTEM VE BOT DURUMU</b>\n\n` +
      `🕒 <b>Anlık Saat (TSİ):</b> <b>${turkeyNow}</b>\n` +
      `🔄 <b>Son Başarılı Tarama:</b> <b>${lastRunFormatted}</b>\n` +
      `⏱️ <b>Tarama Periyodu:</b> Aktif (2 Saatte Bir)\n\n` +
      `🎯 <b>Aktif Uygun İlan:</b> <b>${suitable.length}</b> adet\n` +
      `👥 <b>Kayıtlı Abone:</b> ${subscribers.length} kişi\n` +
      `🔔 <b>Aktif Hatırlatıcı:</b> ${activeReminders.length} adet\n` +
      `📊 <b>Taranan Toplam İlan:</b> ${db.ilanlar?.length || 0}\n` +
      `🤖 <b>AI Motoru:</b> ${config.ai.provider.toUpperCase()} (${config.ai.geminiModel || 'gemini-3.5-flash-lite'})\n`;

    const statusKeyboard = Markup.inlineKeyboard([
      [{ text: '📡 Canlı Kaynak Sağlığını Kontrol Et', callback_data: 'action_check_health' }]
    ]);

    await ctx.replyWithHTML(statusMsg, statusKeyboard);
  });

  // 📡 Kaynak Durumları
  bot.hears(['📡 Kaynak Durumları', '📡 Kaynaklar', '/kaynaklar', '/health'], async (ctx) => {
    const loadingMsg = await ctx.replyWithHTML('⏳ <b>Tüm kamu ilan kaynakları (İŞKUR, Kariyer Kapısı, İlan.gov.tr, SBB, Memurlar.net, Resmî Gazete, Yerel Yönetimler GM) canlı kontrol ediliyor...</b>');
    try {
      const health = await checkAllSourcesHealth();
      const turkeyNow = storage.getTurkeyTimeStr();
      const reportText = formatSourceHealthMessage(health, turkeyNow);
      const healthKeyboard = Markup.inlineKeyboard([
        [{ text: '🔄 Yeniden Kontrol Et', callback_data: 'action_check_health' }]
      ]);
      await ctx.telegram.editMessageText(ctx.chat.id, loadingMsg.message_id, null, reportText, {
        parse_mode: 'HTML',
        ...healthKeyboard
      });
    } catch (err) {
      await ctx.telegram.editMessageText(ctx.chat.id, loadingMsg.message_id, null, `⚠️ Kaynak kontrolü sırasında hata: ${err.message}`);
    }
  });

  // Canlı Kaynak Sağlığı Buton Callback'i
  bot.action('action_check_health', async (ctx) => {
    await ctx.answerCbQuery('📡 Kaynaklar sorgulanıyor...');
    try {
      const health = await checkAllSourcesHealth();
      const turkeyNow = storage.getTurkeyTimeStr();
      const reportText = formatSourceHealthMessage(health, turkeyNow);
      const healthKeyboard = Markup.inlineKeyboard([
        [{ text: '🔄 Yeniden Kontrol Et', callback_data: 'action_check_health' }]
      ]);
      await ctx.editMessageText(reportText, {
        parse_mode: 'HTML',
        ...healthKeyboard
      });
    } catch (err) {
      await ctx.replyWithHTML(`⚠️ Kaynak kontrolü sırasında hata: ${err.message}`);
    }
  });

  // /yardim
  bot.hears(['❓ Yardım', '/yardim', '/help'], async (ctx) => {
    const helpMsg = `📖 <b>ELEKTRİK-ELEKTRONİK KAMU İLAN BOTU REHBERİ</b>\n\n` +
      `Bu bot 6 resmî kamu kurumunu 24 saat otomatik takip eder:\n` +
      `1️⃣ İŞKUR (Kamu Memur Alımları)\n` +
      `2️⃣ Kariyer Kapısı (CBİKO)\n` +
      `3️⃣ İlan.gov.tr (Basın İlan Kurumu)\n` +
      `4️⃣ Kamu İlan (Cumhurbaşkanlığı SBB)\n` +
      `5️⃣ Memurlar.net İlan Portalı\n` +
      `6️⃣ T.C. Resmî Gazete\n\n` +
      `🔹 <b>Nasıl Kullanılır?</b>\n` +
      `• <b>📋 İlan Listesi:</b> Güncel ilan listesini butonlar halinde getirir.\n` +
      `• Butonlara tıklayarak istediğiniz ilanın <b>KPSS şartı, YDS durumu ve son başvuru tarihini</b> görebilirsiniz.\n` +
      `• İlan detayındaki <b>🔔 Hatırlatıcı Kur</b> butonuyla son başvuru yaklaşınca bildirim alabilirsiniz.\n` +
      `• <b>🟢 YDS Şartsızlar:</b> Yabancı dil istemeyen ilanları filtreler.\n` +
      `• <b>📡 Kaynak Durumları:</b> Tüm resmî sitelerin anlık açık/kapalı ve HTML durumunu canlı denetler.\n\n` +
      `ℹ️ Yeni bir ilan yayımlandığında bot size otomatik bildirim atacaktır.`;

    await ctx.replyWithHTML(helpMsg, mainMenu);
  });

  // Herhangi bir eşleşmeyen callback_query için genel yakalayıcı (buton asla sonsuz dönmesin)
  bot.on('callback_query', async (ctx) => {
    console.warn('Unhandled callback query received:', ctx.callbackQuery?.data);
    await ctx.answerCbQuery().catch(() => {});
  });

  // Global bot error handler
  bot.catch((err, ctx) => {
    console.error('Telegraf global bot error:', err.message);
    if (ctx && ctx.answerCbQuery) {
      ctx.answerCbQuery().catch(() => {});
    }
  });
}

function createBot() {
  const token = config.telegram.token;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN tanımlanmamış!');
  const bot = new Telegraf(token);
  initBotHandlers(bot);
  return bot;
}

function startTelegramBot() {
  const bot = createBot();
  console.log('🤖 Telegram sunucusuna bağlanılıyor...');
  bot.launch({ dropPendingUpdates: false }).catch(err => {
    console.error('Telegram bot başlatılamadı:', err.message);
  });
  console.log('===============================================================');
  console.log('🚀 TELEGRAM BOTU BAŞARIYLA ÇALIŞIYOR!');
  console.log(`📱 Bot Bağlantısı: https://t.me/elektrik_kamu_ilan_bot`);
  console.log('===============================================================\n');

  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
  return bot;
}

if (require.main === module) {
  startTelegramBot();
}

module.exports = {
  createBot,
  startTelegramBot,
  executeScanAndNotify,
  initBotHandlers,
  formatJobDetail,
  getYdsStatusInfo,
  buildJobDetailButtons,
  buildJobsListMenu
};
