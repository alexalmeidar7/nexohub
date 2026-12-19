import assert from "node:assert/strict";
import test from "node:test";
import { startDailyBackup,startScheduledAdsReplay } from "../scheduled-backup.mjs";

test("ADS replay runs only when enabled and never overlaps scheduled attempts", async()=>{
  let pending,finish,verified,attempts=0;
  const options={run:()=>{attempts++;return new Promise(resolve=>{finish=resolve;});},
    onReplay:status=>{verified=status;},schedule:(fn,delay)=>(pending={fn,delay}),cancel:()=>{pending=undefined;}};
  startScheduledAdsReplay({},options);
  assert.equal(pending,undefined);
  const stop=startScheduledAdsReplay({HOUSEMIX_AUTHORITY_ADS_REPLAY_APPROVED:"true"},options);
  const {fn}=pending;
  pending=undefined;
  const started=fn();
  assert.equal(attempts,1);
  assert.equal(pending,undefined);
  finish();
  await started;
  assert.ok(pending.delay>=29500&&pending.delay<=30000);
  assert.equal(verified,undefined);
  const ready=pending.fn();
  finish({copiedEvents:2});
  await ready;
  assert.equal(verified.copiedEvents,2);
  assert.ok(Number.isSafeInteger(verified.completedAt));
  assert.ok(pending.delay>=299500&&pending.delay<=300000);
  stop();
  assert.equal(pending,undefined);
});

test("backup schedule resumes from the verified receipt and waits for completion before retrying", async () => {
  let clock = 100_000;
  let pending;
  let failures = 0;
  let finish;
  const stop = startDailyBackup({
    now: () => clock,
    run: () => new Promise(resolve => { finish = resolve; }),
    onError: () => failures++,
    schedule(fn, delay) { return pending = { fn, delay }; },
    cancel() { pending = undefined; },
  });
  assert.equal(pending.delay, 1000);
  const first = pending.fn();
  pending = undefined;
  assert.equal(pending, undefined);
  finish({ completedAt: clock - 5_000 });
  await first;
  assert.equal(pending.delay, 86_395_000);
  clock += pending.delay;
  const second = pending.fn();
  finish({});
  await second;
  assert.equal(failures, 1);
  assert.equal(pending.delay, 1_800_000);
  const third = pending.fn();
  stop();
  finish({ completedAt: clock });
  await third;
  assert.equal(pending, undefined);
});
