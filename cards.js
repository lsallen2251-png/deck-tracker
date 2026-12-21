// Card definitions. Card id = suitIndex * 13 + rankIndex.
(function (root) {
  'use strict';
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SUITS = [
    { k: 'S', sym: '♠', red: false },
    { k: 'H', sym: '♥', red: true },
    { k: 'C', sym: '♣', red: false },
    { k: 'D', sym: '♦', red: true },
  ];

  const CARDS = [];
  SUITS.forEach((s, si) =>
    RANKS.forEach((r, ri) =>
      CARDS.push({ id: si * 13 + ri, rank: r, suit: s.k, sym: s.sym, red: s.red, label: r + s.sym, code: r + s.k })
    )
  );

  const idOf = (rank, suit) => SUITS.findIndex((s) => s.k === suit) * 13 + RANKS.indexOf(rank);
  const up = (suit) => RANKS.map((r) => idOf(r, suit));
  const down = (suit) => up(suit).reverse();

  // New deck order, top to bottom with the deck face down:
  // A-K spades, A-K diamonds, K-A clubs, K-A hearts.
  const NEW_DECK_ORDER = [...up('S'), ...up('D'), ...down('C'), ...down('H')];

  const SYM = { '♠': 'S', '♥': 'H', '♣': 'C', '♦': 'D', '♤': 'S', '♡': 'H', '♧': 'C', '♢': 'D' };

  function parseCard(text) {
    let t = String(text).trim().toUpperCase();
    for (const [sym, k] of Object.entries(SYM)) t = t.split(sym).join(k);
    t = t.replace(/^T/, '10').replace(/^1(?=[SHDC]$)/, 'A');
    const m = t.match(/^(10|[2-9AJQK])([SHDC])$/);
    return m ? idOf(m[1], m[2]) : -1;
  }

  // Returns { ids, errors } for a whitespace/comma separated list.
  function parseList(text) {
    const tokens = String(text).split(/[\s,;]+/).filter(Boolean);
    const ids = [];
    const errors = [];
    tokens.forEach((tok) => {
      const id = parseCard(tok);
      if (id < 0) errors.push(`"${tok}" isn't a card`);
      else ids.push(id);
    });
    return { ids, errors };
  }

  // Checks an order is all 52 cards exactly once. Returns a list of problems.
  function checkDeck(ids) {
    const problems = [];
    if (ids.length !== 52) problems.push(`${ids.length} cards (need 52)`);
    const seen = new Map();
    ids.forEach((id) => seen.set(id, (seen.get(id) || 0) + 1));
    const dups = [...seen].filter(([, c]) => c > 1).map(([id]) => CARDS[id].label);
    const missing = CARDS.filter((c) => !seen.has(c.id)).map((c) => c.label);
    if (dups.length) problems.push('repeated: ' + dups.join(' '));
    if (missing.length && missing.length < 52) problems.push('missing: ' + missing.join(' '));
    return problems;
  }

  root.Cards = { RANKS, SUITS, CARDS, NEW_DECK_ORDER, parseCard, parseList, checkDeck };
  if (typeof module !== 'undefined') module.exports = root.Cards;
})(typeof window !== 'undefined' ? window : globalThis);
