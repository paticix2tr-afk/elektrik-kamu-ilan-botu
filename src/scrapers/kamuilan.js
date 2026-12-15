const cheerio = require('cheerio');
const pdf = require('pdf-parse');
const config = require('../config');
const storage = require('../storage');

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

async function scrapeKamuilan() {
  console.log('\n📡 [Kamuilan SBB] İlanlar taranıyor...');
  const results = [];

  try {
    const homeRes = await fetch('https://kamuilan.sbb.gov.tr/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate'
      },
      signal: AbortSignal.timeout(5000)
    });

    if (!homeRes.ok) {
      console.warn(`[Kamuilan SBB] Portal HTTP ${homeRes.status} yanıtı verdi (WAF/Geo-IP). İlanlar İlan.gov.tr ve Resmî Gazete üzerinden taranıyor.`);
      return results;
    }

    const rawCookie = homeRes.headers.get('set-cookie');
    const sessionCookie = rawCookie ? rawCookie.split(';')[0] : '';
    const html = await homeRes.text();
    const $ = cheerio.load(html);

    const candidates = [];
    $('a[href*="ilanDetay.aspx"]').each((_, el) => {
      const rawHref = $(el).attr('href');
      const title = $(el).text().replace(/\s+/g, ' ').trim();

      if (rawHref && title) {
        const fullUrl = rawHref.startsWith('http') ? rawHref : 'https://kamuilan.sbb.gov.tr/' + rawHref.replace(/^\//, '');
        if (!candidates.some(c => c.url === fullUrl)) {
          candidates.push({ url: fullUrl, title });
        }
      }
    });

    console.log(`ℹ️ [Kamuilan SBB] Toplam ${candidates.length} aktif ilan listelendi.`);

    // Sadece daha önce taranmamış YENİ ilanları filtrele
    const newCandidates = candidates.filter(item => {
      const id = 'kamu_' + Buffer.from(item.url).toString('base64').slice(-30);
      return !storage.isAlreadyProcessed(id, item.title);
    });

    console.log(`🔍 [Kamuilan SBB] İncelenecek YENİ ilan sayısı: ${newCandidates.length}`);

    // Sadece saf bedeni/yardımcı hizmet unvanları (başlığında genel alım, personel, KİT veya mühendislik geçmeyenler)
    const pureManualPatterns = /^(temizlik görevlisi|aşçı|şoför|garson|hasta bakıcı|bahçıvan|beden işçisi|bulaşıkçı|boyacı|sıvacı|kaloriferci)$/i;

    // Her taramada en güncel yeni ilanları tara (KİT, Sürekli İşçi ve Memur alımları dahil)
    for (const item of newCandidates.slice(0, 50)) {
      const id = 'kamu_' + Buffer.from(item.url).toString('base64').slice(-30);
      const titleLower = toTrLower(item.title);

      // Kural: İçeriğini görmediğimiz ilanı peşinen elemiyoruz!
      // TPAO, BOTAŞ, TEİAŞ, EÜAŞ gibi KİT'ler mühendis alımlarını "Sürekli İşçi" statüsünde yapar.
      const isGeneralOrKit = /(tpao|botaş|teiaş|eüaş|tcdd|türasaş|türksat|eti maden|dhmi|dhmı|asfat|mke|dsi|karayolları|personel|işçi|alım|mühendis|teknik|uzman|bakanlık|müdürlük|başkanlık|üniversite|belediye)/.test(titleLower);

      if (!isGeneralOrKit && pureManualPatterns.test(titleLower.trim())) {
        storage.addOrUpdateIlan({
          id,
          source: 'Kamuilan (sbb.gov.tr)',
          title: item.title,
          link: item.url,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'Saf bedeni işçi/temizlik/şoför kadrosu (Mühendislik / Lisans memuriyet dışı).' }
        });
        continue;
      }

      let content = item.title;

      try {
        const pdfRes = await fetch(item.url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Referer': 'https://kamuilan.sbb.gov.tr/',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,*/*;q=0.8',
            'Accept-Language': 'tr-TR,tr;q=0.9'
          },
          signal: AbortSignal.timeout(10000)
        });

        if (pdfRes.ok) {
          const buf = Buffer.from(await pdfRes.arrayBuffer());
          if (buf.slice(0, 5).toString().startsWith('%PDF')) {
            const pdfData = await pdf(buf);
            content = `${item.title}\n\n${pdfData.text.replace(/\s+/g, ' ').trim()}`;
          }
        }
      } catch (pdfErr) {
        // PDF okunamazsa başlık ile devam et
      }

      // PDF metninde elektrik / mühendislik / teknik veya 4001 / tüm lisans anahtar kelimeleri var mı?
      const contentLower = toTrLower(content);
      const hasKeywords = /(elektrik|elektronik|haberleşme|mühendis|teknik|uzman|bilişim|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|pomem)/.test(contentLower);
      if (!hasKeywords && content !== item.title) {
        // Alakasız kadroları kaydet ve AI kotasını koru
        storage.addOrUpdateIlan({
          id: id,
          source: 'Kamuilan (sbb.gov.tr)',
          title: item.title,
          link: item.url,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlan metninde EEM veya 4001 Tüm Lisans kadrosu bulunmamaktadır.' }
        });
        continue;
      }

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

  console.log(`✅ [Kamuilan SBB] Değerlendirilmeye hazır ${results.length} YENİ ilan metni hazırlandı.`);
  return results;
}

module.exports = { scrapeKamuilan };
