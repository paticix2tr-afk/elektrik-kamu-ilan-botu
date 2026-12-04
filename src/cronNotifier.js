const config = require('./config');
const storage = require('./storage');
const { scrapeKariyerKapisi } = require('./scrapers/kariyerKapisi');
const { scrapeKamuilan } = require('./scrapers/kamuilan');
const { scrapeMemurlarNet } = require('./scrapers/memurlarNet');
const { scrapeResmiGazete } = require('./scrapers/resmiGazete');
const { evaluateJob } = require('./aiService');
const { saveReports } = require('./reporter');

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatJobMessage(job) {
  const ai = job.aiResult || {};
  const kurum = escapeHtml(ai.kurumAdi || job.title);
  const pozisyon = escapeHtml(ai.pozisyonAdi || 'Elektrik-Elektronik Mühendisi');
  const kontenjan = escapeHtml(ai.kontenjan || 'Belirtilmemiş');
  const kpss = escapeHtml(ai.kpssSarti || 'İlan detayında');
  const yas = escapeHtml(ai.yasSiniri || 'Genel şartlar');
  
  // YDS durumu
  const dilText = (ai.yabanciDil || '').toLowerCase();
  const hasYds = (dilText.includes('yds') || dilText.includes('puan') || dilText.includes('düzey') || dilText.includes('seviye')) 
                 && !dilText.includes('aranmamakta') && !dilText.includes('yok') && !dilText.includes('muaf');
  const icon = hasYds ? '🟡' : '🟢';
  const ydsStatus = hasYds ? `⚠️ <b>YDS:</b> ${escapeHtml(ai.yabanciDil)}` : '✅ <b>YDS:</b> <b>Aranmıyor</b>';

  const tarihler = escapeHtml(ai.basvuruTarihleri || job.date || 'İlanda belirtilen');
  const basvuruYeri = escapeHtml(ai.basvuruYeri || 'Kariyer Kapısı / Kurum');
  const ozet = escapeHtml(ai.uygunlukNedeni || 'Elektrik/Elektronik Mühendisliği lisans mezuniyeti aranmaktadır.');
  const notlar = ai.onemliNotlar ? `\n\n💡 <b>Önemli Not:</b> ${escapeHtml(ai.onemliNotlar)}` : '';

  return `⚡ <b>YENİ EEM KAMU İLANI BULUNDU!</b>\n\n` +
         `🏛️ <b>Kurum:</b> <b>${kurum}</b>\n` +
         `💼 <b>Pozisyon:</b> ${pozisyon}\n` +
         `👥 <b>Kontenjan:</b> <b>${kontenjan}</b>\n` +
         `🎯 <b>KPSS Şartı:</b> ${kpss}\n` +
         `${icon} ${ydsStatus}\n` +
         `🎂 <b>Yaş Şartı:</b> ${yas}\n` +
         `⏳ <b>Son Başvuru:</b> <b>${tarihler}</b>\n` +
         `📍 <b>Başvuru:</b> ${basvuruYeri}\n\n` +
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
  console.log('🚀 [Zamanlanmış Tarama] Başlatılıyor...');
  const token = config.telegram.token;

  await storage.syncRemoteDatabase();

  const rawJobs = [];
  const kk = await scrapeKariyerKapisi();
  const kamu = await scrapeKamuilan();
  const mem = await scrapeMemurlarNet();
  const rg = await scrapeResmiGazete(3);
  rawJobs.push(...kk, ...kamu, ...mem, ...rg);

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
      storage.addOrUpdateIlan(processedJob);
      await new Promise(r => setTimeout(r, 400));
    }

    if (processedJob && processedJob.isSuitable) {
      allMatchedJobs.push(processedJob);

      if (!processedJob.notifiedTelegram && token && subscribers.length > 0) {
        newlyMatchedJobs.push(processedJob);
        const text = formatJobMessage(processedJob);

        for (const chatId of subscribers) {
          try {
            console.log(`📨 Telegram bildirimi gönderiliyor -> Chat ID: ${chatId}`);
            await sendTelegramMessage(token, chatId, text, processedJob.link);
          } catch (err) {
            console.error(`Mesaj gönderilemedi (${chatId}):`, err.message);
          }
        }
        storage.markAsNotified(processedJob.id);
      }
    }
  }

  // Veritabanı son çalışma zamanını kesin olarak güncelle ve kaydet
  const currentDb = storage.loadDatabase();
  currentDb.lastRun = new Date().toISOString();
  storage.saveDatabase(currentDb);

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
  console.log(`✅ [Zamanlanmış Tarama Bitti] Toplam uygun: ${allSuitable.length}, Yeni bildirilen: ${newlyMatchedJobs.length}, Zaman: ${currentDb.lastRun}`);
}

if (require.main === module) {
  runCronScan().catch(console.error);
}

module.exports = { runCronScan };
