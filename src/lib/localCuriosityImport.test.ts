import {it,expect,vi} from "vitest";
import {prepareLocalCuriosityImport,createLocalCuriosityImport} from "./localCuriosityImport";
it("local Excel import retries only the unconfirmed batch and preserves the operation IDs",async()=>{
  const prepared=prepareLocalCuriosityImport(Array.from({length:45},(_,i)=>({Artista:"Artist",Música:"Song "+i,Curiosidade:"Text "+i})));
  const job=createLocalCuriosityImport(prepared.rows),batches:string[][]=[];
  let fail=true;
  const send=async(rows:typeof prepared.rows)=>{
    batches.push(rows.map(r=>r.operation_id));
    if(batches.length===2&&fail)throw Error("lost");
    return {confirmed:rows.map(row=>({operation_id:row.operation_id,status:"inserted"}))};
  };
  await expect(job.run(send,vi.fn())).rejects.toThrow("lost");
  expect(job.status().processed).toBe(20);fail=false;
  await job.run(send,vi.fn());
  expect(batches[2]).toEqual(batches[1]);expect(job.status()).toMatchObject({processed:45,inserted:45});
});
