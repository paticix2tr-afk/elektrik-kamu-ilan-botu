const cheerio = require('cheerio');
const iconv = require('iconv-lite');
const pdfParse = require('pdf-parse');
const storage = require('../storage');

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

/**
 * Belirli bir tarihin YYYYMMDD formatını üretir
 */
function formatDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

/**
 * Son N günün tarih dizisini döndürür
 */
function getRecentDates(days = 10) {
  const dates = [];
  const now = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    dates.push({
      dateStr: formatDate(d),
      year: String(d.getFullYear()),
      month: String(d.getMonth() + 1).padStart(2, '0'),
      displayDate: d.toLocaleDateString('tr-TR')
    });
  }
  return dates;
}

/**
 * Resmî Gazete 'Çeşitli İlanlar' sayfasından personel ilanlarını toplar
 */
async function scrapeResmiGazete(daysToCheck = 10) {
  console.log(`🔍 [Resmî Gazete] Son ${daysToCheck} günün ilanları taranıyor...`);
  const jobs = [];
  const dates = getRecentDates(daysToCheck);

  for (const dateObj of dates) {
    const { dateStr, year, month, displayDate } = dateObj;
    const pageUrl = `https://www.resmigazete.gov.tr/ilanlar/eskiilanlar/${year}/${month}/${dateStr}-4.htm`;

    try {
      const res = await fetch(pageUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });

      if (!res.ok) {
        // İlgili gün tatil veya gazete çıkmamış olabilir
        continue;
      }

      const buffer = Buffer.from(await res.arrayBuffer());
      const html = iconv.decode(buffer, 'windows-1254');
      const $ = cheerio.load(html);

      const pdfLinks = [];
      $('a').each((i, el) => {
        const text = $(el).text().trim().replace(/\s+/g, ' ');
        const href = $(el).attr('href');
        if (text && href && href.toLowerCase().endsWith('.pdf')) {
          const fullPdfUrl = href.startsWith('http')
            ? href
            : `https://www.resmigazete.gov.tr/ilanlar/eskiilanlar/${year}/${month}/${href}`;
          pdfLinks.push({ text, url: fullPdfUrl, href });
        }
      });

      console.log(`  📄 [${displayDate}] ${pdfLinks.length} adet Resmî Gazete ilanı inceleniyor...`);

      // Her PDF'i incele
      for (const item of pdfLinks) {
        const id = `rg_${dateStr}_${item.href.replace(/[^a-zA-Z0-9]/g, '_')}`;

        // Daha önce taranmışsa PDF indirmeden doğrudan atla
        if (storage.isAlreadyProcessed(id, item.text)) {
          continue;
        }

        try {
          const pdfRes = await fetch(item.url, {
            headers: { 'User-Agent': 'Mozilla/5.0' }
          });
          if (!pdfRes.ok) continue;

          const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
          // İlan tablolarının kaçmaması için ilk 10 sayfayı ayrıştıralım
          const pdfData = await pdfParse(pdfBuffer, { max: 10 });
          const text = pdfData.text || '';

          const textLower = toTrLower(text);

          // Personel / Memur / Mühendis / Akademik alım filtresi
          const isRecruitment = /(personel alım|sözleşmeli|memur|mühendis|uzman|öğretim elemanı|araştırma görevlisi|mühendisliği|uzman yardımcısı|kadro)/.test(textLower);

          if (!isRecruitment) {
            // İhale yasaklama, şirket kararı vb. ilanları kaydedip atla (tekrar indirilmesin)
            storage.addOrUpdateIlan({
              id,
              source: 'T.C. Resmî Gazete',
              title: `${item.text} (${displayDate})`,
              link: item.url,
              date: displayDate,
              isSuitable: false,
              aiResult: { uygunMu: false, uygunlukNedeni: 'Personel alım ilanı değil (ihale, tebliğ vb.).' }
            });
            continue;
          }

          // Elektrik / Elektronik / Mühendislik veya 4001 / Tüm Lisans adayı mı?
          const hasTargetKeywords = /(elektrik|elektronik|haberleşme|mühendis|uzman yardımcısı|bilişim|araştırma görevlisi|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|pomem)/.test(textLower);

          if (!hasTargetKeywords) {
            // Sağlık, tıp, ilahiyat gibi tamamen alakasız kadroları kaydet ve yapay zekayı yorma
            storage.addOrUpdateIlan({
              id,
              source: 'T.C. Resmî Gazete',
              title: `${item.text} (${displayDate})`,
              link: item.url,
              date: displayDate,
              isSuitable: false,
              aiResult: { uygunMu: false, uygunlukNedeni: 'İlan içeriğinde EEM veya 4001 Tüm Lisans kadrosu bulunmamaktadır.' }
            });
            continue;
          }

          jobs.push({
            id,
            source: 'T.C. Resmî Gazete',
            title: `${item.text} (${displayDate})`,
            link: item.url,
            date: displayDate,
            content: `RESMÎ GAZETE PERSONEL ALIM İLANI\nKurum: ${item.text}\nTarih: ${displayDate}\nLink: ${item.url}\n\nİLAN METNİ:\n${text.slice(0, 40000)}`
          });
        } catch (pdfErr) {
          // Bozuk veya şifreli PDF olursa yoksay
        }
      }
    } catch (err) {
      console.warn(`  ⚠️ [Resmî Gazete] ${displayDate} sayfası taranırken hata:`, err.message);
    }
  }

  console.log(`  ✅ [Resmî Gazete] Toplam ${jobs.length} potansiyel mühendislik/personel ilanı çıkarıldı.`);
  return jobs;
}

module.exports = {
  scrapeResmiGazete
};
