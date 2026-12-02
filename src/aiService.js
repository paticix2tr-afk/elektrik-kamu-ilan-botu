const config = require('./config');

/**
 * Yapay zeka modeline gönderilecek sistem ve görev istemi
 */
function buildPrompt(ilanTitle, ilanContent, source) {
  return `Sen Türkiye'deki kamu kurumları, bakanlıklar, üniversiteler, kalkınma ajansları ve belediyelerin personel alım ilanlarını analiz eden uzman bir kariyer danışmanısın.

GÖREV:
Aşağıdaki kamu iş ilanını detaylıca incele ve ELEKTRİK MÜHENDİSLİĞİ, ELEKTRONİK MÜHENDİSLİĞİ veya ELEKTRİK-ELEKTRONİK MÜHENDİSLİĞİ (veya Elektronik ve Haberleşme) lisans mezunlarının bu ilandaki herhangi bir pozisyona (Mühendis, Uzman Yardımcısı, Denetçi Yardımcısı, AR-GE personeli, Programcı vb.) BAŞVURUP BAŞVURAMAYACAĞINI tespit et.

İLAN BAŞLIĞI: ${ilanTitle}
KAYNAK: ${source}

İLAN METNİ / DETAYI:
${ilanContent.slice(0, 15000)}

KURALLAR:
1. Eğer ilan sadece İnşaat, Makine, Hukuk, İktisat, Sağlık veya İşçi (şoför, temizlikçi, elektrik teknisyeni/ustası) alımıysa ve lisans düzeyinde Elektrik/Elektronik/Elektrik-Elektronik Mühendisi almıyorsa "uygunMu" DEĞERİNİ false YAP.
2. Eğer ilanda açıkça "Elektrik Mühendisliği", "Elektronik Mühendisliği", "Elektrik-Elektronik Mühendisliği", 4611 veya 4619 lisans kodu geçiyorsa ya da "Mühendislik Fakültelerinin ilgili bölümleri" denilip bu bölümler dahil ediliyorsa "uygunMu" DEĞERİNİ true YAP.
3. Çıktıyı SADECE ve KESİNLİKLE aşağıdaki JSON formatında ver, başına veya sonuna markdown (örn. \`\`\`json) ekleme:

{
  "uygunMu": true veya false,
  "uygunlukNedeni": "Elektrik-Elektronik Mühendisinin başvurabileceği pozisyon ve gerekçe açıklaması",
  "kurumAdi": "İlanı veren kurumun adı",
  "pozisyonAdi": "Başvurulabilecek pozisyon veya kadro unvanı (örn: Mühendis, Uzman Yardımcısı)",
  "kontenjan": "Kontenjan sayısı (örn: 2 veya Belirtilmemiş)",
  "kpssSarti": "KPSS puan türü ve taban puanı (örn: KPSSP3 en az 70 puan)",
  "yasSiniri": "Yaş şartı (örn: 35 yaşını doldurmamış olmak / 01.01.1991 sonrası doğumlular)",
  "yabanciDil": "YDS veya eşdeğer dil şartı (örn: YDS C düzeyi veya Dil şartı aranmamaktadır)",
  "tecrubeVeSertifika": "Özel şartlar, tecrübe yılı, sertifikalar veya ehliyet",
  "basvuruTarihleri": "Başvuru başlangıç ve son başvuru tarihi",
  "basvuruYeri": "Başvuru adresi veya linki (örn: Kariyer Kapısı veya şahsen)",
  "onemliNotlar": "Sınav şekli (yazılı/sözlü/mülakat), ikamet şartı veya dikkat edilmesi gereken kritik detay"
}`;
}

/**
 * Google Gemini API üzerinden ücretsiz analiz
 */
