const crypto = require('crypto');
const {
  getStripe,
  getBaseUrl,
  resolveCartItems,
  createPendingOrderOnBot
} = require('./_common');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const nick = String(body.nick || body.player || '').trim();
    const email = String(body.email || '').trim();
    const mode = String(body.mode || 'pix').toLowerCase();
    const source = String(body.source || 'web').slice(0, 24);

    if (!nick || !/^[A-Za-z0-9_.]{2,20}$/.test(nick)) {
      return res.status(400).json({ erro: 'Nick do Minecraft inválido.' });
    }

    const { resolved, lineItems, totalCents } = await resolveCartItems(body.items);
    const { orderId } = await createPendingOrderOnBot(nick, resolved);

    // Compact item summary for metadata recovery (<= 450 chars)
    const compactMap = new Map();
    for (const item of resolved) {
      compactMap.set(item.id, (compactMap.get(item.id) || 0) + 1);
    }
    const compactArr = Array.from(compactMap.entries()).map(([id, q]) => ({ id, q }));
    const compactJson = JSON.stringify(compactArr).slice(0, 480);

    const stripe = getStripe();
    const baseUrl = getBaseUrl(req);
    const clientKey = String(body.idempotencyKey || '').trim() || crypto.randomUUID();

    if (mode === 'pix') {
      const pi = await stripe.paymentIntents.create(
        {
          amount: totalCents,
          currency: 'brl',
          automatic_payment_methods: { enabled: true },
          confirm: true,
          return_url: `${baseUrl}/loja?stripe_status=pix_return&order_id=${encodeURIComponent(orderId)}`,
          payment_method_data: {
            type: 'pix',
            billing_details: {
              name: nick,
              email: email && email.includes('@') ? email : 'loja@ravok.network'
            }
          },
          description: `Rede Ravok (${orderId}) - ${nick}`,
          metadata: {
            order_id: orderId,
            nick,
            source,
            expected_cents: String(totalCents),
            items_json: compactJson
          }
        },
        { idempotencyKey: `pix_${orderId}_${clientKey}` }
      );

      const pixInfo = pi.next_action?.pix_display_qr_code || {};
      return res.status(200).json({
        status: 'sucesso',
        mode: 'pix',
        orderId,
        paymentIntentId: pi.id,
        amountCents: totalCents,
        pix: {
          copyPaste: pixInfo.data || '',
          imageUrlPng: pixInfo.image_url_png || '',
          imageUrlSvg: pixInfo.image_url_svg || '',
          hostedUrl: pixInfo.hosted_instructions_url || '',
          expiresAt: pixInfo.expires_at || null
        }
      });
    }

    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        locale: 'pt-BR',
        customer_email: email && email.includes('@') ? email : undefined,
        client_reference_id: orderId,
        line_items: lineItems,
        payment_intent_data: {
          description: `Rede Ravok (${orderId}) - ${nick}`,
          metadata: {
            order_id: orderId,
            nick,
            source,
            expected_cents: String(totalCents),
            items_json: compactJson
          }
        },
        metadata: {
          order_id: orderId,
          nick,
          source,
          expected_cents: String(totalCents),
          items_json: compactJson
        },
        success_url: `${baseUrl}/loja?stripe_status=success&session_id={CHECKOUT_SESSION_ID}&order_id=${encodeURIComponent(orderId)}`,
        cancel_url: `${baseUrl}/loja?stripe_status=cancel&order_id=${encodeURIComponent(orderId)}`
      },
      { idempotencyKey: `cs_${orderId}_${clientKey}` }
    );

    return res.status(200).json({
      status: 'sucesso',
      mode: 'checkout',
      orderId,
      sessionId: session.id,
      amountCents: totalCents,
      url: session.url
    });
  } catch (err) {
    const msg = err?.message || 'Erro ao iniciar pagamento Stripe.';
    const code = err?.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 400;
    return res.status(code).json({ erro: msg });
  }
};
