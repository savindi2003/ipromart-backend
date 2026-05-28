function toMongo(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(toMongo);
  if (value instanceof Date) return value;
  if (typeof value !== 'object') return value;

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === 'id') out._id = toMongo(v);
    else out[k] = toMongo(v);
  }
  return out;
}

module.exports = { toMongo };
