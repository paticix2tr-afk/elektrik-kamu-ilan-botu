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
                 .replace(/Ba[sşSŞ]kanl[ıiIİ][gğGĞ][ıiIİ]na:?$/i, 'Başkanlığı')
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
             .replace(/Ba[sşSŞ]kanl[ıiIİ][gğGĞ][ıiIİ]na:?/gi, 'Başkanlığı')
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
1. ELEKTRİK-ELEKTRONİK MÜHENDİSLİĞİ (EEM) & MÜHENDİSLİK FAKÜLTESİ LİSANS:
   - 4 Yıllık Lisans: Elektrik Mühendisliği, Elektronik Mühendisliği, Elektrik-Elektronik Mühendisliği (EEM), Elektronik ve Haberleşme Mühendisliği mezunları.
   - GENİŞ KAPSAMLI FAKÜLTE MEZUNİYETİ: İlanda kadro unvanı ne olursa olsun (Zabıta Memuru, İtfaiye Eri, Müfettiş/Uzman Yardımcısı, Kontrolör, Büro Personeli, Mühendis vb.) özel şartlarda "Mühendislik Fakültesi", "Mühendislik ve Mimarlık Fakültesi", "Elektrik ve Elektronik Fakültesi" veya "Fakültelerin Elektrik/Elektronik bölümleri" mezuniyeti isteniyorsa, Elektrik-Elektronik Mühendisleri bu kadrolara başvurabildiği için KESİNLİKLE UYGUNDUR (uygunMu: true, kadroTuru: "EEM").
   - Nitelik Kodları: 4611, 4619, 4629, 4639.
   - Kadrolar: Mühendis, Çözümleyici, Programcı, Bilişim Personeli, Uzman/Müfettiş Yardımcısı, Teknik Görevli, Zabıta Memuru (EEM/Müh. Fakültesi mezunu), Ar-Ge vb.

2. TÜM LİSANS MEZUNLARI (4001 NİTELİK KODU & BÖLÜM AYRIMSIZ GENEL LİSANS KADROLARI):
   - 4001 Nitelik Kodu Kuralı: "Herhangi bir lisans programından mezun olmak".
   - SADECE VE SADECE bölüm ayrımı gözetmeksizin TÜM 4 YILLIK LİSANS mezunlarının başvurabildiği kadrolardır.
   - Gerçek 4001 Pozisyon Örnekleri:
     * Adalet Bakanlığı: Zabıt Kâtibi (Lisans), İcra Kâtibi (Lisans), Cezaevi Kâtibi (Lisans), Mübaşir (Lisans)
     * Gençlik ve Spor Bakanlığı (GSB): Yurt Yönetim Personeli (Lisans - 4001)
     * Ticaret Bakanlığı: Muayene Memuru (Lisans), Gümrük Muhafaza Memuru (Lisans - 4001)
     * EGM / Polis Akademisi: POMEM (Polis Meslek Eğitim Merkezleri - Lisans mezunları)
     * MSB / TSK: Sözleşmeli Subay (Tüm Lisans mezunlarına açık genel sınıflar)

⚠️ KRİTİK KURAL - ÇOKLU EĞİTİM DÜZEYİ İÇEREN BÜYÜK ALIMLAR:
Büyük kamu alımlarında (İçişleri Bakanlığı, Sağlık Bakanlığı, Üniversiteler, Belediyeler vb.) aynı ilanda aynı anda Lisans, Önlisans ve Ortaöğretim kadroları bulunabilir.
- İlan metninde veya başlığında "önlisans", "lise", "ortaöğretim", "KPSSP93", "KPSSP94" geçiyor diye ilanı ASLA toptan eleme!
- İlanın içinde Lisans düzeyinde Elektrik-Elektronik Mühendisliği, Mühendislik / Mühendislik-Mimarlık Fakültesi VEYA Tüm Lisans (4001) mezunlarının başvurabileceği EN AZ BİR pozisyon var mı diye bak.
- Eğer ilan genelinde böyle en az bir Lisans kadrosu yer alıyorsa bu ilan KESİNLİKLE UYGUNDUR (uygunMu: true).
- Yalnızca ve yalnızca ilandaki BÜTÜN kadrolar Önlisans/Lise ise (hiçbir lisans EEM/4001 kadrosu yoksa) uygunMu: false ver.

