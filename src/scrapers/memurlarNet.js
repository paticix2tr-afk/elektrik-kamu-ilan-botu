const cheerio = require('cheerio');
const iconv = require('iconv-lite');
const config = require('../config');
const storage = require('../storage');

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

function urlEncodeWin1254(str) {
  const buf = iconv.encode(str, 'windows-1254');
  let res = '';
  for (const byte of buf) {
    if ((byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a)) {
      res += String.fromCharCode(byte);
    } else {
      res += '%' + byte.toString(16).toUpperCase().padStart(2, '0');
    }
  }
  return res;
}

async function scrapeMemurlarNet() {
  console.log('\n📡 [Memurlar.net] Geniş kapsamlı aktif ilanlar taranıyor...');
  const results = [];

  try {
    const targetUrls = [
      'https://ilan.memurlar.net/',
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('mühendis')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('elektrik')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('elektronik')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('sözleşmeli')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('bilişim')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('personel alımı')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('İçişleri')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('katip')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('büro personeli')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('4001')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('Adalet')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('muhafaza')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('zabıta')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('itfaiye')}&SearchLocation=title&IsExpired=false`,
      'https://ilan.memurlar.net/kategori/daimi-isci-ilanlari/?Expire=false',
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('TPAO')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('BOTAŞ')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('TEİAŞ')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('EÜAŞ')}&SearchLocation=all&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('sürekli işçi')}&SearchLocation=title&IsExpired=false`,
      `https://ilan.memurlar.net/arama/?SearchText=${urlEncodeWin1254('daimi işçi')}&SearchLocation=title&IsExpired=false`
    ];

    const candidates = [];

    for (const url of targetUrls) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          },
          signal: AbortSignal.timeout(6000)
        });

        if (!res.ok) continue;

        const arrayBuf = await res.arrayBuffer();
        const html = iconv.decode(Buffer.from(arrayBuf), 'windows-1254');
        const $ = cheerio.load(html);

        $('a[href^="/ilan/"]').each((_, el) => {
          const href = $(el).attr('href');
          let rawTitle = $(el).text().replace(/\s+/g, ' ').trim();
          
          // Eski tarihli arşiv ilanlarını (2018, 2020, 2021, 2024 vb.) başlık ve satırdan doğrudan ele
          const hasOldYear = /(201[0-9]|202[0-5])/.test(rawTitle);
          const hasCurrentYear = /(202[6-9]|203[0-9])/.test(rawTitle);
          if (hasOldYear && !hasCurrentYear) {
            return;
          }

          let title = rawTitle.replace(/^\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}\s*-\s*/, '').trim();

          if (href && title && !candidates.some(c => c.href === href)) {
            candidates.push({
              href: href.startsWith('http') ? href : 'https://ilan.memurlar.net' + href,
              title: title
            });
          }
        });
      } catch (qErr) {}
    }

    console.log(`ℹ️ [Memurlar.net] Toplam ${candidates.length} aktif ilan listelendi.`);

    // 1. Daha önce taranmış olanları doğrudan atla
    const newCandidates = candidates.filter(item => {
      const id = 'memurlar_' + item.href.split('/').pop().replace('.html', '');
      return !storage.isAlreadyProcessed(id, item.title);
    });

    console.log(`🔍 [Memurlar.net] İncelenecek YENİ ilan sayısı: ${newCandidates.length}`);

    // Hariç tutulacak bariz bedeni unvanlar (temizlik, şoför, aşçı vb. tekil başlıklar)
    // NOT: KİT, daimi kamu işçisi veya genel alımlar ASLA ön filtrede elenmez!
    const excludePatterns = /^(temizlik görevlisi|güvenlik görevlisi|aşçı|şoför|garson|hasta bakıcı|bahçıvan|beden işçisi|bulaşıkçı|boyacı|sıvacı|kaynakçı)$/i;

    for (const item of newCandidates) {
      const id = 'memurlar_' + item.href.split('/').pop().replace('.html', '');
      const titleLower = toTrLower(item.title);

      // KİT, mühendis, memuriyet, genel personel alımları korunur
      const isProtectedTitle = /(katip|kâtip|büro personeli|mühendis|uzman|denetçi|muhafaza|yurt yönetim|4001|zabıta|itfaiye|tpao|botaş|teiaş|eüaş|tcdd|türasaş|eti maden|dhmi|dhmı|personel|alım|daimi|sürekli)/.test(titleLower);

      if (!isProtectedTitle && excludePatterns.test(titleLower.trim())) {
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'Mühendislik / Lisans memuriyet alanı dışındaki tekil hizmet unvanı (temizlik/şoför/aşçı vb.).' }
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

      // Metinde teknik/mühendislik/elektrik veya 4001/tüm lisans anahtar kelimesi var mı?
      const contentLower = toTrLower(content);

      // Tarih kontrolü: Eğer ilan detay metninde yalnızca eski yıllar (2018, 2020, 2021 vb.) varsa kesinlikle atla!
      const contentHasOldYear = /(201[0-9]|202[0-5])/.test(content);
      const contentHasCurrentYear = /(202[6-9]|203[0-9])/.test(content);
      if (contentHasOldYear && !contentHasCurrentYear) {
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlanın son başvuru tarihi geçmiş (eski tarihli arşiv ilanı).' }
        });
        continue;
      }

      // Önlisans / Ortaöğretim kesin elemesi (Çoklu kadro korumalı)
      const hasBachelorProof = /(lisans mezun|lisans|mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakülte|kpssp3|4 yıllık|dört yıllık|4611|4619|4629)/.test(contentLower);
      const isOnlyAssociate = /(önlisans|ön lisans|kpssp93|meslek yüksekokul|ortaöğretim|kpssp94)/.test(contentLower) && !hasBachelorProof;
      if (isOnlyAssociate) {
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlan içeriğinde yalnızca önlisans/ortaöğretim şartı yer almakta, lisans kadrosu bulunmamaktadır.' }
        });
        continue;
      }

      // Zabıta / İtfaiye / Belediye Memuru Özel Kontrolü
      const isMunicipalJob = /(zabıta|itfaiye)/.test(contentLower) || /(zabıta|itfaiye)/.test(titleLower);
      const hasVerified4001 = /(4001\b|herhangi bir lisans|tüm lisans mezun|fakültelerin herhangi bir lisans|bölüm fark etmeksizin)/.test(contentLower);
      const hasVerifiedEem = /(elektrik[-\s]?elektronik|elektrik mühendis|elektronik mühendis|haberleşme|4611|4619|4629)/.test(contentLower);
      const hasVerifiedFaculty = /(mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakültesi|mühendislik\s*fakülteler|elektrik[-\s]?elektronik\s*fakültesi)/.test(contentLower);

      if (isMunicipalJob && !hasVerified4001 && !hasVerifiedEem && !hasVerifiedFaculty) {
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'Belediye ilanında Elektrik-Elektronik Mühendisliği, Mühendislik Fakültesi veya metin üzerinden teyitli 4001 (tüm lisans) şartı bulunmamaktadır.' }
        });
        continue;
      }

      // Spesifik diğer branşlar (İnşaat, Çevre, Kamu Yönetimi vb.) aranıp EEM, Fakülte ve 4001 bulunmaması
      const mentionsOtherBranches = /(inşaat mühendis|çevre mühendis|ziraat mühendis|orman mühendis|maden mühendis|harita mühendis|veteriner|kamu yönetimi|siyaset bilimi|maliye)/.test(contentLower);
      if (mentionsOtherBranches && !hasVerifiedEem && !hasVerifiedFaculty && !hasVerified4001) {
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlanda diğer spesifik branşlar aranmakta olup Elektrik-Elektronik, Mühendislik Fakültesi veya genel 4001 lisans şartı bulunmamaktadır.' }
        });
        continue;
      }

      const hasKeywords = /(elektrik|elektronik|haberleşme|mühendis|uzman|bilişim|teknik|araştırma görevlisi|öğretim görevlisi|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|muayene memuru|pomem|tpao|botaş|teiaş|eüaş|tcdd|türasaş|eti maden|dhmi|dhmı)/.test(contentLower);

      if (!hasKeywords) {
        // Tamamen alakasız kadroları (sağlık, tıp, ilahiyat vb.) kaydet ve yapay zekayı yorma
        storage.addOrUpdateIlan({
          id,
          source: 'Memurlar.Net (ilan.memurlar.net)',
          title: item.title,
          link: item.href,
          date: 'İlan detayında',
          isSuitable: false,
          aiResult: { uygunMu: false, uygunlukNedeni: 'İlan metninde EEM veya 4001 Tüm Lisans kadrosu bulunmamaktadır.' }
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
