/**
 * The page tools as portable functions: agent-access's server closure BOOTS
 * with no desktop machine half in the graph, on PGlite, and `pageTools` answers
 * there exactly as the MCP tools (`machine/internal/mcp-tools.ts`, thin wrappers
 * over it) answer an agent — `read` the redacted markdown, `edit` the
 * `applySummary` JSON with the tool's own fields, the author stamped, and a
 * write outside every agent-authored block refused with nothing written.
 *
 * The graph is agent-access's `dependsOn` closure from the app's server
 * registry, plus the plain text block (a page needs one to hold prose), and
 * what a host without the computer boots beside it (`test-host`'s
 * `withPortableHost`). Only the graph under test must be portable, not this
 * harness.
 *
 * Boots in a FRESH bun process (this file re-run as a child with
 * `PAGE_TOOLS_BOOT_CHILD` set): a boot collects its own host-service providers
 * and registers its graph process-wide, which would leak into every suite after
 * it in the shared `bun test` process.
 *
 * Run: `./equin test plugins/page/plugins/annotations/plugins/agent-access`.
 */

import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { sql } from "drizzle-orm";
import { bootTestHost } from "@plugins/framework/plugins/server-core/core/testing";
import {
  registryClosureOf,
  withPortableHost,
} from "@plugins/framework/plugins/browser-server/plugins/test-host/server/testing";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { db } from "@plugins/database/server";
import { pageTools } from "./page-tools";

setDefaultTimeout(300_000);

const SUBJECT = "page/plugins/annotations/plugins/agent-access";

const IN_CHILD = process.env.PAGE_TOOLS_BOOT_CHILD === "1";

if (!IN_CHILD) {
  test("pageTools runs on agent-access's portable closure (in a fresh process)", async () => {
    const result = await spawnCaptured(
      [process.execPath, "test", import.meta.path],
      {
        // The repo root, so the child reads the same bunfig (test preload).
        cwd: REPO_ROOT,
        // Its own graph: no desktop providers from the test preload.
        env: {
          ...process.env,
          PAGE_TOOLS_BOOT_CHILD: "1",
          BOOTS_OWN_PLUGIN_GRAPH: "1",
        },
        timeoutMs: 240_000,
      },
    );
    if (result.exitCode !== 0) {
      throw new Error(
        `page-tools boot child exited ${result.exitCode}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`,
      );
    }
    expect(result.exitCode).toBe(0);
  });
}

const CONVERSATION = "conv-page-tools-test";
const text = (s: string) => ({ text: [{ text: s }] });

/**
 * PAGE (page)              — "Notes"
 * ├── PROSE                "The parser handles UTF-8."
 * └── CARD <agent-inline>
 *     └── CARD-1           "Checked the writer."
 */
const ROWS = [
  {
    id: "PAGE",
    parent: null,
    page: null,
    type: "page",
    rank: "a0",
    data: { title: "Notes", icon: null },
  },
  {
    id: "PROSE",
    parent: "PAGE",
    page: "PAGE",
    type: "text",
    rank: "a0",
    data: text("The parser handles UTF-8."),
  },
  {
    id: "CARD",
    parent: "PAGE",
    page: "PAGE",
    type: "agent-note",
    rank: "a1",
    data: {},
  },
  {
    id: "CARD-1",
    parent: "CARD",
    page: "PAGE",
    type: "text",
    rank: "a0",
    data: text("Checked the writer."),
  },
  // A second page whose first block is an empty paragraph — a tag line
  // (`<text/>`) right below the `# Title` banner's blank line.
  {
    id: "DESIGN",
    parent: null,
    page: null,
    type: "page",
    rank: "a1",
    data: { title: "UI Design", icon: null },
  },
  {
    id: "DESIGN-EMPTY",
    parent: "DESIGN",
    page: "DESIGN",
    type: "text",
    rank: "a0",
    data: { text: [] },
  },
  // A third page holding one EMPTY agent card — what a write may fill with no
  // base_version.
  {
    id: "SCRATCH",
    parent: null,
    page: null,
    type: "page",
    rank: "a2",
    data: { title: "Scratch", icon: null },
  },
  {
    id: "EMPTY-CARD",
    parent: "SCRATCH",
    page: "SCRATCH",
    type: "agent-note",
    rank: "a0",
    data: {},
  },
];

