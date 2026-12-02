const config = require('../config');

async function scrapeKariyerKapisi() {
  console.log('\n📡 [Kariyer Kapısı] İlanlar taranıyor...');
  const results = [];

  // 1. RSS Akışından İlanları Al
  try {
    const rssRes = await fetch('https://kariyerkapisi.gov.tr/RSS', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (rssRes.ok) {
      const xml = await rssRes.text();
      const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];

      for (const m of itemMatches) {
        const itemXml = m[1];
        const title = itemXml.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
        const link = itemXml.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() || '';
        const pubDate = itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]?.trim() || '';
        const desc = itemXml.match(/<description>([\s\S]*?)<\/description>/i)?.[1]?.trim() || '';
        const guid = itemXml.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i)?.[1]?.trim() || link;

        // Ön eleme: Başlık ve açıklamada mühendislik/teknik/uzman kelimeleri var mı?
        const textToTest = (title + ' ' + desc).toLowerCase();
        const isExcluded = config.excludeKeywords.some(k => textToTest.includes(k));
        const isPotential = config.keywords.some(k => textToTest.includes(k)) ||
                            config.broadKeywords.some(k => textToTest.includes(k));

        if (!isExcluded && isPotential) {
          results.push({
            id: `kk_${guid}`,
            source: 'Kariyer Kapısı (cbiko.gov.tr)',
            title: title,
            link: link,
            date: pubDate,
            content: `${title}\n\nAçıklama: ${desc}\n\nBaşvuru Bağlantısı: ${link}`
          });
        }
      }
    }
  } catch (err) {
    console.error('Kariyer Kapısı RSS Hatası:', err.message);
  }

  // 2. Kamu API Endpoint'i ile ek kontrol
  try {
    const apiRes = await fetch('https://api.kariyerkapisi.gov.tr/api/ilan/SearchIlanPublic', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({ krM_ID: 0, searchText: '', il: '0', ilanTuru: '0' })
    });

    if (apiRes.ok) {
      const data = await apiRes.json();
      if (Array.isArray(data)) {
        for (const item of data) {
          const id = `kk_${item.guid}`;
          if (results.some(r => r.id === id)) continue;

          const title = `${item.kurumAdi} - ${item.ilanBaslik}`;
          const textToTest = title.toLowerCase();
          const isExcluded = config.excludeKeywords.some(k => textToTest.includes(k));
          const isPotential = config.keywords.some(k => textToTest.includes(k)) ||
                              config.broadKeywords.some(k => textToTest.includes(k));

          if (!isExcluded && isPotential) {
            results.push({
              id: id,
              source: 'Kariyer Kapısı (cbiko.gov.tr)',
              title: title,
              link: `https://kariyerkapisi.gov.tr/isealim/IlanDetay?i=${item.guid}`,
              date: `${item.basTarih?.slice(0, 10)} - ${item.bitTarih?.slice(0, 10)}`,
              content: `Kurum: ${item.kurumAdi}\nBirim: ${item.birimAdi}\nBaşlık: ${item.ilanBaslik}\nTür: ${item.ilanTuru}\nTarihler: ${item.basTarih} - ${item.bitTarih}`
            });
          }
        }
      }
    }
  } catch (err) {
    console.error('Kariyer Kapısı API Hatası:', err.message);
  }

  console.log(`✅ [Kariyer Kapısı] Değerlendirilmeye uygun ${results.length} potansiyel ilan bulundu.`);
  return results;
}

module.exports = { scrapeKariyerKapisi };
