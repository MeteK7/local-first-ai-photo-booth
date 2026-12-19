import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const image=readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
for(const lang of ['en','tr']) test(`Mixed comic catalog and four-photo delivery ${lang}`,async({page})=>{
 await page.setViewportSize(lang==='en'?{width:1366,height:768}:{width:390,height:844});
 await page.addInitScript(l=>localStorage.setItem('photo-booth.language.kiosk',l),lang);
 const plan={experience:'mixed',version:1,template:'comic-heroes',count:4};
 let active:any=null, composed=0;const deliveries:any[]=[];
 await page.route('**/api/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname;
  if(p==='/api/admin/kiosk/status')return route.fulfill({json:{enabled:true,locked:true,idle_minutes:10}});
  if(p==='/api/developer/status')return route.fulfill({json:{enabled:false}});
  if(p==='/api/sessions/current')return route.fulfill({json:active});
  if(p==='/api/sessions/multi-photo-studio')return route.fulfill({json:{default_plan:{experience:'signature-strip',version:1,count:3,layout:'vertical'},counts:[2,3,4,5,6],layouts:[],mixed:[{id:'comic-heroes',default_plan:plan,preview:'/api/mixed/preview',preview_width:480,preview_height:720,size:'4 × 6 in'}]}});
  if(p==='/api/sessions'){active={id:'mixed-session',state:'active',experience:'filmstrip',multi_photo_plan:req.postDataJSON().multi_photo_plan};return route.fulfill({json:active});}
  if(p.endsWith('/preview'))return route.fulfill({contentType:'image/jpeg',body:image});
  if(p.endsWith('/filmstrip')){if(req.method()==='GET')return route.fulfill({json:{captured:4,required:4,result:null}});composed++;return route.fulfill({json:{id:'mixed-final',width:1200,height:1800,byte_size:image.length}});}
  if(p.endsWith('/print-jobs')){if(req.method()==='GET')return route.fulfill({json:null});deliveries.push(req.postDataJSON());return route.fulfill({json:{id:'print',state:'completed'}});}
  if(p.endsWith('/phone-links/settings'))return route.fulfill({json:{provider:'local',available:true,test_uploads_allowed:true}});
  if(p.endsWith('/phone-links')){deliveries.push(req.postDataJSON());return route.fulfill({json:{url:'http://127.0.0.1/download/mixed',qr_image:'data:image/jpeg;base64,'+image.toString('base64')}});}
  return route.abort();
 });
 await page.goto('/multi-photo-studio');
 const toggle=page.getByRole('button',{name:lang==='en'?'Mixed':'Karma',exact:true});
 await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(page.locator('#multi-mixed-options')).toHaveCount(0);
 await toggle.click();await page.getByRole('button',{name:lang==='en'?'Comic Heroes 4 photos':'Çizgi Roman Kahramanları 4 fotoğraf',exact:true}).click();
 await expect(page.locator('.multi-photo-stage img')).toHaveAttribute('src','/api/mixed/preview');
 await expect(page.locator('[aria-labelledby="photo-count-label"]')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:lang==='en'?'Continue to camera':'Kameraya geç',exact:true}).click();
 await expect(page.locator('a[download]')).toHaveAttribute('href',/mixed-final/);expect(active.multi_photo_plan).toEqual(plan);expect(composed).toBe(1);
 await page.getByRole('button',{name:lang==='en'?'Print':'Yazdır',exact:true}).click();
 await page.getByRole('button',{name:lang==='en'?'Download on phone':'Telefona indir',exact:true}).click();
 await expect.poll(()=>deliveries.length).toBe(2);expect(deliveries.every(d=>d.asset_id==='mixed-final'&&d.kind==='filmstrip')).toBe(true);
});
