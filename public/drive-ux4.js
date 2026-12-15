// MX Drive UX polish — 2026-10-04
(() => {
  const $=(s,r=document)=>r.querySelector(s);
  const $$=(s,r=document)=>[...r.querySelectorAll(s)];

  function init(){
    const title=$('#viewTitle');
    const filterBar=$('#filterBar');
    const detail=$('#detailSection');
    const closeDetail=$('#closeDetail');
    // Mobile file details must always offer a visible return to the main file list.
    if(detail && closeDetail && !$('#mxFileReturn')){
      const returnButton=document.createElement('button');
      returnButton.id='mxFileReturn';
      returnButton.type='button';
      returnButton.textContent='← My Drive';
      returnButton.setAttribute('aria-label','Back to My Drive');
      $('.topbar')?.appendChild(returnButton);

      const syncFileNavigation=()=>{
        const isOpen=!detail.hidden;
        document.body.classList.toggle('mx-detail-open',isOpen);
        returnButton.hidden=!isOpen;
      };
      returnButton.addEventListener('click',()=>{
        closeDetail.click();
        $('.nav-btn[data-topview="files"]')?.click();
        window.scrollTo({top:0,behavior:'auto'});
      });
      new MutationObserver(syncFileNavigation).observe(detail,{
        attributes:true,attributeFilter:['hidden']
      });
      syncFileNavigation();
    }


    // Rename normal files view to My Drive without disturbing Recent/Pinned modes.
    const normalizeTitle=()=>{
      if(!title)return;
      const t=title.textContent.trim();
      if(t==='Your files'||t==='My Files') title.textContent='My Drive';
    };
    normalizeTitle();
    if(title) new MutationObserver(normalizeTitle).observe(title,{childList:true,characterData:true,subtree:true});

    // Match sidebar wording to Google Drive-style terminology.
    const renameNav=()=>{
      const txt=$('.drive-nav-btn[data-drive-view="files"] .txt');
      if(txt) txt.textContent='My Drive';
      const legacy=$('.side-item[data-category="all"] b');
      if(legacy) legacy.textContent='My Drive';
    };
    renameNav();
    setTimeout(renameNav,100);

    const mobile=matchMedia('(max-width: 760px)');
    const search=$('.global-search'), searchHome=search?.parentElement, head=$('.content-head');
    const placeSearch=()=>{
      if(!search||!searchHome||!head)return;
      if(mobile.matches)head.before(search);
      else searchHome.prepend(search);
    };
    placeSearch();
    mobile.addEventListener('change',placeSearch);

    // Compact Type dropdown replaces the row of category pills.
    if(filterBar && !$('.drive-filter-dropdown')){
      const wrap=document.createElement('div');
      wrap.className='drive-filter-dropdown';
      wrap.innerHTML=`<button type="button" class="drive-filter-trigger" aria-controls="driveFilterMenu" aria-expanded="false"><span>Filter &amp; sort</span><svg class="chev" aria-hidden="true" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div id="driveFilterMenu" class="drive-filter-menu" role="group" aria-label="Filter and sort files"><div class="drive-menu-caption">File type</div></div>`;
      filterBar.insertAdjacentElement('afterend',wrap);
      const menu=$('.drive-filter-menu',wrap), trigger=$('.drive-filter-trigger',wrap);
      const options=[
        ['all','All'],['pinned','Pinned'],['images','Images'],['videos','Videos'],['audio','Audio'],['documents','Documents'],['apps','Apps'],['other','Other']
      ];
      const setOpen=(open)=>{
        wrap.classList.toggle('open',open);
        trigger.setAttribute('aria-expanded',String(open));
      };
      const markOption=(key)=>{
        $$('.drive-filter-option',menu).forEach(button=>{
          const active=button.dataset.key===key;
          button.classList.toggle('active',active);
          button.setAttribute('aria-pressed',String(active));
        });
      };
      const select=(key)=>{
        if(key==='pinned') $('.mx-pinned-filter')?.click();
        else $(`.filter[data-filter="${key}"]`)?.click();
        markOption(key);
        setOpen(false);
        trigger.focus({preventScroll:true});
      };
      for(const [key,label] of options){
        const b=document.createElement('button');
        b.type='button'; b.className='drive-filter-option'; b.dataset.key=key;
        b.innerHTML=`<span>${label}</span><span class="tick" aria-hidden="true">✓</span>`;
        b.addEventListener('click',()=>select(key));
        menu.appendChild(b);
      }
      const sort=$('#sortSelect');
      if(sort){
        const sortLabel=document.createElement('label');
        sortLabel.className='drive-sort-field';
        sortLabel.append('Sort by',sort);
        menu.appendChild(sortLabel);
      }
      markOption('all');
      trigger.addEventListener('click',event=>{
        const open=!wrap.classList.contains('open');
        setOpen(open);
        if(open&&event.detail===0)$$('button,select',menu).find(control=>control.getClientRects().length)?.focus();
      });
      wrap.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&wrap.classList.contains('open')){
          setOpen(false);
          trigger.focus({preventScroll:true});
        }
      });
      document.addEventListener('click',e=>{
        if(!wrap.contains(e.target)) setOpen(false);
        if(e.target.closest?.('[data-topview]')) markOption('all');
      });
      document.addEventListener('click',e=>{
        const f=e.target.closest?.('.filter');
        if(!f)return;
        let key=f.dataset.filter||'';
        if(f.classList.contains('mx-pinned-filter'))key='pinned';
        if(key) markOption(key);
      },true);
    }

    document.addEventListener('click',e=>{
      if(e.target.closest?.('.drive-nav-btn')&&window.matchMedia('(max-width: 760px)').matches) window.scrollTo(0,0);
    });

    // Clicking blank space anywhere outside the drawer closes it.
    document.addEventListener('click',e=>{
      if(!detail || detail.hidden || detail.contains(e.target)) return;
      if(e.target.closest?.('.file-row,button,a,input,select,textarea,label,.drive-filter-dropdown')) return;
      closeDetail?.click();
    });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
