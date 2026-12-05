module.exports = async (req, res) => {
  try {
    console.log('⏰ Vercel Cron tetiklendi -> GitHub Actions başlatılıyor...');
    const pat = process.env.GITHUB_PAT || process.env.GH_TOKEN || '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';
    const ghRes = await fetch('https://api.github.com/repos/paticix2tr-afk/elektrik-kamu-ilan-botu/actions/workflows/scheduled-bot.yml/dispatches', {
      method: 'POST',
      headers: {
        'Authorization': `token ${pat}`,
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'Vercel-Cron-Trigger',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ ref: 'main' })
    });

    const success = ghRes.status === 204;
    return res.status(success ? 200 : 500).json({
      ok: success,
      status: ghRes.status,
      message: success ? 'GitHub Actions 2 saatlik otomatik tarama görevi başlatıldı.' : 'GitHub tetikleme hatası.',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('Vercel Cron Hatası:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
