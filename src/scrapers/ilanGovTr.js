const https = require('https');
const cheerio = require('cheerio');
const storage = require('../storage');

const BASE_URL = 'https://www.ilan.gov.tr';
const API_URL = 'https://www.ilan.gov.tr/api/api/services/app/Ad/AdsByFilter';
const DETAIL_API_URL = 'https://www.ilan.gov.tr/api/api/services/app/AdDetail/GetAdDetail';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'X-Request-Origin': 'IGT-UI',
  'X-Requested-With': 'XMLHttpRequest',
  'Accept': 'application/json, text/plain, */*',
  'Content-Type': 'application/json'
};

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

function requestJson(url, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request(url, {
      method,
      headers: {
        ...HEADERS,
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {})
      }
    }, res => {
      let chunks = '';
      res.on('data', c => chunks += c);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(chunks) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: chunks });
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error('İlan.gov.tr istek zaman aşımı (15s)'));
    });
    if (data) req.write(data);
    req.end();
  });
}

/**
 * İlan.gov.tr Kamu Personel Alım ve Sınavları Tarayıcısı
 */
async function scrapeIlanGovTr() {
  console.log('\n📡 [İlan.gov.tr] Kamu personel alım ilanları taranıyor...');
  const results = [];
  const seenIds = new Set();

  try {
    // ats: ["5"] => PERSONEL ALIMI (Kamu personeli, 4/B, akademik kadro vs.)
    const payload = {
      keys: { ats: ['5'] },
      skipCount: 0,
      maxResultCount: 60
    };

    const res = await requestJson(API_URL, 'POST', payload);
    if (res.status !== 200 || !res.body?.result?.ads) {
      console.warn(`[İlan.gov.tr] İlan listesi alınamadı: HTTP ${res.status}`);
      return results;
    }

    const ads = res.body.result.ads;
    console.log(`ℹ️ [İlan.gov.tr] Toplam ${ads.length} aktif personel ilanı listelendi.`);

    for (const item of ads) {
      const id = `ilangov_${item.id}`;
      const title = item.title ? item.title.trim() : '';
      const kurumAdi = item.advertiserName || 'Kamu Kurumu';
      const link = item.urlStr ? (item.urlStr.startsWith('http') ? item.urlStr : `${BASE_URL}${item.urlStr}`) : `${BASE_URL}/ilan/${item.id}`;
      
      let dateText = '';
      if (item.publishStartDate) {
        dateText = item.publishStartDate.slice(0, 10);
      }
      if (Array.isArray(item.adTypeFilters)) {
        const rgDate = item.adTypeFilters.find(f => f.key && f.key.includes('Yayım Tarihi'));
        if (rgDate && rgDate.value) dateText = rgDate.value;
      }

      if (seenIds.has(id)) continue;
      seenIds.add(id);

      if (storage.isAlreadyProcessed(id, title)) {
        continue;
      }

      const lowerTitle = toTrLower(title);
      const lowerKurum = toTrLower(kurumAdi);

      // İlgisiz açık alanları ön filtrele, KİT ve genel alımların detayını MUTLAKA çek
      const hasEngineeringOr4001Title = /(mühendis|elektrik|elektronik|haberleşme|teknik|bilişim|programcı|çözümleyici|ar-ge|uzman|denetçi|kontrolör|4001|tüm lisans|herhangi bir lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|pomem)/.test(lowerTitle);
      const isKitInstitution = /(tpao|botaş|teiaş|eüaş|tcdd|türasaş|türksat|eti maden|dhmi|dhmı|asfat|mke|dsi|karayolları)/.test(lowerTitle) ||
                               /(tpao|botaş|teiaş|eüaş|tcdd|türasaş|türksat|eti maden|dhmi|dhmı|asfat|mke|dsi|karayolları)/.test(lowerKurum);

      const shouldFetchDetail = hasEngineeringOr4001Title || 
                                isKitInstitution || 
                                lowerTitle.includes('personel') || 
                                lowerTitle.includes('memur') || 
                                lowerTitle.includes('sözleşmeli') ||
                                lowerTitle.includes('işçi') ||
                                lowerTitle.includes('alım') ||
                                lowerTitle.includes('surekli') ||
                                lowerTitle.includes('sürekli');
      
      let detailContent = '';
      if (shouldFetchDetail) {
        // Detay metnini çek
        try {
          const detailRes = await requestJson(`${DETAIL_API_URL}?id=${item.id}`);
          if (detailRes.status === 200 && detailRes.body?.result) {
            const rawContent = detailRes.body.result.content || '';
            const $ = cheerio.load(rawContent);
            detailContent = $.text().replace(/\s+/g, ' ').trim();
          }
        } catch (detailErr) {
          // Detay çekilemezse başlıkla devam et
        }
      }

      const fullContent = `KURUM: ${kurumAdi}\nBAŞLIK: ${title}\nŞEHİR: ${item.addressCityName || ''}\nTARİH: ${dateText}\nLİNK: ${link}\nİÇERİK:\n${detailContent.slice(0, 4000)}`;
      const lowerFull = toTrLower(fullContent);

      const hasEngineeringOr4001 = /(mühendis|elektrik|elektronik|haberleşme|teknik|bilişim|programcı|çözümleyici|ar-ge|uzman yardımcısı|kontrolör|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|pomem)/.test(lowerTitle) ||
                                   /(elektrik|elektronik|haberleşme|mühendisliği|mühendis|4001|tüm lisans|herhangi bir lisans)/.test(lowerFull) ||
                                   (isKitInstitution && /(mühendis|teknik|personel)/.test(lowerFull));

      if (!hasEngineeringOr4001) {
        storage.addOrUpdateIlan({
          id: id,
          source: 'İlan.gov.tr Kamu',
          kurumAdi: kurumAdi,
          title: title,
          link: link,
          date: dateText,
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlan içeriğinde EEM veya Tüm Lisans (4001) kadrosu yer almamaktadır.', kurumAdi: kurumAdi }
        });
        continue;
      }

      results.push({
        id: id,
        source: 'İlan.gov.tr Kamu',
        kurumAdi: kurumAdi,
        title: title,
        link: link,
        date: dateText,
        content: fullContent
      });

      await new Promise(r => setTimeout(r, 100));
    }
  } catch (err) {
    console.error('İlan.gov.tr Tarama Hatası:', err.message);
  }

  console.log(`✅ [İlan.gov.tr] Tarama tamamlandı. Analiz edilecek ilan sayısı: ${results.length}`);
  return results;
}

module.exports = { scrapeIlanGovTr };
