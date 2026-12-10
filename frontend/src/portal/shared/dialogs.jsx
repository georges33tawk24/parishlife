/* Dialogs every part of the portal uses: the required-field check, asking before a consequential
   step, saying why something cannot be deleted, switching parish, sharing a link, previewing a document, and choosing which record to
   create. */
import { t } from '../../lib/i18n.js';
import { bus, go } from '../model/store.js';
import { Icon, openDrawer, openModal, closeOverlays } from '../ui/ui.jsx';
import * as C from '../ui/components.jsx';
import { ok } from './dialog-helpers.jsx';

const L = (en, ar) => t(en, ar);

/* Inline validation as sheet 03 draws it: the field turns red, the message sits under
   it and focus moves there; it clears as soon as the person types or chooses. A designed dropdown
   shows the state on its button, which is also what takes focus. */
let needN = 0;
export function need(el, sel, msg, ok = v => !!v, focus = true) {
  const inp = el.querySelector(sel);
  if (!inp || ok(inp.value.trim())) return true;
  const shown = inp.dataset.dd && inp.nextElementSibling?.matches('.dd-trigger') ? inp.nextElementSibling : inp;
  const row = inp.closest('.formrow') || inp.parentElement;
  let h = row.querySelector('[data-need]');
  if (!h) {
    h = Object.assign(document.createElement('span'), { className: 'help help-error', id: `need${++needN}` });
    h.dataset.need = '1';
    row.append(h);
  }
  h.textContent = msg;
  const described = shown.getAttribute('aria-describedby');
  if (!described?.split(' ').includes(h.id))
    shown.setAttribute('aria-describedby', described ? `${described} ${h.id}` : h.id);
  shown.setAttribute('aria-invalid', 'true');
  if (focus) shown.focus();
  const clear = () => {
    shown.removeAttribute('aria-invalid');
    const rest = (shown.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== h.id);
    if (rest.length) shown.setAttribute('aria-describedby', rest.join(' '));
    else shown.removeAttribute('aria-describedby');
    h.remove();
  };
  inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', clear, { once: true });
  return false;
}

/** Several required fields at once: every missing one is marked, and the first of them takes focus. */
export function needAll(el, list) {
  const missing = list.filter(([sel, msg, ok]) => !need(el, sel, msg, ok, false));
  if (!missing.length) return true;
  const first = el.querySelector(missing[0][0]);
  (first?.dataset.dd && first.nextElementSibling?.matches('.dd-trigger') ? first.nextElementSibling : first)?.focus();
  return false;
}

