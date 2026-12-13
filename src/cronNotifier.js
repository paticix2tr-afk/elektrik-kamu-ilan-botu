const config = require('./config');
const storage = require('./storage');
const { scrapeKariyerKapisi } = require('./scrapers/kariyerKapisi');
const { scrapeKamuilan } = require('./scrapers/kamuilan');
const { scrapeMemurlarNet } = require('./scrapers/memurlarNet');
const { scrapeResmiGazete } = require('./scrapers/resmiGazete');
const { scrapeIskur } = require('./scrapers/iskur');
const { scrapeIlanGovTr } = require('./scrapers/ilanGovTr');
const { scrapeYerelYonetimler } = require('./scrapers/yerelYonetimler');
const { evaluateJob } = require('./aiService');
const { saveReports } = require('./reporter');

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isGenericText(str) {
  if (!str) return true;
  const s = String(str).trim().toLowerCase();
  return s.includes('detay') || s.includes('kılavuz') || s.includes('belirtilmemiş') || s.includes('bakınız') || s.includes('kontrol edilmeli');
}

function formatJobMessage(job) {
  const ai = job.aiResult || {};
  const content = job.content || '';
  const fullText = (job.title + '\n' + content).toLowerCase();

  let rawKurum = ai.kurumAdi || job.kurumAdi || job.title;
  rawKurum = rawKurum.replace(/Rekt[oöOÖ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?$/i, 'Rektörlüğü')
                     .replace(/M[uüUÜ]d[uüUÜ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?$/i, 'Müdürlüğü')
                     .replace(/Ba[sşSŞ]kanl[ıiIİ][gğGĞ][ıiIİ]ndan:?$/i, 'Başkanlığı')
                     .replace(/\(\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*\)/g, '')
                     .trim();
  const kurum = escapeHtml(rawKurum);

  let pozisyon = ai.pozisyonAdi || 'Elektrik-Elektronik Mühendisi (Lisans)';
  if (isGenericText(pozisyon)) {
    pozisyon = 'Elektrik-Elektronik Mühendisi (Lisans)';
  }

  let kontenjan = ai.kontenjan;
  if (isGenericText(kontenjan)) {
    const qMatch = job.title.match(/(\d+)\s*(?:adet|uzman|personel|mühendis)/i) ||
                   content.match(/(\d+)\s*(?:adet\s*)?mühendis/i) ||
                   content.match(/kontenjan[^\d]*(\d+)/i);
    kontenjan = qMatch ? `${qMatch[1]} Kişi` : '1 Kişi';
  }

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

  // YDS durumu
  const dilText = (ai.yabanciDil || '').toLowerCase();
  const hasYds = (dilText.includes('yds') || dilText.includes('puan') || dilText.includes('düzey') || dilText.includes('seviye') || dilText.includes('yökdil')) 
                 && !dilText.includes('aranmamakta') && !dilText.includes('yok') && !dilText.includes('muaf');
  const icon = hasYds ? '🟡' : '🟢';
  const ydsStatus = hasYds ? `⚠️ <b>YDS / Dil:</b> ${escapeHtml(ai.yabanciDil)}` : '✅ <b>YDS / Dil:</b> <b>Aranmıyor</b>';

  let tarihler = ai.basvuruTarihleri;
  if (isGenericText(tarihler)) {
    const sonMatch = content.match(/son\s*başvuru\s*tarihi\s*[:\s]*(\d{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+\s+\d{4})/i) ||
                     content.match(/son\s*başvuru\s*tarihi\s*[:\s]*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
    const rangeMatch = content.match(/(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*(?:-|ile|\/)\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
    if (sonMatch) {
      tarihler = `Son Başvuru: ${sonMatch[1]}`;
    } else if (rangeMatch) {
      tarihler = `${rangeMatch[1]} - ${rangeMatch[2]}`;
    } else if (job.date && !isGenericText(job.date)) {
      tarihler = job.date;
    } else {
      tarihler = 'Resmî ilan takvimi geçerlidir';
    }
  }

  let basvuruYeri = ai.basvuruYeri;
  if (isGenericText(basvuruYeri)) {
    if (content.includes('isealimkariyerkapisi') || content.includes('kariyerkapisi')) {
      basvuruYeri = 'Kariyer Kapısı Kamu İşe Alım (isealimkariyerkapisi.cbiko.gov.tr)';
    } else if (job.source && job.source.includes('Kariyer Kapısı')) {
      basvuruYeri = 'Kariyer Kapısı Platformu (kariyerkapisi.gov.tr)';
    } else {
      basvuruYeri = 'Kurum Resmî İlan Kanalı';
    }
  }

  let yas = ai.yasSiniri;
  if (isGenericText(yas)) {
    const ageM = content.match(/(\d{2})\s*yaş(?:ını)?\s*(?:doldurmamış|bitirmemiş)/i);
    yas = ageM ? `${ageM[1]} yaşını doldurmamış olmak` : 'Genel memuriyet şartları';
  }

  const ozet = escapeHtml(ai.uygunlukNedeni || 'Elektrik/Elektronik Mühendisliği veya 4001 lisans mezuniyeti aranmaktadır.');
  const notlar = ai.onemliNotlar ? `\n\n💡 <b>Önemli Not:</b> ${escapeHtml(ai.onemliNotlar)}` : '';

  let header = '⚡ <b>YENİ EEM KAMU İLANI BULUNDU!</b>';
  let kadroBadge = '⚡ <b>Kadro Türü:</b> Elektrik-Elektronik Mühendisliği (EEM)';
  if (ai.kadroTuru === 'TUM_LISANS_4001') {
    header = '🌐 <b>YENİ TÜM LİSANS (4001) KAMU İLANI!</b>';
    kadroBadge = '🌐 <b>Kadro Türü:</b> Tüm Lisans Mezunları (4001 / Genel Lisans)';
  } else if (ai.kadroTuru === 'EEM_VE_4001') {
    header = '⚡🌐 <b>YENİ EEM & TÜM LİSANS KAMU İLANI!</b>';
    kadroBadge = '⚡🌐 <b>Kadro Türü:</b> EEM & Tüm Lisans (4001)';
  }

  return `${header}\n\n` +
         `🏛️ <b>Kurum:</b> <b>${kurum}</b>\n` +
         `💼 <b>Pozisyon:</b> ${escapeHtml(pozisyon)}\n` +
         `${kadroBadge}\n` +
         `👥 <b>Kontenjan:</b> <b>${escapeHtml(kontenjan)}</b>\n` +
         `🎯 <b>KPSS / Sınav Şartı:</b> ${escapeHtml(kpss)}\n` +
         `${icon} ${ydsStatus}\n` +
         `🎂 <b>Yaş Şartı:</b> ${escapeHtml(yas)}\n` +
         `⏳ <b>Başvuru Tarihleri:</b> <b>${escapeHtml(tarihler)}</b>\n` +
         `📍 <b>Başvuru:</b> ${escapeHtml(basvuruYeri)}\n\n` +
         `🤖 <b>Yapay Zeka Özeti:</b>\n<i>${ozet}</i>${notlar}\n`;
}

async function sendTelegramReminder(token, chatId, text, replyMarkup) {
  const apiUrl = `https://api.telegram.org/bot${token}/sendMessage`;
  const body = {
    chat_id: chatId,
    text: text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: replyMarkup
  };

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  return res.json();
}

async function sendTelegramMessage(token, chatId, text, url) {
  const apiUrl = `https://api.telegram.org/bot${token}/sendMessage`;
  const body = {
    chat_id: chatId,
    text: text,
    parse_mode: 'HTML',
    disable_web_page_preview: false,
    reply_markup: {
      inline_keyboard: [
        [{ text: '👉 İlana Git ve Başvur', url: url }]
      ]
    }
  };

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  return res.json();
}

async function runCronScan() {
  const startTime = Date.now();
  console.log('🚀 [Tarama] Başlatılıyor...');
  const token = config.telegram.token;

  await storage.syncRemoteDatabase();

  const rawJobs = [];
  const kk = await scrapeKariyerKapisi();
  const kamu = await scrapeKamuilan();
  const mem = await scrapeMemurlarNet();
  const rg = await scrapeResmiGazete(10);
  const iskur = await scrapeIskur();
  const ilanGov = await scrapeIlanGovTr();
  const yerel = await scrapeYerelYonetimler();
  rawJobs.push(...kk, ...kamu, ...mem, ...rg, ...iskur, ...ilanGov, ...yerel);

  console.log(`📊 Toplam ${rawJobs.length} potansiyel ilan analiz ediliyor...`);

  const subscribers = storage.getSubscribers();
  const newlyMatchedJobs = [];
  const allMatchedJobs = [];

  for (const job of rawJobs) {
    const db = storage.loadDatabase();
    const existing = db.ilanlar.find(i => i.id === job.id);

    let processedJob = existing;

    if (!existing || !existing.aiResult) {
      console.log(`🤖 Değerlendiriliyor: ${job.title.slice(0, 50)}...`);
      const aiResult = await evaluateJob(job.title, job.content, job.source, job.kurumAdi);
      processedJob = {
        ...job,
        kurumAdi: aiResult.kurumAdi || job.kurumAdi,
        aiResult,
        isSuitable: aiResult.uygunMu,
        notifiedTelegram: false
      };
      if (aiResult.icerikYetersiz && !aiResult.uygunMu) {
        console.warn(`   ⚠️ [İçerik Yetersiz] "${job.title}" için detay metin tam çekilemediği için kalıcı olarak elenmedi.`);
      } else {
        storage.addOrUpdateIlan(processedJob);
      }
      await new Promise(r => setTimeout(r, 400));
    }

    if (processedJob) {
      if (storage.isJobExpired(processedJob)) {
        processedJob.isSuitable = false;
        processedJob.isExpired = true;
      }
    }

    if (processedJob && processedJob.isSuitable && !processedJob.isDuplicate) {
      allMatchedJobs.push(processedJob);

      // Bildirim kontrolü: Kalıcı kayıtlar üzerinden daha önce gönderilmiş mi?
      const alreadyNotifiedGlobal = storage.isJobNotified(processedJob.id);
      if (!alreadyNotifiedGlobal && token && subscribers.length > 0) {
        let sentAny = false;
        const text = formatJobMessage(processedJob);

        for (const chatId of subscribers) {
          try {
            if (storage.isJobNotified(processedJob.id, chatId)) {
              continue;
            }
            console.log(`📨 Telegram bildirimi gönderiliyor -> Chat ID: ${chatId}`);
            await sendTelegramMessage(token, chatId, text, processedJob.link);
            storage.markAsNotified(processedJob.id, chatId);
            sentAny = true;
          } catch (err) {
            console.error(`Mesaj gönderilemedi (${chatId}):`, err.message);
          }
        }

        if (sentAny) {
          newlyMatchedJobs.push(processedJob);
          storage.markAsNotified(processedJob.id);
          storage.pushDatabaseToGitHub().catch(() => {});
        }
      }
    }
  }

  // 3. Veritabanındaki tüm güncel uygun ilanların bildirim kontrolü (hiçbir ilanın bildirimsiz kalmaması için)
  const freshDb = storage.loadDatabase();
  const unnotifiedJobs = (freshDb.ilanlar || []).filter(j => j.isSuitable && !j.isExpired && !j.isDuplicate && !storage.isJobNotified(j.id));
  if (unnotifiedJobs.length > 0 && token && subscribers.length > 0) {
    console.log(`🔔 Veritabanında bildirimi henüz gitmemiş ${unnotifiedJobs.length} uygun ilan bulundu, bildirimleri gönderiliyor...`);
    for (const job of unnotifiedJobs) {
      let sentAny = false;
      const text = formatJobMessage(job);
      for (const chatId of subscribers) {
        try {
          if (storage.isJobNotified(job.id, chatId)) continue;
          console.log(`📨 Telegram bildirimi gönderiliyor -> Chat ID: ${chatId} | İlan: ${job.title.slice(0, 40)}`);
          await sendTelegramMessage(token, chatId, text, job.link);
          storage.markAsNotified(job.id, chatId);
          sentAny = true;
        } catch (err) {
          console.error(`Mesaj gönderilemedi (${chatId}):`, err.message);
        }
      }
      if (sentAny) {
        newlyMatchedJobs.push(job);
        storage.markAsNotified(job.id);
      }
    }
    if (newlyMatchedJobs.length > 0) {
      storage.pushDatabaseToGitHub().catch(() => {});
    }
  }

  // Veritabanı son çalışma zamanını kesin olarak güncelle ve kaydet
  const currentDb = storage.loadDatabase();
  storage.sanitizeDatabase(currentDb);
  currentDb.lastRun = new Date().toISOString();
  storage.saveDatabase(currentDb);
  storage.pushDatabaseToGitHub(currentDb).catch(() => {});

  // 🔔 Günlük Başvuru Hatırlatıcılarını Kontrol Et ve Gönder
  if (token) {
    try {
      const dueReminders = storage.getDueReminders();
      if (dueReminders.length > 0) {
        console.log(`🔔 Gönderilecek ${dueReminders.length} adet günlük başvuru hatırlatıcısı bulundu...`);
        for (const item of dueReminders) {
          try {
            console.log(`📨 Günlük hatırlatıcı iletiliyor -> Chat ID: ${item.reminder.chatId}, Kurum: ${item.reminder.kurumAdi}`);
            await sendTelegramReminder(token, item.reminder.chatId, item.message, item.buttons);
            storage.markReminderNotifiedToday(item.reminder.id);
          } catch (err) {
            console.error('Hatırlatıcı gönderilemedi:', err.message);
          }
        }
      }
    } catch (e) {
      console.warn('Hatırlatıcı kontrol hatası:', e.message);
    }
  }

  const allSuitable = storage.getSuitableJobs();
  saveReports(allSuitable, rawJobs.length);
  const turkeyTime = storage.getTurkeyTimeStr ? storage.getTurkeyTimeStr(currentDb.lastRun) : new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' });
  const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
  console.log(`✅ [Tarama Bitti] Toplam uygun: ${allSuitable.length}, Yeni bildirilen: ${newlyMatchedJobs.length}, Süre: ${elapsedSec}s, Zaman (TSİ): ${turkeyTime}`);

  // Manuel tetikleme veya buton ile başlatılmışsa sonuç özetini kullanıcıya ilet
  let triggeredChatId = (process.env.TRIGGERED_BY_CHAT_ID || '').trim();
  if (!triggeredChatId && (process.env.TRIGGER_SOURCE === 'telegram_button' || process.env.TRIGGER_SOURCE === 'manual')) {
    triggeredChatId = (process.env.TELEGRAM_CHAT_ID || config.telegram.adminChatId || '5204394626').trim();
  }
  if (triggeredChatId && token) {
    let eemCount = 0;
    let lisansCount = 0;
    for (const job of allSuitable) {
      const kt = job.aiResult?.kadroTuru;
      if (kt === 'TUM_LISANS_4001') {
        lisansCount++;
      } else if (kt === 'EEM_VE_4001') {
        eemCount++;
        lisansCount++;
      } else {
        eemCount++;
      }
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
        ? `✨ <i>Yeni bulunan ${newlyMatchedJobs.length} ilanın detaylı bildirim kartları yukarıda iletilmiştir.</i>\n\n`
        : `ℹ️ <i>Tüm resmî kaynaklar kontrol edildi; şu an yeni eklenen uygun ilan bulunmuyor.</i>\n\n`) +
      `💡 <i>İlanları filtrelemek veya incelemek için aşağıdaki butonları kullanabilirsiniz:</i>`;

    const summaryButtons = {
      inline_keyboard: [
        [
          { text: `📋 İlan Listesi (${allSuitable.length})`, callback_data: 'action_list_all' },
          { text: `⚡ Sadece EEM (${eemCount})`, callback_data: 'filter_eem' }
        ],
        [
          { text: `🌐 Tüm Lisans 4001 (${lisansCount})`, callback_data: 'filter_4001' },
          { text: `🔄 Şimdi Tekrar Tara`, callback_data: 'action_refresh_scan' }
        ]
      ]
    };

    try {
      console.log(`📢 Tarama tamamlandı bilgisi iletiliyor -> Chat ID: ${triggeredChatId}`);
      await sendTelegramReminder(token, triggeredChatId, summaryMsg, summaryButtons);
      console.log('✅ Tarama bitti bildirimi başarıyla iletildi.');
    } catch (err) {
      console.error('Tarama bitti bildirimi iletilemedi:', err.message);
    }
  }
}

if (require.main === module) {
  runCronScan().catch(console.error);
}

module.exports = { runCronScan, formatJobMessage, sendTelegramMessage };
