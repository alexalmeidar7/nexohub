"use strict";
const {setTimeout:pause}=require("node:timers/promises");
// Windows readers can hold the target without FILE_SHARE_DELETE. Keep the
// previous file available throughout the wait. Never unlink it as a fallback.
async function publishAtomically(io,temp,target){
  for(let attempt=0;;attempt++){
    try{return await io.rename(temp,target);}
    catch(error){
      if(attempt>=5||!["EPERM","EACCES","EBUSY"].includes(error.code))throw error;
      await pause(30*2**attempt);
    }
  }
}
module.exports={publishAtomically};