const caller = { conversationId: CONVERSATION };

/** The `version` a read of `blockId` states in its `<page-meta>` header. */
async function versionOf(blockId: string): Promise<string> {
  const [part] = (await pageTools.read({ block_id: blockId }, caller)).content;
  const match = /^<page-meta [^>]*version="([^"]+)"/.exec(part.text);
  if (match === null) throw new Error(`no version in the read of ${blockId}`);
  return match[1]!;
}

/** The HttpError a call is refused with, or null when it went through. */
async function refusalOf(call: Promise<unknown>): Promise<HttpError | null> {
  return call.then(
    () => null,
    (err: unknown) => {
      if (err instanceof HttpError) return err;
      throw err;
    },
  );
}

describe.if(IN_CHILD)("pageTools on a portable host", () => {
  beforeAll(async () => {
    await bootTestHost({
      entries: await withPortableHost(
        registryClosureOf([SUBJECT, "page/plugins/text"]),
      ),
    });
    for (const r of ROWS) {
      await db.execute(
        sql`INSERT INTO page_blocks (id, parent_id, page_id, type, rank, data)
            VALUES (${r.id}, ${r.parent}, ${r.page}, ${r.type}, ${r.rank},
                    ${JSON.stringify(r.data)}::jsonb)`,
      );
    }
  });

  test("read returns the page as read_page does: header, title, card by id", async () => {
    const [part] = (await pageTools.read({ block_id: "PAGE" }, caller)).content;
    expect(part.type).toBe("text");
    expect(part.text).toStartWith('<page-meta kind="page"');
    expect(part.text).toEndWith(
      "# Notes\n\nThe parser handles UTF-8.\n" +
        '<agent-inline id="CARD">\n  Checked the writer.\n</agent-inline>',
    );
  });

  test("edit inside the card answers with the applySummary fields, and stamps the card", async () => {
    const result = await pageTools.edit(
      {
        block_id: "PAGE",
        old_string: "Checked the writer.",
        new_string: "Checked the writer and the reader.",
        replace_all: false,
      },
      caller,
    );
    expect(JSON.parse(result.content[0].text)).toEqual({
      scope_id: "PAGE",
      page_id: "PAGE",
      note_ids: ["CARD"],
      survived: expect.any(Number),
      created: 0,
      deleted: 0,
      moved: 0,
      text_edited: 1,
      created_ids: [],
      created_page_ids: [],
      absorbed_writes: expect.any(Number),
      replaced: 1,
    });
    const stamps = await db.execute<{ block_id: string }>(
      sql`SELECT block_id FROM page_blocks_agent_authors
          WHERE conversation_id = ${CONVERSATION}`,
    );
    expect(stamps.rows.map((r) => r.block_id)).toEqual(["CARD"]);
  });

  test("edit of the page's own prose is refused, and writes nothing", async () => {
    const refusal = await pageTools
      .edit(
        {
          block_id: "PAGE",
          old_string: "The parser handles UTF-8.",
          new_string: "The parser handles UTF-16.",
          replace_all: false,
        },
        caller,
      )
      .then(
        () => null,
        (err: unknown) => {
          if (err instanceof HttpError) return err;
          throw err;
        },
      );
    expect(refusal?.status).toBe(403);
    const [part] = (await pageTools.read({ block_id: "PAGE" }, caller)).content;
    expect(part.text).toContain("The parser handles UTF-8.");
  });

  test("edit finds text the agent wrote, quoted back in its own spelling", async () => {
    await pageTools.writeNote(
      {
        block_id: "CARD",
        content: "Took ~20 s on snake_case_files.",
        base_version: await versionOf("CARD"),
      },
      caller,
    );
    const [read] = (await pageTools.read({ block_id: "PAGE" }, caller)).content;
    expect(read.text).toContain("Took \\~20 s on snake\\_case\\_files.");
    await pageTools.edit(
      {
        block_id: "PAGE",
        old_string: "Took ~20 s on snake_case_files.",
        new_string: "Took ~5 s on snake_case_files.",
        replace_all: false,
      },
      caller,
    );
    const [after] = (await pageTools.read({ block_id: "PAGE" }, caller))
      .content;
    expect(after.text).toContain("Took \\~5 s on snake\\_case\\_files.");
  });

  test("an edit quoting the title and a tag line below it is not a title change", async () => {
    const [read] = (await pageTools.read({ block_id: "DESIGN" }, caller))
      .content;
    expect(read.text).toEndWith("# UI Design\n\n<text/>");
    await pageTools.edit(
      {
        block_id: "DESIGN",
        old_string: "# UI Design\n\n<text/>",
        new_string:
          "# UI Design\n\n<text/>\n\n<agent-inline>\nFindings.\n</agent-inline>",
        replace_all: false,
      },
      caller,
    );
    const [after] = (await pageTools.read({ block_id: "DESIGN" }, caller))
      .content;
    expect(after.text).toMatch(
      /# UI Design\n\n<text\/>\n<agent-inline id="[^"]+">\n {2}Findings\.\n<\/agent-inline>$/,
    );
  });

  test("a miss names the line that is not on the page", async () => {
    const refusal = await pageTools
      .edit(
        {
          block_id: "PAGE",
          old_string: "Never written.",
          new_string: "Anything.",
          replace_all: false,
        },
        caller,
      )
      .then(
        () => null,
        (err: unknown) => {
          if (err instanceof HttpError) return err;
          throw err;
        },
      );
    expect(refusal?.status).toBe(400);
    expect(refusal?.message).toContain('"Never written."');
  });

  describe("write_agent_note names the read it replaces", () => {
    test("a non-empty block refuses a write with no base_version, writing nothing", async () => {
      const before = await versionOf("CARD");
      const refusal = await refusalOf(
        pageTools.writeNote(
          { block_id: "CARD", content: "placeholder" },
          caller,
        ),
      );
      expect(refusal?.status).toBe(409);
      expect(refusal?.message).toContain("base_version");
      expect(await versionOf("CARD")).toBe(before);
    });

    test("a stale version is refused after the block changed", async () => {
      const stale = await versionOf("CARD");
      await pageTools.edit(
        {
          block_id: "CARD",
          old_string: "Took",
          new_string: "It took",
          replace_all: false,
        },
        caller,
      );
      const refusal = await refusalOf(
        pageTools.writeNote(
          { block_id: "CARD", content: "placeholder", base_version: stale },
          caller,
        ),
      );
      expect(refusal?.status).toBe(409);
      expect(refusal?.message).toContain("changed since that read");
    });

    test("another block's version is refused", async () => {
      const refusal = await refusalOf(
        pageTools.writeNote(
          {
            block_id: "CARD",
            content: "placeholder",
            base_version: await versionOf("PAGE"),
          },
          caller,
        ),
      );
      expect(refusal?.status).toBe(409);
    });

    test("the current version writes, and the result carries the next one", async () => {
      const result = await pageTools.writeNote(
        {
          block_id: "CARD",
          content: "Rewritten whole.",
          base_version: await versionOf("CARD"),
        },
        caller,
      );
      const summary = JSON.parse(result.content[0].text) as {
        version: string;
      };
      expect(summary.version).toBe(await versionOf("CARD"));
      // ...which a follow-up rewrite may name without a second read.
      await pageTools.writeNote(
        {
          block_id: "CARD",
          content: "Rewritten again.",
          base_version: summary.version,
        },
        caller,
      );
      const [read] = (await pageTools.read({ block_id: "CARD" }, caller))
        .content;
      expect(read.text).toEndWith("Rewritten again.");
    });

    test("an empty card is filled with no base_version", async () => {
      await pageTools.writeNote(
        { block_id: "EMPTY-CARD", content: "First words." },
        caller,
      );
      const [read] = (await pageTools.read({ block_id: "EMPTY-CARD" }, caller))
        .content;
      expect(read.text).toEndWith("First words.");
      // ...and from then on it is a block with content like any other.
      const refusal = await refusalOf(
        pageTools.writeNote(
          { block_id: "EMPTY-CARD", content: "placeholder" },
          caller,
        ),
      );
      expect(refusal?.status).toBe(409);
    });
  });
});
