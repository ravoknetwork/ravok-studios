const { getStripe, fulfillPaidPayment } = require('./_common');

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    if (Buffer.isBuffer(req.body)) return resolve(req.body);
    if (typeof req.body === 'string') return resolve(Buffer.from(req.body, 'utf8'));
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido.' });
  }

  const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    return res.status(500).json({ erro: 'STRIPE_WEBHOOK_SECRET não configurado.' });
  }

  const sig = req.headers['stripe-signature'];
  if (!sig) {
    return res.status(400).json({ erro: 'Cabeçalho stripe-signature ausente.' });
  }

  let stripe;
  let event;
  try {
    stripe = getStripe();
    const rawBody = await readRawBody(req);
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    return res.status(400).json({ erro: `Assinatura Stripe inválida: ${err.message}` });
  }

  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const sessionId = event.data?.object?.id;
      if (sessionId) {
        const freshSession = await stripe.checkout.sessions.retrieve(sessionId);
        const piId = typeof freshSession.payment_intent === 'string'
          ? freshSession.payment_intent
          : freshSession.payment_intent?.id;
        if (freshSession.payment_status === 'paid' && piId) {
          await fulfillPaidPayment(stripe, {
            paymentIntentId: piId,
            orderId: freshSession.metadata?.order_id || freshSession.client_reference_id || '',
            nick: freshSession.metadata?.nick || '',
            compactItemsJson: freshSession.metadata?.items_json || ''
          });
        }
      }
    } else if (event.type === 'payment_intent.succeeded') {
      const piId = event.data?.object?.id;
      if (piId) {
        const freshPi = await stripe.paymentIntents.retrieve(piId);
        if (freshPi.status === 'succeeded') {
          const expectedCents = Number(freshPi.metadata?.expected_cents || 0);
          if (expectedCents > 0 && freshPi.amount_received < expectedCents) {
            return res.status(400).json({ erro: 'Valor recebido divergente.' });
          }
          await fulfillPaidPayment(stripe, {
            paymentIntentId: freshPi.id,
            orderId: freshPi.metadata?.order_id || '',
            nick: freshPi.metadata?.nick || '',
            compactItemsJson: freshPi.metadata?.items_json || ''
          });
        }
      }
    }
    return res.status(200).json({ received: true, type: event.type });
  } catch (err) {
    // Retorna 500 para a Stripe reenviar o webhook se o bot estiver temporariamente indisponível
    return res.status(500).json({ erro: err?.message || 'Falha ao processar entrega.' });
  }
}

handler.config = {
  api: {
    bodyParser: false
  }
};

module.exports = handler;
