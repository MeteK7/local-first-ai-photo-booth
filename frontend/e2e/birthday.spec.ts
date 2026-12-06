import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const jpeg=readFileSync(resolve('e2e/fixtures/fictional-customer.jpg'));
for(const locale of ['en','tr']) test(`birthday touch dialog and final review ${locale}`,async({page})=>{
 await page.setViewportSize(locale==='tr'?{width:390,height:844}:{width:1366,height:768});
 await page.addInitScript(lang=>localStorage.setItem('photo-booth.language.kiosk',lang),locale);
 let session:any=null, compositions=0; const deliveries:any[]=[];
 const plan={experience:'birthday',version:1,template:'neon',count:4,name:''};
 await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;
  if(path==='/api/admin/kiosk/status') return route.fulfill({json:{enabled:true,locked:true,idle_minutes:10}});
  if(path==='/api/developer/status') return route.fulfill({json:{enabled:false}});
  if(path==='/api/sessions/current') return route.fulfill({json:session});
  if(path==='/api/sessions/multi-photo-studio') return route.fulfill({json:{default_plan:{experience:'signature-strip',version:1,count:3,layout:'vertical'},counts:[2,3,4],layouts:[],birthday:[{id:'neon',default_plan:plan,preview:'/api/birthday/sample/preview'}]}});
  if(path==='/api/sessions') {session={id:'birthday-session',experience:'filmstrip',state:'active',multi_photo_plan:req.postDataJSON().multi_photo_plan};return route.fulfill({json:session});}
  if(path.endsWith('/preview')) return route.fulfill({contentType:'image/jpeg',body:jpeg});
  if(path.endsWith('/filmstrip')) {
   if(req.method()==='GET') return route.fulfill({json:{captured:4,required:4,result:null}});
   compositions++; return route.fulfill({json:{id:'birthday-final',width:1800,height:1200,byte_size:jpeg.length}});
  }
  if(path.endsWith('/print-jobs')) {
   if(req.method()==='GET') return route.fulfill({json:null});
   deliveries.push(req.postDataJSON()); return route.fulfill({json:{id:'print',state:'completed'}});
  }
  if(path.endsWith('/phone-links/settings')) return route.fulfill({json:{provider:locale==='tr'?'google-drive':'local',available:true,test_uploads_allowed:true}});
  if(path.endsWith('/phone-links')) {
   deliveries.push(req.postDataJSON()); return route.fulfill({json:{provider:locale==='tr'?'google-drive':'local',url:'http://127.0.0.1/download/final',qr_image:'data:image/jpeg;base64,'+jpeg.toString('base64')}});
  }
  return route.abort();
 });
 await page.goto('/multi-photo-studio');
 await page.getByRole('button',{name:locale==='tr'?'Gece Kutlaması':'Birthday After Dark',exact:true}).click();
 const dialog=page.getByRole('dialog'); await expect(dialog).toBeVisible();
 await expect(dialog.locator('img')).toBeVisible();
 await page.screenshot({path:resolve('../.tools/birthday-dialog-'+locale+'.png')});
 await dialog.getByRole('textbox').fill('İpek Şule');
 await dialog.getByRole('button',{name:locale==='tr'?'Adı uygula':'Apply name',exact:true}).click();
 await expect(dialog).not.toBeVisible();
 await page.getByRole('button',{name:locale==='tr'?'Kameraya geç':'Continue to camera',exact:true}).click();
 const confirm=page.getByRole('button',{name:locale==='tr'?'Bu fotoğrafı kullan':'Use this photo',exact:true});
 await expect(confirm).toBeVisible(); expect(compositions).toBe(0); expect(session.multi_photo_plan.name).toBe('İpek Şule');
 await confirm.click();
 await expect(page.locator('a[download]')).toHaveAttribute('href',/birthday-final/); expect(compositions).toBe(1);
 await page.getByRole('button',{name:locale==='tr'?'Yazdır':'Print',exact:true}).click();
 await page.getByRole('button',{name:locale==='tr'?'Telefona indir':'Download on phone',exact:true}).click();
 if(locale==='tr') await page.getByRole('button',{name:'QR oluştur',exact:true}).click();
 await expect.poll(()=>deliveries.length).toBe(2);
 expect(deliveries.every(d=>d.asset_id==='birthday-final' && d.kind==='filmstrip')).toBe(true);
 if(locale==='tr') expect(deliveries[1].drive_consent).toBe(true);
});
