export type TimedVote={id:string;date:string;start:string;end:string};
function localMinutes(date:string,time:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(time))return NaN;const [h,m]=time.split(':').map(Number);if(h>23||m>59)return NaN;return Date.parse(date+'T00:00:00Z')/60000+h*60+m;}
export function voteWindow(row:TimedVote){const start=localMinutes(row.date,row.start),finish=localMinutes(row.date,row.end);return {start,end:finish<start?finish+1440:finish};}
export function voteStatus(row:TimedVote,day:string,time:string){const now=localMinutes(day,time),{start,end}=voteWindow(row);return ![now,start,end].every(Number.isFinite)?'invalid':now<start?'scheduled':now<=end?'active':'finished';}
export function finishedVotes<T extends TimedVote>(rows:T[],day:string,time:string){return rows.filter(r=>voteStatus(r,day,time)==='finished').sort((a,b)=>voteWindow(b).end-voteWindow(a).end||b.id.localeCompare(a.id)).slice(0,30);}
export function activeVote<T extends TimedVote>(rows:T[],day:string,time:string){return rows.filter(r=>voteStatus(r,day,time)==='active').sort((a,b)=>{const x=voteWindow(a),y=voteWindow(b);return (x.end-x.start)-(y.end-y.start)||y.start-x.start;})[0]||null;}
export function previousDay(day:string){return new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);}
