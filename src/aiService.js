const config = require('./config');

/**
 * Kurum adını başlık veya ilan metninden temiz, yalın ve standart bir biçimde çıkarır.
 * Başındaki saatler (00:15), sonundaki tarihler (03.12.2026), ilan ekleri (-den/-dan)
 * ve personel alım sayıları ("406 Sözleşmeli Personel Alacak") temizlenir.
 */
function extractCleanKurum(title = '', explicitKurum = '') {
  if (explicitKurum && explicitKurum.trim().length > 3) {
    let clean = explicitKurum.trim();
    clean = clean.replace(/Rekt[oöOÖ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?$/i, 'Rektörlüğü')
                 .replace(/M[uüUÜ]d[uüUÜ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?$/i, 'Müdürlüğü')
                 .replace(/Ba[sşSŞ]kanl[ıiIİ][gğGĞ][ıiIİ]ndan:?$/i, 'Başkanlığı')
                 .replace(/Dekanl[ıiIİ][gğGĞ][ıiIİ]ndan:?$/i, 'Dekanlığı')
                 .replace(/Bakanl[ıiIİ][gğGĞ][ıiIİ]ndan:?$/i, 'Bakanlığı');
    return clean;
  }

  let text = String(title || '');

  // 1. Başlangıçtaki saat (örn: "00:15 \n\n") ve gereksiz boşlukları sil
  text = text.replace(/^\s*\d{1,2}[:.]\d{2}\s*/, '');
  text = text.replace(/[\r\n]+/g, ' ').trim();

  // 2. Parantez içindeki tarihleri sil (örn: "(03.12.2026)")
  text = text.replace(/\(\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*\)/g, '');

  // 3. Tire veya dikey çizgi ile ayrılmışsa kurum kısmını al
  if (text.includes(' - ')) {
    const parts = text.split(' - ');
    if (parts[0].trim().length > 4) {
      text = parts[0];
    }
  } else if (text.includes(' | ')) {
    text = text.split(' | ')[0];
  }

  // 4. İki nokta ile ayrılmış ve devamında ilan kelimeleri geliyorsa sol tarafı al
  if (text.includes(':') && /(?:S[öoOÖ]zle[sşSŞ]meli|Personel|[Iİiı]lan|Memur|S[uüUÜ]rekli)/i.test(text.split(':')[1] || '')) {
    text = text.split(':')[0];
  }

  // 5. Resmi Gazete eklerini kurumsal ada dönüştür (-den / -dan)
  text = text.replace(/Rekt[oöOÖ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?/gi, 'Rektörlüğü')
             .replace(/M[uüUÜ]d[uüUÜ]rl[uüUÜ][gğGĞ][uüUÜ]nden:?/gi, 'Müdürlüğü')
             .replace(/Ba[sşSŞ]kanl[ıiIİ][gğGĞ][ıiIİ]ndan:?/gi, 'Başkanlığı')
             .replace(/Dekanl[ıiIİ][gğGĞ][ıiIİ]ndan:?/gi, 'Dekanlığı')
             .replace(/Bakanl[ıiIİ][gğGĞ][ıiIİ]ndan:?/gi, 'Bakanlığı');

  // 6. Alım sayıları ve genel personel ifadelerini temizle
  text = text.replace(/\s*\d+\s*(?:Adet\s*)?(?:S[öoOÖ]zle[sşSŞ]meli|Kadrolu|S[uüUÜ]rekli|Ge[cçCÇ]ici)?\s*(?:Personel|Memur|[Iİiı][sşSŞ][cçCÇ]i|M[uüUÜ]hendis|Bili[sşSŞ]im Personeli|[OÖoö][gğGĞ]retim [UÜuü][yY]esi)?\s*(?:Al[ıiIİ]m[ıiIİ]?|Alacak|S[ıiIİ]nav[ıiIİ]|Duyurusu).*$/gi, '');
  text = text.replace(/\s*(?:S[öoOÖ]zle[sşSŞ]meli|Kadrolu|S[uüUÜ]rekli)?\s*Personel\s*Al[ıiIİ]m[ıiIİ]?\s*(?:[Iİiı]lan[ıiIİ])?.*$/gi, '');

  // 7. Kalan noktalama işaretlerini temizle
  text = text.replace(/[:\-–\s]+$/, '').trim();

  return text || 'Kamu Kurumu';
}

/**
 * Yapay zeka modeline gönderilecek sistem ve görev istemi
 */
function buildPrompt(ilanTitle = '', ilanContent = '', source = '') {
  return `Sen Türkiye'deki kamu kurumları, bakanlıklar, üniversiteler ve belediyelerin personel alım ilanlarını analiz eden uzman bir kariyer danışmanısın.

HEDEF ADAY PROFİLLERİ:
1. ELEKTRİK-ELEKTRONİK MÜHENDİSLİĞİ (EEM) LİSANS:
   - 4 Yıllık Lisans: Elektrik Mühendisliği, Elektronik Mühendisliği, Elektrik-Elektronik Mühendisliği (EEM), Elektronik ve Haberleşme Mühendisliği mezunları.
   - Nitelik Kodları: 4611, 4619, 4629, 4639.
   - Kadrolar: Mühendis, Çözümleyici, Programcı, Bilişim Personeli, Uzman/Müfettiş Yardımcısı, Teknik Görevli, Ar-Ge vb.

2. TÜM LİSANS MEZUNLARI (4001 NİTELİK KODU & GENEL 4 YILLIK FAKÜLTE MEZUNLARI):
   - 4001 Nitelik Kodu: "Herhangi bir lisans programından mezun olmak".
   - Bölüm ayrımı gözetmeksizin TÜM 4 YILLIK LİSANS mezunlarının KPSSP3 puanıyla başvurabildiği genel kadrolar.
   - Örnek Pozisyonlar:
     * Adalet Bakanlığı: Zabıt Kâtibi (Lisans), İcra Kâtibi (Lisans), Cezaevi Kâtibi (Lisans), Mübaşir (Lisans)
     * Bakanlıklar/Üniversiteler/Kurumlar (4/B Sözleşmeli): Büro Personeli (Herhangi bir lisans mezunu şartı arananlar)
     * Gençlik ve Spor Bakanlığı (GSB): Yurt Yönetim Personeli (Lisans)
     * Ticaret Bakanlığı: Muayene Memuru (Lisans), Gümrük Muhafaza Memuru (Lisans)
     * Belediyeler ve İdareler: Zabıta Memuru (Lisans - 4001), İtfaiye Eri (Lisans - 4001)
     * İçişleri Bakanlığı / EGM: POMEM (Polis Meslek Eğitim Merkezleri - Lisans), Büro Personeli
     * MSB / TSK / Jandarma: Sözleşmeli Subay / Astsubay (Lisans)
     * Çeşitli Kurumlar: VHKİ (Veri Hazırlama ve Kontrol İşletmeni - Lisans), Santral Memuru, Ambar Memuru, Genel İdare Memuru (Lisans)
     * Tüm lisans mezunlarına açık genel Uzman Yardımcılığı veya Denetçi Yardımcılığı kadroları.

GÖREV:
Aşağıdaki kamu iş ilanını detaylıca incele ve Elektrik-Elektronik Mühendisliği mezunlarının başvurabileceği bir kadro (EEM kadrosu VEYA Tüm Lisans Mezunlarına Açık 4001 kadrosu) olup olmadığını belirle.

İLAN BAŞLIĞI: ${ilanTitle || ''}
KAYNAK: ${source || ''}

İLAN METNİ / DETAYI:
${(ilanContent || '').slice(0, 50000)}

KESİN UYGUNLUK KURALLARI:
1. UYGUN DEĞİL (uygunMu: false):
   - TARİH VE SÜRE KONTROLÜ (ÇOK ÖNEMLİ): Bugünün yılı 2026'dır. Eğer ilanın son başvuru tarihi geçmişse veya ilan 2026 yılından önceki eski bir tarihe aitse (örneğin 2018, 2020, 2021, 2024 vb.), KESİNLİKLE uygunMu: false olmalı ve uygunlukNedeni olarak 'İlanın başvuru süresi geçmiş (eski tarihli arşiv ilanı).' yazılmalıdır. (Örnek: Mevlana Kalkınma Ajansı 2021 ilanı gibi eski arşiv ilanları asla uygun olamaz).
   - Önlisans (2 yıllık MYO, 3001 vb.) veya Ortaöğretim (Lise, 2001 vb.) düzeyindeki kadrolar KESİNLİKLE UYGUN DEĞİLDİR (Örneğin sadece lise mezunu zabıta memuru veya sadece lise zabıt katibi).
   - Temizlik, güvenlik görevlisi, aşçı, şoför, garson, hasta bakıcı, bahçıvan, beden işçisi, boyacı, sıvacı gibi bedeni işçilik/hizmetli kadroları KESİNLİKLE UYGUN DEĞİLDİR.
   - Başka spesifik lisans bölümlerine özel olup EEM mezunlarının BAŞVURAMAYACAĞI kadrolar (Örn: SADECE Hukuk, SADECE İktisat/İşletme, SADECE Tıp/Hemşirelik, SADECE Makine/İnşaat/Ziraat Mühendisliği vb.) KESİNLİKLE UYGUN DEĞİLDİR.
2. UYGUN (uygunMu: true):
   - İlanda Lisans düzeyinde Elektrik/Elektronik/EEM Mühendisliği kadrosu varsa -> true (kadroTuru: "EEM").
   - İlanda "Herhangi bir lisans programından mezun olmak" / "4001" nitelik koduyla veya bölüm fark etmeksizin tüm lisans mezunlarına açık pozisyon varsa (Lisans Zabıt Katibi, Lisans Büro Personeli, Yurt Yönetim vb.) -> true (kadroTuru: "TUM_LISANS_4001").
   - İlanda hem EEM kadrosu hem de 4001 kadrosu birlikte varsa -> true (kadroTuru: "EEM_VE_4001").
3. KURUM ADI:
   - İlanı yayımlayan kurumun RESMİ ve TEMİZ adını yaz (Örn: "Adalet Bakanlığı", "İçişleri Bakanlığı", "Karayolları Genel Müdürlüğü", "Necmettin Erbakan Üniversitesi").
   - Başındaki saat (örn. 00:15), sonundaki tarihler (örn. (03.12.2026)) veya personel sayısı ("406 Sözleşmeli Personel Alacak") gibi fazlalıkları KESİNLİKLE EKLEME!

Çıktıyı SADECE ve KESİNLİKLE aşağıdaki JSON formatında ver, başına veya sonuna markdown (\`\`\`json) ekleme:

{
  "uygunMu": true veya false,
  "kadroTuru": "EEM" veya "TUM_LISANS_4001" veya "EEM_VE_4001",
  "uygunlukNedeni": "Hangi kadronun açıldığı ve mezuniyet şartı gerekçesi",
  "kurumAdi": "Temiz ve net kurum adı",
  "pozisyonAdi": "Başvurulabilecek pozisyon (örn: Elektrik-Elektronik Mühendisi, Zabıt Kâtibi (Lisans), Büro Personeli (4001))",
  "kontenjan": "Kontenjan sayısı (örn: 2 veya Belirtilmemiş)",
  "kpssSarti": "KPSS lisans puan türü ve taban puanı (örn: KPSSP3 en az 70 puan)",
  "yasSiniri": "Yaş şartı (örn: 35 yaşını doldurmamış olmak)",
  "yabanciDil": "YDS veya eşdeğer dil şartı (varsa puan, yoksa 'Aranmıyor')",
  "tecrubeVeSertifika": "Özel şartlar, tecrübe yılı veya sertifikalar",
  "basvuruTarihleri": "Başvuru başlangıç ve son başvuru tarihi",
  "basvuruYeri": "Başvuru adresi veya linki",
  "onemliNotlar": "Sınav şekli veya kritik detay (Örn: Klavye uygulama sınavı vardır)"
}`;
}

/**
 * Google Gemini API üzerinden analiz
 */
async function analyzeWithGemini(prompt) {
  const apiKey = config.ai.geminiApiKey;
  const primaryModel = config.ai.geminiModel || 'gemini-3.5-flash-lite';
  const candidateModels = [primaryModel, 'gemini-3.5-flash', 'gemini-flash-latest'].filter((v, i, a) => a.indexOf(v) === i);

  let lastError = null;

  for (const model of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          })
        });

        if (response.ok) {
          const data = await response.json();
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) return JSON.parse(text);
        }

        const errorText = await response.text();
        lastError = new Error(`Gemini (${model}) ${response.status}: ${errorText}`);

        // If high demand (503) or rate limit (429), wait and retry
        if (response.status === 503 || response.status === 429) {
          await new Promise(r => setTimeout(r, 1200));
        } else {
          break; // Break attempt loop to try next model
        }
      } catch (err) {
        lastError = err;
        await new Promise(r => setTimeout(r, 800));
      }
    }
  }

  throw lastError || new Error('Gemini tüm modellerde başarısız oldu');
}

