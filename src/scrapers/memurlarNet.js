const cheerio = require('cheerio');
const iconv = require('iconv-lite');
const config = require('../config');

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

    // Ön eleme
    const filtered = candidates.filter(item => {
      const t = item.title.toLowerCase();
      const isExcluded = config.excludeKeywords.some(k => t.includes(k));
      const isPotential = config.keywords.some(k => t.includes(k)) ||
                          config.broadKeywords.some(k => t.includes(k));
      return !isExcluded && isPotential;
    });

    console.log(`🔍 [Memurlar.net] Ön elemeyi geçen ${filtered.length} ilan detaylı taranıyor...`);

    // Potansiyel ilanların detay sayfalarını çekip tam metni al
    for (const item of filtered.slice(0, 10)) {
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

      const id = 'memurlar_' + item.href.split('/').pop().replace('.html', '');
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

  console.log(`✅ [Memurlar.net] Değerlendirilmeye hazır ${results.length} ilan metni hazırlandı.`);
  return results;
}

module.exports = { scrapeMemurlarNet };
