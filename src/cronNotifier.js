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
  const dil = escapeHtml(ai.yabanciDil || 'Aranmıyor/Yok');
  const tarihler = escapeHtml(ai.basvuruTarihleri || job.date || 'İlanda belirtilen');
  const basvuruYeri = escapeHtml(ai.basvuruYeri || 'Kariyer Kapısı / Kurum');
  const ozet = escapeHtml(ai.uygunlukNedeni || 'İlan Elektrik/Elektronik Mühendisi alımına uygundur.');
  const notlar = ai.onemliNotlar ? `\n💡 <b>Not:</b> ${escapeHtml(ai.onemliNotlar)}` : '';

  return `⚡ <b>ELEKTRİK-ELEKTRONİK MÜHENDİSİ ALIM İLANI</b>\n\n` +
         `🏛️ <b>Kurum:</b> ${kurum}\n` +
         `💼 <b>Pozisyon:</b> ${pozisyon}\n` +
         `🌐 <b>Kaynak:</b> ${escapeHtml(job.source)}\n` +
         `👥 <b>Kontenjan:</b> ${kontenjan}\n` +
         `🎯 <b>KPSS:</b> ${kpss}\n` +
         `🎂 <b>Yaş Sınırı:</b> ${yas}\n` +
         `🗣️ <b>Yabancı Dil:</b> ${dil}\n` +
         `📅 <b>Tarihler:</b> ${tarihler}\n` +
         `📍 <b>Başvuru:</b> ${basvuruYeri}\n\n` +
         `🤖 <b>Yapay Zeka Özeti:</b>\n<i>${ozet}</i>${notlar}\n\n` +
         `👉 <a href="${job.link}">İlana Git ve Başvur</a>`;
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
      const aiResult = await evaluateJob(job.title, job.content, job.source);
      processedJob = {
        ...job,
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

  saveReports(allMatchedJobs, rawJobs.length);
  console.log(`✅ [Zamanlanmış Tarama Bitti] Toplam uygun: ${allMatchedJobs.length}, Yeni bildirilen: ${newlyMatchedJobs.length}`);
}

if (require.main === module) {
  runCronScan().catch(console.error);
}

module.exports = { runCronScan };
