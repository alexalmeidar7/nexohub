import { beforeEach, describe, expect, it } from "vitest";
import { BACKUP_SESSION_KEY, KEEP_CONNECTED_KEY, dashboardAuthStorage } from "./sessionStorage";

describe("dashboard session persistence", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("stores a temporary session in the tab and removes an older persistent copy", () => {
    localStorage.setItem(BACKUP_SESSION_KEY, "previous");
    localStorage.setItem(KEEP_CONNECTED_KEY, "false");
    dashboardAuthStorage.setItem(BACKUP_SESSION_KEY, "temporary");
    expect(dashboardAuthStorage.getItem(BACKUP_SESSION_KEY)).toBe("temporary");
    expect(localStorage.getItem(BACKUP_SESSION_KEY)).toBeNull();
    expect(sessionStorage.getItem(BACKUP_SESSION_KEY)).toBe("temporary");
  });

  it("keeps a persistent session across tabs and clears both stores on sign-out", () => {
    localStorage.setItem(KEEP_CONNECTED_KEY, "true");
    sessionStorage.setItem(BACKUP_SESSION_KEY, "previous");
    dashboardAuthStorage.setItem(BACKUP_SESSION_KEY, "persistent");
    expect(localStorage.getItem(BACKUP_SESSION_KEY)).toBe("persistent");
    expect(sessionStorage.getItem(BACKUP_SESSION_KEY)).toBeNull();
    dashboardAuthStorage.removeItem(BACKUP_SESSION_KEY);
    expect(dashboardAuthStorage.getItem(BACKUP_SESSION_KEY)).toBeNull();
  });
});
