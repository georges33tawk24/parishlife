/* Small helpers the dialogs share: the translation alias, redrawing after a change, the success
   toast, a person's name, reading a form field, and the group being viewed. */
import { S, bus } from '../model/store.js';
import { toast } from '../ui/ui.jsx';

export const refresh = () => bus.refresh();

export const ok = (title, body = '', opts) => toast(title, body, 'success', opts);
export const warn = (title, body = '', opts) => toast(title, body, 'warning', opts);

export const nameOf = p => (p ? `${p.lat}${p.ar ? ' · ' + p.ar : ''}` : '');

export const val = (el, sel) => el.querySelector(sel)?.value?.trim() || '';

/** The group whose page is open (its flows act on it, not on the choir). */
export const curGroup = () => (S.route === 'groups' && S.params[0]) || 'g1';
