require('dotenv').config();

module.exports = {
  // Telegram Bot Yapılandırması
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    adminChatId: process.env.TELEGRAM_CHAT_ID || '',
    checkIntervalMinutes: parseInt(process.env.CHECK_INTERVAL_MINUTES || '60', 10),
  },

  // AI Servis Yapılandırması
  ai: {
    provider: process.env.AI_PROVIDER || 'gemini', // 'gemini', 'groq', 'ollama'
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2',
  },

  // Meslek ve Arama Anahtar Kelimeleri
  keywords: [
    'elektrik',
    'elektronik',
    'haberleşme',
    'elektrik-elektronik',
    'elektrik ve elektronik',
    'elektronik ve haberleşme',
    'eem',
    '4611',
    '4619',
    '4629',
    '4001',
    'tüm lisans',
    'herhangi bir lisans',
    'genel lisans',
  ],

  // Genel Mühendislik ve Uzmanlık Filtresi (Büyük alımların kaçmaması için)
  broadKeywords: [
    'mühendis',
    'uzman yardımcısı',
    'uzman personel',
    'teknik personel',
    'denetçi yardımcısı',
    'programcı',
    'çözümleyici',
    'ar-ge',
    'bilişim',
    'bilişim personeli',
    'kalkınma ajansı',
    'sözleşmeli personel',
    'kamu personeli',
    'personel alım',
    'merkez ve taşra',
    '4/b',
    'zabıt katibi',
    'zabıt kâtibi',
    'icra katibi',
    'icra kâtibi',
    'büro personeli',
    'yurt yönetim',
    'muhafaza memuru',
    'muayene memuru',
    'vhki',
    'veri hazırlama',
    'pomem',
    'lisans mezun',
    'zabıta',
    'zabıta memuru',
    'itfaiye',
    'itfaiye eri',
    'itfaiyeci'
  ],

  // Hariç tutulacak kelimeler
  excludeKeywords: [
    'temizlik',
    'güvenlik görevlisi',
    'aşçı',
    'şoför',
    'garson',
    'hasta bakıcı',
    'bahçıvan',
    'beden işçisi',
    'bulaşıkçı',
    'boyacı',
    'sıvacı',
    'kaynakçı'
  ],

  // Çıktı Dosyaları
  paths: {
    dbFile: 'ilanlar.json',
    reportMd: 'ozet_rapor.md',
    reportHtml: 'rapor.html'
  }
};
