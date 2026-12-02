const { Telegraf, Markup } = require('telegraf');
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
         `🤖 <b>Yapay Zeka Özeti:</b>\n<i>${ozet}</i>${notlar}\n`;
}

// Ana tarama ve bildirim orkestrasyonu
let isScanning = false;

async function executeScanAndNotify(bot, requestedByChatId = null) {
  if (isScanning) {
    if (requestedByChatId) {
      await bot.telegram.sendMessage(requestedByChatId, '⏳ Şu anda halihazırda bir tarama işlemi yürütülüyor, lütfen bekleyiniz...');
    }
    return;
  }

  isScanning = true;
  console.log('\n🔄 [Telegram Bot] Tarama süreci başlatıldı...');

  if (requestedByChatId) {
    await bot.telegram.sendMessage(requestedByChatId, '🔍 <b>Kariyer Kapısı, Kamuilan, Memurlar.net ve T.C. Resmî Gazete</b> taranıyor, ilanlar yapay zekaya gönderiliyor...', { parse_mode: 'HTML' });
  }

  try {
    const rawJobs = [];
    const kk = await scrapeKariyerKapisi();
    const kamu = await scrapeKamuilan();
    const mem = await scrapeMemurlarNet();
    const rg = await scrapeResmiGazete(3);
    rawJobs.push(...kk, ...kamu, ...mem, ...rg);

    const subscribers = storage.getSubscribers();
    const newlyMatchedJobs = [];
    const allMatchedJobs = [];

    for (const job of rawJobs) {
      // Önce veritabanında daha önce işlenmiş mi kontrol et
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

        // Bildirimi henüz gitmemişse abonelere gönder
        if (!processedJob.notifiedTelegram) {
          newlyMatchedJobs.push(processedJob);
          const msg = formatJobMessage(processedJob);
          const keyboard = Markup.inlineKeyboard([
            [Markup.button.url('👉 İlana Git ve Başvur', processedJob.link)]
          ]);

          for (const chatId of subscribers) {
            try {
              await bot.telegram.sendMessage(chatId, msg, {
                parse_mode: 'HTML',
                ...keyboard
              });
            } catch (sendErr) {
              console.error(`Mesaj gönderilemedi (${chatId}):`, sendErr.message);
            }
          }
          storage.markAsNotified(processedJob.id);
        }
      }
    }

    // Markdown ve HTML raporlarını da kaydet
    saveReports(allMatchedJobs, rawJobs.length);

    if (requestedByChatId) {
      if (newlyMatchedJobs.length > 0) {
        await bot.telegram.sendMessage(requestedByChatId, `✅ Tarama tamamlandı! <b>${newlyMatchedJobs.length} adet YENİ</b> uygun ilan tespit edildi ve yukarıda paylaşıldı.`, { parse_mode: 'HTML' });
      } else {
        await bot.telegram.sendMessage(requestedByChatId, `✅ Tarama tamamlandı. Yeni bir ilan bulunamadı. Toplam <b>${allMatchedJobs.length} adet</b> aktif uygun ilan mevcuttur. Dilediğiniz zaman <b>"📋 Son İlanlar"</b> butonuna basabilirsiniz.`, { parse_mode: 'HTML' });
      }
    }

    console.log(`✅ [Telegram Bot] Tarama bitti. Yeni bildirilen: ${newlyMatchedJobs.length}, Toplam uygun: ${allMatchedJobs.length}`);

  } catch (err) {
    console.error('Tarama esnasında hata oluştu:', err);
    if (requestedByChatId) {
      await bot.telegram.sendMessage(requestedByChatId, `❌ Tarama sırasında bir hata oluştu: ${err.message}`);
    }
  } finally {
    isScanning = false;
  }
}

