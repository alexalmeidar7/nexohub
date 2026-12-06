export function curiosityState(ready:boolean,loading:boolean,error:boolean,count:number){if(!ready)return error&&!loading?'error':'loading';return count===0?'empty':'data';}
