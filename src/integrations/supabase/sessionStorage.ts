export const KEEP_CONNECTED_KEY = "nexohub_keep_connected";
export const BACKUP_SESSION_KEY = "nexohub_backup_session";

function preferredStorage(): Storage {
  return localStorage.getItem(KEEP_CONNECTED_KEY) === "false" ? sessionStorage : localStorage;
}

export const dashboardAuthStorage = {
  getItem(key: string) {
    return preferredStorage().getItem(key);
  },
  setItem(key: string, value: string) {
    const storage = preferredStorage();
    storage.setItem(key, value);
    (storage === localStorage ? sessionStorage : localStorage).removeItem(key);
  },
  removeItem(key: string) {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  },
};
