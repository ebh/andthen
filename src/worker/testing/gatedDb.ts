/**
 * Makes concurrent requests race for real. The first `requests` batches are each request's load
 * of the story; every one waits until all have loaded, so all of them then write against the
 * same stored version. Pass the result as `env` in `{ DB: gateLoads(...) }`.
 */
export function gateLoads(db: D1Database, requests: number): Pick<D1Database, "prepare" | "batch"> {
  let calls = 0;
  let loaded = 0;
  const everyoneLoaded = Promise.withResolvers<undefined>();

  return {
    prepare: (query) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      calls += 1;
      const isLoad = calls <= requests;
      const results = await db.batch<T>(statements);

      if (isLoad) {
        loaded += 1;
        if (loaded === requests) {
          everyoneLoaded.resolve(undefined);
        }
        await everyoneLoaded.promise;
      }

      return results;
    },
  };
}

/**
 * Runs `action` between a request's load of the story and its write, so a test can change the
 * database after the route's checks have passed. The first batch is the load and the second the
 * write. Pass the result as `env` in `{ DB: beforeWrite(...) }`.
 */
export function beforeWrite(
  db: D1Database,
  action: () => Promise<unknown>,
): Pick<D1Database, "prepare" | "batch"> {
  let calls = 0;

  return {
    prepare: (query) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      calls += 1;
      if (calls === 2) {
        await action();
      }

      return db.batch<T>(statements);
    },
  };
}

/**
 * Runs `action` just before a request's second lookup of its device user, so a test can change who
 * the device token names between the two. Pass the result as `env` in `{ DB: ... }`.
 */
export function beforeSecondDeviceUserLookup(
  db: D1Database,
  action: () => Promise<unknown>,
): Pick<D1Database, "prepare" | "batch"> {
  let lookups = 0;

  return {
    batch: async <T>(statements: D1PreparedStatement[]) => db.batch<T>(statements),
    prepare: (query) => {
      const statement = db.prepare(query);
      if (!query.includes("FROM users WHERE browser_token_hash = ?")) {
        return statement;
      }
      lookups += 1;

      return lookups === 2 ? runningFirst(statement, action) : statement;
    },
  };
}

// Miniflare's statements ignore a method assigned to them, so a proxy stands in front.
function runningFirst(
  statement: D1PreparedStatement,
  action: () => Promise<unknown>,
): D1PreparedStatement {
  return new Proxy(statement, {
    get: (target, property): unknown => {
      if (property === "bind") {
        return (...values: unknown[]) => runningFirst(target.bind(...values), action);
      }
      if (property === "all") {
        return async () => {
          await action();

          return target.all();
        };
      }

      return Reflect.get(target, property);
    },
  });
}
