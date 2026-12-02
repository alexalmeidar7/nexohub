export type PrerollBudget={lastAdAt:number;lastChannel:string;fromHome:boolean};
export function eligiblePrerollBudget(budget:PrerollBudget,channel:string,now:number,gap=900000):boolean{return !budget.lastAdAt||(!budget.fromHome&&!!budget.lastChannel&&budget.lastChannel!==channel&&now-budget.lastAdAt>=gap);}