export function share({ title, url = location.href, text = '' }) {
  const wa = `https://wa.me/?text=${encodeURIComponent((text ? text + ' ' : '') + url)}`;
  openModal({
    title: L('Share', 'مشاركة'),
    sub: title,
    body: (
      <>
        <div className="formrow">
          <label className="label" htmlFor="shurl">
            {L('Link', 'الرابط')}
          </label>{' '}
          <div className="field">
            <input
              className="value u-border-0 u-bg-none u-w-full u-mono-sm"
              id="shurl"
              readOnly
              defaultValue={url}
              dir="ltr"
            />{' '}
            <button className="btn btn-ghost btn-dense u-r-0" id="shcopy">
              {L('Copy', 'نسخ')}
            </button>
          </div>
        </div>{' '}
        <div className="grid g3 u-gap-12">
          <a className="card card-flat u-text-center u-py-16 u-px-8" href={wa} target="_blank" rel="noopener">
            <span className="u-success">
              <Icon name="msg" size={22} />
            </span>
            <b className="u-block u-meta u-mt-4">WhatsApp</b>
          </a>{' '}
          <a
            className="card card-flat u-text-center u-py-16 u-px-8"
            href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`}
          >
            <span className="u-primary-ink">
              <Icon name="msg" size={22} />
            </span>
            <b className="u-block u-meta u-mt-4">{L('Email', 'بريد')}</b>
          </a>{' '}
          <button className="card card-flat u-text-center u-py-16 u-px-8 u-pointer" id="shprint">
            <span className="u-text-2">
              <Icon name="print" size={22} />
            </span>
            <b className="u-block u-meta u-mt-4">{L('Print', 'طباعة')}</b>
          </button>
        </div>
      </>
    ),
    onMount(el) {
      el.querySelector('#shcopy').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          el.querySelector('#shurl').select();
          document.execCommand('copy');
        }
        ok(L('Link copied', 'نُسخ الرابط'));
      });
      el.querySelector('#shprint').addEventListener('click', () => {
        closeOverlays();
        setTimeout(() => window.print(), 250);
      });
    }
  });
}

/** Preview a document the parish holds, with print and download. */
export function previewDoc(name, kind = 'file') {
  openDrawer({
    title: name,
    body: (
      <C.InlineAlert
        tone="warning"
        title={L('Digital file unavailable', 'الملف الرقمي غير متاح')}
        body={L(
          'This legacy record contains a filename but no stored file. Ask the office for the original, or upload it to the appropriate person or group record.',
          'يحتوي السجل القديم على اسم الملف فقط دون نسخة محفوظة. اطلب الأصل من المكتب أو ارفعه إلى سجل الشخص أو المجموعة المناسب.'
        )}
      />
    ),
    foot: (
      <button className="btn btn-secondary" data-close="">
        {L('Close', 'إغلاق')}
      </button>
    )
  });
}

export function recordChooser() {
  openModal({
    title: L('New record', 'سجل جديد'),
    sub: L('What are you adding?', 'ماذا تضيف؟'),
    body: (
      <div className="grid g2 u-gap-12">
        {[
          ['people', L('Parishioner', 'مؤمن'), 'people', 'newperson'],
          ['family', L('Household', 'عائلة'), 'households', 'hhnew'],
          ['sacr', L('Sacrament request', 'طلب سرّ'), 'requests', 'newsacreq'],
          ['events', L('Event', 'حدث'), 'calendar', 'evnew'],
          ['rooms', L('Room request', 'طلب قاعة'), 'reservations', 'newres'],
          ['give', L('Counting session', 'جلسة عدّ'), 'giving', 'addenv']
        ].map(([ic, lab, route, trigger], i) => (
          <button
            key={i}
            className="card card-flat u-pointer u-text-start u-py-16 u-px-16 u-flex u-gap-12 u-center"
            data-choose={`${route}|${trigger}`}
          >
            <span className="avatar">
              <Icon name={ic} size={17} />
            </span>
            <b className="u-label">{lab}</b>
          </button>
        ))}
      </div>
    ),
    onMount(el) {
      el.querySelectorAll('[data-choose]').forEach(b =>
        b.addEventListener('click', () => {
          const [route, trigger] = b.dataset.choose.split('|');
          closeOverlays();
          go(route);
          setTimeout(
            () =>
              (
                document.getElementById(trigger) || document.querySelector(`[data-act="${trigger}"],[data-split]`)
              )?.click(),
            260
          );
        })
      );
    }
  });
}

/* onBack runs when the person steps back with the back button (not Esc), for example to reopen
   the drawer the question was asked from. */
export function confirmAction({ title, body, cta, danger = false, then, back = L('Cancel', 'إلغاء'), onBack }) {
  openModal({
    title,
    body: <p className="t-body dim u-small u-lh-22">{body}</p>,
    foot: (
      <>
        <button className="btn btn-secondary" data-close="" id="cf_back">
          {back}
        </button>{' '}
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'} u-push`} id="cf_go">
          {cta}
        </button>
      </>
    ),
    onMount(el) {
      el.querySelector('#cf_go').addEventListener('click', () => {
        closeOverlays();
        then();
      });
      if (onBack) el.querySelector('#cf_back').addEventListener('click', onBack);
    }
  });
}

/* Why something cannot be deleted, said in full (owner, 10 December 2026: a short "cannot delete" message did not say what to do).
   reasons: [{ title, body, action: { label, fn } }]; instead: { label, fn }, what to do in place of deleting. */
export function cannotDelete({ name, reasons, instead }) {
  openModal({
    title: L('This cannot be deleted yet', 'لا يمكن حذف هذا بعد'),
    sub: name,
    body: (
      <div className="stack" data-cannot-delete="">
        {reasons.map(({ title, body, action }, i) => (
          <div key={i} className="listrow u-px-0">
            <span className="grow">
              {title ? <b>{title}</b> : null}
              <span className={title ? 'help u-block' : 'u-block'}>{body}</span>
            </span>
            {action ? (
              <button
                className="btn btn-secondary btn-dense"
                onClick={() => {
                  closeOverlays();
                  action.fn();
                }}
              >
                {action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {L('Close', 'إغلاق')}
        </button>
        {instead ? (
          <button
            className="btn btn-primary u-push"
            id="cd_instead"
            onClick={() => {
              closeOverlays();
              instead.fn();
            }}
          >
            {instead.label}
          </button>
        ) : null}
      </>
    )
  });
}

export function parishSwitch(id) {
  return bus.switchParish?.(id);
}
