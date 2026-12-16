// Web port of R22InteractionIcon.kt (TV R30). Coordinates normalized to 100.
const positions=[[8.5,8.5],[56.5,8.5],[8.5,56.5],[56.5,56.5]] as const;
export function R01InteractionIcon(){
 return <svg className="r01-interaction-icon" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
   <g className="r01-interaction-joins" fill="none" stroke="var(--ott-accent, #e21b23)" strokeWidth="9.35" strokeLinecap="round">
    {[[26,26,74,26],[26,26,26,74],[74,26,74,74],[26,74,74,74]].map(([x1,y1,x2,y2],i)=><line key={i} x1={x1} y1={y1} x2={x2} y2={y2} pathLength={1}/>)}
   </g>
   {positions.map(([x,y],i)=><g key={i}><g className={`r01-interaction-fill r01-interaction-fill-${i}`}><rect x={x-3.575} y={y-3.575} width={42.15} height={42.15} rx={9} stroke="var(--ott-accent, #e21b23)" strokeWidth={8.25} opacity={.19} fill="none"/><rect x={x} y={y} width={35} height={35} rx={9} fill="var(--ott-accent, #e21b23)" opacity={.75}/></g><rect x={x} y={y} width={35} height={35} rx={9} fill="none" stroke="white" strokeWidth={5.5}/></g>)}
 </svg>;
}
