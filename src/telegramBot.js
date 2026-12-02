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
  const kurum = escapeHtml(ai.kurumAdi || job.title);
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
    keyboard.push([Markup.button.url(label, job.link)]);
  }

  const shortId = job.shortId || storage.getShortId(job.id);
  const isReminded = chatId ? storage.hasReminder(chatId, shortId) : false;
  const remindLabel = isReminded ? '🔕 Hatırlatıcıyı İptal Et' : '🔔 Başvuru Hatırlatıcısı Kur';
  const remindAction = isReminded ? `unremind_${shortId}` : `remind_${shortId}`;
  keyboard.push([Markup.button.callback(remindLabel, remindAction)]);

  keyboard.push([Markup.button.callback('🔙 İlan Listesine Dön', 'action_back_to_list')]);

  return Markup.inlineKeyboard(keyboard);
}

function buildJobsListMenu(jobs, filterType = 'all') {
  let displayJobs = jobs;
  if (filterType === 'no_yds') {
    displayJobs = jobs.filter(j => !getYdsStatusInfo(j.aiResult).isYdsRequired);
  }

  const noYdsCount = jobs.filter(j => !getYdsStatusInfo(j.aiResult).isYdsRequired).length;

  let text = `⚡ <b>GÜNCEL ELEKTRİK-ELEKTRONİK MÜHENDİSİ İLANLARI</b>\n\n`;
  if (filterType === 'no_yds') {
    text += `🟢 <b>YDS Şartsız İlanlar (${displayJobs.length} Adet)</b>\n\n`;
  } else {
    text += `📋 <b>Tüm Doğrulanmış İlanlar (${displayJobs.length} Adet)</b>\n\n`;
  }
  text += `Detayını görmek istediğiniz ilanın butonuna tıklayınız:\n`;

  const buttons = [];

  displayJobs.forEach((job, index) => {
    const ai = job.aiResult || {};
    let kurum = (ai.kurumAdi || job.title || 'Kurum')
      .replace(/T\.C\./g, '')
      .replace(/Genel Müdürlüğü/gi, 'Gn.Müd.')
      .replace(/Üniversitesi Rektörlüğü/gi, 'Üniv.')
      .replace(/Üniversitesi/gi, 'Üniv.')
      .replace(/Başkanlığı/gi, 'Bşk.')
      .trim();

    if (kurum.length > 22) kurum = kurum.slice(0, 21) + '…';
    const yds = getYdsStatusInfo(ai);
    const label = `${index + 1}. ${kurum} [${yds.badge}]`;
    const shortId = job.shortId || storage.getShortId(job.id);
    buttons.push([Markup.button.callback(label, `view_${shortId}`)]);
  });

  const bottomRow = [];
  if (filterType === 'no_yds') {
    bottomRow.push(Markup.button.callback(`📋 Tüm İlanlar (${jobs.length})`, 'list_all'));
  } else {
    bottomRow.push(Markup.button.callback(`🟢 YDS Şartsızlar (${noYdsCount})`, 'list_noyds'));
  }
  bottomRow.push(Markup.button.callback('🔄 Yenile', 'action_refresh_scan'));
  buttons.push(bottomRow);

  return {
    text,
    keyboard: Markup.inlineKeyboard(buttons)
  };
}

function formatJobMessage(job) {
  return formatJobDetail(job);
}

function buildJobButtons(job) {
  return buildJobDetailButtons(job);
}

