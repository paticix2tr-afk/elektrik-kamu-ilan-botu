const config = require('../config');
const storage = require('../storage');

function toTrLower(str = '') {
  return String(str).replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

/**
 * Kariyer Kapısı alt pozisyonlar ve genel ilan metnini çeken yardımcı fonksiyon
 */
async function fetchKariyerKapisiDetails(guid, kurumAdi = '', ilanBaslik = '', ilanTuru = '', basTarih = '', bitTarih = '', birimAdi = '') {
  let altIlanMetni = '';
  let altIlanUnvanlari = [];
  const customHeaders = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Origin': 'https://kariyerkapisi.gov.tr',
    'Referer': `https://kariyerkapisi.gov.tr/IlanDetay?i=${guid}`,
    'Accept': 'application/json, text/plain, */*'
  };

  // 1. Alt kadroları çek (Mühendis, zabıta, teknisyen vb.)
  try {
    const altRes = await fetch('https://api.kariyerkapisi.gov.tr/api/altilan/GetAltIlanInfoByIlanIdPublic', {
      method: 'POST',
      headers: customHeaders,
      body: JSON.stringify({ ilanGuid: guid }),
      signal: AbortSignal.timeout(10000)
    });

    if (altRes.ok) {
      const altData = await altRes.json();
      if (Array.isArray(altData) && altData.length > 0) {
        altIlanUnvanlari = altData.map(a => `${a.unvan || ''} (${a.ilanBaslik || ''})`);
        altIlanMetni = altData.map(a => {
          const kontenjanlar = (a.kontenjanList || []).map(k => `${k.il || ''}: ${k.kontenjan || 0} adet`).join(', ');
          return `POZİSYON: ${a.unvan} - ${a.ilanBaslik}\nKontenjan: ${kontenjanlar}\nŞartlar/Açıklama: ${(a.ilanMetni || '').replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim()}`;
        }).join('\n\n');
      }
    }
  } catch (altErr) {
    console.warn(`[Kariyer Kapısı] Alt ilan çekilemedi (${guid}):`, altErr.message);
  }

  // 2. Ana ilan metnini çek
  let anaIlanMetni = '';
  try {
    const prevRes = await fetch('https://api.kariyerkapisi.gov.tr/api/ilan/GetIlanPreviewPublic', {
      method: 'POST',
      headers: customHeaders,
      body: JSON.stringify({ ilanGuid: guid }),
      signal: AbortSignal.timeout(10000)
    });
    if (prevRes.ok) {
      const prevData = await prevRes.json();
      anaIlanMetni = (prevData.ilanMetni || '').replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim();
    }
  } catch (pErr) {
    console.warn(`[Kariyer Kapısı] Ana ilan metni çekilemedi (${guid}):`, pErr.message);
  }

  const fullContent = `KURUM: ${kurumAdi}\nBİRİM: ${birimAdi}\nİLAN BAŞLIĞI: ${ilanBaslik}\nTÜRÜ: ${ilanTuru}\nTARİHLER: ${basTarih} - ${bitTarih}\n\nALT KADROLAR / UNVANLAR:\n${altIlanUnvanlari.join('\n')}\n\nDETAYLI POZİSYON BİLGİLERİ:\n${altIlanMetni}\n\nGENEL İLAN METNİ:\n${anaIlanMetni}`;

  const hasDetails = (altIlanMetni.length > 30) || (anaIlanMetni.length > 50) || (altIlanUnvanlari.length > 0);

  return {
    fullContent,
    altIlanUnvanlari,
    altIlanMetni,
    anaIlanMetni,
    hasDetails
  };
}

