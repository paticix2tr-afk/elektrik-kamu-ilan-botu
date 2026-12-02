module.exports = (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'Elektrik-Elektronik Mühendisi Kamu İlan Botu',
    bot: '@elektrik_kamu_ilan_bot',
    platform: 'Vercel Serverless',
    timestamp: new Date().toISOString()
  });
};
