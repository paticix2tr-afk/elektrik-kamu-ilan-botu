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

    let healthReport = null;
    if (url.includes('diag=1')) {
      try {
        const { checkAllSourcesHealth } = require('./sourceHealth');
        healthReport = await checkAllSourcesHealth();
      } catch (e) {
        healthReport = { error: e.message };
      }
    }

    const data = {
      status: 'online',
      service: 'Elektrik-Elektronik Mühendisi Kamu İlan Botu',
      bot: '@elektrik_kamu_ilan_bot',
      platform: 'Vercel Serverless',
      totalJobs: db.ilanlar ? db.ilanlar.length : 0,
      suitableJobs: suitable.length,
      healthReport,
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

  // 4. Cron & Zamanlanmış Tarama Tetikleyici (GitHub Actions dispatch)
  if (url === '/api/cron' || url === '/cron' || url === '/api/trigger-scan' || url.startsWith('/api/cron') || url.startsWith('/api/trigger-scan')) {
    try {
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
      const respData = {
        ok: success,
        status: ghRes.status,
        triggered: success,
        message: success ? 'GitHub Actions 2 saatlik otomatik kamu ilanı tarama işi başarıyla başlatıldı.' : 'GitHub Actions tetiklenirken hata oluştu.',
        timestamp: new Date().toISOString()
      };

      if (res.writeHead) {
        res.writeHead(success ? 200 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify(respData, null, 2));
      }
      return res.status(success ? 200 : 500).json(respData);
    } catch (err) {
      if (res.writeHead) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return res.status(500).json({ ok: false, error: err.message });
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
