// Budowanie stanu dla interfejsu — wspólne dla serwera (Engine) i wersji statycznej w przeglądarce.
const { computeMarket, computeParts, computeDemand, annotate, MODEL_ORDER } = require('./stats');
const { MODELS } = require('./parse');

const DAY = 86400000;
const LIGHT_DROP = ['description', 'priceHistory', 'photos', 'offerWhy'];

function makeContext(all, snapshots) {
  const market = computeMarket(all, snapshots);
  return {
    market,
    ctx: {
      marketByKey: new Map(market.map((m) => [m.key, m])),
      partsByModel: computeParts(all),
      demandByModel: computeDemand(all),
    },
  };
}

function light(a) {
  const o = { ...a };
  for (const k of LIGHT_DROP) delete o[k];
  if (o.verdict) o.verdict = { score: o.verdict.score, headline: o.verdict.headline };
  if (o.scam) o.scam = { level: o.scam.level, score: o.scam.score };
  return o;
}

function buildState({ all, market, ctx, settings, extra = {} }) {
  const cut = Date.now() - 21 * DAY;
  const listings = all
    .filter((l) => l.favorite || (l.lastSeen || 0) >= cut)
    .filter((l) => !l.hidden || l.favorite)
    .map((l) => light(annotate(l, ctx, settings)));
  const models = [...new Set(all.map((l) => l.model).filter(Boolean))].filter((m) => MODELS.includes(m)).sort((a, b) => MODEL_ORDER(b) - MODEL_ORDER(a));
  return {
    listings,
    market,
    demand: [...ctx.demandByModel.values()],
    models,
    settings,
    hiddenCount: all.filter((l) => l.hidden).length,
    total: all.length,
    ...extra,
  };
}

module.exports = { makeContext, buildState, light, annotate };
