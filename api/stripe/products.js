const { readCatalogMap } = require('./_common');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Método não permitido.' });

  try {
    const map = await readCatalogMap();
    return res.status(200).json({ status: 'sucesso', products: Array.from(map.values()) });
  } catch (e) {
    return res.status(500).json({ erro: e.message || 'Erro ao carregar catálogo.' });
  }
};
