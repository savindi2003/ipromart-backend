exports.coerce = (body, { ints = [], floats = [], bools = [] } = {}) => {
  ints.forEach((k) => {
    if (body[k] !== undefined) body[k] = Number.parseInt(body[k], 10);
  });
  floats.forEach((k) => {
    if (body[k] !== undefined) body[k] = Number(body[k]);
  });
  bools.forEach((k) => {
    if (body[k] === undefined) return;

    const v = body[k];

    // already boolean
    if (typeof v === 'boolean') {
      body[k] = v;
      return;
    }

    // number (0/1)
    if (typeof v === 'number') {
      body[k] = v === 1;
      return;
    }

    //  string
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      body[k] = s === 'true' || s === '1' || s === 'on' || s === 'yes';
      return;
    }

    // ✅ fallback (null/objects)
    body[k] = Boolean(v);
  });
  return body;
};
