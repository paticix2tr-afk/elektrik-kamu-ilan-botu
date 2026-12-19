const { scrapeKariyerKapisi } = require('./scrapers/kariyerKapisi');
const { scrapeKamuilan } = require('./scrapers/kamuilan');
const { scrapeMemurlarNet } = require('./scrapers/memurlarNet');
const { scrapeResmiGazete } = require('./scrapers/resmiGazete');
const { scrapeIskur } = require('./scrapers/iskur');
const { scrapeIlanGovTr } = require('./scrapers/ilanGovTr');
const { scrapeYerelYonetimler } = require('./scrapers/yerelYonetimler');
const { evaluateJob } = require('./aiService');
const { addOrUpdateIlan, loadDatabase } = require('./storage');
const { saveReports } = require('./reporter');
const config = require('./config');

async function runBot() {
  console.log('===============================================================');
  console.log('⚡ ELEKTRİK-ELEKTRONİK MÜHENDİSİ KAMU İLANLARI BOTU BAŞLATILDI');
  console.log('===============================================================');
  console.log(`🤖 AI Sağlayıcı: ${config.ai.provider.toUpperCase()} ${config.ai.geminiApiKey ? '(API Key Tanımlı)' : '(Ücretsiz Kural/Ön Analiz Modunda)'}`);
  console.log('📌 Hedef Siteler: Kariyer Kapısı, Kamuilan SBB, Memurlar.net, T.C. Resmî Gazete, İŞKUR, İlan.gov.tr, Yerel Yönetimler GM');
  console.log('---------------------------------------------------------------');

  const args = process.argv.slice(2);
  const sourceFilter = args.find(a => a.startsWith('--source='))?.split('=')[1];

  let rawJobs = [];

  // 1. Kaynakları tara
  if (!sourceFilter || sourceFilter === 'kariyer') {
    const kk = await scrapeKariyerKapisi();
    rawJobs.push(...kk);
  }

  if (!sourceFilter || sourceFilter === 'kamuilan') {
    const kamu = await scrapeKamuilan();
    rawJobs.push(...kamu);
  }

  if (!sourceFilter || sourceFilter === 'memurlar') {
    const mem = await scrapeMemurlarNet();
    rawJobs.push(...mem);
  }

  if (!sourceFilter || sourceFilter === 'resmigazete') {
    const rg = await scrapeResmiGazete(10);
    rawJobs.push(...rg);
  }

  if (!sourceFilter || sourceFilter === 'iskur') {
    const iskur = await scrapeIskur();
    rawJobs.push(...iskur);
  }

  if (!sourceFilter || sourceFilter === 'ilangov') {
    const ilanGov = await scrapeIlanGovTr();
    rawJobs.push(...ilanGov);
  }

  if (!sourceFilter || sourceFilter === 'yerel' || sourceFilter === 'yerelyonetimler') {
    const yerel = await scrapeYerelYonetimler();
    rawJobs.push(...yerel);
  }

  console.log(`\n📊 Toplam ${rawJobs.length} potansiyel ilan analiz havuzuna alındı.`);
  console.log('🧠 Yapay zeka ile Elektrik/Elektronik Mühendisi uygunluk analizi başlıyor...\n');

  const matchedJobs = [];

  for (let i = 0; i < rawJobs.length; i++) {
    const job = rawJobs[i];
    console.log(`[${i + 1}/${rawJobs.length}] Değerlendiriliyor: ${job.title.slice(0, 60)}...`);

    try {
      const aiResult = await evaluateJob(job.title, job.content, job.source, job.kurumAdi);
      
      const kadroTuru = aiResult.kadroTuru || job.kadroTuru || 'EEM';
      const processedJob = {
        ...job,
        kurumAdi: aiResult.kurumAdi || job.kurumAdi,
        kadroTuru: kadroTuru,
        aiResult: {
          ...aiResult,
          kadroTuru: kadroTuru
        },
        isSuitable: aiResult.uygunMu
      };

      if (aiResult.icerikYetersiz && !aiResult.uygunMu) {
        console.warn(`   ⚠️ [İçerik Yetersiz] "${job.title}" için tam metin henüz çekilemediğinden kalıcı eleme yapılmadı. Sonraki taramada detaylar tekrar denenecek.`);
      } else {
        addOrUpdateIlan(processedJob);
      }

      if (aiResult.uygunMu) {
        console.log(`   🎯 UYGUN BULUNDU! (${aiResult.pozisyonAdi || 'Pozisyon'})`);
        console.log(`      Kurum: ${aiResult.kurumAdi || job.title}`);
        console.log(`      KPSS: ${aiResult.kpssSarti || '-'} | Kontenjan: ${aiResult.kontenjan || '-'}`);
        matchedJobs.push(processedJob);
      } else {
        console.log(`   ❌ Uygun değil (${aiResult.uygunlukNedeni?.slice(0, 60) || 'Şartlar uymuyor'}).`);
      }
    } catch (err) {
      console.error(`   ⚠️ Analiz hatası: ${err.message}`);
    }

    // API rate limit koruması için ufak bir bekleme (500ms)
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  // 2. Raporları üret
  saveReports(matchedJobs, rawJobs.length);

  console.log('\n===============================================================');
  console.log(`🎉 İŞLEM TAMAMLANDI! Toplam ${matchedJobs.length} uygun ilan bulundu.`);
  console.log('📄 Sonuçları "ozet_rapor.md" veya "rapor.html" dosyasından inceleyebilirsiniz.');
  console.log('===============================================================\n');

  return matchedJobs;
}

// Sadece doğrudan CLI'dan çalıştırıldığında çalıştır
if (require.main === module) {
  if (process.argv.includes('--watch')) {
    const intervalMinutes = 60;
    console.log(`⏱️ Otomatik izleme (Watch) modu aktif: Her ${intervalMinutes} dakikada bir kontrol edilecek.`);
    runBot();
    setInterval(runBot, intervalMinutes * 60 * 1000);
  } else {
    runBot();
  }
}

module.exports = { runBot };
