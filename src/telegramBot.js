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
  
  const dilText = (ai.yabanciDil || '').toLowerCase();
  const hasYds = (dilText.includes('yds') || dilText.includes('puan') || dilText.includes('düzey') || dilText.includes('seviye')) 
                 && !dilText.includes('aranmamakta') && !dilText.includes('yok') && !dilText.includes('muaf');
  const isNoYds = dilText.includes('aranmamakta') || dilText.includes('yok') || dilText.includes('muaf') || dilText.includes('belge ibraz etmeyen');

  let dilHtml = '';
  if (isNoYds) {
    dilHtml = `✅ <b>YDS Şartı:</b> Aranmıyor / Muaf`;
  } else if (hasYds) {
    dilHtml = `⚠️ <b>YDS Şartı:</b> <b>${escapeHtml(ai.yabanciDil)}</b>`;
  } else {
    dilHtml = `🗣️ <b>Yabancı Dil:</b> ${escapeHtml(ai.yabanciDil || 'Aranmıyor')}`;
  }

  let yayinTarihi = 'İlanda belirtilen';
  if (job.date && job.date !== 'İlan detayında') {
    yayinTarihi = job.date;
  } else if (job.title.includes('(') && job.title.includes('2026')) {
    const match = job.title.match(/(\d{2}\.\d{2}\.\d{4})/);
    if (match) yayinTarihi = match[1];
  } else if (job.createdAt) {
    yayinTarihi = new Date(job.createdAt).toLocaleDateString('tr-TR');
  }

  const basvuruTarihleri = escapeHtml(ai.basvuruTarihleri || 'İlanda belirtilen sürede');
  const basvuruYeri = escapeHtml(ai.basvuruYeri || 'Kariyer Kapısı / Kurum');
  const ozet = escapeHtml(ai.uygunlukNedeni || 'İlan Elektrik/Elektronik Mühendisi alımına uygundur.');
  const notlar = ai.onemliNotlar ? `\n💡 <b>Önemli Not:</b> ${escapeHtml(ai.onemliNotlar)}` : '';

  return `⚡ <b>ELEKTRİK-ELEKTRONİK MÜHENDİSİ ALIM İLANI</b>\n\n` +
         `🏛️ <b>Kurum:</b> ${kurum}\n` +
         `💼 <b>Pozisyon:</b> ${pozisyon}\n` +
         `👥 <b>Kontenjan:</b> ${kontenjan}\n` +
         `🌐 <b>Kaynak:</b> ${escapeHtml(job.source)}\n\n` +
         `📅 <b>Yayın / İlan Tarihi:</b> ${escapeHtml(yayinTarihi)}\n` +
         `⏳ <b>Başvuru Tarihleri:</b> <b>${basvuruTarihleri}</b>\n\n` +
         `🎯 <b>Sınav / KPSS:</b> ${kpss}\n` +
         `${dilHtml}\n` +
         `🎂 <b>Yaş Sınırı:</b> ${yas}\n` +
         `📍 <b>Başvuru:</b> ${basvuruYeri}\n\n` +
         `🤖 <b>Yapay Zeka Özeti:</b>\n<i>${ozet}</i>${notlar}\n`;
}

function buildJobButtons(job) {
  const row1 = [Markup.button.url('👉 İlana Git ve Başvur', job.link)];
  const row2 = [];

  if (job.link && (job.link.includes('.pdf') || job.source.includes('Resmî') || job.source.includes('Kamuilan'))) {
    row2.push(Markup.button.callback('📥 PDF Belgesini Sohbete Gönder', `pdf_${job.id}`));
  }

  return Markup.inlineKeyboard(row2.length > 0 ? [row1, row2] : [row1]);
}

