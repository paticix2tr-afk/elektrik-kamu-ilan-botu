const { runCronScan } = require('../src/cronNotifier');

module.exports = async (req, res) => {
  try {
    console.log('⏰ Vercel Cron tetiklendi...');
    await runCronScan();
    return res.status(200).json({ ok: true, message: 'Tarama tamamlandı.' });
  } catch (err) {
    console.error('Vercel Cron Hatası:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
