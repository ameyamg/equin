import { describe, expect, test } from "bun:test";
import { parseMountedVolumes } from "./volume";

const MOUNT = `/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)
devfs on /dev (devfs, local, nobrowse)
/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse, protect, root data)
/dev/disk3s3 on /Volumes/Recovery (apfs, local, journaled, nobrowse)
/dev/disk4s1 on /Volumes/PHILIPS UFD (exfat, local, nodev, nosuid, noowners, noatime, fskit)
/dev/disk5s1 on /Volumes/Backup on Tuesday (hfs, local, nodev, nosuid, journaled)
//user@nas/share on /Volumes/share (smbfs, nodev, nosuid, mounted by user)
/dev/disk6s1 on /Volumes/Deep/Nested (apfs, local)`;

describe("parseMountedVolumes", () => {
  test("lists browsable mounts directly under /Volumes, by name", () => {
    expect(parseMountedVolumes(MOUNT)).toEqual([
      { name: "Backup on Tuesday", path: "/Volumes/Backup on Tuesday" },
      { name: "PHILIPS UFD", path: "/Volumes/PHILIPS UFD" },
      { name: "share", path: "/Volumes/share" },
    ]);
  });

  test("an empty output lists none", () => {
    expect(parseMountedVolumes("")).toEqual([]);
  });
});