function getFilterInlineKeyboard() {
  const all = storage.getSuitableJobs();
  const noYds = all.filter(j => {
    const d = (j.aiResult?.yabanciDil || '').toLowerCase();
    return d.includes('aranmamakta') || d.includes('yok') || d.includes('muaf') || d.includes('belge ibraz etmeyen');
  }).length;
  const yds = all.filter(j => {
    const d = (j.aiResult?.yabanciDil || '').toLowerCase();
    return (d.includes('yds') || d.includes('puan') || d.includes('düzey')) 
           && !d.includes('aranmamakta') && !d.includes('yok') && !d.includes('muaf');
  }).length;
  const academic = all.filter(j => {
    const p = (j.aiResult?.pozisyonAdi || j.title).toLowerCase();
    return p.includes('araştırma') || p.includes('öğretim') || p.includes('görevlisi') || p.includes('prof') || p.includes('doçent');
  }).length;
  const gov = all.length - academic;

  return Markup.inlineKeyboard([
    [
      Markup.button.callback(`✅ YDS Şartsız (${noYds})`, 'filter_no_yds'),
      Markup.button.callback(`⚠️ YDS Şartlı (${yds})`, 'filter_yds')
    ],
    [
      Markup.button.callback(`🎓 Akademik (${academic})`, 'filter_academic'),
      Markup.button.callback(`💻 Kurum & Bilişim (${gov > 0 ? gov : 0})`, 'filter_gov')
    ],
    [
      Markup.button.callback('📅 Tarihe Göre (En Yeni)', 'filter_date'),
      Markup.button.callback(`📋 Hepsini Göster (${all.length})`, 'filter_all')
    ]
  ]);
}

const mainMenu = Markup.keyboard([
  ['🔄 Şimdi Tara', '📋 Tüm Uygun İlanlar'],
  ['🔍 Gelişmiş Filtrele', '⚙️ Bot Durumu'],
  ['❓ Yardım']
]).resize();

let isScanning = false;