function startTelegramBot() {
  const token = config.telegram.token;

  if (!token) {
    console.error('\n❌ HATA: TELEGRAM_BOT_TOKEN tanımlanmamış!');
    console.log('---------------------------------------------------------');
    console.log('📌 Telegram Botunu çalıştırmak için:');
    console.log('1. Telegram uygulamasında @BotFather botuna gidin.');
    console.log('2. /newbot komutunu yazıp ad ve kullanıcı adı belirleyin.');
    console.log('3. Size verilen HTTP API Token değerini kopyalayın.');
    console.log('4. .env dosyasına TELEGRAM_BOT_TOKEN=buraya_token_değeri şeklinde ekleyin.');
    console.log('---------------------------------------------------------\n');
    process.exit(1);
  }

  const bot = new Telegraf(token);

  const mainMenu = Markup.keyboard([
    ['🔄 Şimdi Tara', '📋 Son İlanlar'],
    ['⚙️ Bot Durumu', '❓ Yardım']
  ]).resize();

  // /start komutu
  bot.start(async (ctx) => {
    const chatId = ctx.chat.id.toString();
    const isNew = storage.addSubscriber(chatId);

    const welcomeMsg = `⚡ <b>Elektrik-Elektronik Mühendisi Kamu İlanları Botuna Hoş Geldiniz!</b>\n\n` +
      `Bu bot sizin için <b>Kariyer Kapısı</b>, <b>Kamuilan SBB</b> ve <b>Memurlar.net</b> sitelerini düzenli olarak takip eder.\n\n` +
      `Elektrik / Elektronik / Haberleşme Mühendislerinin başvurabileceği kadrolar yayınlandığında **anında size bildirim gönderir**.\n\n` +
      `👇 Aşağıdaki menüden dilediğiniz işlemi seçebilirsiniz:`;

    await ctx.replyWithHTML(welcomeMsg, mainMenu);

    if (isNew) {
      console.log(`👤 Yeni abone eklendi: Chat ID ${chatId}`);
    }
  });

  // /tara veya '🔄 Şimdi Tara' butonu
  bot.hears(['🔄 Şimdi Tara', '/tara', '/kontrol'], async (ctx) => {
    storage.addSubscriber(ctx.chat.id.toString());
    await executeScanAndNotify(bot, ctx.chat.id);
  });

  // /sonilanlar veya '📋 Son İlanlar' butonu
  bot.hears(['📋 Son İlanlar', '/sonilanlar', '/ilanlar'], async (ctx) => {
    const suitable = storage.getSuitableJobs();

    if (suitable.length === 0) {
      return ctx.replyWithHTML('ℹ️ Sistemde kayıtlı uygun ilan bulunmuyor. Yeni ilanları kontrol etmek için <b>"🔄 Şimdi Tara"</b> butonuna basabilirsiniz.', mainMenu);
    }

    await ctx.replyWithHTML(`📋 <b>Sistemde Kayıtlı ${suitable.length} Uygun İlan Listeleniyor:</b>\n`);

    for (const job of suitable.slice(0, 10)) {
      const msg = formatJobMessage(job);
      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url('👉 İlana Git ve Başvur', job.link)]
      ]);
      await ctx.replyWithHTML(msg, keyboard);
      await new Promise(r => setTimeout(r, 200));
    }
  });

  // /durum veya '⚙️ Bot Durumu' butonu
  bot.hears(['⚙️ Bot Durumu', '/durum'], async (ctx) => {
    const db = storage.loadDatabase();
    const suitable = storage.getSuitableJobs();
    const subscribers = storage.getSubscribers();

    const statusMsg = `⚙️ <b>SİSTEM VE BOT DURUMU</b>\n\n` +
      `🤖 <b>AI Modeli:</b> ${config.ai.provider.toUpperCase()} (${config.ai.geminiApiKey ? 'API Key Aktif' : 'Kural/Ön Analiz Modu'})\n` +
      `👥 <b>Kayıtlı Abone Sayısı:</b> ${subscribers.length}\n` +
      `📊 <b>Veritabanındaki İlan:</b> ${db.ilanlar?.length || 0}\n` +
      `🎯 <b>EEM Uygun İlan:</b> ${suitable.length}\n` +
      `⏱️ <b>Otomatik Tarama Aralığı:</b> Her ${config.telegram.checkIntervalMinutes} dakikada bir\n` +
      `🕒 <b>Son Tarama Zamanı:</b> ${db.lastRun ? new Date(db.lastRun).toLocaleString('tr-TR') : 'Henüz yapılmadı'}\n`;

    await ctx.replyWithHTML(statusMsg, mainMenu);
  });

  // /yardim veya '❓ Yardım' butonu
  bot.hears(['❓ Yardım', '/yardim', '/help'], async (ctx) => {
    const helpMsg = `📖 <b>KOMUTLAR VE KULLANIM REHBERİ</b>\n\n` +
      `• <b>🔄 Şimdi Tara (/tara):</b> Kariyer Kapısı, Kamuilan ve Memurlar.net'i hemen tarar, yeni ilanları bildirir.\n` +
      `• <b>📋 Son İlanlar (/sonilanlar):</b> Şu ana kadar tespit edilmiş uygun Elektrik-Elektronik Mühendisi ilanlarını listeler.\n` +
      `• <b>⚙️ Bot Durumu (/durum):</b> Tarama ve veritabanı istatistiklerini gösterir.\n\n` +
      `💡 <i>Bot arka planda otomatik çalışır, yeni bir ilan yayınlandığında size kendiliğinden mesaj atar!</i>`;

    await ctx.replyWithHTML(helpMsg, mainMenu);
  });

  // Hata yakalama
  bot.catch((err, ctx) => {
    console.error(`Telegram Bot Hatası (${ctx?.updateType}):`, err);
  });

  // Botu Başlat
  console.log('🤖 Telegram sunucusuna bağlanılıyor...');
  bot.launch({ dropPendingUpdates: false }).then(() => {
    console.log('===============================================================');
    console.log('🚀 TELEGRAM BOTU BAŞARIYLA ÇALIŞIYOR!');
    console.log(`📱 Bot Bağlantısı: https://t.me/${bot.botInfo?.username || 'elektrik_kamu_ilan_bot'}`);
    console.log(`⏱️ Arka plan otomatik kontrolü: Her ${config.telegram.checkIntervalMinutes} dakikada bir`);
    console.log('===============================================================\n');
  }).catch(err => {
    console.error('Telegram bot başlatılamadı:', err.message);
  });

  // Periyodik Arka Plan Kontrolü (Cron / Interval)
  const intervalMs = config.telegram.checkIntervalMinutes * 60 * 1000;
  setInterval(() => {
    console.log(`\n⏰ [Zamanlayıcı] ${config.telegram.checkIntervalMinutes} dakikalık periyot doldu, arka plan taraması yapılıyor...`);
    executeScanAndNotify(bot);
  }, intervalMs);

  // Graceful shutdown
  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));

  return bot;
}

// Dosya doğrudan çalıştırıldığında başlat
if (require.main === module) {
  startTelegramBot();
}

module.exports = { startTelegramBot, executeScanAndNotify };
