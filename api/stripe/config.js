module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ erro: 'Método não permitido.' });
  }
  const publishableKey = String(process.env.STRIPE_PUBLISHABLE_KEY || '').trim();
  const hasSecret = Boolean(String(process.env.STRIPE_SECRET_KEY || '').trim());
  const livemode = publishableKey.startsWith('pk_live_');

  return res.status(200).json({
    status: 'sucesso',
    configured: Boolean(publishableKey && hasSecret),
    publishableKey,
    currency: 'brl',
    pixEnabled: true,
    livemode
  });
};
