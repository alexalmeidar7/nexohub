import { spawn } from "node:child_process";
import { once } from "node:events";

// Windows forcibly ends a subprocess on ChildProcess.kill("SIGTERM"). Signal
// the handler inside the child so the restart test waits for its clean shutdown.
const stopHook = "data:text/javascript," + encodeURIComponent(
  'process.once("message", () => { process.disconnect(); process.emit("SIGTERM"); });',
);

export function spawnGatewayFixture(script, env) {
  return spawn(process.execPath, ["--import", stopHook, script], {
    env,
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
}

export async function stopGatewayFixture(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.send("stop");
  await exited;
}
