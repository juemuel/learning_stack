/** jsdom has no native modal lifecycle; browser acceptance checks the real top layer. */
export function installDialogTestShim() {
  const prototype = HTMLDialogElement.prototype, show = Object.getOwnPropertyDescriptor(prototype, 'showModal'), close = Object.getOwnPropertyDescriptor(prototype, 'close');
  Object.defineProperty(prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); } });
  return () => { if (show) Object.defineProperty(prototype, 'showModal', show); else Reflect.deleteProperty(prototype, 'showModal'); if (close) Object.defineProperty(prototype, 'close', close); else Reflect.deleteProperty(prototype, 'close'); };
}
