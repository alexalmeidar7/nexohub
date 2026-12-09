import { createHash } from "node:crypto";
import { extractFile, listPackage, statFile } from "@electron/asar";

const archive = process.argv[2];
const entries = ["package.json", "desktop/main.cjs", "desktop/local-program-api.cjs", "dist/index.html"];
const contents = entries.map(entry => {
  const value = extractFile(archive, entry);
  if (createHash("sha256").update(value).digest("hex") !== statFile(archive, entry).integrity?.hash) {
    throw new Error(`Integrity verification failed for ${entry}`);
  }
  return value.toString("utf8");
});
if (JSON.parse(contents[0]).productName !== "House Mix Desktop Homologacao" ||
    !contents[1].includes("programs-homologation") || !contents[1].includes("onBeforeRequest") ||
    !contents[2].includes("/v1/programs/media/")) {
  throw new Error("Homologation application identity or local configuration missing");
}
if (listPackage(archive).some(entry => /(?:^|[\/\\])\.env(?:\.|$)|\.(?:dpapi|dump|backup)$/i.test(entry))) {
  throw new Error("Private material found in packaged application");
}
console.log("Verified isolated application identity, network filter, media bridge and archive integrity.");
