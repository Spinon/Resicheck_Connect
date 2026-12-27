/** Time a new last message takes to settle, and the longest coast after a flick. */
const SETTLING_MS=1000,COAST_MS=3000;
const LIST_EVENTS=['wheel','pointerdown','pointerup','touchstart','touchmove','touchend'] as const;
const SCROLL_KEYS=new Set(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' ']);
type Target=Pick<EventTarget,'addEventListener'|'removeEventListener'>;
/** On Web a person scrolls with a wheel, touch, pointer or key. While a new last
 * message settles, a scroll without any of them is the browser fitting the page.
 * The short window keeps other scrolls, such as assistive ones, as the person's. */
export function createWebScrollGesture(now:()=>number=Date.now){
 let armed=-Infinity,last=-Infinity;
 const note=()=>{last=now();},key=(event:Event)=>{if(SCROLL_KEYS.has((event as KeyboardEvent).key))note();};
 return Object.freeze({
  arm(){armed=now();},
  settling(){const time=now();return time-armed<=SETTLING_MS&&last<armed-COAST_MS;},
  listen(list:Target,page:Target){
   const options={capture:true,passive:true};
   LIST_EVENTS.forEach(name=>list.addEventListener(name,note,options));page.addEventListener('keydown',key,options);
   return()=>{LIST_EVENTS.forEach(name=>list.removeEventListener(name,note,options));page.removeEventListener('keydown',key,options);};
  },
 });
}
