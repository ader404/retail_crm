import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

// MySQL string comparison ignores letter case, PostgreSQL's does not. The shop's
// searches ("iphone" finding "iPhone") rely on the MySQL behaviour, so on
// PostgreSQL every contains/startsWith/endsWith filter is made case-insensitive.
const isPostgres = /^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? '');
const STRING_FILTERS = ['contains', 'startsWith', 'endsWith'];

function makeInsensitive(node: any): void {
  if (Array.isArray(node)) {
    node.forEach(makeInsensitive);
    return;
  }
  // Only plain query objects: skip Dates, Decimals, Buffers and the like.
  if (!node || typeof node !== 'object' || Object.getPrototypeOf(node) !== Object.prototype) return;
  if (node.mode === undefined && STRING_FILTERS.some((k) => typeof node[k] === 'string')) {
    node.mode = 'insensitive';
  }
  Object.values(node).forEach(makeInsensitive);
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  /** Spread into an `equals` filter to make it case-insensitive on PostgreSQL (empty on MySQL). */
  readonly ci: { mode?: 'insensitive' } = isPostgres ? { mode: 'insensitive' } : {};

  constructor() {
    super();
    if (isPostgres) {
      this.$use(async (params, next) => {
        if (params.args?.where) makeInsensitive(params.args.where);
        return next(params);
      });
    }
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
