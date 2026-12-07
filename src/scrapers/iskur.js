const https = require('https');
const crypto = require('crypto');
const cheerio = require('cheerio');
const storage = require('../storage');

const BASE_URL = 'https://www.iskur.gov.tr';
const LIST_URL = 'https://www.iskur.gov.tr/ilanlar/kamu-memur-alim-ilanlari/';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Referer': 'https://www.iskur.gov.tr/'
};

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

function fetchHtml(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: HEADERS }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({ status: res.statusCode, html: data }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error('İŞKUR istek zaman aşımı (15s)'));
    });
  });
}

/**
 * İŞKUR Kamu Memur Alım İlanları Tarayıcısı
 */
async function scrapeIskur() {
  console.log('\n📡 [İŞKUR Kamu] Aktif kamu memur alım ilanları taranıyor...');
  const results = [];
  const seenIds = new Set();

  try {
    const mainRes = await fetchHtml(LIST_URL);
    if (mainRes.status !== 200 || !mainRes.html) {
      console.warn(`[İŞKUR Kamu] Ana sayfa açılamadı: HTTP ${mainRes.status}`);
      return results;
    }

    const $ = cheerio.load(mainRes.html);
    const activeCities = [];

    $('#city-dropdown option').each((_, el) => {
      const text = $(el).text().trim();
      const val = $(el).attr('value') || $(el).attr('data-id');
      const match = text.match(/\((\d+)\)/);
      if (match && parseInt(match[1], 10) > 0) {
        const cityName = text.replace(/\s*\(\d+\)/, '').trim();
        activeCities.push({ id: val || cityName, name: cityName, count: parseInt(match[1], 10) });
      }
    });

    console.log(`ℹ️ [İŞKUR Kamu] ${activeCities.length} ilde aktif kamu ilanı tespit edildi.`);

    // Aktif illeri sırayla tara
    for (const city of activeCities) {
      try {
        const cityUrl = `${LIST_URL}?idId=${encodeURIComponent(city.id)}&il=${encodeURIComponent(city.name)}`;
        const cityRes = await fetchHtml(cityUrl);
        if (cityRes.status !== 200) continue;

        const $city = cheerio.load(cityRes.html);

        $city('.clickable-row').each((_, row) => {
          const $row = $city(row);
          const cols = $row.find('td');
          const dateText = cols.eq(0).text().trim();
          const title = cols.eq(1).text().trim();
          const fileUrl = $row.attr('data-file-url');
          const link = fileUrl ? (fileUrl.startsWith('http') ? fileUrl : `${BASE_URL}${fileUrl}`) : cityUrl;

          if (!title) return;

          const hash = crypto.createHash('md5').update(title + link).digest('hex').slice(0, 12);
          const id = `iskur_${hash}`;

          if (seenIds.has(id)) return;
          seenIds.add(id);

          if (storage.isAlreadyProcessed(id, title)) {
            return;
          }

          // Kurum adını başlıktan çıkar veya ayıkla
          let kurumAdi = city.name;
          const matchKurum = title.match(/^([^–\-]+?)(?:\s+(?:Personel|Memur|Sözleşmeli|Mühendis|İşçi|Sınav|Alım))/i);
          if (matchKurum) {
            kurumAdi = matchKurum[1].trim();
          }

          const fullContent = `KURUM: ${kurumAdi}\nİL: ${city.name}\nBAŞLIK: ${title}\nSON BAŞVURU: ${dateText}\nRESMİ BELGE: ${link}\nKAYNAK: İŞKUR Kamu Memur Alım İlanları`;

          const lowerTitle = toTrLower(title);
          const lowerContent = toTrLower(fullContent);

          const hasEngineeringOr4001 = /(mühendis|elektrik|elektronik|haberleşme|teknik|bilişim|programcı|çözümleyici|ar-ge|uzman yardımcısı|kontrolör|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|pomem)/.test(lowerTitle) ||
                                       /(elektrik|elektronik|haberleşme|mühendisliği|mühendis|4001|tüm lisans|herhangi bir lisans)/.test(lowerContent);

          if (!hasEngineeringOr4001) {
            storage.addOrUpdateIlan({
              id: id,
              source: 'İŞKUR Kamu',
              kurumAdi: kurumAdi,
              title: title,
              link: link,
              date: dateText,
              isSuitable: false,
              aiResult: { uygunMu: false, uygunlukNedeni: 'İlan başlığında EEM veya Tüm Lisans (4001) unvanı yer almamaktadır.', kurumAdi: kurumAdi }
            });
            return;
          }

          results.push({
            id: id,
            source: 'İŞKUR Kamu',
            kurumAdi: kurumAdi,
            title: title,
            link: link,
            date: dateText,
            content: fullContent
          });
        });

        // Sunucuyu yormamak için kısa bekleme
        await new Promise(r => setTimeout(r, 150));
      } catch (cityErr) {
        console.warn(`[İŞKUR Kamu] İl tarama hatası (${city.name}):`, cityErr.message);
      }
    }
  } catch (err) {
    console.error('İŞKUR Kamu Tarama Hatası:', err.message);
  }

  console.log(`✅ [İŞKUR Kamu] Tarama tamamlandı. Analiz edilecek ilan sayısı: ${results.length}`);
  return results;
}

module.exports = { scrapeIskur };
