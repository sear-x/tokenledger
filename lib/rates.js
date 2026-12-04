'use strict';
// API list prices in USD per million tokens. This is the only file to edit when
// prices change or a new model appears (see "Updating prices" in the README).
// Cache writes: 1.25x base input for the 5-minute cache, 2x for the 1-hour cache.
const PRICES_AS_OF = '2026-11-03';

const RATES = {
  'claude-opus-5-5':   { input: 4,    output: 20,   w5m: 5,     w1h: 8,    read: 0.20 },
  'claude-fable-5-2':  { input: 8,    output: 40,   w5m: 10,    w1h: 16,   read: 0.20 },
  'claude-sonnet-5-5': { input: 2,    output: 10,   w5m: 2.5,   w1h: 4,    read: 0.10 },
  // Haiku 5.5: prompts up to 100K tokens. Cache read assumed at 0.1x input.
  'claude-haiku-5-5':  { input: 0.10, output: 0.50, w5m: 0.125, w1h: 0.20, read: 0.01 },
};
// Haiku 5.5 above 100K prompt tokens.
const HAIKU_LONG = { input: 0.50, output: 2.50, w5m: 0.625, w1h: 1.00, read: 0.05 };
const HAIKU_LONG_THRESHOLD = 100000;

module.exports = { PRICES_AS_OF, RATES, HAIKU_LONG, HAIKU_LONG_THRESHOLD };
