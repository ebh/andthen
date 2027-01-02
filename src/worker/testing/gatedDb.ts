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
 * Runs `action` once, between a request's load of the story and its write, so a test can change the
 * database after the route's checks have passed. The first `loads` batches are loads and the next
 * the write; a request that reads without a batch has none. Pass the result as `env` in
 * `{ DB: beforeWrite(...) }`.
 */
export function beforeWrite(
  db: Pick<D1Database, "prepare" | "batch">,
  action: () => Promise<unknown>,
  { loads = 1 }: { loads?: number } = {},
): Pick<D1Database, "prepare" | "batch"> {
  let calls = 0;

  return {
    prepare: (query) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      calls += 1;
      if (calls === loads + 1) {
        await action();
      }

      return db.batch<T>(statements);
    },
  };
}

/**
 * Runs a request's write and then throws, once, as D1 can when a batch commits and its answer is
 * lost. The first batch is the load and the next the write. Pass the result as `env` in
 * `{ DB: losingWriteAnswer(...) }`.
 */
export function losingWriteAnswer(db: D1Database): Pick<D1Database, "prepare" | "batch"> {
  let calls = 0;

  return {
    prepare: (query) => db.prepare(query),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      calls += 1;
      const isWrite = calls === 2;
      const results = await db.batch<T>(statements);
      if (isWrite) {
        throw new Error("D1_ERROR: the answer to the batch was lost");
      }

      return results;
    },
  };
}
