const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const storage = require('./storage');
const { createBot } = require('./telegramBot');

let bot = null;
function getBot() {
  if (!bot) bot = createBot();
  return bot;
}

// Vercel Serverless ve Node.js uyumlu ana HTTP handler
async function handler(req, res) {
  const url = req.url || '/';

  // 1. Health check
  if (url === '/' || url === '/health' || url.startsWith('/api/health')) {
    await storage.syncRemoteDatabase();
    const db = storage.loadDatabase();
    const suitable = storage.getSuitableJobs();

    const data = {
      status: 'online',
      service: 'Elektrik-Elektronik Mühendisi Kamu İlan Botu',
      bot: '@elektrik_kamu_ilan_bot',
      platform: 'Vercel Serverless',
      totalJobs: db.ilanlar ? db.ilanlar.length : 0,
      suitableJobs: suitable.length,
      timestamp: new Date().toISOString()
    };

    if (res.writeHead) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(data, null, 2));
    } else if (res.status) {
      return res.status(200).json(data);
    }
  }

  // 2. Telegram Webhook Endpoint
  if (url.includes('webhook')) {
    if (req.method === 'GET') {
      if (res.writeHead) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('⚡ Webhook Aktif!');
      }
      return res.status(200).send('⚡ Webhook Aktif!');
    }

    if (req.method === 'POST') {
      try {
        await storage.syncRemoteDatabase();
        const b = getBot();
        let body = req.body;
        if (!body) {
          const buffers = [];
          for await (const chunk of req) buffers.push(chunk);
          const raw = Buffer.concat(buffers).toString();
          body = raw ? JSON.parse(raw) : {};
        }
        await b.handleUpdate(body);
        if (res.writeHead) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          return res.end('OK');
        }
        return res.status(200).send('OK');
      } catch (err) {
        console.error('Webhook Error:', err);
        if (res.writeHead) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          return res.end('OK');
        }
        return res.status(200).send('OK');
      }
    }
  }

  // 3. Canlı HTML Rapor Paneli
  if (url === '/rapor' || url === '/dashboard') {
    const htmlPath = path.resolve(__dirname, '..', config.paths.reportHtml);
    if (fs.existsSync(htmlPath)) {
      if (res.writeHead) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(htmlPath));
      }
      return res.status(200).send(fs.readFileSync(htmlPath, 'utf8'));
    }
  }

  if (res.writeHead) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not Found');
  }
  return res.status(404).send('Not Found');
}

// Sadece doğrudan çalıştırıldığında portu dinle
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  const server = http.createServer(handler);
  server.listen(PORT, () => {
    console.log(`🌐 HTTP Sunucusu Port ${PORT} üzerinde hazır!`);
  });
}

module.exports = handler;
module.exports.default = handler;