async function scrapeKariyerKapisi() {
  console.log('\n📡 [Kariyer Kapısı] Tüm aktif ilanlar taranıyor...');
  const results = [];
  const seenIds = new Set();

  try {
    // 1. Kariyer Kapısı Kamu API üzerinden tüm güncel ilanları al (10 saniye zaman aşımı ile)
    const apiRes = await fetch('https://api.kariyerkapisi.gov.tr/api/ilan/SearchIlanPublic', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({ krM_ID: 0, searchText: '', il: '0', ilanTuru: '0' }),
      signal: AbortSignal.timeout(10000)
    });

    if (apiRes.ok) {
      const allJobs = await apiRes.json();
      if (Array.isArray(allJobs)) {
        console.log(`ℹ️ [Kariyer Kapısı] Toplam ${allJobs.length} aktif ilan listelendi. Detaylar inceleniyor...`);

        for (const item of allJobs) {
          const id = `kk_${item.guid}`;
          const title = `${item.kurumAdi} - ${item.ilanBaslik}`;
          seenIds.add(id);

          // Daha önce taranmış ve yapay zeka tarafından değerlendirilmişse atla
          if (storage.isAlreadyProcessed(id, title)) {
            continue;
          }

          // Yeni ilan: Alt pozisyonları ve detayları çek
          const details = await fetchKariyerKapisiDetails(
            item.guid,
            item.kurumAdi,
            item.ilanBaslik,
            item.ilanTuru,
            item.basTarih,
            item.bitTarih,
            item.birimAdi
          );

          // İÇERİK GÜVENCESİ: İçeriği çekilemeyen ilanı ASLA peşinen elemiyoruz!
          if (!details.hasDetails) {
            console.warn(`⚠️ [Kariyer Kapısı] "${title}" için detay metin çekilemedi. İçerik görülmediği için elenmiyor, sonraki taramaya bırakılıyor.`);
            continue;
          }

          const allTitlesText = toTrLower(`${item.ilanBaslik} ${details.altIlanUnvanlari.join(' ')}`);
          const fullContentLower = toTrLower(details.fullContent);

          const hasEngineeringOr4001 = /(mühendis|elektrik|elektronik|haberleşme|teknik|bilişim|programcı|çözümleyici|ar-ge|uzman yardımcısı|kalkınma ajansı|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|muayene memuru|pomem)/.test(allTitlesText) ||
                                       /(elektrik|elektronik|haberleşme|mühendisliği|mühendis|4001|herhangi bir lisans|tüm lisans mezun)/.test(fullContentLower);

          const isGeneralRecruitment = /(sözleşmeli personel|personel alım|kamu personeli|sınav duyurusu|merkez ve taşra|4\/b)/.test(allTitlesText);
          const shouldEvaluate = hasEngineeringOr4001 || (isGeneralRecruitment && /(elektrik|elektronik|haberleşme|mühendis|bilişim|4001|herhangi bir lisans|tüm lisans)/.test(fullContentLower));

          if (!shouldEvaluate) {
            // YALNIZCA detayları başarıyla görülüp EEM veya 4001 olmadığı kesinleşen ilanlar elenir
            storage.addOrUpdateIlan({
              id: id,
              source: 'Kariyer Kapısı (cbiko.gov.tr)',
              kurumAdi: item.kurumAdi,
              title: title,
              link: `https://kariyerkapisi.gov.tr/IlanDetay?i=${item.guid}`,
              date: `${item.basTarih?.slice(0, 10) || ''} - ${item.bitTarih?.slice(0, 10) || ''}`,
              isSuitable: false,
              aiResult: { uygunMu: false, uygunlukNedeni: 'İlan kadroları arasında EEM veya Tüm Lisans (4001) unvanı bulunmamaktadır.', kurumAdi: item.kurumAdi }
            });
            continue;
          }

          results.push({
            id: id,
            source: 'Kariyer Kapısı (cbiko.gov.tr)',
            kurumAdi: item.kurumAdi,
            title: title,
            link: `https://kariyerkapisi.gov.tr/IlanDetay?i=${item.guid}`,
            date: `${item.basTarih?.slice(0, 10) || ''} - ${item.bitTarih?.slice(0, 10) || ''}`,
            content: details.fullContent
          });
        }
      }
    }
  } catch (err) {
    console.error('Kariyer Kapısı API Hatası:', err.message);
  }

  // 2. RSS üzerinden ek güvence kontrolü (yeni yayımlananlar)
  try {
    const rssRes = await fetch('https://kariyerkapisi.gov.tr/RSS', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      signal: AbortSignal.timeout(10000)
    });

    if (rssRes.ok) {
      const xml = await rssRes.text();
      const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];

      for (const m of itemMatches) {
        const itemXml = m[1];
        const title = itemXml.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
        const link = itemXml.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() || '';
        const pubDate = itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]?.trim() || '';
        const rawGuid = itemXml.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i)?.[1]?.trim() || link;
        const cleanGuid = rawGuid.includes('?i=') ? rawGuid.split('?i=')[1] : rawGuid.replace(/^https?:\/\/[^\/]+\//, '');
        const id = `kk_${cleanGuid}`;

        if (seenIds.has(id) || storage.isAlreadyProcessed(id, title) || results.some(r => r.id === id)) {
          continue;
        }

        // RSS'ten gelse bile tüm alt kadroları ve metin detayını API'den çek
        const details = await fetchKariyerKapisiDetails(cleanGuid, '', title, '', pubDate, '', '');

        // İçerik çekilemediyse asla eleme
        if (!details.hasDetails) {
          console.warn(`⚠️ [Kariyer Kapısı RSS] "${title}" için detay metin çekilemedi. İçerik görülmeden elenmiyor.`);
          continue;
        }

        const allTitlesText = toTrLower(`${title} ${details.altIlanUnvanlari.join(' ')}`);
        const fullContentLower = toTrLower(details.fullContent);

        const hasEngineeringOr4001 = /(mühendis|elektrik|elektronik|haberleşme|teknik|bilişim|programcı|çözümleyici|ar-ge|uzman yardımcısı|kalkınma ajansı|4001|tüm lisans|herhangi bir lisans|genel lisans|zabıt|k[aâ]tip|büro personeli|yurt yönetim|muhafaza memuru|muayene memuru|pomem)/.test(allTitlesText) ||
                                     /(elektrik|elektronik|haberleşme|mühendisliği|mühendis|4001|herhangi bir lisans|tüm lisans mezun)/.test(fullContentLower);

        const isGeneralRecruitment = /(sözleşmeli personel|personel alım|kamu personeli|sınav duyurusu|merkez ve taşra|4\/b)/.test(allTitlesText);
        const shouldEvaluate = hasEngineeringOr4001 || (isGeneralRecruitment && /(elektrik|elektronik|haberleşme|mühendis|bilişim|4001|herhangi bir lisans|tüm lisans)/.test(fullContentLower));

        if (!shouldEvaluate) {
          storage.addOrUpdateIlan({
            id: id,
            source: 'Kariyer Kapısı (cbiko.gov.tr)',
            title: title,
            link: link,
            date: pubDate,
            isSuitable: false,
            aiResult: { uygunMu: false, uygunlukNedeni: 'İlan kadroları arasında EEM veya Tüm Lisans (4001) unvanı bulunmamaktadır.' }
          });
          continue;
        }

        results.push({
          id: id,
          source: 'Kariyer Kapısı (cbiko.gov.tr)',
          title: title,
          link: link,
          date: pubDate,
          content: details.fullContent
        });
      }
    }
  } catch (err) {
    console.error('Kariyer Kapısı RSS Hatası:', err.message);
  }

  console.log(`✅ [Kariyer Kapısı] İncelenecek YENİ ilan sayısı: ${results.length}`);
  return results;
}

module.exports = { scrapeKariyerKapisi };
