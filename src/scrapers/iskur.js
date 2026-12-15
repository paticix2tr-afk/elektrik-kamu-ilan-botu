const https = require('https');
const crypto = require('crypto');
const cheerio = require('cheerio');
const pdfParse = require('pdf-parse');
const storage = require('../storage');

const BASE_URL = 'https://www.iskur.gov.tr';
const SECTIONS = [
  {
    sourceName: 'İŞKUR Kamu',
    url: 'https://www.iskur.gov.tr/ilanlar/kamu-memur-alim-ilanlari/'
  },
  {
    sourceName: 'İŞKUR Kurum Dışı / Kamu İşçi',
    url: 'https://www.iskur.gov.tr/ilanlar/kurumdisi-kamu-isci-alim-ilanlari/'
  }
];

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
    req.setTimeout(10000, () => {
      req.destroy(new Error('İŞKUR istek zaman aşımı (10s)'));
    });
  });
}

/**
 * İŞKUR Kamu Memur ve Kurum Dışı / Kamu İşçi Alım İlanları Tarayıcısı
 */
async function scrapeIskur() {
  console.log('\n📡 [İŞKUR] Kamu Memur ve Kurum Dışı / KİT İlanları taranıyor...');
  const results = [];
  const seenIds = new Set();

  for (const sec of SECTIONS) {
    console.log(`\n🔍 [İŞKUR] Kategori taranıyor: ${sec.sourceName} (${sec.url})`);
    try {
      const mainRes = await fetchHtml(sec.url);
      if (mainRes.status !== 200 || !mainRes.html) {
        console.warn(`[İŞKUR] Bölüm ana sayfası açılamadı: HTTP ${mainRes.status}`);
        continue;
      }

      const $ = cheerio.load(mainRes.html);
      const activeCities = [];

      $('#city-dropdown option').each((_, el) => {
        const text = $(el).text().trim();
        const val = $(el).attr('value');
        const dataId = $(el).attr('data-id');
        const match = text.match(/\((\d+)\)/);
        if (match && parseInt(match[1], 10) > 0) {
          const cityName = text.replace(/\s*\(\d+\)/, '').trim();
          activeCities.push({ id: dataId || val || cityName, name: val || cityName, count: parseInt(match[1], 10) });
        }
      });

      console.log(`ℹ️ [${sec.sourceName}] ${activeCities.length} ilde aktif ilan tespit edildi.`);

      // Aktif illeri 5'erli paralel gruplar halinde tara (performans ve hız koruması)
      const BATCH_SIZE = 5;
      for (let i = 0; i < activeCities.length; i += BATCH_SIZE) {
        const batch = activeCities.slice(i, i + BATCH_SIZE);
        const batchPromises = batch.map(city => {
          const cityUrl = `${sec.url}?idId=${encodeURIComponent(city.id)}&il=${encodeURIComponent(city.name)}`;
          return fetchHtml(cityUrl).then(res => ({ city, cityUrl, res })).catch(err => ({ city, cityUrl, err }));
        });

        const batchResults = await Promise.allSettled(batchPromises);

        for (const item of batchResults) {
          if (item.status !== 'fulfilled' || !item.value?.res || item.value.res.status !== 200) {
            continue;
          }

          const { city, cityUrl, res } = item.value;
          const $city = cheerio.load(res.html);

          const rows = [];
          $city('.clickable-row').each((_, row) => {
            const $row = $city(row);
            const cols = $row.find('td');
            const dateText = cols.eq(0).text().trim();
            const title = cols.eq(1).text().trim();
            const fileUrl = $row.attr('data-file-url');
            const link = fileUrl ? (fileUrl.startsWith('http') ? fileUrl : `${BASE_URL}${fileUrl}`) : cityUrl;
            if (title) {
              rows.push({ dateText, title, link, fileUrl });
            }
          });

          for (const rowItem of rows) {
            const { dateText, title, link, fileUrl } = rowItem;
            const hash = crypto.createHash('md5').update(title + link).digest('hex').slice(0, 12);
            const id = `iskur_${hash}`;

            if (seenIds.has(id)) continue;
            seenIds.add(id);

            if (storage.isAlreadyProcessed(id, title)) {
              continue;
            }

            // Kurum adını başlıktan çıkar veya ayıkla
            let kurumAdi = city.name;
            const matchKurum = title.match(/^([^–\-]+?)(?:\s+(?:Personel|Memur|Sözleşmeli|Mühendis|İşçi|Sınav|Alım))/i);
            if (matchKurum) {
              kurumAdi = matchKurum[1].trim();
            } else if (title.length > 3) {
              kurumAdi = title.split(' - ')[0].trim();
            }

            const lowerTitle = toTrLower(title);

            // SYDV, Öğretmenevi, Polisevi gibi mühendislik kadrosu bulunmayan sosyal yardım ve konaklama birimlerini hızlıca işaretle (boşa PDF indirme)
            const isNonEngineeringSocial = /(sosyal yardımlaşma|sydv\b|öğretmenevi|polisevi|aşevi|köylere hizmet götürme)/i.test(lowerTitle);
            if (isNonEngineeringSocial && !/(mühendis|teknik|elektrik|elektronik)/i.test(lowerTitle)) {
              storage.addOrUpdateIlan({
                id,
                source: sec.sourceName,
                kurumAdi,
                title,
                link,
                date: dateText,
                isSuitable: false,
                aiResult: { uygunMu: false, uygunlukNedeni: 'SYDV / Sosyal yardım ve hizmet birimi (Mühendislik / Lisans EEM kadrosu dışı).', kurumAdi }
              });
              continue;
            }

            let fullContent = `KURUM: ${kurumAdi}\nİL: ${city.name}\nBAŞLIK: ${title}\nSON BAŞVURU: ${dateText}\nRESMİ BELGE: ${link}\nKAYNAK: ${sec.sourceName}`;

            // PDF metnini indirip ayıklamayı dene
            let pdfText = '';
            if (link && (link.toLowerCase().includes('.pdf') || link.includes('/medya/'))) {
              try {
                const pdfRes = await fetch(encodeURI(link), { headers: HEADERS, signal: AbortSignal.timeout(4000) });
                if (pdfRes.ok) {
                  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
                  const parsedPdf = await pdfParse(pdfBuf);
                  if (parsedPdf && parsedPdf.text) {
                    pdfText = parsedPdf.text.trim();
                    fullContent += `\n\nRESMİ İLAN METNİ (PDF):\n${pdfText.slice(0, 30000)}`;
                  }
                }
              } catch (pErr) {
                // PDF çekilemezse başlıkla devam et
              }
            }

            const lowerContent = toTrLower(fullContent);

            // 1. Önlisans / Lise kesin elemesi (Çoklu kadro korumalı):
            const hasBachelorProof = /(lisans mezun|lisans|mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakülte|kpssp3|4 yıllık|dört yıllık|4611|4619|4629|mühendis)/.test(lowerContent);
            const isOnlyAssociate = /(önlisans|ön lisans|kpssp93|meslek yüksekokul|ortaöğretim|kpssp94)/.test(lowerContent) && !hasBachelorProof;
            if (isOnlyAssociate) {
              storage.addOrUpdateIlan({
                id,
                source: sec.sourceName,
                kurumAdi,
                title,
                link,
                date: dateText,
                isSuitable: false,
                aiResult: { uygunMu: false, uygunlukNedeni: 'İlan içeriğinde yalnızca önlisans/ortaöğretim şartı yer almakta, lisans kadrosu bulunmamaktadır.', kurumAdi }
              });
              continue;
            }

            // 2. Mühendislik, Mühendislik Fakültesi veya Teyitli 4001 kontrolü:
            const hasEem = /(elektrik[-\s]?elektronik|elektrik mühendis|elektronik mühendis|haberleşme mühendis|4611|4619|4629)/.test(lowerContent) ||
                           /(elektrik|elektronik|haberleşme)/.test(lowerTitle);
            const hasFaculty = /(mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakültesi|mühendislik\s*fakülteler|elektrik[-\s]?elektronik\s*fakültesi)/.test(lowerContent);
            const hasExplicit4001 = /(4001\b|herhangi bir lisans|tüm lisans mezun|fakültelerin herhangi bir lisans|bölüm fark etmeksizin)/.test(lowerContent) ||
                                    /(zabıt k[aâ]tip|icra k[aâ]tip|yurt yönetim)/.test(lowerTitle);

            // KİT / Stratejik kamu kurumu kontrolü:
            const isKitOrEnergy = /(tpao|türkiye petrolleri|botaş|teiaş|eüaş|tcdd|türasaş|türksat|eti maden|dhmi|dhmı|asfat|mke|enerji|petrol|doğalgaz|karayolları|dsi)/.test(lowerTitle) ||
                                  /(tpao|türkiye petrolleri|botaş|teiaş|eüaş|tcdd|türasaş|eti maden|dhmi|dhmı)/.test(lowerContent);

            // Eğer ilan zabıta/itfaiye veya belediye memuru ise, ve ne EEM/Fakülte ne de açıkça 4001 teyit edilememişse:
            const isMunicipalJob = /(zabıta|itfaiye)/.test(lowerTitle) || /(zabıta|itfaiye)/.test(lowerContent);
            if (isMunicipalJob && !hasEem && !hasFaculty && !hasExplicit4001) {
              storage.addOrUpdateIlan({
                id,
                source: sec.sourceName,
                kurumAdi,
                title,
                link,
                date: dateText,
                isSuitable: false,
                aiResult: { uygunMu: false, uygunlukNedeni: 'Belediye ilanında Elektrik-Elektronik Mühendisliği, Mühendislik Fakültesi veya metin üzerinden teyitli 4001 (tüm lisans) şartı bulunmamaktadır.', kurumAdi }
              });
              continue;
            }

            const hasEngineeringOr4001 = hasEem || 
                                         hasFaculty || 
                                         hasExplicit4001 || 
                                         (isKitOrEnergy && /(mühendis|teknik|personel)/.test(lowerContent)) ||
                                         /(mühendis|bilişim|programcı|çözümleyici|ar-ge|uzman yardımcısı|teknik personel)/.test(lowerTitle) ||
                                         /(mühendis|elektrik mühendis|elektronik mühendis)/.test(lowerContent);

            if (!hasEngineeringOr4001) {
              storage.addOrUpdateIlan({
                id: id,
                source: sec.sourceName,
                kurumAdi: kurumAdi,
                title: title,
                link: link,
                date: dateText,
                isSuitable: false,
                aiResult: { uygunMu: false, uygunlukNedeni: 'İlan başlığında veya içeriğinde EEM veya doğrulanmış 4001 unvanı yer almamaktadır.', kurumAdi: kurumAdi }
              });
              continue;
            }

            results.push({
              id: id,
              source: sec.sourceName,
              kurumAdi: kurumAdi,
              title: title,
              link: link,
              date: dateText,
              content: fullContent
            });
          }
        }
      }
    } catch (secErr) {
      console.error(`[${sec.sourceName}] Tarama Hatası:`, secErr.message);
    }
  }

  console.log(`\n✅ [İŞKUR] Toplam tarama tamamlandı. Analiz edilecek ilan sayısı: ${results.length}`);
  return results;
}

module.exports = { scrapeIskur };
