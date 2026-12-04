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

function formatJobDetail(job, chatId = null) {
  const ai = job.aiResult || {};
  const kurum = escapeHtml(ai.kurumAdi || job.kurumAdi || job.title);
  const pozisyon = escapeHtml(ai.pozisyonAdi || 'Elektrik-Elektronik Mühendisi');
  const kontenjan = escapeHtml(ai.kontenjan || 'Belirtilmemiş');
  const kpss = escapeHtml(ai.kpssSarti || 'İlan detayında belirtilen');
  const yds = getYdsStatusInfo(ai);

  let yayinTarihi = 'Güncel';
  if (job.date && job.date !== 'İlan detayında') {
    yayinTarihi = job.date;
  } else if (job.title && job.title.includes('2026')) {
    const match = job.title.match(/(\d{2}\.\d{2}\.\d{4})/);
    if (match) yayinTarihi = match[1];
  } else if (job.createdAt) {
    yayinTarihi = new Date(job.createdAt).toLocaleDateString('tr-TR');
  }

  const basvuruTarihleri = escapeHtml(ai.basvuruTarihleri || 'Detay linkinde belirtilmektedir');
  const basvuruYeri = escapeHtml(ai.basvuruYeri || 'Kariyer Kapısı / Kurum');
  const yas = ai.yasSiniri && !ai.yasSiniri.includes('Belirtilmemiş') ? `\n🎂 <b>Yaş Sınırı:</b> ${escapeHtml(ai.yasSiniri)}` : '';
  const notlar = ai.onemliNotlar ? `\n💡 <b>Önemli Not:</b> ${escapeHtml(ai.onemliNotlar)}` : '';
  const aciklama = ai.uygunlukNedeni ? `\nℹ️ <b>Bilgi:</b> <i>${escapeHtml(ai.uygunlukNedeni)}</i>` : '';

  const isReminded = chatId ? storage.hasReminder(chatId, job.id) : false;
  const hatirlaticiHtml = isReminded ? `\n🔔 <b>Başvuru Hatırlatıcısı:</b> <b>Aktif</b> ✅ (Tarih yaklaşınca bildirim alacaksınız)\n` : '';

  return `⚡ <b>İLAN DETAYI</b>\n\n` +
         `🏛️ <b>Kurum:</b> <b>${kurum}</b>\n` +
         `💼 <b>Pozisyon:</b> ${pozisyon}\n` +
         `👥 <b>Kontenjan:</b> <b>${kontenjan}</b>\n\n` +
         `🎯 <b>KPSS Şartı:</b> ${kpss}\n` +
         `${yds.statusHtml}\n` +
         `${yas}\n` +
         `📅 <b>Yayın Tarihi:</b> ${escapeHtml(yayinTarihi)}\n` +
         `⏳ <b>Son Başvuru:</b> <b>${basvuruTarihleri}</b>\n` +
         `📍 <b>Başvuru Kanalı:</b> ${basvuruYeri}\n` +
         `${hatirlaticiHtml}` +
         `🌐 <b>Kaynak:</b> ${escapeHtml(job.source)}\n` +
         (job.link ? `🔗 <b>Resmî Belge:</b> <a href="${job.link}">${job.link.endsWith('.pdf') ? '📄 Resmî PDF İlan Belgesi' : '🌐 Resmî İlan Sayfası'}</a>\n` : '') +
         `${aciklama}${notlar}\n`;
}

function buildJobDetailButtons(job, chatId = null) {
  const keyboard = [];
  const isPdf = job.link && job.link.endsWith('.pdf');
  const label = isPdf ? '📄 Resmî PDF Belgesini Aç' : '🌐 Resmî İlana / Başvuruya Git';

  if (job.link) {
    keyboard.push([{ text: label, url: job.link }]);
  }

  const shortId = job.shortId || storage.getShortId(job.id);
  const isReminded = chatId ? storage.hasReminder(chatId, job.id) : false;

  if (isReminded) {
    keyboard.push([{ text: '🔕 Hatırlatıcıyı Kapat', callback_data: `unremind_${shortId}` }]);
  } else {
    keyboard.push([{ text: '🔔 Başvuru Hatırlatıcısı Kur', callback_data: `remind_${shortId}` }]);
  }

  keyboard.push([{ text: '🔙 İlan Listesine Dön', callback_data: 'action_list_all' }]);
  return Markup.inlineKeyboard(keyboard);
}

