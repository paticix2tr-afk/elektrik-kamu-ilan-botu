const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { startTelegramBot, executeScanAndNotify } = require('./telegramBot');

const PORT = process.env.PORT || 3000;

function createServer() {
  const bot = startTelegramBot();

  const server = http.createServer(async (req, res) => {
    // 1. Health check endpoint (Render, Koyeb ve Vercel için)
    if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({
        status: 'online',
        service: 'Elektrik-Elektronik Mühendisi Kamu İlan Botu',
        bot: '@elektrik_kamu_ilan_bot',
        timestamp: new Date().toISOString()
      }, null, 2));
    }

    // 2. Canlı HTML Rapor Paneli
    if (req.method === 'GET' && (req.url === '/rapor' || req.url === '/dashboard')) {
      const htmlPath = path.resolve(__dirname, '..', config.paths.reportHtml);
      if (fs.existsSync(htmlPath)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(htmlPath));
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Rapor henüz üretilmedi.');
    }

    // 3. Webhook veya Harici Cron Tetikleme Endpoint'i (Vercel Cron veya Cron-Job.org için)
    if ((req.method === 'GET' || req.method === 'POST') && req.url === '/api/scan') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.write(JSON.stringify({ message: 'Tarama başlatıldı...' }));
      res.end();
      // Arka planda taramayı başlat
      executeScanAndNotify(bot);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  });

  server.listen(PORT, () => {
    console.log(`🌐 HTTP Sunucusu Port ${PORT} üzerinde hazır!`);
    console.log(`🔗 Sağlık Kontrolü: http://localhost:${PORT}/health`);
    console.log(`📊 Canlı Rapor:     http://localhost:${PORT}/rapor`);
  });

  return server;
}

if (require.main === module) {
  createServer();
}

module.exports = { createServer };