async function analyzeWithGemini(prompt) {
  const apiKey = config.ai.geminiApiKey;
  const model = config.ai.geminiModel || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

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

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini API Hatası (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini boş yanıt döndürdü');

  return JSON.parse(text);
}

/**
 * Groq API üzerinden ücretsiz analiz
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
 * Kural Tabanlı Akıllı Ön Eleme ve Analiz (API Key olmadığında veya yedek olarak devreye girer)
 */
function analyzeWithHeuristics(ilanTitle, ilanContent) {
  const fullText = (ilanTitle + '\n' + ilanContent).toLowerCase();

  // Hedef kelimelerin varlığı
  const hasEem = /elektrik[-\s]?elektronik|elektrik mühendis|elektronik mühendis|elektronik ve haberleşme|4611|4619/i.test(fullText);
  const hasEngineer = /mühendis|uzman yardımc|alan uzmanı|araştırmacı|bilişim/i.test(fullText);
  const isTechnicianOnly = /teknisyen|tekniker|elektrik ustası|şoför|temizlik/i.test(ilanTitle.toLowerCase()) && !hasEem;

  const uygunMu = hasEem || (hasEngineer && !isTechnicianOnly && /lisans/i.test(fullText));

  // KPSS puanı tespiti
  let kpssSarti = 'İlan metninde kontrol edilmeli';
  const kpssMatch = fullText.match(/kpss\s*(?:puanı|p3|p[0-9]+)?\s*(?:en\s*az\s*)?([0-9]{2})/i);
  if (kpssMatch) {
    kpssSarti = `KPSSP3 en az ${kpssMatch[1]} puan`;
  }

  // Tarih tespiti
  let basvuruTarihleri = 'Detay linkinde belirtilmektedir';
  const dateMatch = fullText.match(/([0-9]{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+\s*(?:-|ile)\s*[0-9]{1,2}\s+[a-zA-ZğüşıöçİĞÜŞÖÇ]+)/i);
  if (dateMatch) {
    basvuruTarihleri = dateMatch[1];
  }

  // Yaş sınırı tespiti
  let yasSiniri = '35 yaş (Genel memur kuralı)';
  const ageMatch = fullText.match(/([0-9]{2})\s*yaş(?:ını)?\s*(?:doldurmamış|bitirmemiş)/i);
  if (ageMatch) {
    yasSiniri = `${ageMatch[1]} yaşını doldurmamış olmak`;
  }

  return {
    uygunMu: uygunMu,
    uygunlukNedeni: uygunMu
      ? 'İlan metninde Elektrik/Elektronik/Haberleşme Mühendisliği veya ilgili lisans kadroları tespit edildi.'
      : 'İlan genelinde Elektrik-Elektronik Mühendisliği lisans şartı tespit edilemedi.',
    kurumAdi: ilanTitle.split(/[-–|]/)[0]?.trim() || 'Kamu Kurumu',
    pozisyonAdi: hasEem ? 'Elektrik / Elektronik / EEM Mühendisi / Uzman Yrd.' : 'Mühendislik / Uzmanlık Pozisyonu',
    kontenjan: 'İlan detayından bakınız',
    kpssSarti: kpssSarti,
    yasSiniri: yasSiniri,
    yabanciDil: /yds|yökdil/i.test(fullText) ? 'Yabancı dil (YDS) şartı aranabilir' : 'Yabancı dil şartı aranmamaktadır',
    tecrubeVeSertifika: 'Özel şartlar ilan kılavuzundadır',
    basvuruTarihleri: basvuruTarihleri,
    basvuruYeri: 'Kariyer Kapısı veya Kurum Web Sitesi',
    onemliNotlar: 'Kural tabanlı ön değerlendirme yapıldı. Kesin başvuru kılavuzunu inceleyiniz.'
  };
}

/**
 * Ana AI Değerlendirme Fonksiyonu
 */
async function evaluateJob(ilanTitle, ilanContent, source) {
  const prompt = buildPrompt(ilanTitle, ilanContent, source);

  // 1. Kullanıcı Gemini API Key tanımlamışsa
  if (config.ai.provider === 'gemini' && config.ai.geminiApiKey) {
    try {
      console.log(`  🤖 [Gemini AI Analizi]: "${ilanTitle.slice(0, 45)}..."`);
      return await analyzeWithGemini(prompt);
    } catch (err) {
      console.warn(`  ⚠️ Gemini API çağrısı başarısız oldu (${err.message}). Kural tabanlı analize geçiliyor.`);
    }
  }

  // 2. Kullanıcı Groq API Key tanımlamışsa
  if (config.ai.provider === 'groq' && config.ai.groqApiKey) {
    try {
      console.log(`  🤖 [Groq AI Analizi]: "${ilanTitle.slice(0, 45)}..."`);
      return await analyzeWithGroq(prompt);
    } catch (err) {
      console.warn(`  ⚠️ Groq API çağrısı başarısız oldu (${err.message}). Kural tabanlı analize geçiliyor.`);
    }
  }

  // 3. Yerel Ollama tanımlıysa
  if (config.ai.provider === 'ollama') {
    try {
      console.log(`  🤖 [Ollama AI Analizi]: "${ilanTitle.slice(0, 45)}..."`);
      return await analyzeWithOllama(prompt);
    } catch (err) {
      console.warn(`  ⚠️ Ollama çağrısı başarısız oldu (${err.message}). Kural tabanlı analize geçiliyor.`);
    }
  }

  // 4. API Key yoksa akıllı kural tabanlı analiz
  console.log(`  🔍 [Akıllı Ön Analiz]: "${ilanTitle.slice(0, 45)}..."`);
  return analyzeWithHeuristics(ilanTitle, ilanContent);
}

module.exports = {
  evaluateJob,
  analyzeWithHeuristics
};