function buildJobsListMenu(jobs, filterType = 'all') {
  let filtered = jobs;

  if (filterType === 'noyds') {
    filtered = jobs.filter(j => !getYdsStatusInfo(j.aiResult).isYdsRequired);
  } else if (filterType === 'withyds') {
    filtered = jobs.filter(j => getYdsStatusInfo(j.aiResult).isYdsRequired);
  }

  const total = jobs.length;
  const noYdsCount = jobs.filter(j => !getYdsStatusInfo(j.aiResult).isYdsRequired).length;

  let headerText = `📋 <b>GÜNCEL ELEKTRİK-ELEKTRONİK KAMU İLANLARI</b>\n\n`;
  headerText += `Şu anda sistemde <b>${total}</b> aktif ilan var (🟢 <b>${noYdsCount}</b> YDS Şartsız).\n\n`;
  headerText += `İncelemek istediğiniz ilanın butonuna dokununuz:\n`;

  const inlineKeyboard = [];

  inlineKeyboard.push([
    { text: filterType === 'all' ? '🔘 Tümü (' + total + ')' : '⚪ Tümü (' + total + ')', callback_data: 'filter_all' },
    { text: filterType === 'noyds' ? '🔘 🟢 YDS Yok (' + noYdsCount + ')' : '⚪ 🟢 YDS Yok (' + noYdsCount + ')', callback_data: 'filter_noyds' },
    { text: filterType === 'withyds' ? '🔘 🟡 YDS Var' : '⚪ 🟡 YDS Var', callback_data: 'filter_withyds' }
  ]);

  if (filtered.length === 0) {
    headerText += `\n<i>Bu filtreye uygun ilan bulunamadı.</i>`;
  } else {
    filtered.slice(0, 15).forEach((job, idx) => {
      const ai = job.aiResult || {};
      const kurumFull = (ai.kurumAdi || job.kurumAdi || job.title).replace(/^\s*\d{1,2}[:.]\d{2}\s*/, '').trim();
      const kurum = kurumFull.length > 18 ? kurumFull.slice(0, 17) + '…' : kurumFull;
      const poz = (ai.pozisyonAdi || 'Mühendis').slice(0, 16);
      const yds = getYdsStatusInfo(ai);
      const shortId = job.shortId || storage.getShortId(job.id);

      const btnText = `${idx + 1}. [${yds.badge.split(' ')[0]}] ${kurum} - ${poz}`;
      inlineKeyboard.push([{ text: btnText, callback_data: `job_${shortId}` }]);
    });
  }

  inlineKeyboard.push([
    { text: '🔄 İlanları Yenile / Tara', callback_data: 'action_refresh_scan' },
    { text: '🔔 Hatırlatıcılarım', callback_data: 'action_my_reminders' }
  ]);

  return { text: headerText, keyboard: Markup.inlineKeyboard(inlineKeyboard) };
}

const mainMenu = Markup.keyboard([
  ['📋 İlan Listesi', '🟢 YDS Şartsızlar'],
  ['🔔 Hatırlatıcılarım', '🔄 Şimdi Tara'],
  ['⚙️ Bot Durumu', '❓ Yardım']
]).resize();

async function triggerCloudScan() {
  try {
    const pat = process.env.GITHUB_PAT || process.env.GH_TOKEN;
    if (pat) {
      await fetch('https://api.github.com/repos/paticix2tr-afk/elektrik-kamu-ilan-botu/actions/workflows/scheduled-bot.yml/dispatches', {
        method: 'POST',
        headers: {
          'Authorization': `token ${pat}`,
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'TelegramBot'
        },
        body: JSON.stringify({ ref: 'main' })
      });
    }
  } catch (err) {}
}

async function executeScanAndNotify(bot) {
  const token = config.telegram.token;
  await storage.syncRemoteDatabase();

  const rawJobs = [];
  const kk = await scrapeKariyerKapisi();
  const kamu = await scrapeKamuilan();
  const mem = await scrapeMemurlarNet();
  const rg = await scrapeResmiGazete(3);
  rawJobs.push(...kk, ...kamu, ...mem, ...rg);

  const newlyMatchedJobs = [];
  for (const job of rawJobs) {
    const db = storage.loadDatabase();
    const existing = db.ilanlar.find(i => i.id === job.id);
    let processed = existing;

    if (!existing || !existing.aiResult) {
      const aiResult = await evaluateJob(job.title, job.content, job.source, job.kurumAdi);
      processed = {
        ...job,
        kurumAdi: aiResult.kurumAdi || job.kurumAdi,
        aiResult,
        isSuitable: aiResult.uygunMu,
        notifiedTelegram: false
      };
      storage.addOrUpdateIlan(processed);
      await new Promise(r => setTimeout(r, 200));
    }

    if (processed && processed.isSuitable) {
      newlyMatchedJobs.push(processed);
    }
  }

  const allSuitable = storage.getSuitableJobs();
  saveReports(allSuitable, rawJobs.length);
  return newlyMatchedJobs;
}

