import { chromium } from "playwright";
// Permite executar a mesma bateria no preview local ou no GitHub Pages.
const baseURL = new URL(process.env.LENSES_BASE_URL || "http://127.0.0.1:8123/");
if (!baseURL.pathname.endsWith("/")) baseURL.pathname += "/";
const target = (path = "") => new URL(path, baseURL).href;
const browser=await chromium.launch({headless:true,...(process.env.LENSES_CHROME?{executablePath:process.env.LENSES_CHROME}:{channel:"chrome"}),args:["--no-sandbox","--disable-dev-shm-usage"]});
const contexts=[{name:"desktop",viewport:{width:1440,height:900}}];
let fail=0;
for(const c of contexts){
 for(const blockGSAP of [false,true]){
  const mode=blockGSAP?"native-fallback":"local-gsap";
  const context=await browser.newContext({viewport:c.viewport,reducedMotion:"no-preference"});
  // O funcionamento não pode depender do jsDelivr.
  await context.route(/cdn\.jsdelivr\.net/,route=>route.abort());
  if(blockGSAP)await context.route(/assets\/vendor\/gsap-3\.13\.0\//,route=>route.abort());
  const page=await context.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const check=(condition,message)=>{if(!condition)throw new Error(message);};
  const meta=()=>page.evaluate(()=>{
    const section=document.querySelector(".bella-mosaic-scroll-space");
    const stage=section.querySelector(".bella-mosaic-story-stage");
    const gallery=section.querySelector(".bella-infinite-gallery");
    return {gsap:!!window.gsap,scrollTrigger:!!window.ScrollTrigger,initialized:gallery.dataset.mosaicInit,
      storyReady:section.classList.contains("is-story-ready"),height:section.offsetHeight,stageHeight:stage.offsetHeight,
      sticky:getComputedStyle(stage).position,top:section.getBoundingClientRect().top+scrollY};
  });
  const state=()=>page.evaluate(()=>{
    const stage=document.querySelector(".bella-mosaic-story-stage");
    const gallery=document.querySelector(".bella-infinite-gallery");
    const morph=document.querySelector(".bella-mosaic-story-morph");
    const steps=[...gallery.querySelectorAll(".bella-mosaic-step")];
    const chapter=steps.findIndex(a=>a.classList.contains("is-current"));
    const track=gallery.querySelector(".bella-mosaic-track");
    return {y:Math.round(scrollY),stageTop:Math.round(stage.getBoundingClientRect().top),
      galleryOpacity:+getComputedStyle(gallery).opacity,morphOpacity:+getComputedStyle(morph).opacity,
      morphWidth:morph.getBoundingClientRect().width,trackX:new DOMMatrixReadOnly(getComputedStyle(track).transform).m41,
      chapter,fill:parseFloat(steps[chapter]?.style.getPropertyValue("--step-fill")||"0"),
      typed:morph.querySelector(".bella-mosaic-info__detail .bella-mosaic-typed")?.textContent.length||0};
  });
  const go=async(chapter,local)=>{
    const m=await meta(),p=(chapter+local)/4;
    await page.evaluate(({top,height,stageHeight,p})=>scrollTo({top:top+(height-stageHeight)*p,behavior:"instant"}),{...m,p});
    await page.waitForFunction(({chapter,local})=>{
      const steps=[...document.querySelectorAll(".bella-mosaic-step")];
      return steps[chapter].classList.contains("is-current") &&
        Math.abs(parseFloat(steps[chapter].style.getPropertyValue("--step-fill"))/100-local)<.012;
    },{chapter,local},{timeout:5000});
    return state();
  };
  try{
   await page.goto(target("casev2/bellamazon/"),{waitUntil:"domcontentloaded",timeout:30000});
   await page.waitForSelector(".bella-mosaic-scroll-space.is-story-ready");
   await page.evaluate(()=>document.fonts.ready);
   const initial=await meta();
   console.log("CASE INIT",JSON.stringify({mode,...initial}));
   check(initial.storyReady&&initial.initialized&&initial.sticky==="sticky","story not initialized");
   check(initial.height-initial.stageHeight>=5600,"scroll story too short");
   check(blockGSAP?!initial.gsap:initial.gsap&&initial.scrollTrigger,"local GSAP / fallback incorrect");
   const timeline=[];
   for(let chapter=0;chapter<4;chapter++){
      const center=await go(chapter,.27);
      const gallery=await go(chapter,.56);
      const advanced=await go(chapter,.86);
      check(center.morphOpacity>.85&&center.morphWidth>400,"card does not expand, chapter "+chapter);
      check(gallery.galleryOpacity>.9&&gallery.morphOpacity>.9,"mosaic does not reveal, chapter "+chapter);
      check(advanced.trackX<gallery.trackX-150&&advanced.typed>gallery.typed,"mosaic/typewriter not advancing, chapter "+chapter);
      check(Math.abs(advanced.stageTop)<5,"stage is not sticky");
      timeline.push({chapter,center,gallery,advanced});
   }
   const reverse=await go(1,.56);
   check(reverse.chapter===1&&reverse.galleryOpacity>.9,"reverse scrolling failed");
   console.log("CASE SCROLL",JSON.stringify({mode,timeline,reverse}));
   if(!blockGSAP){
     const stat=page.locator(".bell-stat-grid .bell-stat").first();
     await stat.scrollIntoViewIfNeeded();
     await page.evaluate(()=>{const el=document.querySelector(".bell-stat-grid");scrollBy({top:el.getBoundingClientRect().top-100,behavior:"instant"});});
     await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector(".bell-stat")).opacity)>.9,{},{timeout:8000});
     check(await stat.locator(":scope > b").textContent()!=="+0","KPI animation remained at zero");
   }
   await page.setViewportSize({width:390,height:844});
   await page.waitForFunction(()=>!document.querySelector(".bella-mosaic-scroll-space").classList.contains("is-story-ready")&&!document.querySelector(".bella-infinite-gallery").inert);
   check(await page.locator(".bella-infinite-gallery").evaluate(el=>Number(getComputedStyle(el).opacity)===1),"mobile gallery hidden after resize");
   await page.setViewportSize(c.viewport);
   await page.waitForSelector(".bella-mosaic-scroll-space.is-story-ready");
   await go(0,.56);
   check(errors.length===0,"JS errors: "+errors.join("; "));
  }catch(error){fail++;console.error("CASE ERROR",mode,String(error),JSON.stringify(errors));}
  await context.close();
 }
 // A opção de acessibilidade deve manter os conteúdos e controles disponíveis,
 // mesmo que dispense a animação de scroll, e não pode deixar o palco invisível.
 const reducedContext=await browser.newContext({viewport:c.viewport,reducedMotion:"reduce"});
 const reducedPage=await reducedContext.newPage();
 try{
   await reducedPage.goto(target("casev2/bellamazon/"),{waitUntil:"domcontentloaded",timeout:30000});
   await reducedPage.waitForSelector(".bella-mosaic-viewport.is-native");
   const reduced=await reducedPage.evaluate(()=>({
     sticky:document.querySelector(".bella-mosaic-scroll-space").classList.contains("is-story-ready"),
     visible:Number(getComputedStyle(document.querySelector(".bella-infinite-gallery")).opacity)===1,
     overflow:getComputedStyle(document.querySelector(".bella-mosaic-viewport")).overflowX
   }));
   if(reduced.sticky||!reduced.visible||reduced.overflow!=="auto")throw new Error("reduced motion fallback failed");
   await reducedPage.locator('[data-bella-filter="conteudo"]').click();
   await reducedPage.waitForFunction(()=>document.querySelector(".bella-mosaic-step:last-of-type")?.classList.contains("is-current")||document.querySelectorAll(".bella-mosaic-step")[3].classList.contains("is-current"));
   console.log("CASE REDUCED",JSON.stringify(reduced));
 }catch(error){fail++;console.error("CASE REDUCED ERROR",String(error));}
 await reducedContext.close();
 const context=await browser.newContext({viewport:c.viewport,reducedMotion:"no-preference"});
 const page=await context.newPage();let errors=[];page.on("pageerror",e=>errors.push(e.message));
 try{
  await page.goto(target(),{waitUntil:"domcontentloaded",timeout:30000});
  await page.waitForTimeout(5000);
  const video=await page.evaluate(()=>{
   const v=document.querySelector("#heroVideo");
   return {paused:v.paused,currentTime:v.currentTime,readyState:v.readyState,networkState:v.networkState,error:v.error?.message||null,src:v.currentSrc,poster:v.poster,autoplay:v.autoplay,preload:v.preload,duration:v.duration,buffered:v.buffered.length?v.buffered.end(v.buffered.length-1):0};
  });
  console.log("HOME HERO",JSON.stringify({video,errors}));
  if(video.error||video.paused||video.currentTime===0||!video.src.includes("lenses-hero-optimized.mp4")||errors.length){fail++;console.error("HOME FAIL");}
 }catch(error){fail++;console.error("HOME ERROR",String(error),JSON.stringify(errors));}
 await context.close();
}
await browser.close();
if(fail){console.error("FAILED CHECKS",fail);process.exitCode=1}else console.log("ALL BROWSER CHECKS PASSED");
