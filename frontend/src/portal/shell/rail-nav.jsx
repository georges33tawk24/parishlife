/* Purpose: the portal's left rail, grouped into collapsible sections (owner, 28 November 2026): Overview, Community & People,
   Pastoral & Liturgical, Events & Operations, Communication, Finance and Administration. Overview starts open and the others closed;
   opening one keeps the others as they are; "Expand all" and "Close all" open or close them all (owner, 29 November 2026). The open
   sections are remembered on this device. The Administration pages are items of their own (Organizations, Registration,
   Appointments (with office access), Billing; for a super admin also Analytics, Homepage and Platform). For a super admin the Administration
   pages are listed flat, one under another, with no group heading to open (owner, 2 December 2026); the parish follow-up is now a
   column of Organizations.
   Screens in no section (the dashboard, a member's own pages, My account…) stay as plain items; the group holding the current screen
   is shown open. In the icon-only (collapsed) rail every item shows.
   Main members: GROUPS and RailNav. */
import { useState } from 'react';
import { t } from '../../lib/i18n.js';
import { Icon } from '../ui/ui.jsx';
import { S } from '../model/store.js';
import { session } from '../model/api.js';
import { ROUTES } from './routes.jsx';

const GROUPS = [
  ['overview', 'Overview', 'نظرة عامة', ['insights', 'reports']],
  ['community', 'Community & People', 'المجتمع والأشخاص', ['people', 'households', 'groups', 'volunteers']],
  ['pastoral', 'Pastoral & Liturgical', 'الرعوية والليتورجيا', ['sacraments', 'requests', 'music', 'services']],
  [
    'events',
    'Events & Operations',
    'الأحداث والعمليات',
    ['calendar', 'registrations', 'checkin', 'facilities', 'reservations', 'forms']
  ],
  ['communication', 'Communication', 'التواصل', ['messaging', 'notices', 'inbox']],
  ['finance', 'Finance', 'المالية', ['giving', 'finance', 'officeexpenses']],
  ['admin', 'Administration', 'الإدارة', ['workspace', 'archdiocese', 'audit', 'settings']]
];
/* [tab of #/workspace, English, Arabic, icon, super admins only] */
const ADMIN_PAGES = [
  ['', 'Organizations', 'المؤسسات', 'globe'],
  ['register', 'Registration', 'التسجيل', 'registr'],
  ['analytics', 'Analytics', 'التحليلات', 'reports', true],
  ['homepage', 'Homepage', 'الصفحة الرئيسية', 'portal', true],
  ['appointments', 'Appointments', 'التعيينات', 'people'],
  ['access', 'Billing', 'الفوترة', 'card'],
  ['platform', 'Platform', 'المنصة', 'shield', true]
];
// the platform's own pages show in ParishLife itself, never inside a parish
const operator = () => !session.parishId && (S.role === 'super_admin' || session.accountUser?.role === 'super_admin');
const KEY = 'pl-rail-open';
const LAST = ['account']; // plain items shown after the sections

const remembered = () => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return Array.isArray(v) ? v : ['overview'];
  } catch {
    return ['overview'];
  }
};

export function RailNav({ nav, onPick }) {
  const [open, setOpen] = useState(remembered);
  const save = next => {
    setOpen(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };
  const ids = nav.filter(n => n[0] === 'l' && ROUTES[n[1]]).map(n => n[1]);
  const grouped = new Set(GROUPS.flatMap(g => g[3]));
  const item = id => {
    const rt = ROUTES[id],
      on = S.route === id,
      badge = rt.badge?.();
    return (
      <a
        key={id}
        className={'navitem ' + (on ? 'on' : '')}
        href={'#/' + id}
        aria-current={on ? 'page' : undefined}
        data-tip={t(rt.en, rt.ar)}
        onClick={onPick}
      >
        <Icon name={rt.ico} size={18} />
        <span className="nl">{t(rt.en, rt.ar)}</span>
        <span className="nb" hidden={!badge}>
          {String(badge || '')}
        </span>
      </a>
    );
  };
  const adminItem = ([slug, en, ar, ico]) => {
    const on = S.route === 'workspace' && (S.params[0] || '') === slug;
    return (
      <a
        key={'workspace/' + slug}
        className={'navitem ' + (on ? 'on' : '')}
        href={'#/workspace' + (slug ? '/' + slug : '')}
        aria-current={on ? 'page' : undefined}
        data-tip={t(en, ar)}
        onClick={onPick}
      >
        <Icon name={ico} size={18} />
        <span className="nl">{t(en, ar)}</span>
      </a>
    );
  };
  // the Administration screen opens as its pages, each an item
  const entries = id =>
    id === 'workspace' ? ADMIN_PAGES.filter(page => !page[4] || operator()).map(adminItem) : [item(id)];
  const sections = GROUPS.map(([key, en, ar, members]) => [key, en, ar, members.filter(id => ids.includes(id))]).filter(
    g => g[3].length
  );
  return (
    <nav className="rail-nav" aria-label={t('Modules', 'الوحدات')}>
      {ids.filter(id => !grouped.has(id) && !LAST.includes(id)).map(item)}
      {sections.length ? (
        <div className="navgroup-alls">
          <button
            type="button"
            className="navgroup-all"
            onClick={() => save(sections.map(s => s[0]))}
            disabled={sections.every(s => open.includes(s[0]))}
            title={t('Open all sections', 'فتح كل الأقسام')}
          >
            <Icon name="unfold" size={14} />
            {t('Expand all', 'فتح الكل')}
          </button>
          <button
            type="button"
            className="navgroup-all"
            onClick={() => save([])}
            disabled={!open.length}
            title={t('Close all sections', 'إغلاق كل الأقسام')}
          >
            <Icon name="fold" size={14} />
            {t('Close all', 'إغلاق الكل')}
          </button>
        </div>
      ) : null}
      {sections.map(([key, en, ar, members]) => {
        // a super admin sees the Administration pages flat, one under another, without the group heading (owner, 2 December 2026)
        if (key === 'admin' && operator())
          return (
            <div key={key} className="navsection navsection-flat" data-nav-flat="admin">
              {members.flatMap(entries)}
            </div>
          );
        const shown = open.includes(key) || members.includes(S.route);
        return (
          <div key={key} className={'navsection' + (shown ? ' open' : '')}>
            <button
              type="button"
              className="navgroup navgroup-toggle"
              aria-expanded={shown}
              onClick={() => save(shown ? open.filter(k => k !== key) : [...open, key])}
            >
              <span>{t(en, ar)}</span>
              <Icon name="chevD" size={14} />
            </button>
            <div className="navsection-items">{members.flatMap(entries)}</div>
          </div>
        );
      })}
      {ids.filter(id => LAST.includes(id)).map(item)}
    </nav>
  );
}
