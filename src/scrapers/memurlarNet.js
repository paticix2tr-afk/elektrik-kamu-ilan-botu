const cheerio = require('cheerio');
const iconv = require('iconv-lite');
const config = require('../config');
const storage = require('../storage');

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

async function scrapeMemurlarNet() {
  console.log('\n📡 [Memurlar.net] İlanlar taranıyor...');
  const results = [];

  try {
    const res = await fetch('https://ilan.memurlar.net/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    const arrayBuf = await res.arrayBuffer();
    const html = iconv.decode(Buffer.from(arrayBuf), 'windows-1254');
    const $ = cheerio.load(html);

    const candidates = [];
    $('a[href^="/ilan/"]').each((_, el) => {
      const href = $(el).attr('href');
      const title = $(el).text().trim();

      if (href && title && !candidates.some(c => c.href === href)) {
        candidates.push({
          href: 'https://ilan.memurlar.net' + href,
          title: title
        });
      }
    });

    console.log(`ℹ️ [Memurlar.net] Toplam ${candidates.length} aktif ilan listelendi.`);

    // 1. Daha önce taranmış olanları doğrudan atla
    const newCandidates = candidates.filter(item => {
      const id = 'memurlar_' + item.href.split('/').pop().replace('.html', '');
      return !storage.isAlreadyProcessed(id, item.title);
    });

    console.log(`🔍 [Memurlar.net] İncelenecek YENİ ilan sayısı: ${newCandidates.length}`);

    // Hariç tutulacak unvanlar (temizlik, şoför, aşçı, işçi vb.)
    const excludePatterns = /(temizlik|güvenlik görevlisi|aşçı|şoför|garson|hasta bakıcı|bahçıvan|beden işçisi|bulaşıkçı|zabıta|itfaiye eri|işçi alacak)/;

    for (const item of newCandidates) {
      const id = 'memurlar_' + item.href.split('/').pop().replace('.html', '');
      const titleLower = toTrLower(item.title);

      // Bariz alakasız unvanlar (işçi, temizlik, şoför vs.)
      if (excludePatterns.test(titleLower)) {
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'Mühendislik alanı dışındaki unvan (temizlik/şoför/işçi vb.).' }
        });
        continue;
      }

      let content = item.title;
      try {
        const detailRes = await fetch(item.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }
        });

        if (detailRes.ok) {
          const detailBuf = await detailRes.arrayBuffer();
          const detailHtml = iconv.decode(Buffer.from(detailBuf), 'windows-1254');
          const $d = cheerio.load(detailHtml);
          const articleText = $d('article').text().replace(/\s+/g, ' ').trim();
          if (articleText) {
            content = `${item.title}\n\n${articleText}`;
          }
        }
      } catch (err) {
        // Hata durumunda başlıkla devam et
      }

      // Metinde teknik/mühendislik/elektrik anahtar kelimesi var mı?
      const contentLower = toTrLower(content);
      const hasKeywords = /(elektrik|elektronik|haberleşme|mühendis|uzman|bilişim|teknik|araştırma görevlisi|öğretim görevlisi)/.test(contentLower);

      if (!hasKeywords) {
        // Tamamen alakasız kadroları (sağlık, tıp, hukuk, ilahiyat vb.) kaydet ve yapay zekayı yorma
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlan metninde elektrik veya mühendislik kadrosu bulunmamaktadır.' }
        });
        continue;
      }

      results.push({
        id: id,
        source: 'Memurlar.Net (ilan.memurlar.net)',
        title: item.title,
        link: item.href,
        date: 'İlan detayında',
        content: content
      });
    }

  } catch (err) {
    console.error('Memurlar.net scraping hatası:', err.message);
  }

  console.log(`✅ [Memurlar.net] Değerlendirilmeye hazır ${results.length} YENİ ilan metni hazırlandı.`);
  return results;
}

module.exports = { scrapeMemurlarNet };
