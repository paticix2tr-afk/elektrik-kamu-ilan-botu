const cheerio = require('cheerio');
const pdf = require('pdf-parse');
const config = require('../config');

async function scrapeKamuilan() {
  console.log('\n📡 [Kamuilan SBB] İlanlar taranıyor...');
  const results = [];

  try {
    const homeRes = await fetch('https://kamuilan.sbb.gov.tr/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    const rawCookie = homeRes.headers.get('set-cookie');
    const sessionCookie = rawCookie ? rawCookie.split(';')[0] : '';
    const html = await homeRes.text();
    const $ = cheerio.load(html);

    const candidates = [];
    $('a[href*="ilanDetay.aspx"]').each((_, el) => {
      const rawHref = $(el).attr('href');
      const title = $(el).text().replace(/\s+/g, ' ').trim();

      if (rawHref && title) {
        const fullUrl = new URL(rawHref, 'https://kamuilan.sbb.gov.tr/').href;
        if (!candidates.some(c => c.url === fullUrl)) {
          candidates.push({ url: fullUrl, title });
        }
      }
    });

    console.log(`ℹ️ [Kamuilan SBB] Toplam ${candidates.length} aktif ilan listelendi.`);

    // Ön eleme: Başlıkta aranan meslek veya genel mühendislik unvanı var mı?
    const filtered = candidates.filter(item => {
      const t = item.title.toLowerCase();
      const isExcluded = config.excludeKeywords.some(k => t.includes(k));
      const isPotential = config.keywords.some(k => t.includes(k)) ||
                          config.broadKeywords.some(k => t.includes(k));
      return !isExcluded && isPotential;
    });

    console.log(`🔍 [Kamuilan SBB] Ön elemeyi geçen ${filtered.length} ilan detaylı inceleniyor (PDF'ler taranıyor)...`);

    // İlk 15 potansiyel ilanın resmi PDF kılavuzunu indirip metnini çıkar
    const targetSlice = filtered.slice(0, 15);
    for (const item of targetSlice) {
      let content = item.title;
      try {
        const pdfRes = await fetch(item.url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Referer': 'https://kamuilan.sbb.gov.tr/',
            'Cookie': sessionCookie
          }
        });

        if (pdfRes.ok) {
          const buf = Buffer.from(await pdfRes.arrayBuffer());
          // PDF olup olmadığını kontrol et
          if (buf.slice(0, 5).toString().startsWith('%PDF')) {
            const pdfData = await pdf(buf);
            content = `${item.title}\n\n${pdfData.text.replace(/\s+/g, ' ').trim()}`;
          }
        }
      } catch (pdfErr) {
        // PDF okunamazsa başlık ile devam et
      }

      const id = 'kamu_' + Buffer.from(item.url).toString('base64').slice(-30);
      results.push({
        id: id,
        source: 'Kamuilan (sbb.gov.tr)',
        title: item.title,
        link: item.url,
        date: 'İlan detayında',
        content: content
      });
    }

  } catch (err) {
    console.error('Kamuilan scraping hatası:', err.message);
  }

  console.log(`✅ [Kamuilan SBB] Değerlendirilmeye hazır ${results.length} ilan metni hazırlandı.`);
  return results;
}

module.exports = { scrapeKamuilan };
