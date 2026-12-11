const https = require('https');
const zlib = require('zlib');
const cheerio = require('cheerio');
const pdfParse = require('pdf-parse');
const storage = require('../storage');

const BASE_URL = 'https://yerelyonetimler.csb.gov.tr';
const LIST_URL = `${BASE_URL}/duyurular`;

const agent = new https.Agent({ rejectUnauthorized: false });

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

function parseTurkishDate(str) {
  if (!str) return '';
  const months = {
    'ocak': '01', 'şubat': '02', 'mart': '03', 'nisan': '04',
    'mayıs': '05', 'haziran': '06', 'temmuz': '07', 'ağustos': '08',
    'eylül': '09', 'ekim': '10', 'kasım': '11', 'aralık': '12'
  };
  const m = str.match(/(\d{1,2})\s+([a-zA-ZğüşıöçĞÜŞİÖÇ]+)\s+(\d{4})/i);
  if (m) {
    const day = m[1].padStart(2, '0');
    const month = months[m[2].toLowerCase()] || '01';
    const year = m[3];
    return `${day}.${month}.${year}`;
  }
  const dotM = str.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (dotM) {
    return `${dotM[1].padStart(2, '0')}.${dotM[2].padStart(2, '0')}.${dotM[3]}`;
  }
  return '';
}

function downloadBuffer(targetUrl, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    try {
      const client = targetUrl.startsWith('https') ? https : require('http');
      const req = client.get(targetUrl, {
        agent: targetUrl.startsWith('https') ? agent : undefined,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Referer': BASE_URL
        }
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          let nextUrl = res.headers.location;
          if (!nextUrl.startsWith('http')) {
            nextUrl = BASE_URL + nextUrl;
          }
          return resolve(downloadBuffer(nextUrl, timeoutMs));
        }
        if (res.statusCode !== 200) {
          return resolve({ status: res.statusCode, buf: null });
        }
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, buf: Buffer.concat(chunks) }));
      });

      req.on('error', (err) => resolve({ status: 0, error: err.message, buf: null }));
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error('Zaman aşımı'));
        resolve({ status: 0, error: 'timeout', buf: null });
      });
    } catch (e) {
      resolve({ status: 0, error: e.message, buf: null });
    }
  });
}

/**
 * DOCX (Word) dosyasının içindeki word/document.xml verisini çıkartır
 */
function extractDocxText(buf) {
  if (!buf || buf.length < 30) return '';
  try {
    let offset = 0;
    while (offset < buf.length - 30) {
      if (buf.readUInt32LE(offset) === 0x04034b50) {
        const compMethod = buf.readUInt16LE(offset + 8);
        const compSize = buf.readUInt32LE(offset + 18);
        const nameLen = buf.readUInt16LE(offset + 26);
        const extraLen = buf.readUInt16LE(offset + 28);
        const fileName = buf.slice(offset + 30, offset + 30 + nameLen).toString('utf8');
        const dataStart = offset + 30 + nameLen + extraLen;

        if (fileName === 'word/document.xml') {
          const compData = buf.slice(dataStart, dataStart + compSize);
          let xml = '';
          if (compMethod === 8) {
            xml = zlib.inflateRawSync(compData).toString('utf8');
          } else if (compMethod === 0) {
            xml = compData.toString('utf8');
          }
          return xml
            .replace(/<w:p[^>]*>/g, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/\s+/g, ' ')
            .trim();
        }
        offset = dataStart + compSize;
      } else {
        offset++;
      }
    }
  } catch (err) {
    // DOCX okunamadıysa sessizce devam et
  }
  return '';
}

/**
 * PDF dosyasından metin çıkartır
 */
async function extractPdfText(buf) {
  if (!buf || buf.length === 0) return '';
  try {
    const data = await pdfParse(buf, { max: 10 });
    return (data.text || '').replace(/\s+/g, ' ').trim();
  } catch (err) {
    return '';
  }
}

/**
 * Yerel Yönetimler Genel Müdürlüğü (Belediye ve Mahalli İdareler) İlanlarını Tarar
 */
