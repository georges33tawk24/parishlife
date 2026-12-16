/* ParishLife application shell: the sign-in screen until someone signs in, then the rail, the top
   bar, the screen for the current route, and the dialogs the shell itself opens. The server owns
   authentication, parish access and authoritative records; the browser shows them. The bell's mark and list
   follow the live updates (model/live.js), started after sign-in and stopped at sign-out. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { confirmSignIn } from '../../lib/last-signin.js';
import { createPortal } from 'react-dom';
import { Icon } from '../ui/icons.jsx';
import { t, isAr, lang, setLang, num, matches } from '../../lib/i18n.js';
import { PARISH, RATE, PEOPLE, PHOTOS, PREFS } from '../model/data.js';
import * as D from '../model/data.js';
import {
  closeOverlays,
  toast,
  openModal,
  openDrawer,
  Avatar,
  openPopover,
  closeMenu,
  OverlayHost,
  PageSkeleton,
  ScreenBoundary
} from '../ui/ui.jsx';
import { S, MOBILE_NAV, role, me, canSee, go, save, bus } from '../model/store.js';
import { runAction } from './actions.jsx';
import { hydrate, persist, savedAt, saveFailed, loadFailures, pendingRoutes } from '../model/persist.js';
import { MODULES } from '../model/modules/index.js';
/* the pages each module loads the data for (the rest, like the dashboard, gather from many) */
// every page a module feeds, with or without parish collections (My account, the inbox): it redraws only when that module arrives
const MODULE_ROUTES = new Set(MODULES.flatMap(m => m.routes));
// endSession: the API sign-out. Named apart from the shell's own signOut handler below, which used to shadow it
// and call itself forever, so auth/logout was never sent.
import { api, loadSession, newOperationId, session, selectParish, signOut as endSession } from '../model/api.js';
import { M, loadMember } from '../model/member-data.js';
import { applyTheme } from '../../lib/theme.js';
import { confirmPlanNavigation, planDirty } from '../model/planning.js';
import { refresh, useVersion } from './version.js';
import {
  startLive,
  stopLive,
  live,
  markRead,
  subscribe as liveSubscribe,
  snapshot as liveSnapshot
} from '../model/live.js';
import { toBell } from '../model/modules/communications.js';
import { CallLayer } from '../features/communicate/calls.jsx';
import { Auth, externalMessage } from './Auth.jsx';
import { takeExternalStatus } from '../model/account.js';
import { loadDuties } from '../model/modules/archdiocese.js';
import { ROUTES, allowed, MEMBER_ROUTES } from './routes.jsx';
import { RailNav } from './rail-nav.jsx';

/* An invitation link opened before signing in is kept for this tab, so a Google or Microsoft sign-up round trip does not lose it. */
if (location.hash.startsWith('#invite='))
  try {
    sessionStorage.setItem('pl-invite', location.hash.slice(8));
  } catch {
    /* private mode: the link must be opened again after signing in */
  }

/* A staff appointment invitation sent by email (owner, 8 December 2026) is kept the same way until the person has signed up or in. */
if (location.hash.startsWith('#staff-invite='))
  try {
    sessionStorage.setItem('pl-staff-invite', location.hash.slice(14));
  } catch {
    /* private mode: the link must be opened again after signing in */
  }

/* A Mac writes the search shortcut ⌘K; every other keyboard Ctrl K (both open the search). */
const onMac = () => /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || '');

/* The line under the rail's parish name: the parish's locality inside a parish (no stray separator when a
   part is missing), or a few words saying where the person is when no parish is open. */
function railSubtitle() {
  if (session.parishId)
    return [t(PARISH.town, PARISH.townAr), t(PARISH.rite, PARISH.riteAr)].filter(Boolean).join(' · ');
  const who = session.accountUser?.role || session.user?.role;
  if (who === 'super_admin') return t('Platform administration', 'إدارة المنصّة');
  if (who === 'bishop') return t('Archdiocese oversight', 'الإشراف على الأبرشية');
  return t('No parish chosen yet', 'لم تُختر رعية بعد');
}

/* ---------------- delegated controls ----------------
   The screens mark their controls the way the design system does: data-go navigates, data-act runs
   a verb from shell/actions.jsx, data-pref saves a preference, data-find narrows a page's rows, data-tip
   names a button. One handler at the root of the portal serves them all, dialogs included. */
const finds = new Map(),
  findKey = input => location.hash.split('?')[0] + '|' + input.id;
