const fs = require('fs');
const path = require('path');
const config = require('./config');

function generateMarkdownReport(matchedJobs, allCount) {
  const dateStr = new Date().toLocaleString('tr-TR');
  let md = `# ⚡ Elektrik-Elektronik Mühendisliği Kamu İlanları Özeti\n\n`;
  md += `> **Son Güncelleme:** ${dateStr}  \n`;
  md += `> **Taranan Toplam Aday İlan:** ${allCount}  \n`;
  md += `> **Başvurulabilecek Uygun İlan:** ${matchedJobs.length}  \n\n`;

  if (matchedJobs.length === 0) {
    md += `### ℹ️ Şu anda açık ve şartları uyan aktif ilan bulunamadı.\n\n`;
    md += `*Bot, Kariyer Kapısı, Kamuilan SBB ve Memurlar.net üzerindeki yeni duyuruları düzenli olarak kontrol etmeye devam edecektir.*\n`;
    return md;
  }

  md += `## 📋 Hızlı Bakış Tablosu\n\n`;
  md += `| Kurum | Pozisyon | Kontenjan | KPSS Şartı | Son Başvuru | Bağlantı |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- | :--- |\n`;

  matchedJobs.forEach(job => {
    const ai = job.aiResult || {};
    const kurum = ai.kurumAdi || job.kurumAdi || job.title;
    const pozisyon = ai.pozisyonAdi || 'Mühendislik';
    const kontenjan = ai.kontenjan || '-';
    const kpss = ai.kpssSarti || '-';
    const tarihler = ai.basvuruTarihleri || job.date || '-';
    md += `| **${kurum}** | ${pozisyon} | ${kontenjan} | ${kpss} | ${tarihler} | [İlana Git](${job.link}) |\n`;
  });

  md += `\n---\n\n`;
  md += `## 🔍 Detaylı İlan ve Başvuru Şartları Analizi\n\n`;

  matchedJobs.forEach((job, index) => {
    const ai = job.aiResult || {};
    md += `### ${index + 1}. ${ai.kurumAdi || job.kurumAdi || job.title}\n\n`;
    md += `- **Pozisyon:** ${ai.pozisyonAdi || 'Belirtilmemiş'}\n`;
    md += `- **Kaynak:** ${job.source}\n`;
    md += `- **Kontenjan:** ${ai.kontenjan || 'Belirtilmemiş'}\n`;
    md += `- **KPSS Şartı:** ${ai.kpssSarti || 'Belirtilmemiş'}\n`;
    md += `- **Yaş Sınırı:** ${ai.yasSiniri || 'Belirtilmemiş'}\n`;
    md += `- **Yabancı Dil:** ${ai.yabanciDil || 'Belirtilmemiş'}\n`;
    md += `- **Özel Şartlar / Tecrübe:** ${ai.tecrubeVeSertifika || 'Yok'}\n`;
    md += `- **Başvuru Tarihleri:** ${ai.basvuruTarihleri || job.date || 'Belirtilmemiş'}\n`;
    md += `- **Başvuru Yeri / Şekli:** ${ai.basvuruYeri || 'Elektronik ortamda'}\n`;
    md += `- **Yapay Zeka Uygunluk Değerlendirmesi:** ${ai.uygunlukNedeni || 'İlgili pozisyon mühendislik mezuniyetine açıktır.'}\n`;
    if (ai.onemliNotlar) {
      md += `- **Önemli Notlar:** ${ai.onemliNotlar}\n`;
    }
    md += `\n👉 **[Resmi İlan Kılavuzunu Görüntüle ve Başvur](${job.link})**\n\n`;
    md += `---\n\n`;
  });

  return md;
}