const mainMenu = Markup.keyboard([
  ['🔄 Şimdi Tara', '📋 İlan Listesi'],
  ['⚙️ Bot Durumu', '❓ Yardım'],
  ['🗑️ Sohbeti Temizle', '🔔 Hatırlatıcılarım']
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

    // 🔔 Bekleyen günlük hatırlatıcıları kontrol et ve ilet
    try {
      const dueReminders = storage.getDueReminders();
      for (const item of dueReminders) {
        try {
          await bot.telegram.sendMessage(item.reminder.chatId, item.message, {
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: item.buttons
          });
          storage.markReminderNotifiedToday(item.reminder.id);
        } catch (e) {
          console.error('Hatırlatıcı gönderme hatası:', e.message);
        }
      }
    } catch (e) {
      console.warn('Hatırlatıcı kontrol uyarısı:', e.message);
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
        await bot.telegram.sendMessage(requestedByChatId, `✅ Tarama tamamlandı. Yeni bir ilan bulunamadı. Toplam <b>${allMatchedJobs.length} adet</b> aktif doğrulanmış uygun ilan mevcuttur.`, { parse_mode: 'HTML' });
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

const ALLOWED_ADMIN_ID = (config.telegram.adminChatId || '5204394626').toString();
const ALLOWED_USERNAMES = ['ahmet_fb', 'sulee143'];

function initBotHandlers(bot) {
  // Sadece yetkili kullanıcıya özel erişim kontrolü (Whitelist)
  bot.use(async (ctx, next) => {
    const fromId = ctx.from?.id ? ctx.from.id.toString() : '';
    const fromUsername = (ctx.from?.username || '').toLowerCase().replace(/^@/, '');

    const isAuthorized = fromId === ALLOWED_ADMIN_ID || ALLOWED_USERNAMES.includes(fromUsername);

    if (!isAuthorized) {
      console.warn(`[Yetkisiz Erişim Engellendi] ID: ${fromId}, Username: @${ctx.from?.username || 'yok'}, Ad: ${ctx.from?.first_name || 'Bilinmiyor'}`);
      if (ctx.callbackQuery) {
        return ctx.answerCbQuery('⛔ Bu bot kişiye özeldir. Erişim yetkiniz bulunmamaktadır.', { show_alert: true });
      }
      return ctx.replyWithHTML(
        '⛔ <b>ERİŞİM ENGELLENDİ</b>\n\n' +
        'Bu bot kişiye özel olarak geliştirilmiştir. Erişim yetkiniz bulunmamaktadır.'
      );
    }

    // Yetkili kullanıcıyı aboneler listesine kaydet (Böylece 2 saatte bir çıkan yeni ilan bildirimlerini de alsınlar)
    if (fromId) {
      storage.addSubscriber(fromId);
    }

    return next();
  });

  // /start
  bot.start(async (ctx) => {
    const chatId = ctx.chat.id.toString();
    storage.addSubscriber(chatId);

    const welcomeMsg = `⚡ <b>Elektrik-Elektronik Mühendisi Kamu İlanları Botuna Hoş Geldiniz!</b>\n\n` +
      `Bu bot sizin için <b>Kariyer Kapısı</b>, <b>Kamuilan SBB</b>, <b>Memurlar.net</b> ve <b>T.C. Resmî Gazete</b>'yi düzenli olarak takip eder.\n\n` +
      `🎯 <b>Özellikler:</b>\n` +
      `• Elektrik-Elektronik Mühendisliği uygunluğu <b>%100 doğrulanır</b>.\n` +
      `• <b>YDS Şartı</b> açıkça belirtilir (🟢 Aranmıyor / 🟡 Aranıyor).\n` +
      `• Resmî <b>PDF Belgelerini</b> doğrudan sohbete indirebilirsiniz.\n` +
      `• Tek tıkla sadece YDS şartsız ilanları listeleyebilirsiniz.\n\n` +
      `👇 Güncel ilanları görmek için <b>"🔄 Şimdi Tara"</b> veya <b>"📋 İlan Listesi"</b> butonuna basabilirsiniz:`;

    await ctx.replyWithHTML(welcomeMsg, mainMenu);
  });

  // /tara & Şimdi Tara
  bot.hears(['🔄 Şimdi Tara', '/tara', '/kontrol'], async (ctx) => {
    storage.addSubscriber(ctx.chat.id.toString());
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();

    // Arka planda GitHub Actions bulut tarayıcısını tetikle
    triggerCloudScan().catch(err => console.error('Cloud trigger error:', err.message));

    if (suitable.length === 0) {
      return ctx.replyWithHTML('ℹ️ Sistemde şu anda uygun ilan bulunmuyor. Yeni bir ilan açıldığında bildirim alacaksınız.', mainMenu);
    }

    const menu = buildJobsListMenu(suitable, 'all');
    await ctx.replyWithHTML(menu.text, menu.keyboard);
  });

  // /ilanlar & İlan Listesi
  bot.hears(['📋 İlan Listesi', '📋 Tüm Uygun İlanlar', '📋 Son İlanlar', '/ilanlar', '/filtre', '/filtrele'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();

    if (suitable.length === 0) {
      return ctx.replyWithHTML('ℹ️ Sistemde kayıtlı uygun ilan bulunmuyor. Kontrol etmek için <b>"🔄 Şimdi Tara"</b> butonuna basabilirsiniz.', mainMenu);
    }

    const menu = buildJobsListMenu(suitable, 'all');
    await ctx.replyWithHTML(menu.text, menu.keyboard);
  });

  // İlan Detayını Görüntüleme (Seçilen ilana tıklandığında)
  bot.action(/^view_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    const chatId = ctx.chat?.id ? ctx.chat.id.toString() : null;
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();

    const job = storage.findJob(jobIdentifier);

    if (!job) {
      return ctx.replyWithHTML('❌ İlan bulunamadı veya süresi dolmuş olabilir.');
    }

    const detailText = formatJobDetail(job, chatId);
    const keyboard = buildJobDetailButtons(job, chatId);

    try {
      await ctx.editMessageText(detailText, {
        parse_mode: 'HTML',
        ...keyboard
      });
    } catch (e) {
      await ctx.replyWithHTML(detailText, keyboard);
    }
  });

  // Hatırlatıcı Kur (Inline Buton)
  bot.action(/^remind_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    const chatId = ctx.chat?.id ? ctx.chat.id.toString() : '';
    await storage.syncRemoteDatabase();

    const job = storage.findJob(jobIdentifier);

    if (!job) {
      return ctx.answerCbQuery('❌ İlan bulunamadı.', { show_alert: true });
    }

    const rem = storage.addReminder(chatId, jobIdentifier);
    await ctx.answerCbQuery('🔔 Hatırlatıcı kuruldu! Başvuru başladığında ve son günde size bildirim gönderilecektir.', { show_alert: true });

    const detailText = formatJobDetail(job, chatId);
    const keyboard = buildJobDetailButtons(job, chatId);

    try {
      await ctx.editMessageText(detailText, {
        parse_mode: 'HTML',
        ...keyboard
      });
    } catch (e) {}
  });

  // Hatırlatıcıyı İptal Et (Inline Buton)
  bot.action(/^unremind_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    const chatId = ctx.chat?.id ? ctx.chat.id.toString() : '';
    await storage.syncRemoteDatabase();

    const job = storage.findJob(jobIdentifier);

    storage.removeReminder(chatId, jobIdentifier);
    await ctx.answerCbQuery('🔕 Bu ilan için hatırlatıcı iptal edildi.', { show_alert: true });

    if (job) {
      const detailText = formatJobDetail(job, chatId);
      const keyboard = buildJobDetailButtons(job, chatId);
      try {
        await ctx.editMessageText(detailText, {
          parse_mode: 'HTML',
          ...keyboard
        });
      } catch (e) {}
    }
  });

  // Günlük Hatırlatıcı: Başvurdum Butonu (Hatırlatıcıyı Kapat)
  bot.action(/^applied_(.+)$/, async (ctx) => {
    const reminderId = ctx.match[1];
    await ctx.answerCbQuery('🎉 Tebrikler! Başvurunuz kaydedildi. Hatırlatıcı durduruldu.', { show_alert: true });

    const rem = storage.markReminderApplied(reminderId);
    const kurum = rem ? rem.kurumAdi : 'İlan';

    try {
      await ctx.editMessageText(
        `✅ <b>BAŞVURU TAMAMLANDI</b>\n\n` +
        `🏛️ <b>${escapeHtml(kurum)}</b> ilanına başvurunuzu başarıyla tamamladığınız kaydedildi.\n\n` +
        `🎯 Sürecinizde başarılar dileriz! Bu ilan için günlük hatırlatıcılar kapatıldı.`,
        { parse_mode: 'HTML' }
      );
    } catch (e) {}
  });

  // Günlük Hatırlatıcı: Henüz Başvurmadım Butonu (Hatırlatmaya Devam Et)
  bot.action(/^notapplied_(.+)$/, async (ctx) => {
    const reminderId = ctx.match[1];
    const db = storage.loadDatabase();
    const shortId = storage.getShortId(reminderId);
    const rem = (db.reminders || []).find(r => r.id === reminderId || r.shortId === reminderId || r.shortId === shortId);
    const endDate = rem?.endDate || rem?.basvuruTarihleri || 'Son başvuru tarihine kadar';

    await ctx.answerCbQuery(
      `👍 Anlaşıldı! Fırsatı kaçırmamanız için her gün hatırlatmaya devam edeceğim.\n\n⏳ Son Başvuru: ${endDate}`,
      { show_alert: true }
    );
  });

  // Hatırlatıcı Listesinden Silme
  bot.action(/^delremind_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    const chatId = ctx.chat?.id ? ctx.chat.id.toString() : '';
    storage.removeReminder(chatId, jobIdentifier);
    await ctx.answerCbQuery('🗑️ Hatırlatıcı silindi.', { show_alert: true });

    const reminders = storage.getUserReminders(chatId);
    if (reminders.length === 0) {
      return ctx.editMessageText('🔔 <b>Kayıtlı hiçbir aktif hatırlatıcınız kalmadı.</b>', { parse_mode: 'HTML' });
    }

    let text = `🔔 <b>AKTİF BAŞVURU HATIRLATICILARINIZ (${reminders.length} Adet)</b>\n\n`;
    const buttons = [];
    reminders.forEach((r, idx) => {
      let kurum = (r.kurumAdi || 'Kurum').slice(0, 22);
      const shortId = r.shortId || storage.getShortId(r.jobId || r.id);
      text += `${idx + 1}. <b>${escapeHtml(r.kurumAdi)}</b>\n⏳ Başvuru: <b>${escapeHtml(r.basvuruTarihleri)}</b>\n\n`;
      buttons.push([
        Markup.button.callback(`🔍 ${kurum}`, `view_${shortId}`),
        Markup.button.callback('🗑️ Sil', `delremind_${shortId}`)
      ]);
    });

    try {
      await ctx.editMessageText(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
    } catch (e) {}
  });

  // 🔔 Hatırlatıcılarım Menüsü
  bot.hears(['🔔 Hatırlatıcılarım', '🔔 Hatırlatıcılar', '/hatirlatici', '/hatirlaticilar'], async (ctx) => {
    await storage.syncRemoteDatabase();
    const chatId = ctx.chat.id.toString();
    const reminders = storage.getUserReminders(chatId);

    if (reminders.length === 0) {
      return ctx.replyWithHTML(
        '🔔 <b>KAYITLI HATIRLATICINIZ BULUNMUYOR</b>\n\n' +
        'İlan listesinden herhangi bir ilanı seçip <b>"🔔 Başvuru Hatırlatıcısı Kur"</b> butonuna basarak hatırlatıcı oluşturabilirsiniz.\n\n' +
        'Tarih yaklaştığında bot size otomatik özel bildirim atacaktır.',
        mainMenu
      );
    }

    let text = `🔔 <b>AKTİF BAŞVURU HATIRLATICILARINIZ (${reminders.length} Adet)</b>\n\n` +
               `Aşağıdaki ilanlar için başvuru başlangıcında ve son başvuru gününde bildirim alacaksınız:\n\n`;

    const buttons = [];
    reminders.forEach((r, idx) => {
      let kurum = (r.kurumAdi || 'Kurum').slice(0, 22);
      const shortId = r.shortId || storage.getShortId(r.jobId || r.id);
      text += `${idx + 1}. <b>${escapeHtml(r.kurumAdi)}</b>\n` +
              `⏳ Başvuru: <b>${escapeHtml(r.basvuruTarihleri)}</b>\n\n`;
      buttons.push([
        Markup.button.callback(`🔍 ${kurum}`, `view_${shortId}`),
        Markup.button.callback('🗑️ Sil', `delremind_${shortId}`)
      ]);
    });

    await ctx.replyWithHTML(text, Markup.inlineKeyboard(buttons));
  });

  // 🗑️ Sohbeti Temizle (Temel 4 butonun altında)
  bot.hears(['🗑️ Sohbeti Temizle', '🗑️ Temizle', '/temizle', '/clear', '/sil'], async (ctx) => {
    const currentMsgId = ctx.message.message_id;
    const chatId = ctx.chat.id;

    let statusMsg = null;
    try {
      statusMsg = await ctx.reply('🧹 Sohbet ekranı temizleniyor, lütfen bekleyiniz...');
    } catch (e) {}

    // Geriye dönük son 45 mesaja kadar silmeyi dene
    for (let i = 0; i <= 45; i++) {
      const targetId = currentMsgId - i;
      try {
        await ctx.telegram.deleteMessage(chatId, targetId);
      } catch (e) {}
    }

    if (statusMsg) {
      try {
        await ctx.telegram.deleteMessage(chatId, statusMsg.message_id);
      } catch (e) {}
    }

    await ctx.replyWithHTML(
      '✨ <b>Sohbet Ekranı Temizlendi!</b>\n\n' +
      'Eski mesajlar ve buton kalabalığı sıfırlandı. Aşağıdaki menüden dilediğiniz işlemi başlatabilirsiniz:',
      mainMenu
    );
  });

  // Listeye Geri Dön
  bot.action('action_back_to_list', async (ctx) => {
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();

    if (suitable.length === 0) {
      return ctx.replyWithHTML('ℹ️ Kayıtlı uygun ilan bulunamadı.');
    }

    const menu = buildJobsListMenu(suitable, 'all');
    try {
      await ctx.editMessageText(menu.text, {
        parse_mode: 'HTML',
        ...menu.keyboard
      });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  // YDS Şartsız Filtresi
  bot.action('list_noyds', async (ctx) => {
    await ctx.answerCbQuery();
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'no_yds');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  // Tüm İlanlar
  bot.action('list_all', async (ctx) => {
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

  // Yenile / Tara Butonu
  bot.action('action_refresh_scan', async (ctx) => {
    await ctx.answerCbQuery('🔄 İlanlar güncelleniyor...');
    triggerCloudScan().catch(err => console.error('Cloud trigger error:', err.message));
    await storage.syncRemoteDatabase();
    const suitable = storage.getSuitableJobs();
    const menu = buildJobsListMenu(suitable, 'all');
    try {
      await ctx.editMessageText(menu.text, { parse_mode: 'HTML', ...menu.keyboard });
    } catch (e) {
      await ctx.replyWithHTML(menu.text, menu.keyboard);
    }
  });

  // Eski aksiyon uyumlulukları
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

  // PDF / Resmî Belge Linki
  bot.action(/^pdf_(.+)$/, async (ctx) => {
    const jobIdentifier = ctx.match[1];
    await ctx.answerCbQuery();

    const job = storage.findJob(jobIdentifier);

    if (!job || !job.link) {
      return ctx.replyWithHTML('❌ İlan bağlantısına ulaşılamadı.');
    }

    await ctx.replyWithHTML(
      `📄 <b>Resmî Belge / İlan Bağlantısı:</b>\n\n👉 <a href="${job.link}">Resmî Belgeyi Açmak İçin Tıklayınız</a>\n\n<i>Belge doğrudan resmî sunucudan tarayıcınızda açılacaktır.</i>`,
      { disable_web_page_preview: false }
    );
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
      `🔘 <b>Nasıl Kullanılır?</b>\n` +
      `• <b>🔄 Şimdi Tara / 📋 İlan Listesi:</b> Güncel ilan listesini butonlar halinde getirir.\n` +
      `• Butonlara tıklayarak istediğiniz ilanın <b>KPSS şartı, YDS aranıyor/aranmıyor durumu ve son başvuru tarihini</b> görebilirsiniz.\n` +
      `• İlan detayındaki <b>📥 PDF İndir</b> butonuyla resmî başvuru evrakını doğrudan sohbete alabilirsiniz.\n` +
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
