/**
 * A server enrolled for box access (`./equin box enroll`) holds no deploy key
 * by design. Every key write — Generate key, paste / import, and the create
 * form's key — goes through `storeSshKey`, so these pin that it refuses such a
 * server (409, before any secret is written), and that the table's CHECK
 * refuses a row carrying both whoever writes it.
 */
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { eq } from "drizzle-orm";
import {
  DatabaseDriver,
  type DatabaseDriverImpl,
  type Db,
} from "@plugins/database/server";
import type { TestDb } from "@plugins/database/plugins/db-test-fixture/server/testing";
import { createMigratedTestDb } from "@plugins/database/plugins/db-test-fixture/plugins/migrated/server/testing";
import { withHostServices } from "@plugins/framework/plugins/server-core/core/testing";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { generateServerSshKey, storeSshKey } from "./store-ssh-key";
import { _deployServers } from "./tables";
import { deployServerIdKind } from "../../core/id-kind";

setDefaultTimeout(120_000);
let t: TestDb;

function throwawayDriver(database: Db): DatabaseDriverImpl {
  const unused = (what: string) => () => {
    throw new Error(`[store-ssh-key test] ${what} is not used here`);
  };
  return {
    db: () => database,
    ready: async () => {},
    warmPool: async () => {},
    bootDdl: unused("bootDdl"),
    listen: unused("listen"),
    holdSchemaGeneration: unused("holdSchemaGeneration"),
    awaitGenerationsGone: unused("awaitGenerationsGone"),
    awaitOlderProcessesGone: unused("awaitOlderProcessesGone"),
    awaitDeploysSettled: unused("awaitDeploysSettled"),
    settleOwnerBoot: unused("settleOwnerBoot"),
    lastOwnerBoot: unused("lastOwnerBoot"),
  };
}
const inDb = <T>(fn: () => Promise<T>) =>
  withHostServices(
    [DatabaseDriver.provide(throwawayDriver(t.db as unknown as Db))],
    fn,
  );

const ENROLLED = deployServerIdKind.mint();
const PUBLIC_KEY =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKi4CrMBNdGiFxYzY52MaNpbJpbeXu4g7bRh8yH9GnNV test";

beforeAll(async () => {
  t = await createMigratedTestDb({ prefix: "deploy_servers_enrolled" });
  await t.db.delete(_deployServers);
  await t.db.insert(_deployServers).values({
    id: ENROLLED,
    name: "ms-a2",
    host: "192.168.1.49",
    sshUser: "epot",
    boxEnrolledAt: new Date(),
  });
});

afterAll(async () => {
  await t.drop();
});

async function refusal(work: () => Promise<unknown>): Promise<HttpError> {
  try {
    await inDb(work);
  } catch (err) {
    if (err instanceof HttpError) return err;
    throw err;
  }
  throw new Error("the key write was not refused");
}

async function storedKey(): Promise<string | null> {
  const [row] = await t.db
    .select({ key: _deployServers.sshPublicKey })
    .from(_deployServers)
    .where(eq(_deployServers.id, ENROLLED));
  return row!.key;
}

describe("a server enrolled for box access", () => {
  test("Generate key is refused, and no key is stored", async () => {
    const err = await refusal(() => generateServerSshKey(ENROLLED));
    expect(err.status).toBe(409);
    expect(err.message).toContain("enrolled for box access");
    expect(await storedKey()).toBeNull();
  });

  test("a pasted / imported key (and the create form's) is refused", async () => {
    const err = await refusal(() =>
      storeSshKey(ENROLLED, {
        privateKey: "-----BEGIN OPENSSH PRIVATE KEY-----\n…",
        publicKey: PUBLIC_KEY,
      }),
    );
    expect(err.status).toBe(409);
    expect(await storedKey()).toBeNull();
  });

  test("the table refuses a deploy key on an enrolled row, whoever writes it", async () => {
    // drizzle wraps the driver's error; the constraint is named in its cause.
    const written = t.db
      .update(_deployServers)
      .set({ sshPublicKey: PUBLIC_KEY })
      .where(eq(_deployServers.id, ENROLLED))
      .then(
        () => "written",
        (err: unknown) =>
          String((err as { cause?: unknown }).cause ?? err).includes(
            "deploy_servers_enrolled_has_no_deploy_key",
          )
            ? "refused"
            : err,
      );
    expect(await written).toBe("refused");
  });
});