⚠️ KRİTİK KURAL - ZABITA / İTFAİYE / BÜRO PERSONELİ / BELEDİYE İLANLARI:
- Eğer belediye zabıta/itfaiye veya personel kadrosu için "Elektrik-Elektronik Mühendisi", "Mühendislik Fakültesi" veya "Mühendislik ve Mimarlık Fakültesi" mezuniyeti istiyorsa KESİNLİKLE UYGUNDUR (kadroTuru: "EEM").
- Eğer açıkça "4001" veya "herhangi bir lisans programından mezun olmak" şartı varsa KESİNLİKLE UYGUNDUR (kadroTuru: "TUM_LISANS_4001").
- Ancak sadece Önlisans mezunları alınıyorsa VEYA sadece İnşaat, Çevre, Kamu Yönetimi gibi EEM dışı spesifik bölümler aranıyorsa uygunMu: false olmalıdır.

GÖREV:
Aşağıdaki kamu iş ilanını detaylıca incele ve Elektrik-Elektronik Mühendisliği mezunlarının başvurabileceği bir kadro (EEM kadrosu VEYA Tüm Lisans Mezunlarına Açık 4001 kadrosu) olup olmadığını belirle.

İLAN BAŞLIĞI: ${ilanTitle || ''}
KAYNAK: ${source || ''}

İLAN METNİ / DETAYI:
${(ilanContent || '').slice(0, 50000)}

KESİN UYGUNLUK VE ELEME KURALLARI:
1. KESİNLİKLE UYGUN DEĞİL (uygunMu: false):
   - KURUM İÇİ DUYURULAR / MEVCUT PERSONEL EĞİTİM / GÖREVDE YÜKSELME: Yalnızca kurumun kendi mevcut personeline yönelik görevde yükselme, unvan değişikliği, kurum içi naklen atama veya kurum personeli yurt dışı eğitim/yüksek lisans duyuruları (örn. Sermaye Piyasası Kurulu Personeli Yurt Dışı Eğitim İlanı) dışarıdan genel başvuruya kapalıdır ve KESİNLİKLE UYGUN DEĞİLDİR (uygunMu: false).
   - YALNIZCA ÖNLİSANS VE LİSE ALIMI: İlan YALNIZCA önlisans (2 yıllık MYO, KPSSP93, 3001 vb.) veya ortaöğretim (lise, KPSSP94, 2001 vb.) düzeyinde ise ve hiçbir Lisans EEM/4001 kadrosu içermiyorsa KESİNLİKLE UYGUN DEĞİLDİR (Örneğin Zeytinburnu Belediyesi önlisans zabıta alımı gibi).
   - DİĞER BÖLÜMLERİN LİSTELENDİĞİ İLANLAR (KESİN ELEME): İlanda İnşaat Mühendisliği, Makine Mühendisliği, Çevre Mühendisliği, Ziraat Mühendisliği, Kamu Yönetimi, İşletme, İktisat, Hukuk vb. spesifik bölümler aranıyor; fakat Elektrik-Elektronik, Mühendislik Fakültesi veya 4001 genel lisans şartı bulunmuyorsa KESİNLİKLE UYGUN DEĞİLDİR (Örneğin Gaziosmanpaşa Belediyesi zabıta alımı gibi).
   - İÇERİK GÜVENCESİ VE EKSİK METİN KORUMASI: İlan metninde kadro ve bölüm şartları teknik bir sebeple tam yer almıyorsa, ancak ilanda Elektrik, Elektronik, Bilişim, Mühendislik veya Genel Lisans (4001) kadrosu geçiyorsa veya genel personel alımı olup detaylar harici duyuruda ise PEŞİNEN UYGUN DEĞİL DEME! Bu durumda "icerikYetersiz": true olarak işaretle. Sadece ve sadece bütün şartlar okunup adayın başvuramayacağı kesinleştiğinde uygunMu: false ver.
   - ESKİ ARŞİV İLANLARI (KESİN ELEME): Bugünün yılı 2026'dır. Başvuru süresi geçmiş veya 2026 yılından önceki eski tarihli ilanlar KESİNLİKLE uygunMu: false olmalıdır.
   - Bedeni işçilik ve hizmetli kadroları (temizlik, güvenlik, şoför, aşçı vb.) KESİNLİKLE UYGUN DEĞİLDİR.