function generateHtmlReport(matchedJobs, allCount) {
  const dateStr = new Date().toLocaleString('tr-TR');
  const cardsHtml = matchedJobs.map((job, idx) => {
    const ai = job.aiResult || {};
    return `
    <div class="job-card">
      <div class="card-header">
        <span class="badge source">${job.source}</span>
        <span class="badge kpss">${ai.kpssSarti || 'KPSS'}</span>
        <span class="badge quota">${ai.kontenjan ? ai.kontenjan + ' Kişi' : 'Kontenjan Belirsiz'}</span>
      </div>
      <h2>${idx + 1}. ${ai.kurumAdi || job.kurumAdi || job.title}</h2>
      <div class="position-title">${ai.pozisyonAdi || 'Elektrik-Elektronik Mühendisi / Uzman'}</div>
      
      <div class="details-grid">
        <div class="detail-item"><strong>📅 Başvuru Tarihi:</strong> ${ai.basvuruTarihleri || job.date || 'İlanda'}</div>
        <div class="detail-item"><strong>🎂 Yaş Sınırı:</strong> ${ai.yasSiniri || 'Genel Şart'}</div>
        <div class="detail-item"><strong>🌐 Yabancı Dil:</strong> ${ai.yabanciDil || 'Yok/Aranmıyor'}</div>
        <div class="detail-item"><strong>📍 Başvuru Yeri:</strong> ${ai.basvuruYeri || 'Kariyer Kapısı / Kurum'}</div>
      </div>

      <div class="ai-box">
        <strong>🤖 Yapay Zeka Özeti:</strong>
        <p>${ai.uygunlukNedeni || 'İlan Elektrik-Elektronik Mühendisliği mezuniyetine uygundur.'}</p>
        ${ai.onemliNotlar ? `<p><em>Not: ${ai.onemliNotlar}</em></p>` : ''}
      </div>

      <a href="${job.link}" target="_blank" class="apply-btn">İlana Git ve Başvur →</a>
    </div>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Elektrik-Elektronik Mühendisi Kamu İlanları</title>
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: #1e293b;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --primary: #38bdf8;
      --accent: #22c55e;
      --border: #334155;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      margin: 0;
      padding: 2rem 1rem;
    }
    .container {
      max-width: 1000px;
      margin: 0 auto;
    }
    header {
      text-align: center;
      margin-bottom: 2.5rem;
      border-bottom: 1px solid var(--border);
      padding-bottom: 1.5rem;
    }
    h1 {
      color: var(--primary);
      margin-bottom: 0.5rem;
    }
    .stats {
      color: var(--text-muted);
      font-size: 0.95rem;
    }
    .job-card {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.5rem;
      margin-bottom: 1.5rem;
      transition: transform 0.2s, border-color 0.2s;
    }
    .job-card:hover {
      border-color: var(--primary);
      transform: translateY(-2px);
    }
    .card-header {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 1rem;
      flex-wrap: wrap;
    }
    .badge {
      font-size: 0.75rem;
      padding: 0.3rem 0.6rem;
      border-radius: 6px;
      font-weight: 600;
    }
    .badge.source { background: #3b82f6; color: white; }
    .badge.kpss { background: #f59e0b; color: white; }
    .badge.quota { background: #10b981; color: white; }
    h2 {
      margin: 0 0 0.4rem 0;
      font-size: 1.3rem;
    }
    .position-title {
      color: var(--primary);
      font-weight: 600;
      font-size: 1.1rem;
      margin-bottom: 1rem;
    }
    .details-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.8rem;
      margin-bottom: 1.2rem;
      background: #0f172a80;
      padding: 1rem;
      border-radius: 8px;
    }
    .detail-item {
      font-size: 0.9rem;
      color: var(--text-muted);
    }
    .detail-item strong {
      color: var(--text);
    }
    .ai-box {
      background: #1e1b4b;
      border-left: 4px solid #818cf8;
      padding: 1rem;
      border-radius: 4px;
      margin-bottom: 1.2rem;
      font-size: 0.92rem;
    }
    .ai-box strong {
      color: #c7d2fe;
    }
    .ai-box p {
      margin: 0.4rem 0 0 0;
      line-height: 1.4;
    }
    .apply-btn {
      display: inline-block;
      background: var(--primary);
      color: #0f172a;
      text-decoration: none;
      padding: 0.6rem 1.2rem;
      border-radius: 6px;
      font-weight: 700;
      transition: opacity 0.2s;
    }
    .apply-btn:hover {
      opacity: 0.9;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>⚡ Elektrik-Elektronik Mühendisliği Kamu İlanları</h1>
      <div class="stats">
        Son Güncelleme: <strong>${dateStr}</strong> | Taranan: <strong>${allCount}</strong> | Uygun İlan: <strong>${matchedJobs.length}</strong>
      </div>
    </header>
    <main>
      ${matchedJobs.length > 0 ? cardsHtml : '<p style="text-align:center; color: var(--text-muted);">Şu anda şartları uyan aktif ilan bulunamadı.</p>'}
    </main>
  </div>
</body>
</html>`;
}

function saveReports(matchedJobs, allCount) {
  try {
    const mdContent = generateMarkdownReport(matchedJobs, allCount);
    const htmlContent = generateHtmlReport(matchedJobs, allCount);

    const mdPath = path.resolve(__dirname, '..', config.paths.reportMd);
    const htmlPath = path.resolve(__dirname, '..', config.paths.reportHtml);

    fs.writeFileSync(mdPath, mdContent, 'utf8');
    fs.writeFileSync(htmlPath, htmlContent, 'utf8');

    console.log(`\n📄 [Raporlar Oluşturuldu]:`);
    console.log(`   - Markdown Raporu: ${config.paths.reportMd}`);
    console.log(`   - Web/HTML Paneli: ${config.paths.reportHtml}`);
  } catch (err) {
    console.warn('Rapor dosyaları diske yazılamadı (Salt okunur ortam):', err.message);
  }
}

module.exports = {
  saveReports
};