function applyFind(input) {
  const q = input.value.trim(),
    scope = input.closest('#view') || document;
  finds.set(findKey(input), input.value);
  let shown = 0;
  scope.querySelectorAll('[data-find-item]').forEach(el => {
    const on = matches(el.textContent, q);
    el.hidden = !on;
    shown += on;
    const detail = el.nextElementSibling; // an expanded table row follows its parent
    if (detail?.classList.contains('detail') && !on) detail.hidden = true;
  });
  scope.querySelector('.find-empty')?.toggleAttribute('hidden', shown > 0 || !q);
}
/* A display choice (e.g. music downloads): kept in this browser, as there is no server setting for it. */
const savePref = (key, v, what) => {
  PREFS[key] = v;
  save('pl-pref:' + key, v ? '1' : '0');
  toast(t('Saved on this device', 'حُفظ على هذا الجهاز'), String(what).trim().replace(/\s+/g, ' '), 'success');
};
function onClick(e) {
  const goer = e.target.closest('[data-go]');
  if (goer) {
    if (goer.href && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return; // a real link: new tab or window
    e.preventDefault();
    go(goer.dataset.go);
    return;
  }
  const act = e.target.closest('[data-act]');
  /* a ticked checkbox keeps its tick: the browser would undo it after React has drawn the new state */
  if (act && !act.disabled) {
    if (!act.matches('input')) e.preventDefault();
    runAction(act);
    return;
  }
  const pressed = e.target.closest('[data-pref-group] button');
  if (pressed) {
    const g = pressed.closest('[data-pref-group]');
    savePref(g.dataset.prefGroup, [...g.querySelectorAll('button')].indexOf(pressed), pressed.textContent);
  }
  /* segmented groups drawn as plain markup show the pressed button as chosen */
  const seg = e.target.closest('.bgroup button,.seg button,.presets button');
  if (seg) {
    seg.parentElement.querySelectorAll(':scope > button').forEach(x => x.setAttribute('aria-pressed', 'false'));
    seg.setAttribute('aria-pressed', 'true');
  }
}
function onChange(e) {
  const el = e.target;
  if (el.matches('select[data-pref]')) savePref(el.dataset.pref, el.value, el.selectedOptions[0]?.textContent || '');
  else if (el.matches('input[data-pref]'))
    savePref(el.dataset.pref, el.checked, el.closest('label')?.textContent || '');
}
function onInput(e) {
  if (e.target.matches('input[data-find]')) applyFind(e.target);
}

/* Tooltips: a button's data-tip shows above it after a short hover, or at once on focus. Once one has
   been open, the next opens with no wait, so moving along a row of icons does not feel slow. */
function useTooltips() {
  useEffect(() => {
    let tip = null,
      wait = 0,
      closedAt = 0;
    const warm = () => Date.now() - closedAt < 500;
    const hide = () => {
      clearTimeout(wait);
      if (tip) closedAt = Date.now();
      tip?.remove();
      tip = null;
    };
    const show = el => {
      const instant = warm();
      hide();
      /* the rail's label is on screen unless the rail is collapsed: then there is nothing to add */
      const label = el.querySelector('.nl');
      if (label && getComputedStyle(label).display !== 'none') return;
      tip = document.createElement('span');
      tip.className = 'tip' + (instant ? ' instant' : '');
      tip.textContent = el.dataset.tip;
      document.body.append(tip);
      const r = el.getBoundingClientRect(),
        w = tip.offsetWidth,
        h = tip.offsetHeight;
      if (el.closest('.rail')) {
        tip.style.top = `${r.top + r.height / 2 - h / 2 + scrollY}px`;
        tip.style.left = `${document.documentElement.dir === 'rtl' ? r.left - w - 8 : r.right + 8}px`;
      } else {
        tip.style.top = `${(r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + scrollY}px`;
        tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
      }
      const shown = tip;
      requestAnimationFrame(() => shown.classList.add('on'));
    };
    const over = e => {
      const el = e.target.closest?.('[data-tip]');
      if (!el || el.contains(e.relatedTarget)) return;
      const delay = tip || warm() ? 0 : 400;
      hide();
      closedAt = delay ? closedAt : Date.now();
      wait = setTimeout(() => {
        if (el.matches(':hover')) show(el);
      }, delay);
    };
    const out = e => {
      const el = e.target.closest?.('[data-tip]');
      if (el && !el.contains(e.relatedTarget)) hide();
    };
    const focus = e => {
      const el = e.target.closest?.('[data-tip]');
      if (el) show(el);
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mouseout', out);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    return () => {
      hide();
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mouseout', out);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
    };
  }, []);
}

/* ---------------- dialogs ---------------- */
function RateBody({ canEdit, typed, setTyped, input }) {
  const v = typed == null ? null : parseInt(typed.replace(/\D/g, ''), 10),
    fine = v >= 10000 && v <= 500000;
  return (
    <>
      <label className="label" htmlFor="rateinput">
        {t('Lira to the dollar', 'الليرة مقابل الدولار')}
      </label>
      <div className="field">
        <span className="prefix">L.L / $</span>
        <input
          className="value u-border-0 u-bg-none u-w-full"
          id="rateinput"
          defaultValue={num(RATE.value)}
          disabled={!canEdit}
          dir="ltr"
          ref={input}
          inputMode="numeric"
          onInput={e => setTyped(e.target.value)}
        />
      </div>
      <p className={'help' + (typed != null && !fine ? ' help-error' : '')} id="ratehelp">
        {typed != null
          ? fine
            ? t(`$50 becomes L.L ${num(v * 50)}.`, `50$ تصبح ${num(v * 50)} ل.ل.`)
            : t('Enter a rate between 10,000 and 500,000.', 'أدخل سعراً بين 10,000 و500,000.')
          : canEdit
            ? t(`Last set by ${RATE.setBy || 'parish office'}.`, `ضُبط أخيراً من ${RATE.setBy || 'مكتب الرعية'}.`)
            : t('Only clergy and the treasurer may change the rate.', 'الإكليروس وأمين الصندوق وحدهم يغيّرون السعر.')}
      </p>
    </>
  );
}
export function rateDialog() {
  const canEdit =
    ['priest', 'treasurer', 'super_admin', 'bishop', 'diocesan_admin', 'parish_admin'].includes(S.role) ||
    (session.user?.roles || []).includes('treasurer');
  /* the help line follows what is typed; the input itself stays the browser's */
  function Body() {
    const [typed, setTyped] = useState(null);
    return <RateBody canEdit={canEdit} typed={typed} setTyped={setTyped} input={null} />;
  }
  /* The API has no exchange rate: persist() reports it as not connected and puts the old value back. */
  const saveRate = async e => {
    const input = e.currentTarget.closest('.modal').querySelector('#rateinput');
    const value = parseInt(input.value.replace(/\D/g, ''), 10);
    if (!(value >= 10000 && value <= 500000)) return input.focus();
    const before = RATE.value;
    RATE.value = value;
    RATE.setOn = new Date();
    RATE.setBy = session.user?.name || '';
    if (!(await persist())) return;
    closeOverlays();
    bus.refresh();
    toast(t('Rate saved', 'حُفظ السعر'), `${num(value)} L.L / $`, 'success', {
      action: {
        label: t('Undo', 'تراجع'),
        fn: () => {
          RATE.value = before;
          bus.refresh();
        }
      }
    });
  };
  openModal({
    title: t('Parish exchange rate', 'سعر صرف الرعية'),
    sub: t(
      'Every amount recorded from now on carries this rate. Past records keep the rate that produced them.',
      'كل مبلغ يُسجَّل من الآن يحمل هذا السعر. السجلات السابقة تحتفظ بالسعر الذي أنتجها.'
    ),
    body: <Body />,
    foot: (
      <>
        <button className="btn btn-secondary" data-close>
          {t('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary u-push" id="saverate" disabled={!canEdit} onClick={saveRate}>
          {t('Save rate', 'حفظ السعر')}
        </button>
      </>
    )
  });
}

/* ---------------- command palette (Ctrl K, or ⌘K on a Mac) ---------------- */
const ACTIONS = [
  ['Start a counting session', 'فتح جلسة عدّ', 'give', '#/giving'],
  ['New parishioner', 'مؤمن جديد', 'people', '#/people'],
  ['Request a room', 'طلب قاعة', 'rooms', '#/reservations'],
  ['Take attendance', 'تسجيل الحضور', 'attend', '#/checkin'],
  ['Build this week’s bulletin', 'بناء نشرة الأسبوع', 'doc', '#/notices'],
  ['Print my schedule', 'اطبع جدولي', 'print', '#/calendar'],
  ['Open the audit trail', 'فتح سجل التدقيق', 'shield', '#/audit']
];
function Mark({ text, q }) {
  if (!q) return text;
  const parts = String(text).split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'));
  return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
function Palette({ open, onClose }) {
  const [q, setQ] = useState(''),
    [active, setActive] = useState(0),
    input = useRef(null),
    box = useRef(null);
  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      input.current?.focus();
    }
  }, [open]);
  const acts = ['bishop', 'member'].includes(S.role)
    ? []
    : ACTIONS.filter(a => allowed(a[3].replace(/^#\//, '').split('/')[0]) && matches(a[0] + ' ' + a[1], q));
  const ppl =
    S.role === 'member'
      ? []
      : (q ? PEOPLE.filter(p => matches(`${p.lat} ${p.ar} ${p.phone}`, q)) : PEOPLE.slice(0, 3)).slice(0, 5);
  const households =
    q && canSee('households')
      ? D.HOUSEHOLDS.filter(h => matches(`${h.name} ${h.ar} ${h.town || ''}`, q)).slice(0, 5)
      : [];
  const records =
    q && canSee('sacraments')
      ? D.SACRAMENTS.filter(r => matches(`${r.reg || ''} ${r.kind || ''} ${D.person(r.person)?.lat || ''}`, q)).slice(
          0,
          5
        )
      : [];
  const pages = Object.entries(ROUTES)
    .filter(([id, r]) => !r.hidden && allowed(id) && matches(r.en + ' ' + r.ar, q))
    .slice(0, 5);
  const options = [
    ...acts.map(a => a[3]),
    ...pages.map(([id]) => '#/' + id),
    ...ppl.map(p => '#/person/' + p.id),
    ...households.map(h => '#/household/' + h.id),
    ...records.map(r => '#/certificate/' + r.id)
  ];
  const pick = href => {
    onClose();
    location.hash = href;
  };
  let n = 0;
  const Opt = ({ href, children }) => {
    const i = n++;
    return (
      <button
        className="ac-opt"
        data-href={href}
        aria-selected={i === active ? 'true' : undefined}
        onClick={() => pick(href)}
      >
        {children}
      </button>
    );
  };
  useEffect(() => {
    box.current?.querySelector('.ac-opt[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  if (!open && !box.current) return null;
  return createPortal(
    <div
      className={'cmdk' + (open ? ' open' : '')}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="box" role="dialog" aria-modal="true" aria-label={t('Command palette', 'لوحة الأوامر')}>
        <div className="q">
          <Icon name="search" size={19} />
          <input
            id="cmdq"
            autoComplete="off"
            ref={input}
            value={q}
            placeholder={t('Search people, records, pages and actions', 'ابحث عن شخص أو سجل أو صفحة أو إجراء')}
            aria-label={t('Search people, records, pages and actions', 'ابحث عن شخص أو سجل أو صفحة أو إجراء')}
            onChange={e => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setActive(i => (e.key === 'ArrowDown' ? Math.min(options.length - 1, i + 1) : Math.max(0, i - 1)));
              } else if (e.key === 'Enter' && options.length) pick(options[Math.max(0, active)]);
            }}
          />
          <span className="kbd">esc</span>
        </div>
        <div className="results" id="cmdres" ref={box}>
          {acts.length ? (
            <>
              <div className="ac-group">{t('Actions', 'إجراءات')}</div>
              {acts.map(a => (
                <Opt key={a[0]} href={a[3]}>
                  <Icon name={a[2]} size={17} />
                  <span>
                    <b>
                      <Mark text={t(a[0], a[1])} q={q} />
                    </b>
                  </span>
                  <span className="kbd u-push">↵</span>
                </Opt>
              ))}
            </>
          ) : null}
          {pages.length ? (
            <>
              <div className="ac-group">{t('Pages', 'الصفحات')}</div>
              {pages.map(([id, r]) => (
                <Opt key={id} href={'#/' + id}>
                  <Icon name={r.ico} size={17} />
                  <span>
                    <b>
                      <Mark text={t(r.en, r.ar)} q={q} />
                    </b>
                  </span>
                </Opt>
              ))}
            </>
          ) : null}
          {ppl.length ? (
            <>
              <div className="ac-group">{q ? t('People', 'المؤمنون') : t('Recent', 'الأخيرة')}</div>
              {ppl.map(p => (
                <Opt key={p.id} href={'#/person/' + p.id}>
                  <Avatar p={p} cls="avatar-sm" />
                  <span>
                    <b>
                      <Mark text={isAr() ? p.ar : p.lat} q={q} />
                    </b>
                    <small>
                      {isAr() ? p.lat : p.ar} · {t('Parishioner', 'مؤمن')}
                    </small>
                  </span>
                </Opt>
              ))}
            </>
          ) : null}
          {households.length ? (
            <>
              <div className="ac-group">{t('Households', 'العائلات')}</div>
              {households.map(h => (
                <Opt key={h.id} href={'#/household/' + h.id}>
                  <Icon name="family" size={17} />
                  <span>
                    <b>
                      <Mark text={isAr() ? h.ar : h.name} q={q} />
                    </b>
                    <small>
                      {t('Household', 'عائلة')} · {h.town || ''}
                    </small>
                  </span>
                </Opt>
              ))}
            </>
          ) : null}
          {records.length ? (
            <>
              <div className="ac-group">{t('Sacrament records', 'سجلات الأسرار')}</div>
              {records.map(r => (
                <Opt key={r.id} href={'#/certificate/' + r.id}>
                  <Icon name="sacr" size={17} />
                  <span>
                    <b>
                      <Mark text={r.reg || r.kind} q={q} />
                    </b>
                    <small>
                      {t('Record', 'قيد')} · {D.person(r.person)?.lat || ''}
                    </small>
                  </span>
                </Opt>
              ))}
            </>
          ) : null}
          {!options.length ? <div className="ac-none">{t('Nothing matches.', 'لا نتيجة.')}</div> : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ---------------- notifications ---------------- */
/* What the bell lists: the account's newest notices as the live updates last found them, from every church (with the church's
   name when it is not the open one); before the first answer, what the page loaded. The red mark reads the same list, so it
   never shows over an empty one (owner, 10 December 2026: a super admin in Administration saw the mark and an empty list,
   because the mark counted every church and the list only the open one). */
function bellItems() {
  if (!live.round) return D.NOTIFICATIONS.map(note => ({ id: note[5], note }));
  return live.feed.map(n => {
    const church = n.parishId ? session.parishes.find(p => p.id === n.parishId) : null;
    return { id: n.id, church, elsewhere: !!church && church.id !== session.parishId, note: toBell(n, church) };
  });
}
/* Unread conversations of the open church, where this account has an inbox page to read them. */
const inboxUnread = () => (canSee('inbox') ? live.conversations : 0);
function LiveDot() {
  useSyncExternalStore(liveSubscribe, liveSnapshot);
  const unread =
    S.role === 'member'
      ? live.round
        ? live.notices + live.conversations > 0
        : M.notifications.some(n => !n.read)
      : inboxUnread() > 0 || bellItems().some(({ note }) => note[4]);
  return unread ? <span className="dotmark" data-live-dot=""></span> : null;
}
function Notifications() {
  useVersion();
  useSyncExternalStore(liveSubscribe, liveSnapshot);
  const items = bellItems(),
    conversations = inboxUnread();
  const read = ids => markRead(ids).catch(error => toast(t('Not done', 'لم يتم'), error.message, 'danger'));
  const open = async ({ id, church, elsewhere, note: [, , , href, unread] }) => {
    closeMenu();
    if (unread) read([id]);
    if (!href) return;
    if (elsewhere && !(await bus.switchParish(church.id))) return; // its page is in that church
    if (allowed(href.replace(/^#\//, '').split('/')[0])) location.hash = href;
  };
  return (
    <>
      <div className="pop-h">
        <b>{t('Notifications', 'الإشعارات')}</b>
        {items.some(({ note }) => note[4]) ? (
          <button
            className="btn btn-ghost btn-dense u-push"
            id="markread"
            onClick={() => read(items.filter(({ note }) => note[4]).map(({ id }) => id))}
          >
            {t('Mark all read', 'تعليم الكل كمقروء')}
          </button>
        ) : null}
      </div>
      <div className="pop-b">
        {conversations ? (
          <a className="notif unread" href="#/inbox" data-live-inbox="" onClick={() => closeMenu()}>
            <span className="nico">
              <Icon name="msg" size={17} />
            </span>
            <span className="ntxt">
              <span>
                {t(
                  `${conversations} unread conversation${conversations === 1 ? '' : 's'} in the inbox`,
                  `محادثات غير مقروءة في البريد: ${conversations}`
                )}
              </span>
            </span>
            <span className="ndot"></span>
          </a>
        ) : null}
        {items.map(item => {
          const [ic, txt, when, , unread] = item.note;
          return (
            <button
              key={item.id}
              className={'notif ' + (unread ? 'unread' : '')}
              data-n={item.id}
              onClick={() => open(item)}
            >
              <span className="nico">
                <Icon name={ic} size={17} />
              </span>
              <span className="ntxt">
                <span>{t(...txt)}</span>
                <small className="mono">
                  {item.elsewhere ? `${t(item.church.name, item.church.nameAr || item.church.name)} · ` : ''}
                  {t(...when)}
                </small>
              </span>
              {unread ? <span className="ndot"></span> : null}
            </button>
          );
        })}
        {!items.length && !conversations ? (
          <p className="help u-p-12">{t('No notifications yet.', 'لا إشعارات بعد.')}</p>
        ) : null}
      </div>
      {canSee('audit') ? (
        <a className="pop-f" href="#/audit" onClick={() => closeMenu()}>
          {t('See all activity', 'كل النشاط')}
        </a>
      ) : null}
    </>
  );
}

/* ---------------- the shell ---------------- */

/* The switcher's churches; with more than eight (a super admin sees every verified church) a search box narrows them. */
/* Where the account is working now, in the switcher: a green dot and the words, on a highlighted row. */
const Here = () => (
  <span className="here">
    <span className="here-dot" aria-hidden="true"></span>
    {t('You are here', 'أنت هنا')}
  </span>
);

/* While the rest of a parish loads in the background: a thin bar along the top, gone when everything has arrived. */
function LoadingBar() {
  const [step, setStep] = useState({ done: 0, total: 0 });
  useEffect(() => {
    const on = e => setStep(e.detail);
    document.addEventListener('parish-loading', on);
    return () => document.removeEventListener('parish-loading', on);
  }, []);
  if (!step.total || step.done >= step.total) return null;
  return (
    <div
      className="loading-bar"
      role="progressbar"
      aria-label={t('Loading the rest of the parish', 'جارٍ تحميل بقية الرعية')}
      aria-valuemin={0}
      aria-valuemax={step.total}
      aria-valuenow={step.done}
    >
      <span style={{ width: `${(100 * step.done) / step.total}%` }}></span>
    </div>
  );
}

/* While a parish (or the administration) opens: how much has loaded and about how long is left. */
function Switching({ to }) {
  const [step, setStep] = useState({ done: 0, total: 0 });
  const [, tick] = useState(0);
  useEffect(() => {
    const on = e => setStep(e.detail);
    document.addEventListener('parish-loading', on);
    const timer = setInterval(() => tick(n => n + 1), 500);
    return () => {
      document.removeEventListener('parish-loading', on);
      clearInterval(timer);
    };
  }, []);
  const share = step.total ? step.done / step.total : 0;
  const elapsed = (Date.now() - to.started) / 1000;
  const left = step.done ? Math.max(1, Math.round((elapsed / step.done) * (step.total - step.done))) : null;
  return (
    <div className="switching" role="status" aria-live="polite" data-switching="">
      <div className="switching-card">
        <p className="switching-to">{t(`Opening ${to.name}`, `جارٍ فتح ${to.name}`)}</p>
        <div className="switching-bar" aria-hidden="true">
          <span style={{ width: `${Math.max(6, share * 100)}%` }}></span>
        </div>
        <p className="help">
          {step.total
            ? t(`${step.done} of ${step.total} parts loaded`, `حُمّل ${step.done} من ${step.total} أجزاء`) +
              (left && step.done < step.total ? t(` · about ${left} s left`, ` · حوالى ${left} ث متبقية`) : '')
            : t('Starting…', 'جارٍ البدء…')}
        </p>
      </div>
    </div>
  );
}

function ParishChoices({ onPick }) {
  const [q, setQ] = useState('');
  const all = session.parishes;
  const shown = q ? all.filter(x => matches([x.name, x.nameAr, x.town].filter(Boolean).join(' '), q)) : all;
  return (
    <>
      {all.length > 8 ? (
        <input
          className="input u-mb-12"
          type="search"
          data-parish-search=""
          aria-label={t('Search churches', 'ابحث عن كنيسة')}
          placeholder={t('Search churches', 'ابحث عن كنيسة')}
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      ) : null}
      {shown.slice(0, 200).map(x => (
        <button
          key={x.id}
          className="ac-opt"
          data-parish={x.id}
          aria-current={x.id === session.parishId ? 'true' : undefined}
          onClick={() => onPick(x.id)}
        >
          <span className="avatar">{t(x.name, x.nameAr || x.name).slice(0, 1)}</span>
          <span>
            <b>{t(x.name, x.nameAr || x.name)}</b>
            {x.town ? <small>{x.town}</small> : null}
          </span>
          {x.id === session.parishId ? <Here /> : null}
        </button>
      ))}
      {q && !shown.length ? <p className="help">{t('No church matches.', 'لا كنيسة مطابقة.')}</p> : null}
    </>
  );
}
export function Portal() {
  const version = useVersion();
  const [screen, setScreen] = useState({ kind: 'starting' });
  const [, setNav] = useState(0);
  const [railOpen, setRailOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(S.collapsed);
  const [palette, setPalette] = useState(false);
  const [switching, setSwitching] = useState(null);
  useTooltips();

  const loginScreen = (error = '') => setScreen({ kind: 'auth', error, at: Date.now() });
  const renderAll = () => {
    setScreen({ kind: 'app' });
    setNav(n => n + 1);
    refresh();
  };

  /* Back from Google or Microsoft already signed in (a new account, or linking from My account): say what happened.
     Signed out, the sign-in screen reads the status instead (Auth.jsx). */
  const afterProvider = status => {
    if (!status || status === 'signed-in') return;
    location.hash = '#/account';
    if (status === 'signed-up')
      return toast(
        t('Welcome to ParishLife', 'أهلاً بك في ParishLife'),
        t(
          'Your account is ready. You can add a password under Sign-in and security, and follow your parish below.',
          'حسابك جاهز. يمكنك إضافة كلمة مرور من «الدخول والأمان»، ومتابعة رعيتك أدناه.'
        ),
        'success'
      );
    if (status === 'linked')
      return toast(
        t('Linked', 'تم الربط'),
        t('You can now sign in with that provider.', 'يمكنك الآن الدخول عبر هذا المزوّد.'),
        'success'
      );
    toast(t('Not linked', 'لم يتم الربط'), externalMessage(status), 'danger');
  };
  /* A link from a parish's public page names the parish; open the account there when it can. */
  const pickParish = () => {
    const wanted = new URLSearchParams(location.search).get('parish');
    if (!wanted) return;
    if (session.parishes.some(p => p.id === wanted)) selectParish(wanted);
    history.replaceState(null, '', location.pathname + location.hash);
  };
  /* Into the portal after signing in or opening an account: the page that was asked for, or the role's first page. */
  /* An invitation link: show whom it is for and accept only when the signed-in person confirms it is them. */
  /* The account that signed up with the invited email claims the invitation, which then waits in My account to be answered. */
  const claimStaffInvite = async raw => {
    const q = new URLSearchParams(decodeURIComponent(raw));
    try {
      await api('auth/staff-appointments/claim', 'POST', {
        operationId: newOperationId(),
        archdioceseId: q.get('a'),
        parishId: q.get('p') || null,
        appointmentId: q.get('i'),
        token: q.get('t')
      });
      toast(
        t('Invitation received', 'وصلت الدعوة'),
        t('Answer it under Invitations to serve in My account.', 'أجب عنها في دعوات للخدمة ضمن حسابي.'),
        'success'
      );
    } catch (error) {
      toast(t('This invitation could not be added', 'تعذّرت إضافة هذه الدعوة'), error.message, 'danger');
    }
  };
  const askInvitation = async invitation => {
    const at = invitation.get('p'),
      id = invitation.get('i'),
      headers = { 'X-ParishLife-Invitation': invitation.get('t') || '' };
    const base = `parishes/${encodeURIComponent(at)}/person-invitations/${encodeURIComponent(id)}`;
    let preview;
    try {
      preview = await api(base + '/preview', 'GET', undefined, headers);
    } catch (e) {
      return toast(t('Invitation could not be opened', 'تعذّر فتح الدعوة'), e.message, 'danger');
    }
    if (preview.status !== 'Open')
      return toast(
        t('This invitation can no longer be used', 'لم يعد بالإمكان استخدام هذه الدعوة'),
        t('Ask the parish office for a new link.', 'اطلب رابطاً جديداً من مكتب الرعية.'),
        'danger'
      );
    const accept = async () => {
      try {
        const accepted = await api(base + '/accept', 'POST', undefined, headers);
        await loadSession();
        closeOverlays();
        await enter(at);
        toast(
          t('Invitation accepted', 'قُبلت الدعوة'),
          accepted?.roleApplied
            ? t(
                'Your role in the parish is ready. Turn on the authenticator in My account to use it.',
                'دورك في الرعية جاهز. فعّل المصادِق في حسابي لاستخدامه.'
              )
            : t('Your account is linked to your parish record.', 'رُبط حسابك بسجلك في الرعية.'),
          'success'
        );
      } catch (e) {
        closeOverlays();
        toast(t('Invitation could not be accepted', 'تعذّر قبول الدعوة'), e.message, 'danger');
      }
    };
    openModal({
      title: t('Is this you?', 'هل هذا أنت؟'),
      body: (
        <>
          <p>
            {t('This invitation is for', 'هذه الدعوة لـ')} <b>{preview.personName}</b> · {preview.parishName}
          </p>
          {preview.roleAllows?.length ? (
            <p className="help">
              {t('It also gives office access in the parish.', 'وهي تمنح أيضاً صلاحيات مكتب في الرعية.')}
            </p>
          ) : null}
          <p className="help">
            {t(
              'Accept only if you are this person. Your account will be linked to their parish record.',
              'اقبل فقط إن كنت هذا الشخص. سيُربط حسابك بسجله في الرعية.'
            )}
          </p>
        </>
      ),
      foot: (
        <>
          <button className="btn btn-secondary" data-close="">
            {t('Not me', 'لست أنا')}
          </button>
          <button className="btn btn-primary" data-invite-accept="" onClick={accept}>
            {t('Yes, this is me', 'نعم، هذا أنا')}
          </button>
        </>
      )
    });
  };
  const enter = async (parishId = '') => {
    await loadSession();
    confirmSignIn(); // the way just used becomes "Last used" on the sign-in screen (lib/last-signin.js)
    // An invitation link survives a provider sign-up round trip (kept for this tab only), then is used once.
    let held = null;
    try {
      held = sessionStorage.getItem('pl-invite');
      sessionStorage.removeItem('pl-invite');
    } catch {
      /* private mode */
    }
    const raw = location.hash.startsWith('#invite=') ? location.hash.slice(8) : held;
    let staffInvite = null;
    try {
      staffInvite = location.hash.startsWith('#staff-invite=')
        ? location.hash.slice(14)
        : sessionStorage.getItem('pl-staff-invite');
      sessionStorage.removeItem('pl-staff-invite');
    } catch {
      /* private mode */
    }
    if (staffInvite) {
      history.replaceState(null, '', location.pathname + location.search + '#/account');
      await claimStaffInvite(staffInvite); // before My account first draws, so the invitation is listed there
    }
    const invitation = raw ? new URLSearchParams(raw) : null;
    // Never linked silently (24 November 2026): the person sees whom the invitation is for and confirms it is them.
    if (invitation) {
      history.replaceState(null, '', location.pathname + location.search);
      setTimeout(() => askInvitation(invitation), 0);
    }
    pickParish();
    if (parishId && session.parishes.some(p => p.id === parishId)) selectParish(parishId);
    S.role = session.user.role;
    // the page being opened loads first; the rest follows in the background (model/persist.js progressive)
    await hydrate({ progressive: true, route: location.hash.replace(/^#\/?/, '').split('/')[0] || 'dashboard' });
    startLive(); // new notices and messages show without a reload (model/live.js)
    // what a bishop named this account for shows in the menu once known; a link straight to that page waits for it
    const duties = loadDuties();
    if (location.hash.startsWith('#/archdiocese')) await duties;
    else duties.then(any => any && renderAll());
    S.route =
      S.role === 'member' && !session.user.person_id
        ? 'activity'
        : S.role === 'bishop'
          ? 'oversight'
          : role().nav.find(n => n[0] === 'l')?.[1] || 'account';
    /* Signing in from a link (a request form, a notification) continues to that page. */
    const wanted = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (wanted && ROUTES[wanted] && allowed(wanted)) route();
    else {
      location.hash = '#/' + S.route;
      renderAll();
    }
  };

  const route = () => {
    const raw = location.hash.replace(/^#\/?/, '');
    const current = [S.route, ...S.params].filter(Boolean).join('/');
    if (current && raw !== current && planDirty() && !confirmPlanNavigation()) {
      location.hash = '#/' + current;
      return;
    }
    const [id, ...params] = raw.split('/').filter(Boolean);
    const target = ROUTES[id] ? id : role().nav.find(n => n[0] === 'l')[1];
    if (!allowed(target)) {
      S.route = role().nav.find(n => n[0] === 'l')[1];
      S.params = [];
      /* "home" simply means this role's first page; anything else was a real attempt, so say where they landed */
      if (target !== 'dashboard')
        toast(
          t('Not part of your role', 'ليس ضمن دورك'),
          t(`You have been taken to ${ROUTES[S.route].en}.`, `نُقلت إلى ${ROUTES[S.route].ar}.`),
          'warning'
        );
    } else {
      S.route = target;
      S.params = params;
    }
    closeOverlays();
    renderAll();
  };

  /* Signing out lands on the sign-in screen — a new surface, drawn to the same rules. */
  const signOut = async () => {
    if (!confirmPlanNavigation()) return;
    if (!(await persist()))
      return toast(
        t('Changes were not saved', 'لم تُحفظ التغييرات'),
        t('Resolve the save error before signing out.', 'عالِج خطأ الحفظ قبل تسجيل الخروج.'),
        'danger'
      );
    closeOverlays();
    stopLive();
    await endSession().catch(() => {}); // signOut() clears the session locally even when the API cannot be reached
    loginScreen();
  };
  const switchLanguage = () => {
    setLang(lang === 'ar' ? 'en' : 'ar');
    renderAll();
  };

  /* ---------------- parish / archdiocese switcher ---------------- */
  /* Where a switch lands (owner, 2 December 2026): always the start of the menu of the place just opened —
     a parish's dashboard when the role has one, otherwise the first page of its menu — never the screen
     that happened to be open in the previous parish. */
  const homeRoute = () => {
    const nav = role()
      .nav.filter(n => n[0] === 'l')
      .map(n => n[1]);
    if (session.parishId && nav.includes('dashboard') && allowed('dashboard')) return 'dashboard';
    if (S.role === 'member' && !session.user.person_id) return 'activity';
    if (S.role === 'bishop') return 'oversight';
    return nav.find(id => allowed(id)) || nav[0] || 'account';
  };
  const landOn = id => {
    S.route = id;
    S.params = [];
    if (location.hash !== '#/' + id) location.hash = '#/' + id;
  };
  const switchParish = async id => {
    const x = session.parishes.find(q => q.id === id);
    if (!x || x.id === session.parishId) return false;
    if (!confirmPlanNavigation()) return false;
    if (!(await persist())) {
      toast(
        t('Changes were not saved', 'لم تُحفظ التغييرات'),
        t('Resolve the save error before switching parishes.', 'عالِج خطأ الحفظ قبل تبديل الرعية.'),
        'danger'
      );
      return false;
    }
    const previous = session.parishId;
    closeOverlays();
    setSwitching({ name: t(x.name, x.nameAr || x.name), started: Date.now() });
    selectParish(x.id);
    S.role = session.user.role;
    try {
      // the parish always opens on its own start page, whichever screen was open before
      const landing = homeRoute();
      await hydrate({ progressive: true, route: landing }).finally(() => setSwitching(null));
      closeOverlays();
      landOn(landing);
      renderAll();
      const here = role();
      toast(
        t(`Now working in ${x.name}`, `تعمل الآن في ${x.nameAr || x.name}`),
        t(`Your role here: ${here.en}`, `دورك هنا: ${here.ar}`),
        'success'
      );
      return true;
    } catch (e) {
      selectParish(previous);
      S.role = session.user.role;
      await hydrate().catch(() => {}); // the failure is already shown by the toast below
      closeOverlays();
      renderAll();
      toast(t('Parish could not be opened', 'تعذّر فتح الرعية'), e.message, 'danger');
      return false;
    }
  };
  /* Back from a parish to the ParishLife administration (super admins only). */
  const switchToPlatform = async () => {
    if (!session.parishId || !confirmPlanNavigation() || !(await persist())) return;
    closeOverlays();
    setSwitching({ name: t('ParishLife administration', 'إدارة ParishLife'), started: Date.now() });
    selectParish(null);
    S.role = session.user.role;
    await hydrate()
      .catch(() => {})
      .finally(() => setSwitching(null));
    closeOverlays();
    landOn(allowed('workspace') ? 'workspace' : homeRoute());
    renderAll();
  };
  const parishSwitcher = () => {
    if (!session.parishes.length) {
      go('account');
      return;
    }
    openDrawer({
      title: t('Switch parish', 'تبديل الرعية'),
      sub: t(
        'You hold a role in more than one parish. Records never cross between them.',
        'لديك دور في أكثر من رعية. ولا تعبر السجلات بينها أبداً.'
      ),
      body: (
        <>
          <div className="ac-group u-px-0">{t(PARISH.eparchy, PARISH.eparchyAr)}</div>
          {session.accountUser?.role === 'super_admin' ? (
            <button
              className="ac-opt"
              data-parish=""
              aria-current={!session.parishId ? 'true' : undefined}
              onClick={switchToPlatform}
            >
              <span className="avatar">P</span>
              <span>
                <b>{t('ParishLife administration', 'إدارة ParishLife')}</b>
                <small>{t('Every church and archdiocese', 'كل الكنائس والأبرشيات')}</small>
              </span>
              {!session.parishId ? <Here /> : null}
            </button>
          ) : null}
          <ParishChoices onPick={switchParish} />
          <div className="divider"></div>
          {S.role === 'bishop' ? (
            <a className="listrow u-px-0" href="#/bishopeparchy">
              <Icon name="portal" size={17} cls="dimmer" />
              <span className="grow">
                <b>{t('Eparchy view', 'عرض الأبرشية')}</b>
                <small>{t('All parishes in this archdiocese', 'كل رعايا هذه الأبرشية')}</small>
              </span>
              <Icon name="chevR" size={15} />
            </a>
          ) : null}
        </>
      ),
      foot: (
        <button className="btn btn-secondary" data-close>
          {t('Close', 'إغلاق')}
        </button>
      )
    });
  };

  /* ---------------- user menu ---------------- */
  const userMenu = e => {
    const r = role(),
      p = me(),
      anchor = e.currentTarget;
    const pick = u => {
      closeMenu();
      if (u === 'lang') switchLanguage();
      else if (u === 'rate') rateDialog();
      else if (u === 'settings') location.hash = '#/settings';
      else if (u === 'account' || u === 'profile') go('account');
      else if (u === 'member') go('memberhome');
      else if (u === 'signout') signOut();
    };
    if (S.role === 'member') {
      openPopover(
        anchor,
        <>
          <div className="pop-user">
            <Avatar p={p} cls="avatar-lg" />
            <span>
              <b>{isAr() ? p.ar || p.lat : p.lat}</b>
              <small>
                {session.user?.username ? (
                  <bdi dir="ltr">{session.user.username}</bdi>
                ) : (
                  t('Parishioner', 'من أبناء الرعية')
                )}
              </small>
            </span>
          </div>
          <div className="pop-b">
            <button className="mi" data-u="profile" onClick={() => pick('profile')}>
              <Icon name="people" size={17} />
              <span>{t('My profile', 'ملفي')}</span>
            </button>
            <button className="mi" data-u="lang" onClick={() => pick('lang')}>
              <Icon name="globe" size={17} />
              <span>{t('Language', 'اللغة')}</span>
              <span className="mhint">{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
            <button className="mi danger" data-u="signout" onClick={() => pick('signout')}>
              <Icon name="arrowR" size={17} />
              <span>{t('Sign out', 'تسجيل الخروج')}</span>
            </button>
          </div>
        </>,
        { width: 290 }
      );
      return;
    }
    openPopover(
      anchor,
      <>
        <div className="pop-user">
          <Avatar p={p} cls="avatar-lg" />
          <span>
            <b>{isAr() ? p.ar : p.lat}</b>
            <small>
              {t(r.en, r.ar)} · {t(PARISH.name, PARISH.nameAr)}, {t(PARISH.town, PARISH.townAr)}
            </small>
          </span>
        </div>
        <div className="pop-b">
          <button className="mi" data-u="account" onClick={() => pick('account')}>
            <Icon name="people" size={17} />
            <span>{t('My account', 'حسابي')}</span>
          </button>
          {session.user?.person_id && S.role !== 'secretary' ? (
            <button className="mi" data-u="member" onClick={() => pick('member')}>
              <Icon name="groups" size={17} />
              <span>{t('My parish life', 'حياتي الرعوية')}</span>
            </button>
          ) : null}
          <button className="mi" data-u="lang" onClick={() => pick('lang')}>
            <Icon name="msg" size={17} />
            <span>{t('Language', 'اللغة')}</span>
            <span className="mhint">{lang === 'ar' ? 'العربية' : 'English'}</span>
          </button>
          {canSee('settings') ? (
            <>
              <button className="mi" data-u="rate" onClick={() => pick('rate')}>
                <Icon name="give" size={17} />
                <span>{t('Exchange rate', 'سعر الصرف')}</span>
                <span className="mhint mono">{num(RATE.value)}</span>
              </button>
              <button className="mi" data-u="settings" onClick={() => pick('settings')}>
                <Icon name="settings" size={17} />
                <span>{t('Parish settings', 'إعدادات الرعية')}</span>
              </button>
            </>
          ) : null}
          <div className="msep"></div>
          <div className="syncline u-py-8 u-px-12">
            {saveFailed ? (
              <>
                <span className="dot u-bg-danger"></span>
                {t('Save failed', 'تعذّر الحفظ')}
              </>
            ) : (
              <>
                <span className="dot"></span>
                {t('Connected to parish records', 'متصل بسجلات الرعية')}
              </>
            )}
          </div>
          <div className="msep"></div>
          <button className="mi danger" data-u="signout" onClick={() => pick('signout')}>
            <Icon name="arrowR" size={17} />
            <span>{t('Sign out', 'تسجيل الخروج')}</span>
          </button>
        </div>
      </>,
      { width: 290 }
    );
  };
  const notifications = e => {
    if (S.role === 'member') {
      go('membernotifications');
      return;
    }
    openPopover(e.currentTarget, <Notifications />, { width: 360 });
  };

  /* ---------------- start, and what keeps it in step ---------------- */
  useEffect(() => {
    /* Every change re-renders through the bus, so that is where the parish is saved. */
    /* Once a save has written, the page is drawn again from what the API stored: a new record then carries the API's id, not
       the temporary one it was drawn with (owner, 30 November 2026: a new group opened as "Group not found"). */
    const saveThen = draw => {
      const before = savedAt();
      persist().then(() => savedAt() !== before && draw());
    };
    bus.refresh = () => {
      refresh();
      saveThen(refresh);
    };
    bus.renderAll = () => {
      renderAll();
      saveThen(renderAll);
    };
    bus.switchParish = switchParish;
    /* a module's data arrived in the background: redraw if this page shows it (its own page, or the dashboard and other
       pages that gather from many modules); a page whose data was already there is left alone, so nothing typed is lost */
    const arrived = e => {
      const routes = e.detail?.routes || [];
      // a page with its own module redraws only when that module arrives (never at the end, which closed an open form);
      // a page gathering from many (the dashboard) redraws as each arrives
      if (MODULE_ROUTES.has(S.route) ? routes.includes(S.route) : routes.length > 0 && touchedOn !== here()) refresh();
    };
    // once someone clicks or types on a page, background arrivals leave it alone (a redraw would close an open form)
    const here = () => [S.route, ...S.params].join('/');
    let touchedOn = '';
    const touch = () => (touchedOn = here());
    document.addEventListener('pointerdown', touch, true);
    document.addEventListener('input', touch, true);
    document.addEventListener('parish-module-ready', arrived);
    const keys = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (session.user) setPalette(true);
      }
      if (e.key === 'Escape') setPalette(false);
    };
    const hidden = () => {
      if (document.hidden) persist();
    };
    const saveError = e => toast(t('Changes were not saved', 'لم تُحفظ التغييرات'), e.detail, 'danger');
    /* the screens' marked controls, wherever they are drawn: the page, a dialog, a menu */
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', keys);
    addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', hidden);
    addEventListener('hashchange', route);
    document.addEventListener('parish-save-error', saveError);
    const ended = () =>
      loginScreen(t('Your session ended. Sign in again to carry on.', 'انتهت جلستك. سجّل الدخول مجدداً للمتابعة.'));
    document.addEventListener('session-ended', ended);
    setLang(lang);
    (async () => {
      try {
        await enter();
        afterProvider(takeExternalStatus());
      } catch (error) {
        session.user = null;
        loginScreen(error.status === 401 ? '' : error.message);
      }
    })();
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('change', onChange);
      document.removeEventListener('input', onInput);
      document.removeEventListener('keydown', keys);
      document.removeEventListener('parish-module-ready', arrived);
      document.removeEventListener('pointerdown', touch, true);
      document.removeEventListener('input', touch, true);
      removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('hashchange', route);
      document.removeEventListener('parish-save-error', saveError);
      document.removeEventListener('session-ended', ended);
    };
  }, []);

  /* While the session is checked: the frame of the portal, shown only if the check takes a moment (a quick
     answer goes straight to the sign-in page or the portal without a flash), never a blank page. */
  if (screen.kind === 'starting')
    return (
      <>
        <div id="app" className="app app-starting">
          <aside className="rail" aria-hidden="true"></aside>
          <div className="main">
            <header className="topbar-app" aria-hidden="true"></header>
            <main className="well" id="well" tabIndex="-1">
              <div className="wellpad">
                <PageSkeleton label={t('Opening ParishLife…', 'جارٍ فتح ParishLife…')} />
              </div>
            </main>
          </div>
        </div>
        <OverlayHost />
      </>
    );
  if (screen.kind === 'auth' || !session.user)
    return (
      <>
        <Auth
          key={screen.at + lang}
          enter={enter}
          error={screen.error}
          onLanguage={() => {
            setLang(lang === 'ar' ? 'en' : 'ar');
            setScreen({ ...screen, at: Date.now() });
          }}
        />
        <OverlayHost />
      </>
    );

  const r = role(),
    p = me();
  const mobile = (MOBILE_NAV[S.role] || []).filter(id => canSee(id));
  return (
    <>
      <div id="app" className={'app' + (collapsed ? ' collapsed' : '') + (railOpen ? ' railopen' : '')}>
        <aside className="rail" id="rail" aria-label={t('Parish navigation', 'تنقّل الرعية')}>
          <button
            className="rail-parish u-w-full u-border-0 u-bg-none u-pointer u-text-start"
            id="parishbtn"
            onClick={parishSwitcher}
          >
            {PHOTOS.parish ? (
              <span className="seal has-photo" style={{ backgroundImage: `url(${PHOTOS.parish})` }}></span>
            ) : (
              <span className="seal">P</span>
            )}
            <span className="txt">
              <b>{t(PARISH.name, PARISH.nameAr)}</b>
              <small>{railSubtitle()}</small>
            </span>
            <span className="chev dimmer">
              <Icon name="chevD" size={16} />
            </span>
          </button>
          <RailNav nav={r.nav} onPick={() => setRailOpen(false)} />
          <div className="rail-foot">
            {saveFailed ? (
              <div className="syncline offline">
                <span className="dot"></span>
                <span>{t('Save failed', 'تعذّر الحفظ')}</span>
              </div>
            ) : (
              <div className="syncline">
                <span className="dot"></span>
                <span>{t('Connected to parish records', 'متصل بسجلات الرعية')}</span>
              </div>
            )}
            <button
              className="railtoggle"
              id="railtoggle"
              onClick={() => {
                S.collapsed = !S.collapsed;
                save('pl-rail', S.collapsed ? '1' : '0');
                setCollapsed(S.collapsed);
              }}
            >
              <Icon name="chevL" size={17} />
              <span>{t('Collapse rail', 'طيّ الشريط')}</span>
            </button>
          </div>
        </aside>
        <div className="railscrim" id="railscrim" onClick={() => setRailOpen(false)}></div>
        <div className="main">
          <header className="topbar-app">
            <button
              className="iconbtn"
              id="menubtn"
              aria-label={t('Open menu', 'فتح القائمة')}
              onClick={() => setRailOpen(true)}
            >
              <Icon name="menu" size={19} />
            </button>
            <div className="gsearch">
              <div className="search">
                <Icon name="search" size={17} />
                <input
                  className="input"
                  type="search"
                  id="gsearch"
                  placeholder={t('Search people, records, pages', 'ابحث عن شخص أو سجل أو صفحة')}
                  aria-label={t('Search', 'بحث')}
                  readOnly
                  onClick={() => setPalette(true)}
                />
                {/* the shortcut as this keyboard writes it: ⌘K only on a Mac, Ctrl K elsewhere */}
                <span className="kbdslot">
                  <span className="kbd">{onMac() ? '⌘K' : 'Ctrl K'}</span>
                </span>
              </div>
            </div>
            <div className="topbar-right">
              {S.role === 'bishop' ? null : (
                <button
                  className="iconbtn"
                  id="bellbtn"
                  aria-label={t('Notifications', 'الإشعارات')}
                  onClick={notifications}
                >
                  <Icon name="bell" size={19} />
                  <LiveDot />
                </button>
              )}
              {/* named by its visible words (2.5.3, label in name), then what it opens; on phones the words are hidden */}
              <button className="userbtn" id="userbtn" aria-haspopup="true" onClick={userMenu}>
                <Avatar p={p} />
                <span className="txt">
                  <span className="un">{isAr() ? p.ar : p.lat}</span> <span className="ur">{t(r.en, r.ar)}</span>
                </span>{' '}
                <span className="sr">{t('Account menu', 'قائمة الحساب')}</span>
                <Icon name="chevD" size={15} cls="dimmer" />
              </button>
            </div>
          </header>
          {/* every change redraws the screen from the parish data, as a fresh page would */}
          {/* moving between pages is otherwise silent to a screen reader; outside the view, which is redrawn */}
          <span className="sr" id="route-said" role="status">
            {ROUTES[S.route] ? t(ROUTES[S.route].en, ROUTES[S.route].ar) : ''}
          </span>
          <ConnectionBanner />
          <main className="well" id="well" tabIndex="-1">
            <View key={S.route + '/' + S.params.join('/') + '#' + version} />
          </main>
        </div>
        <nav className="mobilebar" aria-label={t('Sections', 'الأقسام')}>
          {mobile.map(id => {
            const rt = ROUTES[id];
            if (!rt) return null;
            return (
              <a key={id} href={'#/' + id} data-go={id} aria-current={S.route === id ? 'page' : undefined}>
                <Icon name={rt.ico} size={20} />
                <span>{rt.mEn ? t(rt.mEn, rt.mAr) : t(rt.en, rt.ar)}</span>
              </a>
            );
          })}
        </nav>
      </div>
      <Palette open={palette} onClose={() => setPalette(false)} />
      <CallLayer />
      <LoadingBar />
      {switching ? <Switching to={switching} /> : null}
      <OverlayHost />
    </>
  );
}

/* Offline, or the API cannot be reached: say so above the page until it can. Nothing typed is lost (a failed
   save leaves its dialog open), and when the connection is back the parish data is read again; writes are
   never repeated on their own, the person presses Save again. */
function ConnectionBanner() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [reachable, setReachable] = useState(true);
  useEffect(() => {
    const up = () => {
      setOnline(true);
      if (session.user)
        hydrate()
          .then(refresh)
          .catch(() => {}); // still unreachable: the banner stays and says so
    };
    const down = () => setOnline(false);
    const api = e => setReachable(e.detail);
    addEventListener('online', up);
    addEventListener('offline', down);
    document.addEventListener('parish-connection', api);
    return () => {
      removeEventListener('online', up);
      removeEventListener('offline', down);
      document.removeEventListener('parish-connection', api);
    };
  }, []);
  if (online && reachable) return null;
  return (
    <div className="offbar" role="status" data-offline-banner="">
      <Icon name="warn" size={18} />
      <span>
        {!online
          ? t(
              'You are offline. What you type stays on this page; save it again when the connection is back.',
              'أنت غير متّصل. يبقى ما تكتبه في هذه الصفحة؛ احفظه مجدداً عند عودة الاتصال.'
            )
          : t(
              'ParishLife cannot be reached right now. Check your connection; what you typed stays on this page.',
              'تعذّر الوصول إلى ParishLife الآن. تحقّق من اتصالك؛ يبقى ما كتبته في هذه الصفحة.'
            )}
      </span>
    </div>
  );
}

/* The screen for the current route. A new screen starts at the top and eases in; a re-render after
   an edit keeps the reader exactly where they were. The rail never moves either way. */
const moduleFor = {
  people: 'office',
  person: 'office',
  households: 'office',
  household: 'office',
  officeexpenses: 'office',
  services: 'office',
  requests: 'requests',
  myrequests: 'requests',
  sacraments: 'sacraments',
  certificate: 'sacraments',
  groups: 'ministries',
  attendance: 'ministries',
  music: 'ministries',
  volunteers: 'ministries',
  registrations: 'ministries',
  checkin: 'ministries',
  facilities: 'facilities',
  reservations: 'facilities',
  giving: 'finance',
  finance: 'finance'
};
/* Pages that load and save through ParishLife.Api (each connected module lists its own, model/modules/;
   the dashboard only reads what the modules load; the style guide has no parish data). The others say so
   instead of looking like an empty parish. */
const CONNECTED = new Set(['dashboard', ...MODULES.flatMap(m => m.routes)]);
let shownRoute = '';
function View() {
  const host = useRef(null);
  const rt = ROUTES[S.route] || ROUTES.dashboard;
  /* the parish colours; a scheme being previewed in Settings → Colours lasts only while that tab is open */
  if (!(S.route === 'settings' && S.params[0] === 'appearance')) S.themeDraft = null;
  applyTheme(session.preferences?.theme);
  const memberKey = `${session.user?.id}:${session.parishId}`;
  const waiting = MEMBER_ROUTES.has(S.route) && M.loadedFor !== memberKey;
  useEffect(() => {
    if (!waiting || M.loadingFor === memberKey) return;
    M.loadingFor = memberKey;
    loadMember()
      .then(() => {
        M.loadingFor = null;
        refresh();
      })
      .catch(error => {
        /* stop waiting: the page says what is missing instead of loading for ever */
        M.loadingFor = null;
        M.loadedFor = memberKey;
        refresh();
        toast(t('Could not load member data', 'تعذّر تحميل بيانات الأعضاء'), error.message, 'danger');
      });
  });
  useLayoutEffect(() => {
    const here = [S.route, ...S.params].join('/');
    if (here === shownRoute) return; // a redraw after an edit keeps the reader where they were
    shownRoute = here;
    const well = document.getElementById('well');
    if (well) well.scrollTop = 0;
    const el = host.current;
    el.classList.remove('view-in');
    void el.offsetWidth;
    el.classList.add('view-in'); // a new page eases in
  }, []);
  /* a re-render (a filter pressed, a record saved) keeps what was typed in a page search */
  useLayoutEffect(() => {
    document.title = `${t(rt.en, rt.ar)} · ParishLife`;
    host.current.querySelectorAll('input[data-find]').forEach(input => {
      const q = finds.get(findKey(input));
      if (q) {
        input.value = q;
        applyFind(input);
      }
    });
  });
  const bundle = session.parishes.find(p => p.id === session.parishId)?.plan;
  const restricted = bundle && moduleFor[S.route] && !bundle.modules?.includes(moduleFor[S.route]);
  const Screen = rt.view;
  return (
    <div className="wellpad" id="view" ref={host}>
      {waiting ? (
        <PageSkeleton label={t('Loading your parish life…', 'جارٍ تحميل حياتك الرعوية…')} />
      ) : pendingRoutes.has(S.route) ? (
        <PageSkeleton label={t(`Loading ${t(rt.en, rt.ar)}…`, `جارٍ تحميل ${t(rt.en, rt.ar)}…`)} />
      ) : (
        <>
          {loadFailures.has(S.route) ? (
            <div className="alert alert-danger" role="alert">
              <span>
                {t('Part of this page could not load. ', 'تعذّر تحميل جزء من هذه الصفحة. ')}
                {loadFailures.get(S.route)}{' '}
                <button
                  type="button"
                  className="btn btn-secondary btn-dense"
                  onClick={
                    () =>
                      hydrate()
                        .then(refresh)
                        .catch(() => refresh()) // the alert stays, with the new reason
                  }
                >
                  {t('Try again', 'حاول مجدداً')}
                </button>
              </span>
            </div>
          ) : null}
          {!CONNECTED.has(S.route) ? (
            <div className="alert alert-info" role="status">
              {t(
                "This page isn't connected to the new backend yet. It shows nothing from your parish, and changes made here are not saved.",
                'هذه الصفحة غير متّصلة بالخادم الجديد بعد. لا تعرض شيئاً من رعيتك، ولا تُحفظ التغييرات التي تُجرى فيها.'
              )}
            </div>
          ) : null}
          {restricted ? (
            <div className="alert alert-info" role="status">
              {t(
                'This module is read-only in the current parish bundle. You can view existing records and complete requests already in progress. Contact the parish administrator to request a bundle change.',
                'هذه الوحدة للقراءة فقط ضمن باقة الرعية الحالية. يمكنك عرض السجلات وإكمال الطلبات الجارية. تواصل مع إدارة الرعية لطلب تغيير الباقة.'
              )}
            </div>
          ) : null}
          <ScreenBoundary>
            <Screen params={S.params} />
          </ScreenBoundary>
        </>
      )}
    </div>
  );
}
