'use strict';

// All view changes share the same curve, distances and interruption rules.
const Motion=(()=>{
  const duration={press:105,small:165,change:230,screen:300,artwork:380,sheet:310};
  const ease='cubic-bezier(.22,.75,.19,1)';
  const exit='cubic-bezier(.4,0,.6,1)';
  const preference=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const playing=new Map();
  const layers=new Set();
  let trigger=null,scene=null;
  let systemEnabled=true;
  // Images can finish loading before app.js has initialized the page.
  const enabled=()=>systemEnabled&&!preference?.matches&&typeof globalThis.Element?.prototype.animate==='function'&&!document.hidden;
  const move=(x,y,scale=1)=>'translate3d('+x+'px,'+y+'px,0) scale('+scale+')';
  const position=el=>el?.getBoundingClientRect?.();
  const visible=rect=>rect&&rect.width>0&&rect.height>0&&rect.bottom>0&&rect.top<window.innerHeight&&rect.right>0&&rect.left<window.innerWidth;

  function run(el,frames,ms=duration.change,finish=null,curve=ease){
    if(!el||!enabled()||typeof el.animate!=='function'){finish?.();return null}
    const previous=playing.get(el);
    if(previous){
      const style=getComputedStyle(el);
      frames[0]={...frames[0],opacity:style.opacity,transform:style.transform};
      previous.cancel();
    }
    const animation=el.animate(frames,{duration:ms,easing:curve,fill:'both'});
    playing.set(el,animation);
    const done=()=>{
      if(playing.get(el)!==animation)return;
      playing.delete(el);
      animation.onfinish=animation.oncancel=null;
      animation.cancel();
      finish?.();
    };
    animation.onfinish=done;
    animation.oncancel=done;
    return animation;
  }

  function stop(el){
    const animation=playing.get(el);
    if(!animation)return;
    playing.delete(el);
    animation.onfinish=animation.oncancel=null;
    animation.cancel();
  }

  function settle(){
    for(const animation of [...playing.values()]){
      animation.finish();
      animation.onfinish?.();
    }
    for(const layer of layers)layer.remove();
    layers.clear();
  }
  preference?.addEventListener?.('change',settle);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)settle()});
  function systemMotion(){
    systemEnabled=Device.motionEnabled?.()!==false;
    document.documentElement.classList?.toggle('motion-disabled',!systemEnabled);
    if(!systemEnabled)settle();
  }

  function layer(node,rect,z=3){
    const copy=node.cloneNode(true);
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
    copy.setAttribute('aria-hidden','true');
    copy.inert=true;
    copy.classList.add('motion-copy');
    Object.assign(copy.style,{position:'fixed',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',
      height:rect.height+'px',margin:'0',transform:'none',pointerEvents:'none',zIndex:String(z)});
    const scrolls=copy.querySelectorAll('.scroll');
    for(const [i,scroll] of [...node.querySelectorAll('.scroll')].entries()){
      const twin=scrolls[i];
      if(twin)twin.dataset.motionScroll=scroll.scrollLeft;
    }
    document.body.append(copy);
    copy.querySelectorAll('[data-motion-scroll]').forEach(el=>el.scrollLeft=+el.dataset.motionScroll);
    layers.add(copy);
    return copy;
  }

  function remove(node){layers.delete(node);node.remove()}
  function temporary(node,frames,ms,when){
    run(node,frames,ms,()=>{remove(node);when?.()},exit);
  }
  function rememberTrigger(el){trigger=el}
  function park(page){
    const content=main.firstElementChild;
    if(!enabled()||scene!==page||!content?.classList.contains('page-content')||content.querySelector('.loading-page'))return;
    const callbacks=new Map();
    for(const el of content.querySelectorAll('[data-action],[data-poster]')){
      const id=Number(el.dataset.action||el.dataset.poster);
      if(handlers.has(id))callbacks.set(id,handlers.get(id));
    }
    const snapshot=()=>[historyItems,list.length,downloads,customLists.length,
      ...customLists.map(entry=>entry.items),settings.hiddenResumes];
    const state=snapshot();
    page.parked={content,handlers:callbacks,changed:()=>{
      const next=snapshot();
      return next.length!==state.length||state.some((value,i)=>value!==next[i]);
    }};
  }
  function refreshCards(page){
    const flight=[...layers].find(el=>el.classList.contains('motion-art'));
    const refresh=()=>{
      if(current()!==page||scene!==page)return;
      if(['Guide','Details','My Nightframe','List'].includes(page.page)){
        rerender();
        return;
      }
      if(page.page==='Home'){
        const shelves=[['continue',continueShelf],['saved',()=>row('Downloads',downloads)]];
        for(const [id,markup] of shelves){
          const slot=main.querySelector('#shelf-'+id);
          if(slot)swap(slot,markup());
        }
      }
      for(const art of main.querySelectorAll('.poster[data-art]')){
        const record=historyItems.find(t=>key(t)===art.dataset.art);
        const percentage=record?.done?100:record?.duration?Math.min(100,record.position*100/record.duration):0;
        let track=art.querySelector('.track');
        if(!track&&percentage){
          track=document.createElement('span');track.className='track';track.style.width='0%';
          art.append(track);track.getBoundingClientRect();
        }
        if(track)track.style.width=percentage+'%';
      }
    };
    const animation=flight&&playing.get(flight);
    if(animation)animation.addEventListener('finish',refresh,{once:true});
    else refresh();
  }
  function origin(t){
    if(!enabled())return null;
    const clicked=trigger?.closest?.('[data-art]')||trigger?.closest?.('.hero,.resume-card,.episode,.poster-item');
    const media=clicked?.matches?.('[data-art]')?clicked:clicked?.querySelector?.('[data-art]');
    const el=media&&main.contains(media)?media:[...main.querySelectorAll('[data-art]')].find(n=>n.dataset.art===key(t)&&visible(position(n)));
    if(!el)return null;
    const nodes=[...main.querySelectorAll('[data-art]')].filter(n=>n.dataset.art===el.dataset.art);
    return {id:el.dataset.art,index:nodes.indexOf(el)};
  }

  function findOrigin(anchor){
    if(!anchor)return null;
    const matches=[...main.querySelectorAll('[data-art]')].filter(n=>n.dataset.art===anchor.id);
    return matches[anchor.index]||matches[0];
  }
  const flights=new WeakMap();
  function sample(node){
    const rect=position(node);
    if(!visible(rect))return null;
    const images=[...node.querySelectorAll('img')].filter(img=>img.naturalWidth);
    const img=images.reverse().find(img=>+getComputedStyle(img).opacity>=.5)||images[0];
    return {rect,src:img?.currentSrc||img?.src,radius:getComputedStyle(node).borderRadius};
  }

  // Keep the last painted image underneath until the new one is ready.
  function replaceArtwork(surface,incoming){
    if(!incoming)return;
    const old=[...surface.querySelectorAll('img')];
    if(old[old.length-1]?.src===incoming.src)return;
    for(const img of old){
      if(img.dataset.pending){stop(img);img.remove()}
    }
    if(old.some(img=>img.isConnected&&img.src===incoming.src))return;
    incoming.loading='eager';
    incoming.dataset.pending='1';
    incoming.dataset.revealed='1';
    incoming.style.opacity='0';
    const reveal=()=>{
      if(!incoming.isConnected||!incoming.dataset.pending||!incoming.naturalWidth)return;
      delete incoming.dataset.pending;
      run(incoming,[{opacity:0},{opacity:1}],duration.change,()=>{
        incoming.style.opacity='';
        for(const img of old){stop(img);img.remove()}
      });
    };
    incoming.addEventListener('load',reveal,{once:true});
    const last=surface.querySelector('img:last-of-type');
    surface.insertBefore(incoming,last?last.nextSibling:surface.firstChild);
    if(incoming.complete)reveal();
  }

  function fly(from,target){
    const to=sample(target);
    const incoming=target?.querySelector('img');
    if(!from?.src||!to||!incoming)return false;
    const frame=document.createElement('div');
    frame.className='motion-art';
    frame.setAttribute('aria-hidden','true');
    const marker=document.createComment('artwork');
    incoming.replaceWith(marker);
    const picture=incoming.src===from.src?incoming:document.createElement('img');
    if(picture!==incoming)picture.src=from.src;
    picture.loading='eager';
    picture.alt=incoming.alt;
    picture.dataset.revealed='1';
    frame.append(picture);
    document.body.append(frame);
    layers.add(frame);
    flights.set(target,frame);
    if(picture!==incoming)replaceArtwork(frame,incoming);
    const bounds=sample=>({transform:move(sample.rect.left,sample.rect.top),
      width:sample.rect.width+'px',height:sample.rect.height+'px',borderRadius:sample.radius});
    run(frame,[bounds(from),bounds(to)],duration.artwork,()=>{
      // Hand off both layers together if the backdrop is still loading.
      marker.replaceWith(...frame.children);
      flights.delete(target);
      remove(frame);
    });
    return true;
  }

  function begin(next,mode,direction,anchor){
    if(!enabled()||!main.firstElementChild||!scene)return null;
    const old=main.firstElementChild;
    const flight=[...layers].find(node=>node.classList.contains('motion-art'));
    const from=mode==='open'?findOrigin(anchor):mode==='return'?main.querySelector('.hero'):null;
    const source=flight&&mode==='return'?sample(flight):sample(from);
    settle();
    const rect=position(old);
    const copy=layer(old,rect);
    const dock=copy.querySelector('.play-dock');
    if(dock){
      const originalDock=old.querySelector('.play-dock');
      const dockCopy=layer(originalDock,position(originalDock),5);
      temporary(dockCopy,[{opacity:1,transform:move(0,0)},{opacity:0,transform:move(0,18)}],duration.small);
      dock.remove();
    }
    if(from&&source?.src){
      const original=[...old.querySelectorAll('img')].indexOf(from.querySelector('img'));
      const twin=copy.querySelectorAll('img')[original];
      if(twin)twin.style.visibility='hidden';
    }
    copy.querySelectorAll('img').forEach(img=>{img.loading='lazy'});
    return {copy,source,mode,direction,anchor,next};
  }

  function enterPage(change,content){
    if(!change||!enabled()){
      if(change)remove(change.copy);
      return;
    }
    const {copy,source,mode,direction,anchor}=change;
    const target=mode==='open'?main.querySelector('.hero'):mode==='return'?findOrigin(anchor):null;
    const shared=fly(source,target);
    const dx=mode==='tab'?direction*32:mode==='refresh'?0:direction*18;
    const dy=shared?10:mode==='refresh'?5:0;
    const ms=shared?duration.artwork:mode==='refresh'?duration.small:duration.screen;
    temporary(copy,[{opacity:1,transform:move(0,0)},{opacity:0,transform:move(-dx*.55,-dy,.985)}],Math.min(ms,220));
    const parts=[...content.children].filter(el=>!el.matches('.play-dock')&&visible(position(el)));
    const group=parts.length?parts:[content];
    group.forEach((el,i)=>{
      const delay=Math.min(i*12,45)/ms;
      const a={opacity:0,transform:move(shared?0:dx,shared&&el.matches('.hero')?0:dy,shared?1:.99)};
      const b={opacity:1,transform:move(0,0)};
      run(el,delay?[a,{...a,offset:delay},b]:[a,b],ms);
    });
    const dock=content.querySelector('.play-dock');
    if(dock)run(dock,[{opacity:0,transform:move(0,18)},{opacity:1,transform:move(0,0)}],duration.screen);
  }

  function screen(html,page,restore,mode,direction,anchor,setup){
    const change=begin(page,mode,direction,anchor);
    if(typeof html==='string')main.innerHTML='<div class="page-content">'+html+'</div>';
    else{main.innerHTML='';main.append(html)}
    setup?.();
    if(restore)restorePage(page);else scrollTo(0,0);
    if(change)enterPage(change,main.firstElementChild);
    scene=page;
  }

  function swap(el,html,kind='content',direction=1){
    if(!el)return;
    if(!enabled()){el.innerHTML=html;return}
    const rect=position(el);
    const hero=kind==='hero';
    const before=el.firstElementChild&&visible(rect)?layer(el,rect,hero?2:3):null;
    if(hero){
      const next=document.createElement('div');
      next.innerHTML=html;
      replaceArtwork(el,next.querySelector('img'));
      el.querySelector('article')?.remove();
      el.append(...next.querySelectorAll('article'));
      before?.querySelectorAll('img').forEach(img=>img.remove());
      before?.classList.add('motion-hero-copy');
    }else el.innerHTML=html;
    const ms=kind==='hero'?duration.artwork:duration.change;
    const dx=kind==='hero'?direction*20:0;
    if(before)temporary(before,[{opacity:1,transform:move(0,0)},{opacity:0,transform:move(-dx,-4)}],ms);
    for(const child of el.children){
      if(child.tagName==='IMG')continue;
      const start={opacity:0,transform:move(dx,7)};
      run(child,[start,{opacity:1,transform:move(0,0)}],ms);
    }
  }

  function replaceSheet(sheet){
    const panel=sheet.querySelector('.sheet-panel');
    if(!panel||!enabled())return;
    const rect=position(panel);
    if(!visible(rect))return;
    const copy=layer(panel,rect,22);
    stop(panel);
    temporary(copy,[{opacity:1,transform:move(0,0)},{opacity:0,transform:move(-16,0)}],duration.small);
  }

  function sheetIn(sheet,replace){
    const panel=sheet.querySelector('.sheet-panel');
    if(!panel)return;
    const shade=sheet.querySelector('.sheet-shade');
    if(!replace)run(shade,[{opacity:0},{opacity:1}],duration.change);
    const y=Math.min(position(panel)?.height||280,globalThis.innerHeight*.75);
    const start=replace?{opacity:0,transform:'translate(calc(-50% + 16px),0)'}:
      {opacity:1,transform:'translate(-50%,'+y+'px)'};
    run(panel,[start,{opacity:1,transform:'translate(-50%,0)'}],replace?duration.change:duration.sheet);
  }

  function sheetOut(sheet,finish){
    const panel=sheet.querySelector('.sheet-panel');
    if(!panel||!enabled()){finish();return}
    const shade=sheet.querySelector('.sheet-shade');
    run(shade,[{opacity:1},{opacity:0}],duration.change,null,exit);
    run(panel,[{opacity:1,transform:'translate(-50%,0)'},{opacity:0,transform:'translate(-50%,100%)'}],duration.change,finish,exit);
  }

  function message(el,html){
    if(!el)return;
    if(!html&&!el.innerHTML)return;
    if(html){
      el.innerHTML=html;
      run(el,[{opacity:0,transform:'translate(-50%,14px)'},{opacity:1,transform:'translate(-50%,0)'}],duration.change);
    }else run(el,[{opacity:1,transform:'translate(-50%,0)'},{opacity:0,transform:'translate(-50%,10px)'}],duration.small,()=>{el.innerHTML=''},exit);
  }

  function readyImage(img){
    if(!enabled()||!img?.isConnected||img.closest('.motion-copy,.motion-art')||img.dataset.revealed||playing.has(img))return;
    img.dataset.revealed='1';
    run(img,[{opacity:.15},{opacity:1}],duration.change);
  }
  document.addEventListener('load',e=>{if(e.target.tagName==='IMG')readyImage(e.target)},true);
  function hydrate(html){
    const content=main.firstElementChild;
    if(!enabled()||!content?.querySelector('.hero')){main.innerHTML='<div class="page-content">'+html+'</div>';return}
    const next=document.createElement('div');
    next.innerHTML=html;
    const hero=content.querySelector('.hero');
    const replacement=next.querySelector('.hero');
    if(!replacement){swap(content,html);return}
    replaceArtwork(flights.get(hero)||hero,replacement.querySelector('img'));
    const article=hero.querySelector('article');
    const title=replacement.querySelector('article');
    if(article&&title&&article.textContent!==title.textContent)swap(article,title.innerHTML);
    replacement.remove();
    for(const el of [...content.children])if(el!==hero)el.remove();
    content.append(...next.children);
    for(const el of [...content.children].slice(1)){
      if(!visible(position(el)))continue;
      run(el,[{opacity:0,transform:move(0,12)},{opacity:1,transform:move(0,0)}],duration.screen);
    }
  }

  return {enabled,origin,rememberTrigger,screen,swap,replaceSheet,sheetIn,sheetOut,message,run,stop,settle,move,duration,hydrate,park,refreshCards,systemMotion,
    get page(){return scene}};
})();
