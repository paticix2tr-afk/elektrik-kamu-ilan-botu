const { createBot } = require('../src/telegramBot');

let botInstance = null;

function getBot() {
  if (!botInstance) {
    botInstance = createBot();
  }
  return botInstance;
}

module.exports = async (req, res) => {
  // CORS & Health check
  if (req.method === 'GET') {
    return res.status(200).send('⚡ Elektrik-Elektronik Kamu İlan Botu Vercel Webhook Aktif!');
  }

  if (req.method === 'POST') {
    try {
      const bot = getBot();
      await bot.handleUpdate(req.body);
      return res.status(200).send('OK');
    } catch (err) {
      console.error('Webhook İşleme Hatası:', err);
      return res.status(200).send('OK'); // Telegram'ın tekrar tekrar göndermesini önlemek için 200 dönülür
    }
  }

  return res.status(405).send('Method Not Allowed');
};
