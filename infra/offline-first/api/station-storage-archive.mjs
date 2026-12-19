import {createHash} from "node:crypto";
import {readFile,realpath,stat} from "node:fs/promises";
import {dirname,join,resolve} from "node:path";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const hash = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// The digest must come from the trusted export receipt, independently of the
// archive. Never use a bucket path or a signed URL as a filesystem path.
export async function openStationArchive(file, expectedDigest, binding) {
  if (!hash.test(expectedDigest) || (await stat(file)).size > 32*1024*1024) throw Error("invalid_archive_receipt");
  const bytes = await readFile(file);
  if (digest(bytes) !== expectedDigest) throw Error("archive_manifest_mismatch");
  const manifest = JSON.parse(bytes.toString("utf8"));
  for (const field of ["ownerId","stationId","tenantId"]) {
    if (!uuid.test(binding[field]) || manifest[field] !== binding[field]) throw Error("archive_scope_mismatch");
  }
  if (!binding.origin || manifest.origin !== binding.origin || !Array.isArray(manifest.objects)) throw Error("archive_origin_mismatch");
  const root = await realpath(dirname(resolve(file)));
  const index = new Map();
  for (const item of manifest.objects) {
    if (!hash.test(item.key) || !hash.test(item.sha256) || !Number.isSafeInteger(item.bytes) ||
        item.bytes < 1 || typeof item.mime !== "string" ||
        !/^\/storage\/v1\/object\/(public|authenticated)\/[^?#]+$/.test(item.path) ||
        new URL(item.path, binding.origin).pathname !== item.path || index.has(item.path)) throw Error("invalid_archive_object");
    index.set(item.path,item);
  }
  return async (href, limit) => {
    const url = new URL(href);
    if (url.origin !== binding.origin || url.search || url.hash) throw Error("archive_origin_mismatch");
    const item = index.get(url.pathname);
    if (!item || item.bytes > limit) return new Response(null,{status:404});
    const path = join(root,"objects",item.key.slice(0,2),item.key);
    if (await realpath(path) !== path) throw Error("archive_path_mismatch");
    const info = await stat(path);
    if (!info.isFile() || info.size !== item.bytes) throw Error("archive_size_mismatch");
    const content = await readFile(path);
    if (content.length !== item.bytes || digest(content) !== item.sha256) throw Error("archive_digest_mismatch");
    return new Response(content,{headers:{"content-type":item.mime,"content-length":String(item.bytes)}});
  };
}