/**
 * Groq API üzerinden analiz
 */
async function analyzeWithGroq(prompt) {
  const apiKey = config.ai.groqApiKey;
  const model = config.ai.groqModel || 'llama-3.3-70b-versatile';
  const url = 'https://api.groq.com/openai/v1/chat/completions';

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      response_format: { type: 'json_object' }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Groq API Hatası (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const text = data.choices?.[0]?.message?.content;
  return JSON.parse(text);
}

/**
 * Yerel Ollama modeli ile analiz
 */
async function analyzeWithOllama(prompt) {
  const url = `${config.ai.ollamaBaseUrl}/api/generate`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.ai.ollamaModel,
      prompt: prompt,
      format: 'json',
      stream: false
    })
  });

  if (!response.ok) {
    throw new Error(`Ollama API Hatası (${response.status})`);
  }

  const data = await response.json();
  return JSON.parse(data.response);
}

/**
 * Kural Tabanlı Akıllı Ön Eleme ve Analiz (EEM Lisans ve Tüm Lisans 4001 hedefler)
 */
function analyzeWithHeuristics(ilanTitle, ilanContent, explicitKurum = '') {
  const fullText = (ilanTitle + '\n' + ilanContent).toLowerCase();
  const kurum = extractCleanKurum(ilanTitle, explicitKurum);

  // 1. Lisans EEM Mühendislik İfadeleri
  const hasLisansEem = /(elektrik[-\s]?elektronik mühendis|elektrik mühendis|elektronik mühendis|elektronik ve haberleşme mühendis|4611|4619|4629|4639)/i.test(fullText);
  const hasLisansContext = /(lisans|mühendislik fakülte)/i.test(fullText) && /(elektrik|elektronik)/i.test(fullText) && /(mühendis|uzman yardımc)/i.test(fullText);

  // 2. Tüm Lisans Mezunları / 4001 İfadeleri
  const has4001Explicit = /(4001\b|herhangi bir lisans|tüm lisans mezun|fakültelerin herhangi bir lisans|dört yıllık yükseköğretim|4 yıllık lisans program)/i.test(fullText);
  const hasKatipOrBuroLisans = /(zabıt k[aâ]tip|icra k[aâ]tip|yurt yönetim personeli|muhafaza memuru|pomem|büro personeli|zabıta memuru|itfaiye eri|zabıta|itfaiye)/i.test(fullText) &&
                               /(lisans|fakülte|kpssp3|4 yıllık|4001)/i.test(fullText);

  // 3. Önlisans / Tekniker / Teknisyen / İşçi tespiti
  const isTechnicianOrAssociate = /(tekniker|teknisyen|önlisans|ön lisans|meslek yüksekokul|3373|9043|2001|2061)/i.test(fullText);
  const isLabor = /(temizlik görevlisi|güvenlik görevlisi|aşçı|şoför|beden işçisi|bulaşıkçı)/i.test(fullText) &&
                  !/(mühendis|zabıt k[aâ]tip|büro personeli|uzman yardımc)/i.test(fullText);

  // 4. Sadece Doktora / Profesör / Doçent şartı içeren Öğretim Üyeliği kadroları
  const isOnlyProfOrDocent = /(öğretim üyesi|profesör|doçent|doktor öğretim üyesi)/i.test(fullText) && 
                             !/(mühendis\b|mühendisi|uzman yardımc|araştırma görevlisi|öğretim görevlisi)/i.test(fullText);

  let uygunMu = false;
  let kadroTuru = 'EEM';
  let uygunlukNedeni = '';
  let pozisyonAdi = 'Elektrik-Elektronik Mühendisi (Lisans)';

  if (isLabor) {
    uygunMu = false;
    uygunlukNedeni = 'Yalnızca hizmetli/bedeni işçi kadrosudur (Lisans memuriyet kadrosu değildir).';
  } else if (isOnlyProfOrDocent) {
    uygunMu = false;
    uygunlukNedeni = 'Yalnızca doktora ve akademik unvan (Prof./Doç./Dr. Öğr. Üyesi) şartı aranan kadrodur (Lisans mezuniyeti yeterli değildir).';
  } else if (hasLisansEem || hasLisansContext) {
    if (isTechnicianOrAssociate && !hasLisansEem) {
      uygunMu = false;
      uygunlukNedeni = 'İlanda yalnızca önlisans/tekniker/teknisyen düzeyinde elektrik kadrosu bulunuyor (Lisans EEM şartı yok).';
    } else {
      uygunMu = true;
      kadroTuru = has4001Explicit ? 'EEM_VE_4001' : 'EEM';
      uygunlukNedeni = 'Elektrik / Elektronik / Elektrik-Elektronik Mühendisliği 4 yıllık lisans kadrosu (4611/4619/4629) tespit edildi.';
      if (/(araştırma görevlisi|öğretim görevlisi|öğretim elemanı)/i.test(fullText)) {
        pozisyonAdi = 'Araştırma / Öğretim Görevlisi (EEM Lisans)';
      } else if (/uzman yardımc/i.test(fullText)) {
        pozisyonAdi = 'Uzman Yardımcısı (EEM Lisans)';
      } else {
        pozisyonAdi = 'Elektrik-Elektronik Mühendisi (Lisans)';
      }
    }
  } else if (has4001Explicit || hasKatipOrBuroLisans) {
    uygunMu = true;
    kadroTuru = 'TUM_LISANS_4001';
    uygunlukNedeni = 'Herhangi bir 4 yıllık lisans mezununun (4001) başvurabileceği memuriyet kadrosu tespit edildi.';
    if (/zabıt k[aâ]tip/i.test(fullText)) {
      pozisyonAdi = 'Zabıt Kâtibi (Lisans - 4001)';
    } else if (/icra k[aâ]tip/i.test(fullText)) {
      pozisyonAdi = 'İcra Kâtibi (Lisans - 4001)';
    } else if (/yurt yönetim/i.test(fullText)) {
      pozisyonAdi = 'Yurt Yönetim Personeli (Lisans - 4001)';
    } else if (/muhafaza memuru|muayene memuru/i.test(fullText)) {
      pozisyonAdi = 'Gümrük Muhafaza / Muayene Memuru (Lisans - 4001)';
    } else if (/büro personeli/i.test(fullText)) {
      pozisyonAdi = 'Büro Personeli (Lisans - 4001)';
    } else if (/pomem|polis/i.test(fullText)) {
      pozisyonAdi = 'POMEM Polis Memuru (Lisans - 4001)';
    } else if (/zabıta/i.test(fullText)) {
      pozisyonAdi = 'Zabıta Memuru (Lisans - 4001)';
    } else if (/itfaiye/i.test(fullText)) {
      pozisyonAdi = 'İtfaiye Eri (Lisans - 4001)';
    } else {
      pozisyonAdi = 'Memur / Büro Personeli (Tüm Lisans - 4001)';
    }
  } else if (isTechnicianOrAssociate) {
    uygunMu = false;
    uygunlukNedeni = 'İlandaki kadrolar önlisans (tekniker) veya meslek lisesi (teknisyen) düzeyindedir. Lisans şartı bulunmamaktadır.';
  } else {
    uygunMu = false;
    uygunlukNedeni = 'İlan genelinde EEM veya Tüm Lisans (4001) mezuniyeti şartı tespit edilemedi.';
  }

  // KPSS / Sınav puanı tespiti
  let kpssSarti = '2026 KPSS Lisans KPSSP3 Puanı';
  if (/ales/i.test(fullText) && /(araştırma görevlisi|öğretim)/i.test(fullText)) {
    const alesM = fullText.match(/ales[^\d]*(\d{2})/i);
    kpssSarti = `ALES en az ${alesM ? alesM[1] : '70'} puan (Akademik Kadro)`;
  } else if (/kpss\s*şartı\s*aranmamakta/i.test(fullText) || /kpss\s*aranmaz/i.test(fullText)) {
    kpssSarti = 'KPSS şartı aranmıyor (YDS esas)';
  } else {
    const kpssMatch = fullText.match(/kpss\s*(?:puanı|p3|p[0-9]+)?\s*(?:en\s*az\s*)?([0-9]{2})/i);
    if (kpssMatch) {
      kpssSarti = `2026 KPSSP3 en az ${kpssMatch[1]} puan`;
    }
  }

  // Tarih tespiti
  let basvuruTarihleri = 'Resmî ilan takvimi geçerlidir';
  const sonTarihMatch = fullText.match(/son\s*başvuru\s*tarihi\s*[:\s]*(\d{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+\s+\d{4})/i) ||
                        fullText.match(/son\s*başvuru\s*tarihi\s*[:\s]*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  const rangeMatch = fullText.match(/(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*(?:-|ile|\/)\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  const dateWordMatch = fullText.match(/([0-9]{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+\s*(?:-|ile)\s*[0-9]{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+(?:\s+\d{4})?)/i);

  if (sonTarihMatch) {
    basvuruTarihleri = `Son Başvuru: ${sonTarihMatch[1]}`;
  } else if (rangeMatch) {
    basvuruTarihleri = `${rangeMatch[1]} - ${rangeMatch[2]}`;
  } else if (dateWordMatch) {
    basvuruTarihleri = dateWordMatch[1];
  }

  // Kontenjan tespiti
  let kontenjan = '1 Kişi';
  const qMatch = ilanTitle.match(/(\d+)\s*(?:adet|uzman|personel|mühendis|katip|k[aâ]tip)/i) ||
                 fullText.match(/(\d+)\s*(?:adet\s*)?(?:mühendis|personel|katip)/i) ||
                 fullText.match(/kontenjan[^\d]*(\d+)/i);
  if (qMatch) {
    kontenjan = `${qMatch[1]} Kişi`;
  }

  // Yaş sınırı tespiti
  let yasSiniri = 'Genel memuriyet yaş şartı';
  const ageMatch = fullText.match(/([0-9]{2})\s*yaş(?:ını)?\s*(?:doldurmamış|bitirmemiş)/i);
  if (ageMatch) {
    yasSiniri = `${ageMatch[1]} yaşını doldurmamış olmak`;
  }

  return {
    uygunMu: uygunMu,
    kadroTuru: kadroTuru,
    uygunlukNedeni: uygunlukNedeni,
    kurumAdi: kurum,
    pozisyonAdi: uygunMu ? pozisyonAdi : 'Mühendislik / İlgili Pozisyon',
    kontenjan: kontenjan,
    kpssSarti: kpssSarti,
    yasSiniri: yasSiniri,
    yabanciDil: /yds|yökdil/i.test(fullText) ? 'YDS veya eşdeğer dil şartı' : 'Yabancı dil şartı aranmamaktadır',
    tecrubeVeSertifika: 'Özel tecrübe şartı aranmamaktadır',
    basvuruTarihleri: basvuruTarihleri,
    basvuruYeri: 'Kariyer Kapısı / İlgili Kurum Resmî Başvuru Kanalı',
    onemliNotlar: 'Resmi ilan kılavuzunu inceleyiniz.'
  };
}

/**
 * Ana AI Değerlendirme Fonksiyonu
 */
async function evaluateJob(ilanTitle, ilanContent, source, explicitKurum = '') {
  const prompt = buildPrompt(ilanTitle, ilanContent, source);
  let result = null;

  // 1. Google Gemini API
  if (config.ai.provider === 'gemini' && config.ai.geminiApiKey) {
    try {
      console.log(`  🤖 [Gemini AI Analizi]: "${ilanTitle.slice(0, 45)}..."`);
      result = await analyzeWithGemini(prompt);
    } catch (err) {
      console.warn(`  ⚠️ Gemini API çağrısı başarısız oldu (${err.message}). Kural tabanlı analize geçiliyor.`);
    }
  }

  // 2. Groq API
  if (!result && config.ai.provider === 'groq' && config.ai.groqApiKey) {
    try {
      console.log(`  🤖 [Groq AI Analizi]: "${ilanTitle.slice(0, 45)}..."`);
      result = await analyzeWithGroq(prompt);
    } catch (err) {
      console.warn(`  ⚠️ Groq API çağrısı başarısız oldu (${err.message}). Kural tabanlı analize geçiliyor.`);
    }
  }

  // 3. Ollama
  if (!result && config.ai.provider === 'ollama') {
    try {
      console.log(`  🤖 [Ollama AI Analizi]: "${ilanTitle.slice(0, 45)}..."`);
      result = await analyzeWithOllama(prompt);
    } catch (err) {
      console.warn(`  ⚠️ Ollama çağrısı başarısız oldu (${err.message}). Kural tabanlı analize geçiliyor.`);
    }
  }

  // 4. Yedek kural tabanlı analiz
  if (!result) {
    console.log(`  🔍 [Akıllı Kural Analizi]: "${ilanTitle.slice(0, 45)}..."`);
    result = analyzeWithHeuristics(ilanTitle, ilanContent, explicitKurum);
  }

  // 5. Kurum Adı Sanitizasyonu: Yapay zeka veya kuraldan dönen kurum adını temizle
  result.kurumAdi = extractCleanKurum(result.kurumAdi || ilanTitle, explicitKurum);

  // 6. Kadro Türü Belirleme / Garantiye Alma
  if (!result.kadroTuru) {
    const fullCheckText = `${result.uygunlukNedeni || ''} ${result.pozisyonAdi || ''}`.toLowerCase();
    if (/(elektrik|elektronik|mühendis|bilişim|çözümleyici|programcı)/i.test(fullCheckText)) {
      result.kadroTuru = 'EEM';
    } else if (/(4001|tüm lisans|herhangi bir lisans|katip|kâtibi|büro personeli|yurt yönetim|muhafaza|zabıta|itfaiye)/i.test(fullCheckText)) {
      result.kadroTuru = 'TUM_LISANS_4001';
    } else {
      result.kadroTuru = 'EEM';
    }
  }

  // 7. Kesin Tarih ve Süre Doğrulaması (Eski tarihli arşiv ilanlarının kesin elenmesi)
  const fullDateSource = `${result.basvuruTarihleri || ''} ${ilanTitle || ''} ${ilanContent ? ilanContent.slice(0, 1500) : ''}`;
  const storage = require('./storage');
  const dates = storage.extractDates(fullDateSource);
  const turkeyDateStr = storage.getTurkeyDateStr ? storage.getTurkeyDateStr() : new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

  const hasOldYears = /(201[0-9]|202[0-5])/.test(fullDateSource);
  const hasCurrentOrFutureYears = /(202[6-9]|203[0-9])/.test(fullDateSource);

  if ((dates.endDate && dates.endDate < turkeyDateStr) || (hasOldYears && !hasCurrentOrFutureYears)) {
    result.uygunMu = false;
    result.uygunlukNedeni = 'İlanın son başvuru tarihi geçmiş veya eski tarihli arşiv ilanıdır.';
  }

  // 7. Lisans Güvenlik Filtresi (Tekniker/Önlisans kesin eleme garantisi)
  const fullCheckText = `${result.uygunlukNedeni || ''} ${result.pozisyonAdi || ''} ${ilanTitle || ''}`.toLowerCase();
  const mentionsTech = /(tekniker|teknisyen|önlisans|ön lisans|meslek yüksekokul|3373|9043|ortaöğretim|lise)/i.test(fullCheckText);
  const mentionsBachelorValid = /(lisans|mühendis|uzman yardımc|denetçi|müfettiş|ar-ge|bilişim personeli|zabıt k[aâ]tip|icra k[aâ]tip|4001|fakülte)/i.test(fullCheckText);

  if (result.uygunMu && mentionsTech && !mentionsBachelorValid) {
    result.uygunMu = false;
    result.uygunlukNedeni = 'Yalnızca Önlisans veya Ortaöğretim pozisyonu olduğu için elendi (4 yıllık Lisans şartı aranmaktadır).';
  }

  return result;
}

module.exports = {
  extractCleanKurum,
  evaluateJob,
  analyzeWithHeuristics
};
