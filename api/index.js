module.exports = (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'Elektrik-Elektronik Mühendisi Kamu İlan Botu',
    platform: 'Vercel Serverless',
    webhook: '/api/webhook',
    timestamp: new Date().toISOString()
  });
};
