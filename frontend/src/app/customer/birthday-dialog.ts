import { Component, ElementRef, inject, output, viewChild, signal } from '@angular/core';
import { I18n } from '../shared/i18n';
@Component({
 selector: 'app-birthday-dialog',
 template: `<dialog #dialog aria-labelledby="birthday-title" (cancel)="cancel($event)">
 <h2 id="birthday-title">{{ i18n.text('birthday.title') }}</h2>
 <label for="birthday-name">{{ i18n.text('birthday.label') }}</label>
 <input #field id="birthday-name" [value]="name()" (input)="setName(field.value)" maxlength="64" autocomplete="off" inputmode="none" (keydown.enter)="apply()">
 @if (preview()) { <img [src]="preview() + '?name=' + encode(name())" alt="" class="sample"> }
 <div class="keyboard" [attr.aria-label]="i18n.text('birthday.keyboard')">
 @for (row of rows(); track $index) { <div>@for (key of row; track key) { <button type="button" class="secondary" (click)="type(key)">{{ shifted() ? key.toLocaleUpperCase(i18n.locale()) : key }}</button> }</div> }
 <div><button type="button" class="secondary" [attr.aria-pressed]="shifted()" (click)="shifted.set(!shifted())">⇧</button>
 <button type="button" class="secondary" (click)="type(' ')">{{ i18n.text('birthday.space') }}</button>
 <button type="button" class="secondary" (click)="name.set(Array.from(name()).slice(0,-1).join(''))">⌫</button>
 <button type="button" class="secondary" (click)="name.set('')">{{ i18n.text('birthday.clear') }}</button></div></div>
 <div class="actions"><button type="button" class="primary" (click)="apply()">{{ i18n.text('birthday.apply') }}</button>
 <button type="button" class="secondary" (click)="done('')">{{ i18n.text('birthday.skip') }}</button></div>
 </dialog>`,
 styles: [`dialog { color: inherit; background: var(--surface); border: 1px solid var(--line); border-radius: 18px; padding: 24px; width: min(94vw,780px); max-height: 92dvh; overflow:auto; } dialog::backdrop { background:#000a; } input { display:block; width:100%; box-sizing:border-box; min-height:60px; font-size:1.8rem; background:var(--control);color:inherit;border:1px solid var(--control-border);border-radius:9px;margin:12px 0; } .sample { height:180px; display:block; margin:auto; } .keyboard { margin:16px 0; } .keyboard>div {display:flex;justify-content:center;gap:4px;margin:4px 0;} .keyboard button {min-width:0;min-height:48px;flex:1;padding:4px;font-size:1.15rem;} @media(max-width:500px){dialog{padding:12px}.keyboard button{font-size:1rem}}`]
})
export class BirthdayDialog {
 readonly i18n = inject(I18n);
 readonly saved = output<string>();
 readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
 readonly name = signal(''); readonly shifted = signal(true);
 readonly rows = () => (this.i18n.locale() === 'tr' ? ['qwertyuıopğü','asdfghjklşi',"zxcvbnmöç-'"] : ['qwertyuiop','asdfghjkl',"zxcvbnm-'"]).map(r=>Array.from(r));
 readonly Array = Array; readonly encode = encodeURIComponent;
 readonly preview = signal('');
 open(name: string, preview = '') { this.name.set(name); this.preview.set(preview); this.shifted.set(true); this.dialog().nativeElement.showModal(); }
 setName(value:string) { this.name.set(Array.from(value).slice(0,32).join('')); }
 type(key:string) { this.setName(this.name() + (this.shifted() ? key.toLocaleUpperCase(this.i18n.locale()) : key)); this.shifted.set(false); }
 apply() { this.done(this.name().trim().replace(/\s+/g,' ')); }
 done(name:string) { this.dialog().nativeElement.close(); this.saved.emit(name); }
 cancel(event:Event) { event.preventDefault(); this.dialog().nativeElement.close(); }
}
