// utils/prismaApiFeatures.js

class PrismaAPIFeatures {
  constructor(queryString, options = {}) {
    this.queryString = queryString || {};

    this.options = {
      // which fields should behave like "regex search" (contains, insensitive)
      containsFields: ['name'],

      // default sorting if user doesn't send ?sort=
      defaultOrderBy: [{ createdAt: 'desc' }],

      // if you want to force base where filters (like defaultFilter in mongoose)
      defaultWhere: {},

      // optionally allow only these fields to be selected via ?fields=
      allowSelectFields: null,

      ...options,
    };

    this.args = {
      where: { ...this.options.defaultWhere },
      orderBy: undefined,
      select: undefined,
      include: undefined,
      skip: undefined,
      take: undefined,
    };
  }

  filter() {
    const queryObj = { ...this.queryString };
    const excluded = ['page', 'sort', 'limit', 'fields'];
    excluded.forEach((k) => delete queryObj[k]);

    const where = { ...this.args.where };

    Object.keys(queryObj).forEach((key) => {
      const value = queryObj[key];

      // 1) "contains" style search for known string fields (like your regexFields)
      if (
        this.options.containsFields.includes(key) &&
        typeof value === 'string'
      ) {
        where[key] = { contains: value, mode: 'insensitive' };
        return;
      }

      // 2) Advanced filters: price[gte]=10 -> req.query.price = { gte: "10" }
      // Express (qs) usually parses it as object already.
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const ops = {};
        Object.keys(value).forEach((opKey) => {
          if (['gte', 'gt', 'lte', 'lt', 'equals', 'in'].includes(opKey)) {
            ops[opKey] = this._coercePrimitive(value[opKey]);
          }
        });

        where[key] = ops;
        return;
      }

      // 3) basic equality
      where[key] = this._coercePrimitive(value);
    });

    this.args.where = where;
    return this;
  }

  sort() {
    if (this.queryString.sort) {
      // same style as mongoose: ?sort=price,-createdAt
      const parts = String(this.queryString.sort)
        .split(',')
        .map((s) => s.trim());
      const orderBy = parts.map((p) => {
        if (p.startsWith('-')) return { [p.slice(1)]: 'desc' };
        return { [p]: 'asc' };
      });
      this.args.orderBy = orderBy;
    } else {
      this.args.orderBy = this.options.defaultOrderBy;
    }
    return this;
  }

  limitFields() {
    if (!this.queryString.fields) return this;

    // Prisma can't do "exclude fields" like -__v.
    // So we support "include-only" selection: ?fields=name,price,createdAt
    const fields = String(this.queryString.fields)
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);

    const select = {};
    // for (const f of fields) {
    //   if (
    //     this.options.allowSelectFields &&
    //     !this.options.allowSelectFields.includes(f)
    //   )
    //     continue;
    //   select[f] = true;
    // }

    fields.forEach((f) => {
      if (
        this.options.allowSelectFields &&
        !this.options.allowSelectFields.includes(f)
      )
        return;

      select[f] = true;
    });

    // IMPORTANT: Prisma doesn't allow select + include together.
    // So only apply select if caller didn't set include manually.
    if (Object.keys(select).length > 0) this.args.select = select;

    return this;
  }

  paginate() {
    const page = Number(this.queryString.page || 1);
    const limit = Number(this.queryString.limit || 100);

    const skip = (page - 1) * limit;
    this.args.skip = skip;
    this.args.take = limit;
    return this;
  }

  // helper: convert "10" -> 10, "true" -> true, keep others as string
  _coercePrimitive(val) {
    if (Array.isArray(val)) return val.map((v) => this._coercePrimitive(v));
    if (val === 'true') return true;
    if (val === 'false') return false;
    if (val === 'null') return null;

    // number check
    if (
      typeof val === 'string' &&
      val.trim() !== '' &&
      !Number.isNaN(Number(val))
    ) {
      return Number(val);
    }
    return val;
  }
}

module.exports = PrismaAPIFeatures;
