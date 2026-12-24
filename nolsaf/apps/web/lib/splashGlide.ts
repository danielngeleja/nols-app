/** The first-load screen. The script below watches for it to leave. */
export const SPLASH_ID = "nls-splash";

/**
 * Moves the logo from the loading screen to its place in the header while the
 * page opens. A small script in the page shell, because the page is often
 * swapped in before the app's own code has started. The page is already there
 * underneath: this never delays it and never takes a touch. Any failure leaves
 * the page simply open.
 */
export const SPLASH_GLIDE = `(function(){
  if(!window.MutationObserver||!Element.prototype.animate)return;
  var last=null,since=0,loaded=false;
  function logo(){
    var all=document.querySelectorAll('img[src*="NoLS2025-04"]');
    for(var i=0;i<all.length;i++){var r=all[i].getBoundingClientRect();if(r.width>0&&r.top>=0&&r.top<100)return all[i];}
    return null;
  }
  function glide(old){
    if(performance.now()-since<650||document.hidden||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    var mark=old.querySelector("svg");if(!mark)return;
    mark=mark.cloneNode(true);var run=mark.querySelector("g");if(run)run.remove();
    var box=document.createElement("div"),sheet=document.createElement("div"),w=+mark.getAttribute("width"),h=+mark.getAttribute("height");
    box.setAttribute("aria-hidden","true");
    box.style.cssText="position:fixed;inset:0;z-index:9999;pointer-events:none;overflow:hidden";
    sheet.style.cssText="position:absolute;inset:0;background:#fff";
    mark.style.cssText="position:absolute;left:50%;top:50%;margin:"+(-h/2)+"px 0 0 "+(-w/2)+"px";
    box.appendChild(sheet);box.appendChild(mark);document.body.appendChild(box);
    sheet.animate([{opacity:1},{opacity:0}],{duration:420,easing:"ease-out",fill:"forwards"});
    var to=logo(),frames=[{opacity:1},{opacity:0}],time=300;
    if(to){
      var r=to.getBoundingClientRect(),x=r.left+r.width/2-innerWidth/2,y=r.top+r.height/2-innerHeight/2,s=Math.min(r.width,r.height)*.445/h;
      var white=/invert/.test(getComputedStyle(to).filter),end="translate("+x+"px,"+y+"px) scale("+s+")";
      frames=[{transform:"none",opacity:1,stroke:"#02665e"},{transform:end,opacity:1,stroke:white?"#fff":"#02665e",offset:.85},{transform:end,opacity:0,stroke:white?"#fff":"#02665e"}];time=720;
    }
    var done=function(){box.remove()};
    mark.animate(frames,{duration:time,easing:"cubic-bezier(.65,0,.2,1)",fill:"forwards"}).onfinish=done;
    setTimeout(done,1200);
  }
  var eye=new MutationObserver(look);
  function look(){
    var now=document.getElementById("${SPLASH_ID}");
    if(now){if(!last)since=performance.now();last=now;return;}
    if(last){eye.disconnect();var old=last;last=null;try{glide(old)}catch(e){}}
    else if(loaded)eye.disconnect();
  }
  eye.observe(document.documentElement,{childList:true,subtree:true});
  addEventListener("load",function(){loaded=true;look()});
})();`;
