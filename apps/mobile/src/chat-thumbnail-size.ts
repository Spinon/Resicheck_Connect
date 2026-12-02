/** Fit the whole photo in the chat column without scaling a small original up. */
export function chatThumbnailSize(screenWidth:number, dimensions?:{width:number;height:number}, maxHeight=220){
 const maxWidth=Math.max(1,Math.min(260,screenWidth-88));
 if(!dimensions||!(dimensions.width>0&&dimensions.height>0))return {width:maxWidth,height:80};
 const scale=Math.min(1,maxWidth/dimensions.width,maxHeight/dimensions.height);
 return {width:dimensions.width*scale,height:dimensions.height*scale};
}
