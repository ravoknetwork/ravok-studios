const fs = require('fs');
const path = require('path');
const Stripe = require('stripe');

const DEFAULT_BOT_URL = 'http://bots-01.magnohost.com.br:25746';

function getBotUrl() {
  return String(process.env.RAVOK_BOT_URL || DEFAULT_BOT_URL).replace(/\/+$/, '');
}

function getStripe() {
  const key = String(process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY não configurada nas variáveis de ambiente da Vercel.');
  }
  return new Stripe(key);
}

function getBaseUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'ravok-studios.vercel.app').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function readCatalogMap() {
  const map = new Map();
  let localProds = [];
  const localPath = path.join(process.cwd(), 'assets', 'loja_produtos.json');
  if (fs.existsSync(localPath)) {
    try {
      localProds = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    } catch (_) {
      localProds = [];
    }
  }

  for (const p of localProds) {
    if (p && p.id) map.set(String(p.id), p);
  }

  try {
    const resp = await fetch(`${getBotUrl()}/api/products`, {
      signal: AbortSignal.timeout(4000)
    });
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data.products)) {
        const legacyVipIds = new Set(['vip-vendaval', 'vip-flamejante', 'vip-carvalho', 'vip-aurora', 'vip-solar']);
        for (const p of data.products) {
          if (!p || !p.id) continue;
          if (legacyVipIds.has(p.id) || p.cat === 'VIPs' || p.cat === 'Tags Premium') continue;
          map.set(String(p.id), p);
        }
      }
    }
  } catch (_) {
    // Fallback para catálogo local em assets/loja_produtos.json
  }

  return map;
}

async function resolveCartItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Carrinho vazio.');
  }
  const catalog = await readCatalogMap();
  const resolved = [];
  const lineItems = [];
  let totalCents = 0;

  for (const entry of rawItems) {
    const id = String(entry?.id || '').trim();
    const qty = Math.max(1, Math.min(99, parseInt(entry?.qty ?? 1, 10) || 1));
    const prod = catalog.get(id);
    if (!prod) {
      throw new Error(`Produto não encontrado no catálogo oficial: ${id || 'desconhecido'}`);
    }
    const unitCents = Math.round(Number(prod.price) * 100);
    if (!Number.isFinite(unitCents) || unitCents <= 0) {
      throw new Error(`Preço inválido para o produto: ${prod.name}`);
    }

    totalCents += unitCents * qty;
    lineItems.push({
      price_data: {
        currency: 'brl',
        product_data: {
          name: String(prod.name).slice(0, 120),
          description: String(prod.description || `Item Rede Ravok (${prod.cat || 'Loja'})`).slice(0, 200)
        },
        unit_amount: unitCents
      },
      quantity: qty
    });

    for (let i = 0; i < qty; i++) {
      resolved.push({
        id: String(prod.id),
        name: String(prod.name),
        cat: String(prod.cat || 'Itens'),
        price: Number(prod.price),
        command: String(prod.command || '')
      });
    }
  }

  if (totalCents < 50) {
    throw new Error('O valor mínimo do pedido na Stripe é R$ 0,50.');
  }

  return { resolved, lineItems, totalCents };
}

function getBotAuthHeaders() {
  const user = String(process.env.RAVOK_BOT_USER || '').trim();
  const pass = String(process.env.RAVOK_BOT_PASS || '').trim();
  return user && pass ? { 'x-user': user, 'x-pass': pass } : null;
}

async function createPendingOrderOnBot(nick, flatItems) {
  const fallbackId = `PED-${Math.floor(10000000 + Math.random() * 89999999)}`;
  try {
    const resp = await fetch(`${getBotUrl()}/api/orders/manual`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nick, items: flatItems }),
      signal: AbortSignal.timeout(5000)
    });
    if (!resp.ok) return { orderId: fallbackId, createdOnBot: false };
    const data = await resp.json();
    if (data?.status === 'sucesso' && data?.order?.id) {
      return { orderId: String(data.order.id), createdOnBot: true };
    }
  } catch (_) {
    // Segue com ID fallback e envia via metadata
  }
  return { orderId: fallbackId, createdOnBot: false };
}

async function isOrderAlreadyApprovedOnBot(orderId, auth) {
  if (!auth || !orderId) return false;
  try {
    const resp = await fetch(`${getBotUrl()}/api/admin/orders`, {
      headers: auth,
      signal: AbortSignal.timeout(5000)
    });
    if (!resp.ok) return false;
    const data = await resp.json();
    const ped = Array.isArray(data?.orders) ? data.orders.find((o) => o.id === orderId) : null;
    return Boolean(ped && ped.status === 'aprovado');
  } catch (_) {
    return false;
  }
}

async function deliverItemsDirectlyToBot(nick, items, auth) {
  for (const it of items || []) {
    const resp = await fetch(`${getBotUrl()}/api/admin/delivery/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify({
        nick,
        product_name: it.name || 'Item Loja Ravok',
        command: it.command || ''
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!resp.ok) {
      throw new Error(`Falha ao enfileirar item direto no bot (HTTP ${resp.status}).`);
    }
  }
}

async function fulfillPaidPayment(stripe, { paymentIntentId, orderId, nick, compactItemsJson }) {
  if (!paymentIntentId) return { delivered: false, reason: 'missing_payment_intent' };

  const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (pi.status !== 'succeeded') {
    return { delivered: false, status: pi.status };
  }

  const meta = pi.metadata || {};
  if (meta.delivered === 'true') {
    return { delivered: true, alreadyDelivered: true, orderId: meta.order_id || orderId, nick: meta.nick || nick };
  }

  const resolvedOrderId = meta.order_id || orderId;
  const resolvedNick = meta.nick || nick;
  const auth = getBotAuthHeaders();
  if (!auth) {
    throw new Error('RAVOK_BOT_USER / RAVOK_BOT_PASS não configuradas para aprovar a entrega no bot.');
  }

  const alreadyOnBot = await isOrderAlreadyApprovedOnBot(resolvedOrderId, auth);
  if (!alreadyOnBot) {
    const approveResp = await fetch(`${getBotUrl()}/api/admin/orders/${encodeURIComponent(resolvedOrderId)}/approve`, {
      method: 'POST',
      headers: auth,
      signal: AbortSignal.timeout(6000)
    });

    if (approveResp.status === 404) {
      const parsedItems = compactItemsJson ? JSON.parse(compactItemsJson) : (meta.items_json ? JSON.parse(meta.items_json) : []);
      if (Array.isArray(parsedItems) && parsedItems.length > 0) {
        const catalog = await readCatalogMap();
        const fullItems = [];
        for (const row of parsedItems) {
          const prod = catalog.get(String(row.id || ''));
          const qty = Math.max(1, parseInt(row.q || 1, 10) || 1);
          if (prod) {
            for (let i = 0; i < qty; i++) fullItems.push(prod);
          }
        }
        await deliverItemsDirectlyToBot(resolvedNick, fullItems, auth);
      }
    } else if (!approveResp.ok) {
      throw new Error(`Bot retornou HTTP ${approveResp.status} ao aprovar pedido ${resolvedOrderId}.`);
    }
  }

  await stripe.paymentIntents.update(pi.id, {
    metadata: {
      ...meta,
      delivered: 'true',
      delivered_at: new Date().toISOString()
    }
  });

  return { delivered: true, orderId: resolvedOrderId, nick: resolvedNick };
}

module.exports = {
  getStripe,
  getBaseUrl,
  readCatalogMap,
  resolveCartItems,
  createPendingOrderOnBot,
  fulfillPaidPayment
};
