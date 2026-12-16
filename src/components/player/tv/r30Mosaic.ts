// NativeMosaic, 1920 × 1080 design coordinates.
export function mosaicRect(count:number,index:number,open:boolean){
 const pair=count===2;
 const columns=pair?1:Math.ceil(Math.sqrt(count));
 const rows=Math.ceil(count/columns);
 const row=Math.floor(index/columns);
 const inRow=Math.min(columns,count-row*columns);
 const width=pair?(open?440:540):Math.max(110,Math.min(820,(1720-(columns-1)*24)/columns,(690/rows-42)*16/9));
 const height=width*9/16;
 const x=pair?190:(1920-inRow*width-(inRow-1)*24)/2+index%columns*(width+24);
 const y=pair?(1080-2*height-100)/2+row*(height+62):
   (1080-rows*(height+50)-(rows-1)*20)/2+row*(height+70)-(open?60:0);
 return {left:x/19.2+"%",top:y/10.8+"%",width:width/19.2+"%",height:height/10.8+"%",right:"auto",bottom:"auto"};
}

/** Equal 16:9 surfaces regardless of the browser chrome/viewport aspect. */
export function webMosaicRect(count:number,index:number,open:boolean){
 const rect=mosaicRect(count,index,open),width=Number.parseFloat(rect.width),height=Number.parseFloat(rect.height);
 return {...rect,width:`min(${width}vw, ${height*16/9}dvh)`,height:"auto",aspectRatio:"16 / 9"};
}