async function scrapeYerelYonetimler() {
  console.log('\n🏛️ [Yerel Yönetimler GM] Belediye personel ve memur alım duyuruları taranıyor...');
  const results = [];
  const seenIds = new Set();

  try {
    const { status, buf } = await downloadBuffer(LIST_URL, 15000);
    if (status !== 200 || !buf) {
      console.warn(`[Yerel Yönetimler GM] Duyurular sayfası açılamadı: HTTP ${status}`);
      return results;
    }

    const html = buf.toString('utf8');
    const $ = cheerio.load(html);

    const announcements = [];
    $('a[href*="-duyuru-"]').each((_, el) => {
      let href = $(el).attr('href') || '';
      if (!href.startsWith('http')) {
        href = BASE_URL + (href.startsWith('/') ? '' : '/') + href;
      }
      const rawText = $(el).text().trim().replace(/\s+/g, ' ');
      const idMatch = href.match(/-duyuru-(\d+)/);
      if (idMatch && rawText.length > 5) {
        announcements.push({
          rawId: idMatch[1],
          url: href,
          rawText
        });
      }
    });

    console.log(`ℹ️ [Yerel Yönetimler GM] Toplam ${announcements.length} adet belediye/yerel yönetim duyurusu bulundu.`);

    for (const item of announcements) {
      const id = `yerel_${item.rawId}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      // İlan başlığı ve tarihini ayıkla
      let dateText = '';
      let cleanTitle = item.rawText;

      const dateMatch = item.rawText.match(/^(\d{1,2}\s+[a-zA-ZğüşıöçĞÜŞİÖÇ]+\s+\d{4})/i);
      if (dateMatch) {
        dateText = parseTurkishDate(dateMatch[1]);
        cleanTitle = item.rawText.replace(/^(\d{1,2}\s+[a-zA-ZğüşıöçĞÜŞİÖÇ]+\s+\d{4}\s+[a-zA-ZğüşıöçĞÜŞİÖÇ]*)/i, '').trim();
      }
      cleanTitle = cleanTitle.replace(/\.{2,}$/, '').trim();

      // İptal İlanı kontrolü
      const lowerTitle = toTrLower(cleanTitle);
      if (lowerTitle.includes('iptal ilani') || lowerTitle.includes('iptal edildi')) {
        storage.addOrUpdateIlan({
          id,
          source: 'Yerel Yönetimler GM',
          title: cleanTitle,
          link: item.url,
          date: dateText,
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İptal edilmiş alım ilanı.', kurumAdi: 'Belediye / Mahalli İdare' }
        });
        continue;
      }

      // Daha önce taranıp veritabanına eklenmiş mi?
      if (storage.isAlreadyProcessed(id, cleanTitle)) {
        continue;
      }

      // Personel / Memur / Zabıta / İtfaiye / Sözleşmeli dışındaki genel toplantı vb. duyuruları atla
      const isJobRelated = /(alım|alımı|personel|memur|zabıt|itfaiye|mühendis|teknik|sözleşmeli|düzeltme)/.test(lowerTitle);
      if (!isJobRelated) {
        storage.addOrUpdateIlan({
          id,
          source: 'Yerel Yönetimler GM',
          title: cleanTitle,
          link: item.url,
          date: dateText,
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'Personel alımı niteliğinde olmayan genel duyuru/etkinlik.', kurumAdi: 'Belediye / Mahalli İdare' }
        });
        continue;
      }

      // Detay sayfasını çek
      let detailContent = '';
      let kurumAdi = 'Belediye / Mahalli İdare';
      let docText = '';

      try {
        const detailRes = await downloadBuffer(item.url, 12000);
        if (detailRes.status === 200 && detailRes.buf) {
          const detailHtml = detailRes.buf.toString('utf8');
          const $d = cheerio.load(detailHtml);

          const h1Text = $d('h1').first().text().trim();
          if (h1Text) {
            cleanTitle = h1Text;
          }

          // Kurum adı tespiti
          const kMatch = cleanTitle.match(/(.*?BELEDİYE\w*\s+BAŞKANLIĞI\w*)/i);
          if (kMatch) {
            kurumAdi = kMatch[1].trim();
          } else {
            kurumAdi = cleanTitle.split(/İLK\s+DEFA/i)[0].trim() || 'Belediye Başkanlığı';
          }
          kurumAdi = kurumAdi.replace(/ĞINA$/i, 'ĞI').replace(/ĞİNE$/i, 'Ğİ').replace(/NA$/i, '').trim();

          detailContent = $d('.haber-detay-desc-wrapper, .general-content-wrapper, article').text().replace(/\s+/g, ' ').trim();

          // Resmi ilan ek dosyasını (.docx / .pdf) bul
          const fileLinks = [];
          $d('a[href*="webdosya"]').each((_, aEl) => {
            const h = $d(aEl).attr('href') || '';
            const lowerH = h.toLowerCase();
            if ((lowerH.endsWith('.docx') || lowerH.endsWith('.pdf')) &&
                !lowerH.includes('pusula') && !lowerH.includes('belediye-meclisi') && !lowerH.includes('rehber')) {
              fileLinks.push(h);
            }
          });

          // Dosyayı indirip metne çevir (en güncel ek dosyayı oku)
          if (fileLinks.length > 0) {
            const fileUrl = fileLinks[0];
            const fileRes = await downloadBuffer(fileUrl, 15000);
            if (fileRes.status === 200 && fileRes.buf) {
              if (fileUrl.toLowerCase().endsWith('.docx')) {
                docText = extractDocxText(fileRes.buf);
              } else if (fileUrl.toLowerCase().endsWith('.pdf')) {
                docText = await extractPdfText(fileRes.buf);
              }
            }
          }
        }
      } catch (dErr) {
        // Detay çekilemezse başlıkla devam et
      }

      const fullContent = `KURUM: ${kurumAdi}\nBAŞLIK: ${cleanTitle}\nTARİH: ${dateText}\nLİNK: ${item.url}\nİÇERİK:\n${detailContent}\n${docText ? `\nRESMİ ŞARTLAR VE KADRO TABLOSU:\n${docText.slice(0, 5000)}` : ''}`;
      const lowerFull = toTrLower(fullContent);

      // Hedef Kadro Kontrolü (Elektrik-Elektronik Mühendisliği veya Tüm Lisans 4001)
      const hasEngineeringOr4001 = /(elektrik|elektronik|haberleşme|mühendisliği|mühendis|4001|tüm lisans|herhangi bir lisans|genel lisans)/.test(lowerFull) ||
                                   /(mühendis|teknik|bilişim|çözümleyici|programcı)/.test(lowerTitle);

      // Çoklu kadro korumalı Lisans ve Önlisans/Ortaöğretim kontrolü:
      const hasBachelorProof = /(lisans mezun|lisans|mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakülte|kpssp3|p3\b|4 yıllık|dört yıllık|4611|4619|4629)/.test(lowerFull);
      const isOnlyAssociateOrHighSchool = /(önlisans|ön lisans|kpssp93|p93\b|meslek yüksekokul|ortaöğretim|kpssp94|p94\b)/.test(lowerFull) && !hasBachelorProof;

      if (!hasEngineeringOr4001 || isOnlyAssociateOrHighSchool) {
        storage.addOrUpdateIlan({
          id,
          source: 'Yerel Yönetimler GM',
          kurumAdi,
          title: cleanTitle,
          link: item.url,
          date: dateText,
          isSuitable: false,
          aiResult: {
            uygunMu: false,
            uygunlukNedeni: isOnlyAssociateOrHighSchool
              ? 'İlan içeriğinde yalnızca önlisans/ortaöğretim şartı yer almakta, lisans kadrosu bulunmamaktadır.'
              : 'İlan içeriğinde Elektrik-Elektronik Mühendisliği veya Tüm Lisans (4001) kadrosu yer almamaktadır.',
            kurumAdi
          }
        });
        continue;
      }

      results.push({
        id,
        source: 'Yerel Yönetimler GM',
        kurumAdi,
        title: cleanTitle,
        link: item.url,
        date: dateText,
        content: fullContent
      });

      await new Promise(r => setTimeout(r, 150));
    }
  } catch (err) {
    console.error('[Yerel Yönetimler GM] Tarama hatası:', err.message);
  }

  console.log(`✅ [Yerel Yönetimler GM] Tarama tamamlandı. ${results.length} potansiyel aday ilan havuza eklendi.`);
  return results;
}

module.exports = {
  scrapeYerelYonetimler
};
