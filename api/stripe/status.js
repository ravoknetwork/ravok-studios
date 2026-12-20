const { getStripe, fulfillPaidPayment } = require('./_common');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ erro: 'Método não permitido.' });
  }

  try {
    const stripe = getStripe();
    const piId = String(req.query?.payment_intent || '').trim();
    const sessionId = String(req.query?.session_id || '').trim();

    if (sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['payment_intent']
      });
      const piObj = typeof session.payment_intent === 'object' ? session.payment_intent : null;
      const resolvedPiId = piObj?.id || (typeof session.payment_intent === 'string' ? session.payment_intent : '');
      const orderId = session.metadata?.order_id || session.client_reference_id || '';
      const nick = session.metadata?.nick || '';

      if (session.payment_status === 'paid' && resolvedPiId) {
        const delivery = await fulfillPaidPayment(stripe, {
          paymentIntentId: resolvedPiId,
          orderId,
          nick,
          compactItemsJson: session.metadata?.items_json || ''
        });
        return res.status(200).json({
          status: 'succeeded',
          paid: true,
          orderId: delivery.orderId || orderId,
          nick: delivery.nick || nick,
          delivered: Boolean(delivery.delivered)
        });
      }

      return res.status(200).json({
        status: piObj?.status || session.payment_status || 'unpaid',
        paid: false,
        orderId,
        nick
      });
    }

    if (piId) {
      const pi = await stripe.paymentIntents.retrieve(piId);
      const orderId = pi.metadata?.order_id || '';
      const nick = pi.metadata?.nick || '';

      if (pi.status === 'succeeded') {
        const delivery = await fulfillPaidPayment(stripe, {
          paymentIntentId: pi.id,
          orderId,
          nick,
          compactItemsJson: pi.metadata?.items_json || ''
        });
        return res.status(200).json({
          status: 'succeeded',
          paid: true,
          orderId: delivery.orderId || orderId,
          nick: delivery.nick || nick,
          delivered: Boolean(delivery.delivered)
        });
      }

      return res.status(200).json({
        status: pi.status,
        paid: false,
        orderId,
        nick,
        failureMessage: pi.last_payment_error?.message || null
      });
    }

    return res.status(400).json({ erro: 'Informe payment_intent ou session_id.' });
  } catch (err) {
    return res.status(500).json({ erro: err?.message || 'Erro ao consultar pagamento Stripe.' });
  }
};
