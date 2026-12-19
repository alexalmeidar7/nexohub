import { expect, it } from "vitest";
import { isLocalDesktop, rejectCloudRequest } from "./localBoundary";

it("isolates local workspaces without changing the Player or cloud desktop", async () => {
  for (const name of ["local-workspace", "programs-homologation", "music-homologation"]) {
    expect(isLocalDesktop(new URL("housemix://desktop/?app=" + name))).toBe(true);
    expect(isLocalDesktop(new URL("https://desktop/?app=" + name))).toBe(false);
  }
  expect(isLocalDesktop(new URL("housemix://desktop/"))).toBe(false);
  expect(isLocalDesktop(new URL("housemix://other/?app=local-workspace"))).toBe(false);
  await expect(rejectCloudRequest()).rejects.toThrow("cloud_unavailable");
});
