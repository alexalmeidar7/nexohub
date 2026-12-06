/** Empty and unassigned station are expected in the color preview. Do not dereference null. */
export function currentCommercialRows<T>(state:{id:string;rows:T[];at:number}|null|undefined,radioId:string|null|undefined,now=Date.now()):T[]{
 return state && radioId && state.id===radioId && now-state.at<315000 ? state.rows : [];
}
