# ⚡ Elektrik-Elektronik Mühendisi Kamu İlanları Telegram Botu

Bu bot; **Kariyer Kapısı** (`cbiko.gov.tr`), **Kamuilan SBB** (`kamuilan.sbb.gov.tr`) ve **Memurlar.Net** (`ilan.memurlar.net`) sitelerini otomatik olarak tarar, ilanların metinlerini ve resmi PDF kılavuzlarını çeker, **ücretsiz yapay zeka modelleri** (Google Gemini veya Groq) ile analiz eder ve **Elektrik-Elektronik Mühendislerinin başvurabileceği yeni ilanları anında Telegram üzerinden cebinize gönderir!**

---

## 🌟 Telegram Botunun Yetenekleri

- 📲 **Otomatik Anlık Bildirim (Push Notification):**
  - Yeni bir ilan yayınlandığında otomatik olarak Telegram'dan bildirim kartı gönderir.
  - Bildirimde kurum adı, pozisyon, kontenjan, KPSS puan şartı, yaş sınırı, yabancı dil şartı ve son başvuru tarihi yer alır.
  - Kartın altındaki **[👉 İlana Git ve Başvur]** butonuyla resmi başvuru sayfasına tek tıkla yönlendirir.
- 💬 **İnteraktif Menü ve Komutlar:**
  - `🔄 Şimdi Tara (/tara)`: İstediğiniz an tüm siteleri taratıp yeni ilanları getirtir.
  - `📋 Son İlanlar (/sonilanlar)`: Sistemde kayıtlı olan aktif uygun ilanları kartlar halinde listeler.
  - `⚙️ Bot Durumu (/durum)`: AI modeli, abone sayısı ve son kontrol zamanını gösterir.
- 🕒 **Arka Planda Periyodik Kontrol:**
  - Varsayılan olarak her **60 dakikada bir** (süresi ayarlanabilir) arka planda otomatik tarama yapar.
  - Mükerrer bildirim göndermez; sadece **daha önce görmediğiniz yeni ilanları** iletir.
- 🤖 **Yapay Zeka Destekli Filtreleme:**
  - Teknisyen, işçi veya alakasız bölümleri eler.
  - Lisans düzeyinde **Elektrik, Elektronik, Elektrik-Elektronik veya Elektronik ve Haberleşme Mühendisliği** (4611 / 4619) kadrolarını ayıklar.
  - **Google Gemini API** (Ücretsiz) veya **Groq API** ile çalışır.

---

## 🚀 Telegram Botunu Başlatma (3 Adımda)

### 1. Adım: Telegram Bot Token Alma (1 Dakika)
1. Telegram uygulamanızda arama kutusuna **`@BotFather`** yazıp resmi bota girin.
2. `/newbot` komutunu gönderin.
3. Botunuza bir isim (örneğin: `Elektrik İlan Botu`) ve bir kullanıcı adı (örneğin: `elektrik_ilan_robotu`) verin.
4. BotFather size `123456789:ABCdefGhI...` şeklinde bir **HTTP API Token** verecektir.

### 2. Adım: Token'ı `.env` Dosyasına Ekleyin
Proje klasöründeki [.env](file:///c:/Users/celal/Desktop/Elektrik%20Bot/.env) dosyasını açın ve token'ınızı yapıştırın:

```env
TELEGRAM_BOT_TOKEN=123456789:ABCdefGhI...BURAYA_YAPISTIRIN...

# İsteğe bağlı: Ücretsiz Gemini API Key (https://aistudio.google.com/)
GEMINI_API_KEY=
```

### 3. Adım: Botu Çalıştırın
Terminal veya PowerShell'de:

```powershell
cd "C:\Users\celal\Desktop\Elektrik Bot"
npm start
```

Bot çalışınca Telegram'dan kendi botunuza girip **`/start`** butonuna basın. Artık sisteme kaydoldunuz!

---

## 📱 Bot Komutları

| Buton / Komut | Görevi |
| :--- | :--- |
| `/start` | Botu başlatır ve sizi bildirim alıcısı olarak kaydeder. |
| `🔄 Şimdi Tara` (`/tara`) | Kariyer Kapısı, Kamuilan ve Memurlar.net'i hemen tarar, yeni ilanları sunar. |
| `📋 Son İlanlar` (`/sonilanlar`) | Veritabanındaki güncel uygun ilanları butonlu kartlar halinde getirir. |
| `⚙️ Bot Durumu` (`/durum`) | Sistem istatistiklerini ve tarama durumunu gösterir. |
| `❓ Yardım` (`/yardim`) | Kullanım rehberini görüntüler. |

---

## 🖥️ Alternatif: Konsol / Web Raporu Alma

Telegram kullanmadan yalnızca bilgisayarınızda rapor üretmek isterseniz:

```powershell
npm run scan
```
Bu komut [ozet_rapor.md](file:///c:/Users/celal/Desktop/Elektrik%20Bot/ozet_rapor.md) ve tarayıcıda açılabilen görsel [rapor.html](file:///c:/Users/celal/Desktop/Elektrik%20Bot/rapor.html) dosyalarını üretir.