function initBotHandlers(bot) {
  // /start
  bot.start(async (ctx) => {
    const chatId = ctx.chat.id.toString();
    storage.addSubscriber(chatId);
    await storage.syncRemoteDatabase();

    const welcomeMsg = `👋 <b>Merhaba ${escapeHtml(ctx.from?.first_name || 'Mühendis')}!</b>\n\n` +
      `⚡ <b>Elektrik-Elektronik Mühendisliği Kamu İlanları Takip Botu</b>na hoş geldiniz.\n\n` +
      `🔍 Bot; <b>Kariyer Kapısı, Kamuilan SBB, Memurlar.net ve Resmî Gazete</b>yi 24 saat tarayarak yapay zeka ile sadece size uygun ilanları filtreler.\n\n` +
      `Aşağıdaki menüden tüm ilanları listeleyebilir, YDS şartsız olanları filtreleyebilir veya son başvuru tarihi için hatırlatıcı kurabilirsiniz.`;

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

  // Hatırlatıcılarım
  bot.hears(['🔔 Hatırlatıcılarım', '/hatirlaticilar'], async (ctx) => {
    const chatId = ctx.chat.id.toString();
    const reminders = storage.getUserReminders(chatId);

    if (reminders.length === 0) {
      return ctx.replyWithHTML(
        '🔔 <b>Kayıtlı Aktif Hatırlatıcınız Yok</b>\n\n' +
        'İlan detayındaki <b>"🔔 Başvuru Hatırlatıcısı Kur"</b> butonuna basarak başvuru sürecini kaçırmamak için hatırlatma ekleyebilirsiniz.',
        mainMenu
      );
    }

    let text = `🔔 <b>AKTİF BAŞVURU HATIRLATICILARINIZ (${reminders.length})</b>\n\n`;
    const buttons = [];

    reminders.forEach((r, idx) => {
      text += `${idx + 1}. 🏛️ <b>${escapeHtml(r.kurumAdi)}</b>\n`;
      text += `   💼 ${escapeHtml(r.pozisyonAdi || 'Mühendis')}\n`;
      text += `   ⏳ Son Başvuru: <b>${escapeHtml(r.endDate || r.basvuruTarihleri)}</b>\n\n`;

      const shortId = r.shortId || storage.getShortId(r.jobId || r.id);
      buttons.push([
        { text: `✅ Başvurdum: ${r.kurumAdi.slice(0, 15)}`, callback_data: `applied_${shortId}` },
        { text: `🔕 Kapat`, callback_data: `unremind_${shortId}` }
      ]);
    });

    buttons.push([{ text: '🔙 İlan Listesine Dön', callback_data: 'action_list_all' }]);
    await ctx.replyWithHTML(text, Markup.inlineKeyboard(buttons));
  });

  // Şimdi Tara
  bot.hears(['🔄 Şimdi Tara', '🔄 Tara', '/tara', '/scan'], async (ctx) => {
    await ctx.replyWithHTML('⏳ <b>Kamu ilan kaynakları taranıyor ve yapay zeka ile analiz ediliyor...</b>\nLütfen bekleyiniz.');
    triggerCloudScan().catch(() => {});
    try {
      const newMatched = await executeScanAndNotify(bot);
      const allSuitable = storage.getSuitableJobs();
      const newInfo = newMatched.length > 0 ? ` (<b>${newMatched.length}</b> yeni ilan)` : ' (yeni ilan yok)';
      await ctx.replyWithHTML(`🎉 <b>Tarama Tamamlandı!</b> Toplam <b>${allSuitable.length}</b> aktif EEM ilanı mevcut${newInfo}.`);
      const menu = buildJobsListMenu(allSuitable, 'all');
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    } catch (e) {
      await ctx.replyWithHTML(`⚠️ Tarama sırasında hata oluştu: ${e.message}`);
    }
  });

  // Filtre callback'leri
  bot.action('filter_all', async (ctx) => {
    await ctx.answerCbQuery();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'all');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {}
  });

  bot.action('filter_noyds', async (ctx) => {
    await ctx.answerCbQuery();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'noyds');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {}
  });

  bot.action('filter_withyds', async (ctx) => {
    await ctx.answerCbQuery();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'withyds');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {}
  });

  // İlan Detay Callback
  bot.action(/^job_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    await ctx.answerCbQuery();
    const job = storage.findJob(jobIdentifier);

    if (!job) {
      return ctx.replyWithHTML('❌ İlan bulunamadı veya süresi dolmuş olabilir.');
    }

    const detailText = formatJobDetail(job, ctx.chat.id);
    const detailButtons = buildJobDetailButtons(job, ctx.chat.id);

    try {
      await ctx.editMessageText(detailText, { parse_mode: 'HTML', ...detailButtons, disable_web_page_preview: true });
    } catch (e) {
      await ctx.replyWithHTML(detailText, { ...detailButtons, disable_web_page_preview: true });
    }
  });

  // Hatırlatıcı Kur
  bot.action(/^remind_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    const job = storage.findJob(jobIdentifier);

    if (!job) {
      await ctx.answerCbQuery('❌ İlan bulunamadı.');
      return;
    }

    storage.addReminder(ctx.chat.id, job);
    await ctx.answerCbQuery('🔔 Başvuru hatırlatıcısı kuruldu!');

    const detailText = formatJobDetail(job, ctx.chat.id);
    const detailButtons = buildJobDetailButtons(job, ctx.chat.id);

    try {
      await ctx.editMessageText(detailText, { parse_mode: 'HTML', ...detailButtons, disable_web_page_preview: true });
    } catch (e) {}
  });

  // Hatırlatıcı Kapat
  bot.action(/^unremind_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    storage.removeReminder(ctx.chat.id, jobIdentifier);
    await ctx.answerCbQuery('🔕 Hatırlatıcı kapatıldı.');

    const job = storage.findJob(jobIdentifier);
    if (job) {
      const detailText = formatJobDetail(job, ctx.chat.id);
      const detailButtons = buildJobDetailButtons(job, ctx.chat.id);
      try {
        await ctx.editMessageText(detailText, { parse_mode: 'HTML', ...detailButtons, disable_web_page_preview: true });
      } catch (e) {}
    } else {
      const suitable = storage.getSuitableJobs();
      const menu = buildJobsListMenu(suitable, 'all');
      try {
        await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
      } catch (e) {}
    }
  });

  // Başvurdum Butonu
  bot.action(/^applied_(.+)$/, async (ctx) => {
    const identifier = ctx.match[1];
    storage.markReminderApplied(identifier);
    await ctx.answerCbQuery('🎉 Tebrikler! Başvurunuz kaydedildi.');
    await ctx.replyWithHTML('🎉 <b>Tebrikler!</b> Başvurunuz başarıyla kaydedildi ve bu ilanın günlük hatırlatıcıları kapatıldı. Sınav/mülakat sürecinde başarılar dileriz!');
  });

  // Yenile / Tara Butonu
  bot.action('action_refresh_scan', async (ctx) => {
    await ctx.answerCbQuery('🔄 İlanlar güncelleniyor...');
    triggerCloudScan().catch(() => {});
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'all');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  bot.action(['action_list_all', 'action_open_filter'], async (ctx) => {
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'all');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  // /durum
  bot.hears(['⚙️ Bot Durumu', '⚙️ Durum', '/durum'], async (ctx) => {
    const db = storage.loadDatabase();
    const suitable = storage.getSuitableJobs();
    const subscribers = storage.getSubscribers();

    const statusMsg = `⚙️ <b>SİSTEM VE BOT DURUMU</b>\n\n` +
      `🤖 <b>AI Modeli:</b> ${config.ai.provider.toUpperCase()} (${config.ai.geminiModel || 'gemini-3.5-flash-lite'})\n` +
      `👥 <b>Kayıtlı Abone Sayısı:</b> ${subscribers.length}\n` +
      `📊 <b>Veritabanındaki Toplam İlan:</b> ${db.ilanlar?.length || 0}\n` +
      `🎯 <b>EEM Kesin Uygun İlan:</b> ${suitable.length}\n` +
      `⏱️ <b>Otomatik Tarama:</b> Aktif (2 Saatte Bir)\n` +
      `🕒 <b>Son Güncelleme:</b> ${db.lastRun ? new Date(db.lastRun).toLocaleString('tr-TR') : 'Güncel'}\n`;

    await ctx.replyWithHTML(statusMsg, mainMenu);
  });

  // /yardim
  bot.hears(['❓ Yardım', '/yardim', '/help'], async (ctx) => {
    const helpMsg = `📖 <b>ELEKTRİK-ELEKTRONİK KAMU İLAN BOTU REHBERİ</b>\n\n` +
      `Bu bot resmî kamu kurumlarını 24 saat otomatik takip eder.\n\n` +
      `🔹 <b>Nasıl Kullanılır?</b>\n` +
      `• <b>📋 İlan Listesi:</b> Güncel ilan listesini butonlar halinde getirir.\n` +
      `• Butonlara tıklayarak istediğiniz ilanın <b>KPSS şartı, YDS aranıyor/aranmıyor durumu ve son başvuru tarihini</b> görebilirsiniz.\n` +
      `• İlan detayındaki <b>🔔 Hatırlatıcı Kur</b> butonuyla son başvuru yaklaşınca bildirim alabilirsiniz.\n` +
      `• <b>🟢 YDS Şartsızlar</b> butonuna basarak sadece yabancı dil istemeyen ilanları görebilirsiniz.\n\n` +
      `ℹ️ Yeni bir ilan yayımlandığında bot size otomatik bildirim atacaktır.`;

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