2. UYGUN (uygunMu: true):
   - İlanda Lisans düzeyinde Elektrik / Elektronik / Elektrik-Elektronik / Elektronik ve Haberleşme Mühendisliği veya Mühendislik / Mühendislik-Mimarlık Fakültesi mezuniyeti aranıyorsa -> true (kadroTuru: "EEM").
   - İlanda metin üzerinden açıkça teyit edilmiş "4001" nitelik kodu veya herhangi bir bölüm şartı aranmaksızın "Herhangi bir 4 yıllık lisans programından mezun olmak" şartı varsa -> true (kadroTuru: "TUM_LISANS_4001"). DİKKAT: Doktora, tezli yüksek lisans veya "fen ve mühendislik bilimlerinde doktora" gibi lisansüstü akademik ihtisas şartı koşan ilanlar 4001 DEĞİLDİR, EEM / Mühendislik veya akademik kadro olarak değerlendirilmelidir.
   - İlanda hem EEM kadrosu hem de teyitli 4001 kadrosu birlikte varsa -> true (kadroTuru: "EEM_VE_4001").
   - "kadroTuru" alanı ASLA boş veya tanımsız (undefined) olamaz! Sadece "EEM", "TUM_LISANS_4001" veya "EEM_VE_4001" değerlerinden birini alabilir.
3. KURUM ADI:
   - İlanı yayımlayan kurumun RESMİ ve TEMİZ adını yaz (Örn: "Adalet Bakanlığı", "İçişleri Bakanlığı", "Karayolları Genel Müdürlüğü", "Necmettin Erbakan Üniversitesi").
   - Başındaki saat (örn. 00:15), sonundaki tarihler (örn. (03.12.2026)) veya personel sayısı ("406 Sözleşmeli Personel Alacak") gibi fazlalıkları KESİNLİKLE EKLEME!

