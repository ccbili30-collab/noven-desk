import { iconMarkup } from '../../controls/icons/markup.ts'
import { command, type ActionName } from './action-locales.ts'

/** Keep native controls on the same physical sticker when it leaves the grid. */
export function setNativeAction(button:HTMLButtonElement,name:ActionName,label?:string){
  const item=command(name)
  const title=label||item.label
  if(button.dataset.action!==name){
    button.type='button'
    button.classList.add('nv-action')
    button.dataset.action=name
    button.dataset.hit='28'
    if(item.danger)button.dataset.danger='true'
    else delete button.dataset.danger
    button.innerHTML=iconMarkup(item.icon)
  }
  if(button.getAttribute('aria-label')!==title){
    button.title=''
    button.dataset.hint='true'
    button.setAttribute('aria-label',title)
  }
  return button
}

export function nativeButton(doc:Document,name:ActionName,label?:string,caption=false){
  const button=setNativeAction(doc.createElement('button'),name,label)
  if(caption){
    const text=doc.createElement('span')
    text.className='nv-caption'
    text.textContent=button.getAttribute('aria-label')
    button.dataset.caption='true'
    delete button.dataset.hint
    button.append(text)
  }
  return button
}

/** The whole depicted item can be opened by mouse, keyboard or assistive technology. */
export function nativeItem(doc:Document,label:string){
  const element=doc.createElement('button')
  element.type='button'
  element.className='nv-object-button'
  element.setAttribute('aria-label',label)
  return element
}
