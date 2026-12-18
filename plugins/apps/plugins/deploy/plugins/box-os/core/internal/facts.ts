import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { SshFailureKindSchema } from "@plugins/infra/plugins/ssh/core";

/**
 * At most this many package names are kept per list (counts stay exact):
 * enough to date every waiting security update a box that keeps up has.
 */
export const BOX_OS_PACKAGE_NAMES_MAX = 200;

/** Entries of apt's history closer than this are one session (an unattended-upgrades run). */
export const APT_SESSION_GAP_MS = 30 * 60 * 1000;

const packageNames = cappedList(z.string(), { max: BOX_OS_PACKAGE_NAMES_MAX });

/**
 * What one probe read on the box — every time a box-clock epoch ms. Each
 * part the box could not answer is a variant of its own, never an empty
 * value: "no updates" and "could not list updates" are different facts.
 */
export const BoxOsFactsSchema = z.object({
  /** The box's own clock when the probe ran. */
  readAt: z.number(),
  os: z.object({
    /** `/etc/os-release`'s ID (`ubuntu`, `debian`). */
    id: z.string(),
    /** VERSION_ID (`24.04`); empty when the release names none. */
    versionId: z.string(),
    prettyName: z.string(),
    /** VERSION_CODENAME (`noble`), null when absent. */
    codename: z.string().nullable(),
  }),
  /** `uname -r`: the kernel running now. */
  kernel: z.string(),
  /** When the box last booted (`/proc/stat` btime). */
  bootedAt: z.number(),
  /**
   * `/var/run/reboot-required`, absent when no reboot is pending.
   * `since` is the file's birth (tmpfs records it): the first update that
   * asked for this reboot; null where the filesystem keeps no birth time,
   * and then `lastAskedAt` (its mtime, the latest update that asked) is all
   * that is known.
   */
  reboot: z
    .object({
      since: z.number().nullable(),
      lastAskedAt: z.number(),
      /** The packages that asked (`reboot-required.pkgs`), deduplicated, in order. */
      packages: packageNames,
      packageCount: z.number().int(),
    })
    .nullable(),
  /**
   * The weekly reboot window converge installs (`equin-reboot-window.timer`,
   * `BOX_REBOOT_WINDOW`), as systemd reports it: what a pending reboot is
   * judged against. `absent`: no such unit (a box not converged since the
   * window was added). `not-read`: a probe stored before the probe read it.
   */
  rebootWindow: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("absent") }),
      z.object({
        kind: z.literal("installed"),
        /** The timer is running (ActiveState active), so it will fire. */
        scheduled: z.boolean(),
        /** Its next firing; null when not scheduled. */
        nextAt: z.number().nullable(),
        /**
         * When its reboot service last started since boot — only ever with a
         * reboot asked for; null when it has not.
         */
        lastRanAt: z.number().nullable(),
      }),
      z.object({ kind: z.literal("not-read") }),
    ])
    .default({ kind: "not-read" }),
  /**
   * The newest apt session that installed or upgraded packages, from
   * `/var/log/apt/history.log` (unattended-upgrades writes one entry per
   * batch, so entries less than {@link APT_SESSION_GAP_MS} apart count as one
   * session): what the box's daily upgrade, or an on-demand maintenance,
   * last put on it. `none`: no such entry in the current log (it rotates
   * monthly). `not-read`: a probe stored before the probe read it.
   */
  lastInstall: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("none") }),
      z.object({
        kind: z.literal("read"),
        /** The session's last entry's end (its start when it has no end). */
        at: z.number(),
        /** Installed or upgraded, deduplicated, in order. */
        packages: packageNames,
        packageCount: z.number().int(),
      }),
      z.object({ kind: z.literal("not-read") }),
    ])
    .default({ kind: "not-read" }),
  /**
   * The release's end of standard support, from the box's own
   * `distro-info-data` (`/usr/share/distro-info/<id>.csv`): `eol-server` when
   * the table has it, else `eol`. `unknown` says why.
   */
  support: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("known"),
      /** YYYY-MM-DD. */
      endsOn: z.string(),
      /** The table's name for the release (`24.04 LTS`). */
      release: z.string(),
    }),
    z.object({
      kind: z.literal("unknown"),
      reason: z.enum(["no-table", "release-not-listed", "no-date"]),
    }),
  ]),
  /**
   * apt's last list refresh: `update-success-stamp` (Ubuntu's apt hook), else
   * the mtime of `lists/partial` (touched by every `apt update`); null when
   * neither exists.
   */
  listsUpdatedAt: z.number().nullable(),
  /** `apt list --upgradable`. */
  updates: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("read"),
      /** Packages whose candidate comes from a `-security` suite. */
      security: packageNames,
      securityCount: z.number().int(),
      /** Every other upgradable package. */
      otherCount: z.number().int(),
    }),
    z.object({ kind: z.literal("unreadable"), detail: z.string() }),
  ]),
  /** `apt-cache policy caddy`. */
  caddy: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("not-installed") }),
    z.object({
      kind: z.literal("installed"),
      installed: z.string(),
      candidate: z.string(),
    }),
  ]),
});
export type BoxOsFacts = z.infer<typeof BoxOsFactsSchema>;

/** Why a server's OS could not be read. */
export const BOX_OS_UNREADABLE_REASONS = [
  /** A demo's stand-in server: there is no box. */
  "stand-in",
  /** No pinned host key: "Verify connection" has never succeeded. */
  "host-unpinned",
  /** No inspect key yet: the next deploy of a site on the server mints it. */
  "no-inspect-key",
  /** SSH as equin-inspect failed (`sshFailure` says how). */
  "ssh-failed",
  /** The command ran and its answer could not be read. */
  "probe-failed",
] as const;

/**
 * What a server's box is judged against — read from the registry when it is
 * probed (does any site deploy to it now), never guessed from what the probe
 * found, and stored with the read so the row, its facts and its report agree:
 * - `hosts-site`: every deploy of a site converges it — the weekly reboot
 *   window, the update policy (unattended-upgrades taking `-updates` and
 *   Caddy's origin) and Caddy itself are equin's, so their absence or lag is
 *   a fault;
 * - `no-site`: box access only (`./equin box enroll`, a home machine), or a
 *   server whose sites were all removed: no deploy keeps anything of
 *   converge's on it, so nothing it would install is expected. The OS facts
 *   (a pending reboot, apt lag, end of support) still apply; the apt setup,
 *   Caddy and rebooting are the owner's.
 */
export const BOX_OS_SCOPES = ["hosts-site", "no-site"] as const;
export type BoxOsScope = (typeof BOX_OS_SCOPES)[number];

/** One probe's outcome, as stored. */
export const BoxOsReadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("read"),
    facts: BoxOsFactsSchema,
    /** Probes stored before the scope was recorded were all of servers hosting a site. */
    scope: z.enum(BOX_OS_SCOPES).default("hosts-site"),
  }),
  z.object({
    kind: z.literal("unreadable"),
    reason: z.enum(BOX_OS_UNREADABLE_REASONS),
    sshFailure: SshFailureKindSchema.nullable(),
    message: z.string(),
  }),
]);
export type BoxOsRead = z.infer<typeof BoxOsReadSchema>;