async function triggerCloudScan() {
  const pat = process.env.GITHUB_PAT || process.env.GH_TOKEN;
  if (!pat) {
    console.log('GITHUB_PAT tanımlı değil, zamanlanmış GitHub Action kontrol edilecek.');
    return false;
  }
  const repo = 'paticix2tr-afk/elektrik-kamu-ilan-botu';
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/scheduled-bot.yml/dispatches`, {
      method: 'POST',
      headers: {
        'Authorization': `token ${pat}`,
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'TelegramBot'
      },
      body: JSON.stringify({ ref: 'main' })
    });
    return res.status === 204;
  } catch (err) {
    console.error('Cloud scan trigger error:', err.message);
    return false;
  }
}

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
    const rg = await scrapeResmiGazete(2);
    rawJobs.push(...kk, ...kamu, ...mem, ...rg);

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

        if (!processedJob.notifiedTelegram) {
          newlyMatchedJobs.push(processedJob);
          const msg = formatJobMessage(processedJob);
          const keyboard = buildJobButtons(processedJob);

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

    try {
      saveReports(allMatchedJobs, rawJobs.length);
    } catch (rErr) {
      console.warn('Rapor kaydetme atlandı:', rErr.message);
    }

    if (requestedByChatId) {
      if (newlyMatchedJobs.length > 0) {
        await bot.telegram.sendMessage(requestedByChatId, `✅ Tarama tamamlandı! <b>${newlyMatchedJobs.length} adet YENİ</b> uygun ilan tespit edildi ve yukarıda paylaşıldı.`, { parse_mode: 'HTML' });
      } else {
        await bot.telegram.sendMessage(requestedByChatId, `✅ Tarama tamamlandı. Yeni bir ilan bulunamadı. Toplam <b>${allMatchedJobs.length} adet</b> aktif doğrulanmış uygun ilan mevcuttur. Dilediğiniz zaman <b>"📋 Tüm Uygun İlanlar"</b> butonuna basabilirsiniz.`, { parse_mode: 'HTML' });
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

function initBotHandlers(bot) {
  // /start
  bot.start(async (ctx) => {
    const chatId = ctx.chat.id.toString();
    storage.addSubscriber(chatId);

    const welcomeMsg = `⚡ <b>Elektrik-Elektronik Mühendisi Kamu İlanları Botuna Hoş Geldiniz!</b>\n\n` +
      `Bu bot sizin için <b>Kariyer Kapısı</b>, <b>Kamuilan SBB</b>, <b>Memurlar.net</b> ve <b>T.C. Resmî Gazete</b>'yi düzenli olarak takip eder.\n\n` +
      `🎯 <b>Özellikler:</b>\n` +
      `• Elektrik-Elektronik Mühendisliği uygunluğu Gemini Yapay Zekası ile <b>%100 doğrulanır</b>.\n` +
      `• <b>YDS Şartı</b> açıkça belirtilir (Şartsız / Puanlı).\n` +
      `• <b>Yayın ve Son Başvuru Tarihleri</b> net gösterilir.\n` +
      `• İlanların <b>Resmî PDF Belgelerini</b> doğrudan sohbete indirebilirsiniz.\n` +
      `• <b>Gelişmiş Filtreleme</b> ile sadece ilgilendiğiniz kadroları görebilirsiniz.\n\n` +
      `👇 Aşağıdaki menüden dilediğiniz işlemi seçebilirsiniz:`;

    await ctx.replyWithHTML(welcomeMsg, mainMenu);
  });

  // /tara
  bot.hears(['🔄 Şimdi Tara', '/tara', '/kontrol'], async (ctx) => {
    storage.addSubscriber(ctx.chat.id.toString());
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();

    // Arka planda GitHub Actions bulut tarayıcısını tetikle
    triggerCloudScan().catch(err => console.error('Cloud trigger error:', err.message));

    const scanMsg = `🔄 <b>Canlı Kamu İlanları Taraması Başlatıldı!</b>\n\n` +
      `🌐 <b>Taranan Resmî Kanallar:</b>\n` +
      `• 📜 <b>T.C. Resmî Gazete</b>\n` +
      `• 🏛️ <b>Kamuilan (Cumhurbaşkanlığı SBB)</b>\n` +
      `• 💼 <b>Kariyer Kapısı (CBİKO)</b>\n` +
      `• 📰 <b>Memurlar.net</b>\n\n` +
      `⚡ <i>Bulut tarama motoru siteleri kontrol ediyor. Yeni bir ilan tespit edildiğinde anında bildirim alacaksınız.</i>\n\n` +
      `📋 <b>Doğrulanmış Aktif İlanlar (${suitable.length} Adet):</b>`;

    await ctx.replyWithHTML(scanMsg);

    if (suitable.length > 0) {
      for (const job of suitable) {
        const msg = formatJobMessage(job);
        const keyboard = buildJobButtons(job);
        await ctx.replyWithHTML(msg, keyboard);
        await new Promise(r => setTimeout(r, 100));
      }
    } else {
      await ctx.replyWithHTML('ℹ️ Sistemde şu anda uygun ilan bulunmuyor. Yeni bir ilan açıldığında bildirim alacaksınız.');
    }
  });

  // Hızlı Aksiyonlar (Inline Butonlar)
  bot.action('action_list_all', async (ctx) => {
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    if (suitable.length === 0) {
      return ctx.replyWithHTML('ℹ️ Sistemde kayıtlı uygun ilan bulunmuyor.');
    }
    await ctx.replyWithHTML(`📋 <b>Sistemde Kayıtlı ${suitable.length} Doğrulanmış Uygun İlan Listeleniyor:</b>\n`);
    for (const job of suitable) {
      const msg = formatJobMessage(job);
      const keyboard = buildJobButtons(job);
      await ctx.replyWithHTML(msg, keyboard);
      await new Promise(r => setTimeout(r, 100));
    }
  });

  bot.action('action_open_filter', async (ctx) => {
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const filterMsg = `🔍 <b>GELİŞMİŞ İLAN FİLTRELEME</b>\n\n` +
      `Toplam <b>${suitable.length} adet</b> doğrulanmış ilan bulunmaktadır.\n` +
      `Aşağıdaki butonlara tıklayarak ilanları anında filtreleyebilirsiniz:`;
    await ctx.replyWithHTML(filterMsg, getFilterInlineKeyboard());
  });

  // /ilanlar
  bot.hears(['📋 Tüm Uygun İlanlar', '📋 Son İlanlar', '/sonilanlar', '/ilanlar'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();

    if (suitable.length === 0) {
      return ctx.replyWithHTML('ℹ️ Sistemde kayıtlı uygun ilan bulunmuyor. Yeni ilanları kontrol etmek için <b>"🔄 Şimdi Tara"</b> butonuna basabilirsiniz.', mainMenu);
    }

    await ctx.replyWithHTML(`📋 <b>Sistemde Kayıtlı ${suitable.length} Doğrulanmış Uygun İlan Listeleniyor:</b>\n`);

    for (const job of suitable) {
      const msg = formatJobMessage(job);
      const keyboard = buildJobButtons(job);
      await ctx.replyWithHTML(msg, keyboard);
      await new Promise(r => setTimeout(r, 100));
    }
  });

  // /filtre
  bot.hears(['🔍 Gelişmiş Filtrele', '/filtre', '/filtrele'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const filterMsg = `🔍 <b>GELİŞMİŞ İLAN FİLTRELEME</b>\n\n` +
      `Toplam <b>${suitable.length} adet</b> doğrulanmış ilan bulunmaktadır.\n` +
      `Aşağıdaki butonlara tıklayarak ilanları anında filtreleyebilirsiniz:`;

    await ctx.replyWithHTML(filterMsg, getFilterInlineKeyboard());
  });

  // Filtreleme aksiyonları
  bot.action(/^filter_(.+)$/, async (ctx) => {
    const filterType = ctx.match[1];
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();

    const all = storage.getSuitableJobs();
    let filtered = [];
    let filterTitle = '';

    if (filterType === 'no_yds') {
      filterTitle = '✅ YDS Şartı Olmayan / Dil Muaf İlanlar';
      filtered = all.filter(j => {
        const d = (j.aiResult?.yabanciDil || '').toLowerCase();
        return d.includes('aranmamakta') || d.includes('yok') || d.includes('muaf') || d.includes('belge ibraz etmeyen');
      });
    } else if (filterType === 'yds') {
      filterTitle = '⚠️ YDS Şartı Olan İlanlar';
      filtered = all.filter(j => {
        const d = (j.aiResult?.yabanciDil || '').toLowerCase();
        return (d.includes('yds') || d.includes('puan') || d.includes('düzey')) 
               && !d.includes('aranmamakta') && !d.includes('yok') && !d.includes('muaf');
      });
    } else if (filterType === 'academic') {
      filterTitle = '🎓 Akademik Kadrolar (Araştırma / Öğretim Görevlisi / Öğretim Üyesi)';
      filtered = all.filter(j => {
        const p = (j.aiResult?.pozisyonAdi || j.title).toLowerCase();
        return p.includes('araştırma') || p.includes('öğretim') || p.includes('görevlisi') || p.includes('prof') || p.includes('doçent');
      });
    } else if (filterType === 'gov') {
      filterTitle = '💻 Bilişim, Kalkınma Ajansı ve Kamu Kurumu Kadroları';
      filtered = all.filter(j => {
        const p = (j.aiResult?.pozisyonAdi || j.title).toLowerCase();
        return !p.includes('araştırma') && !p.includes('öğretim görevlisi') && !p.includes('prof') && !p.includes('doçent');
      });
    } else if (filterType === 'date') {
      filterTitle = '📅 En Yeniden Eskiye Sıralı İlanlar';
      filtered = [...all].reverse();
    } else {
      filterTitle = '📋 Tüm Uygun İlanlar';
      filtered = all;
    }

    await ctx.replyWithHTML(`🔍 <b>${filterTitle} (${filtered.length} İlan):</b>`);

    if (filtered.length === 0) {
      return ctx.replyWithHTML('ℹ️ Bu kriterde kayıtlı ilan bulunamadı.');
    }

    for (const job of filtered) {
      const msg = formatJobMessage(job);
      const keyboard = buildJobButtons(job);
      await ctx.replyWithHTML(msg, keyboard);
      await new Promise(r => setTimeout(r, 150));
    }
  });

  // PDF gönderme
  bot.action(/^pdf_(.+)$/, async (ctx) => {
    const jobId = ctx.match[1];
    await ctx.answerCbQuery('📄 PDF hazırlanıyor...');

    const db = storage.loadDatabase();
    const job = db.ilanlar.find(i => i.id === jobId);

    if (!job) {
      return ctx.replyWithHTML('❌ İlan bilgisine ulaşılamadı.');
    }

    try {
      const cleanName = (job.aiResult?.kurumAdi || job.title)
        .replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ\s]/g, '')
        .trim()
        .slice(0, 35);
      const fileName = `${cleanName}.pdf`;

      if (job.link && job.link.endsWith('.pdf')) {
        await ctx.replyWithDocument(
          { url: job.link, filename: fileName },
          { caption: `📄 <b>${escapeHtml(job.title)}</b>\nT.C. Resmî Gazete İlan Belgesi`, parse_mode: 'HTML' }
        );
      } else if (job.source.includes('Kamuilan')) {
        const homeRes = await fetch('https://kamuilan.sbb.gov.tr/', {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
        });
        const rawCookie = homeRes.headers.get('set-cookie');
        const sessionCookie = rawCookie ? rawCookie.split(';')[0] : '';

        const pdfRes = await fetch(job.link, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            'Referer': 'https://kamuilan.sbb.gov.tr/',
            'Cookie': sessionCookie
          }
        });

        if (pdfRes.ok) {
          const buf = Buffer.from(await pdfRes.arrayBuffer());
          await ctx.replyWithDocument(
            { source: buf, filename: fileName },
            { caption: `📄 <b>${escapeHtml(job.title)}</b>\nKamuilan SBB Resmî Başvuru Belgesi`, parse_mode: 'HTML' }
          );
        } else {
          await ctx.replyWithHTML(`⚠️ PDF doğrudan indirilemedi:\n👉 <a href="${job.link}">İlan Kılavuzunu Aç</a>`);
        }
      } else {
        await ctx.replyWithHTML(`📄 Bu ilan web sayfası olarak yayımlanmıştır:\n👉 <a href="${job.link}">İlan Detayını Görüntüle</a>`);
      }
    } catch (err) {
      console.error('PDF gönderme hatası:', err.message);
      await ctx.replyWithHTML(`⚠️ PDF gönderilemedi:\n👉 <a href="${job.link}">İlan Belgesini Aç</a>`);
    }
  });

  // /durum
  bot.hears(['⚙️ Bot Durumu', '/durum'], async (ctx) => {
    const db = storage.loadDatabase();
    const suitable = storage.getSuitableJobs();
    const subscribers = storage.getSubscribers();

    const statusMsg = `⚙️ <b>SİSTEM VE BOT DURUMU</b>\n\n` +
      `🤖 <b>AI Modeli:</b> ${config.ai.provider.toUpperCase()} (${config.ai.geminiModel || 'gemini-3.5-flash-lite'})\n` +
      `👥 <b>Kayıtlı Abone Sayısı:</b> ${subscribers.length}\n` +
      `📊 <b>Veritabanındaki Toplam İlan:</b> ${db.ilanlar?.length || 0}\n` +
      `🎯 <b>EEM Kesin Uygun İlan:</b> ${suitable.length}\n` +
      `⏱️ <b>Otomatik Tarama:</b> Aktif\n` +
      `🕒 <b>Son Güncelleme:</b> ${db.lastRun ? new Date(db.lastRun).toLocaleString('tr-TR') : 'Güncel'}\n`;

    await ctx.replyWithHTML(statusMsg, mainMenu);
  });

  // /yardim
  bot.hears(['❓ Yardım', '/yardim', '/help'], async (ctx) => {
    const helpMsg = `📖 <b>KOMUTLAR VE KULLANIM REHBERİ</b>\n\n` +
      `• <b>🔄 Şimdi Tara (/tara):</b> Siteleri hemen tarar.\n` +
      `• <b>📋 Tüm Uygun İlanlar (/ilanlar):</b> Elektrik-Elektronik Mühendisinin başvurabileceği tüm doğrulanmış ilanları listeler.\n` +
      `• <b>🔍 Gelişmiş Filtrele (/filtre):</b> YDS şartsız, akademik kadro veya tarihe göre filtreleme menüsünü açar.\n` +
      `• <b>📥 PDF Belgesi İndir:</b> Her ilanın altındaki butona basarak resmî PDF'i doğrudan sohbete indirebilirsiniz.\n` +
      `• <b>⚙️ Bot Durumu (/durum):</b> Sistem durumunu gösterir.\n\n` +
      `💡 <i>Vercel Bulutunda 7/24 kesintisiz çalışmaktadır!</i>`;

    await ctx.replyWithHTML(helpMsg, mainMenu);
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

module.exports = { createBot, startTelegramBot, executeScanAndNotify, initBotHandlers };