Çıktıyı SADECE ve KESİNLİKLE aşağıdaki JSON formatında ver, başına veya sonuna markdown (\`\`\`json) ekleme:

{
  "uygunMu": true veya false,
  "icerikYetersiz": false,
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
  const fullText = (ilanTitle + '\n' + ilanContent).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  const kurum = extractCleanKurum(ilanTitle, explicitKurum);

  // 0. Kurum İçi / Mevcut Personel Duyurusu Elemesi
  const isInternalOnly = /(kurum\s*personeli|personeli\s*yurt\s*dışı|yurt\s*dışı\s*(?:eğitim|öğrenim|lisansüstü)|görevde\s*yükselme|unvan\s*değişikliği|kurum\s*içi|personeline\s*yönelik|kurum(?:umuz)?(?:un)?da\s*(?:en\s*az\s*)?\d+\s*yıl|hizmeti\s*bulunan\s*personel|kurum\s*çalışan)/i.test(fullText);
  if (isInternalOnly) {
    return {
      uygunMu: false,
      icerikYetersiz: false,
      kadroTuru: 'EEM',
      uygunlukNedeni: 'Yalnızca kurumun mevcut personeline yönelik kurum içi duyuru / görevde yükselme / yurt dışı eğitim ilanıdır (genel başvuruya açık değildir).',
      kurumAdi: kurum,
      pozisyonAdi: 'Kurum İçi Duyuru',
      kontenjan: '1 Kişi',
      kpssSarti: 'Kurum İçi Şartlar',
      yasSiniri: 'Mevzuata uygun',
      yabanciDil: 'Aranmıyor',
      tecrubeVeSertifika: 'Mevcut Kurum Personeli Olmak',
      basvuruTarihleri: 'Resmî duyuru takvimi',
      basvuruYeri: 'Kurum İçi Başvuru',
      onemliNotlar: 'Dışarıdan genel memuriyet başvurusuna kapalıdır.'
    };
  }

  // 1. Lisans EEM ve Mühendislik Fakültesi İfadeleri
  const hasLisansEem = /(elektrik[-\s]?elektronik mühendis|elektrik mühendis|elektronik mühendis|elektronik ve haberleşme mühendis|4611|4619|4629|4639)/i.test(fullText);
  const hasEngineeringFaculty = /(mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakültesi|mühendislik\s*fakülteler|elektrik[-\s]?elektronik\s*fakültesi|mühendislik\s*lisans)/i.test(fullText);
  const hasLisansContext = ((/(lisans|mühendislik fakülte|fakülte)/i.test(fullText) && /(elektrik|elektronik)/i.test(fullText) && /(mühendis|uzman yardımc|zabıta|kontrolör|memur)/i.test(fullText)) || hasEngineeringFaculty);

  // 2. Tüm Lisans Mezunları / 4001 İfadeleri (Sadece açık ve teyitli şartlar)
  const has4001Explicit = /(4001\b|herhangi bir lisans|tüm lisans mezun|fakültelerin herhangi bir lisans|dört yıllık yükseköğretim|4 yıllık lisans program|bölüm fark etmeksizin)/i.test(fullText);
  // Mevzuat gereği tüm lisans mezunlarına açık olduğu kesin olan merkezi kadrolar (Katip, Yurt Yönetim, vb.)
  const hasDefinite4001Position = /(zabıt\s*k[a\u00e2]ti[pb]|icra\s*k[a\u00e2]ti[pb]|k[a\u00e2]ti[pb]|yurt yönetim|muhafaza memur|pomem)/i.test(fullText) &&
                                 /(lisans|fakülte|kpssp3|4 yıllık)/i.test(fullText);

  // 3. Spesifik diğer branşlar (EEM olmayan, Fakülte kapsamına girmeyen ve 4001 olmayan)
  const hasSpecificOtherBranches = /(inşaat mühendis|çevre mühendis|ziraat mühendis|orman mühendis|maden mühendis|harita mühendis|veteriner|kamu yönetimi|siyaset bilimi|maliye)/i.test(fullText);

  // 4. Önlisans / Tekniker / Teknisyen / İşçi tespiti (Çoklu eğitim düzeyi korumalı)
  const hasBachelorLevel = /(lisans|fakülte|kpssp3|4 yıllık|dört yıllık|mühendis)/i.test(fullText);
  const isTechnicianOrAssociate = /(tekniker|teknisyen|önlisans|ön lisans|meslek yüksekokul|3373|9043|2001|2061)/i.test(fullText);
  const isOnlyAssociateOrLabor = isTechnicianOrAssociate && !hasBachelorLevel;
  const isLabor = /(temizlik görevlisi|güvenlik görevlisi|aşçı|şoför|beden işçisi|bulaşıkçı)/i.test(fullText) &&
                  !/(mühendis|zabıt\s*k[a\u00e2]ti[pb]|k[a\u00e2]ti[pb]|büro personeli|uzman yardımc)/i.test(fullText);

  // 5. Sadece Doktora / Profesör / Doçent şartı içeren Öğretim Üyeliği kadroları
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
  } else if (isOnlyAssociateOrLabor) {
    uygunMu = false;
    uygunlukNedeni = 'İlandaki kadrolar yalnızca önlisans (tekniker/MYO) veya meslek lisesi (teknisyen) düzeyindedir. Lisans şartı bulunmamaktadır.';
  } else if (hasSpecificOtherBranches && !hasLisansEem && !hasEngineeringFaculty && !has4001Explicit) {
    uygunMu = false;
    uygunlukNedeni = 'İlanda diğer spesifik lisans branşları aranmakta olup Elektrik-Elektronik, Mühendislik Fakültesi veya genel 4001 lisans şartı bulunmamaktadır.';
  } else if (hasLisansEem || hasLisansContext) {
    if (isOnlyAssociateOrLabor) {
      uygunMu = false;
      uygunlukNedeni = 'İlanda yalnızca önlisans/tekniker/teknisyen düzeyinde elektrik kadrosu bulunuyor (Lisans EEM şartı yok).';
    } else {
      uygunMu = true;
      kadroTuru = has4001Explicit ? 'EEM_VE_4001' : 'EEM';
      uygunlukNedeni = hasEngineeringFaculty
        ? 'Mühendislik / Mühendislik ve Mimarlık Fakültesi lisans mezunlarının başvurabileceği kadro tespit edildi.'
        : 'Elektrik / Elektronik / Elektrik-Elektronik Mühendisliği 4 yıllık lisans kadrosu (4611/4619/4629) tespit edildi.';
      if (/(araştırma görevlisi|öğretim görevlisi|öğretim elemanı)/i.test(fullText)) {
        pozisyonAdi = 'Araştırma / Öğretim Görevlisi (EEM Lisans)';
      } else if (/uzman yardımc/i.test(fullText)) {
        pozisyonAdi = 'Uzman Yardımcısı (EEM Lisans)';
      } else if (/zabıta/i.test(fullText)) {
        pozisyonAdi = 'Zabıta Memuru (EEM / Mühendislik Lisans)';
      } else {
        pozisyonAdi = 'Elektrik-Elektronik Mühendisi (Lisans)';
      }
    }
  } else if (has4001Explicit || hasDefinite4001Position) {
    uygunMu = true;
    kadroTuru = 'TUM_LISANS_4001';
    uygunlukNedeni = 'Herhangi bir 4 yıllık lisans mezununun (4001) başvurabileceği memuriyet kadrosu tespit edildi.';
    if (/(zabıt|k[a\u00e2]ti[pb])/i.test(fullText) && !/icra/i.test(fullText)) {
      pozisyonAdi = 'Zabıt Kâtibi (Lisans - 4001)';
    } else if (/icra/i.test(fullText)) {
      pozisyonAdi = 'İcra Kâtibi (Lisans - 4001)';
    } else if (/yurt yönetim/i.test(fullText)) {
      pozisyonAdi = 'Yurt Yönetim Personeli (Lisans - 4001)';
    } else if (/muhafaza memuru|muayene memuru/i.test(fullText)) {
      pozisyonAdi = 'Gümrük Muhafaza / Muayene Memuru (Lisans - 4001)';
    } else if (/pomem|polis/i.test(fullText)) {
      pozisyonAdi = 'POMEM Polis Memuru (Lisans - 4001)';
    } else if (/büro personeli/i.test(fullText)) {
      pozisyonAdi = 'Büro Personeli (Lisans - 4001)';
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
  // 0. İÇERİK GÜVENCESİ: İlan metni boş veya yetersiz ise peşinen eleme yapılmaz!
  const hasSubstantialContent = ilanContent && ilanContent.trim().length > 120;
  if (!hasSubstantialContent) {
    const isEemTitle = /(elektrik|elektronik|haberleşme|mühendis)/i.test(ilanTitle);
    const is4001Title = /(4001|tüm lisans|zabıt k[aâ]tibi|yurt yönetim|muhafaza|pomem)/i.test(ilanTitle);
    const isGeneralRecruit = /(sözleşmeli personel|personel alım|kamu personeli|sınav duyurusu)/i.test(ilanTitle);

    if (isEemTitle || is4001Title || isGeneralRecruit) {
      console.warn(`  ⚠️ [İçerik Yetersiz]: "${ilanTitle}". Tam metin henüz çekilemediği için kalıcı eleme yapılmıyor.`);
      return {
        uygunMu: isEemTitle || is4001Title,
        icerikYetersiz: true,
        kadroTuru: isEemTitle ? 'EEM' : 'TUM_LISANS_4001',
        uygunlukNedeni: 'İlan detay metni henüz tam çekilemedi, detaylar resmî kaynaktan teyit edilmelidir.',
        kurumAdi: extractCleanKurum(ilanTitle, explicitKurum),
        pozisyonAdi: isEemTitle ? 'Elektrik-Elektronik Mühendisi' : 'Personel / Mühendis Kadrosu',
        kontenjan: 'Belirtilmemiş',
        kpssSarti: 'İlgili KPSS Lisans Puanı',
        yasSiniri: 'Mevzuata uygun yaş şartı',
        yabanciDil: 'Resmi kılavuza bakınız',
        tecrubeVeSertifika: 'Resmi kılavuza bakınız',
        basvuruTarihleri: 'Resmi ilan takvimi',
        basvuruYeri: 'Resmi Başvuru Kanalı',
        onemliNotlar: 'İlan detayları resmi başvuru sayfasından kontrol edilmelidir.'
      };
    }
  }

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
    } else if (/(4001|tüm lisans|herhangi bir lisans|katip|kâtibi|yurt yönetim|muhafaza|pomem)/i.test(fullCheckText)) {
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

  // 8. Çok Katmanlı Güvenlik ve Kesin Eleme Filtreleri (Önlisans, Yanıltıcı Zabıta/4001 ve Alakasız Branşlar)
  if (result.uygunMu) {
    const combinedLower = `${ilanTitle || ''}\n${ilanContent || ''}\n${result.pozisyonAdi || ''}\n${result.uygunlukNedeni || ''}`.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
    
    // A. Kurum İçi / Görevde Yükselme / Mevcut Personel Eğitimi Elemesi:
    const isInternalOnly = /(kurum\s*personeli|personeli\s*yurt\s*dışı|yurt\s*dışı\s*(?:eğitim|öğrenim|lisansüstü)|görevde\s*yükselme|unvan\s*değişikliği|kurum\s*içi|personeline\s*yönelik|kurum(?:umuz)?(?:un)?da\s*(?:en\s*az\s*)?\d+\s*yıl|hizmeti\s*bulunan\s*personel|kurum\s*çalışan)/i.test(combinedLower);
    if (isInternalOnly) {
      result.uygunMu = false;
      result.uygunlukNedeni = 'Yalnızca kurumun mevcut personeline yönelik kurum içi duyuru / görevde yükselme / yurt dışı eğitim ilanıdır (genel başvuruya açık değildir).';
    }

    // B. Yalnızca Önlisans / Lise kontrolü:
    // Eğer ilanın genelinde hiçbir Lisans/Mühendislik kanıtı yoksa ve sadece önlisans/ortaöğretim varsa elenir
    const hasAssociateOrTech = /(önlisans|ön lisans|kpssp93|meslek yüksekokul|ortaöğretim|kpssp94)/i.test(combinedLower);
    const hasBachelorProof = /(lisans|mühendislik fakülte|kpssp3|4 yıllık|dört yıllık|fakültelerin|4611|4619|4629)/i.test(combinedLower);
    
    if (result.uygunMu && hasAssociateOrTech && !hasBachelorProof) {
      result.uygunMu = false;
      result.uygunlukNedeni = 'Yalnızca Önlisans (KPSSP93) veya Meslek Yüksekokulu mezuniyeti şartı arandığı için elendi (4 yıllık Lisans şartı aranmaktadır).';
    }

    // C. Belediye Zabıta / İtfaiye / Büro Personeli / Memur Kontrolü:
    // Zabıta/İtfaiye/Memur alımı ise, METİNDE AÇIKÇA:
    // 1) '4001' veya 'herhangi bir lisans', VEYA
    // 2) 'elektrik/elektronik', VEYA
    // 3) 'mühendislik fakültesi' / 'mühendislik ve mimarlık fakültesi' bulunmalıdır!
    const isMunicipalOrGeneralOfficer = /(zabıta|itfaiye eri|itfaiye memuru)/i.test(combinedLower);
    if (result.uygunMu && isMunicipalOrGeneralOfficer) {
      const hasVerified4001 = /(4001\b|herhangi bir lisans|tüm lisans mezun|fakültelerin herhangi bir lisans|bölüm fark etmeksizin|tüm lisans program)/i.test(combinedLower);
      const hasVerifiedEem = /(elektrik[-\s]?elektronik|elektrik mühendis|elektronik mühendis|haberleşme|4611|4619|4629)/i.test(combinedLower);
      const hasVerifiedFaculty = /(mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakültesi|mühendislik\s*fakülteler|elektrik[-\s]?elektronik\s*fakültesi)/i.test(combinedLower);
      
      if (!hasVerified4001 && !hasVerifiedEem && !hasVerifiedFaculty) {
        result.uygunMu = false;
        result.uygunlukNedeni = 'Belediye ilanında Elektrik-Elektronik Mühendisliği, Mühendislik Fakültesi veya metin üzerinden doğrulanmış 4001 (tüm lisans mezunları) şartı bulunmamaktadır.';
      }
    }

    // D. Spesifik diğer mühendislik / İİBF bölümlerinin aranıp EEM veya Fakülte şartının aranmadığı durumlar:
    const mentionsOtherBranches = /(inşaat mühendis|çevre mühendis|ziraat mühendis|orman mühendis|maden mühendis|harita mühendis|veteriner|kamu yönetimi|siyaset bilimi|maliye)/i.test(combinedLower);
    const mentionsEemBranch = /(elektrik[-\s]?elektronik|elektrik mühendis|elektronik mühendis|haberleşme mühendis|4611|4619|4629|4639)/i.test(combinedLower);
    const mentionsFaculty = /(mühendislik\s*(?:ve\s*mimarlık|-mimarlık)?\s*fakültesi|mühendislik\s*fakülteler|elektrik[-\s]?elektronik\s*fakültesi)/i.test(combinedLower);
    const mentionsExplicit4001 = /(4001\b|herhangi bir lisans|tüm lisans mezun|fakültelerin herhangi bir lisans|bölüm fark etmeksizin)/i.test(combinedLower);

    if (result.uygunMu && mentionsOtherBranches && !mentionsEemBranch && !mentionsFaculty && !mentionsExplicit4001) {
      result.uygunMu = false;
      result.uygunlukNedeni = 'İlanda diğer spesifik branşlar (İnşaat, Çevre, Kamu Yönetimi vb.) aranmakta olup Elektrik-Elektronik Mühendisliği, Mühendislik Fakültesi veya 4001 genel lisans şartı bulunmamaktadır.';
    }

    // E. 4001 Kategorizasyon Denetimi ve Düzeltmesi (Doktora / Fen-Mühendislik İhtisas Alımları):
    if (result.uygunMu && result.kadroTuru === 'TUM_LISANS_4001') {
      const hasDoctorateOrMasterOnly = /(doktora\s*(?:yapmış|tamamlamış|mezun)|tezli\s*yüksek\s*lisans)/i.test(combinedLower);
      const mentionsFenMuhendislik = /(fen\s*ve\s*mühendislik|mühendislik\s*fakültesi)/i.test(combinedLower);
      if (hasDoctorateOrMasterOnly || mentionsFenMuhendislik) {
        result.kadroTuru = 'EEM';
      }
    }

    // F. kadroTuru kesin güvencesi (Asla undefined veya geçersiz olamaz):
    if (result.uygunMu) {
      if (!result.kadroTuru || !['EEM', 'TUM_LISANS_4001', 'EEM_VE_4001'].includes(result.kadroTuru)) {
        result.kadroTuru = 'EEM';
      }
    }
  }

  return result;
}

module.exports = {
  extractCleanKurum,
  evaluateJob,
  analyzeWithHeuristics
};
