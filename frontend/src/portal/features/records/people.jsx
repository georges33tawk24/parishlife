/* Parishioners: the searchable register with its filters (Apply and Clear close the status filter), duplicates
   with a side-by-side view, the CSV import with its column guide, the printed
   directory, adding a person, and each person's actions menu. */
import { Select } from '../../ui/components.jsx';
import { css, paint } from '../../ui/html.js';
import { t, isAr, num, matches, fmtDate } from '../../../lib/i18n.js';
import { is, canSee, go, S, bus } from '../../model/store.js';
import {
  Icon,
  PageHead,
  Panel,
  Who,
  Status,
  Table,
  Empty,
  openDrawer,
  openModal,
  closeOverlays,
  toast,
  TabBar,
  openMenu,
  openPopover,
  closeMenu
} from '../../ui/ui.jsx';
import * as C from '../../ui/components.jsx';
import * as CR from '../../shared/record-editor.jsx';
import { personEdit } from './people-dialogs.jsx';
import { compose } from '../communicate/messaging-dialogs.jsx';
import { download } from '../../shell/actions.jsx';
import { persist } from '../../model/persist.js';
import { createdId, savePhoto } from '../../model/modules/people.js';
import { MergeHistory, dupCompare } from './people-duplicates.jsx';
import {
  BirthDateField,
  ConsentChoices,
  LanguagesField,
  NameFields,
  PhoneList,
  phonesText,
  readBirthDate,
  readConsents,
  readLanguages,
  readNames,
  readPhones
} from './people-fields.jsx';
import { accountStatus } from '../administration/workspace-platform.jsx';
import { inviteWithRole, unlinkAccount } from './invite-with-role.jsx';
import { directoryConsents, exportPeople, previewExport } from '../../model/modules/people-workflows.js';
import { printSheet } from '../../shared/print.js';
import { readAddressCascade } from '../../ui/geography.jsx';
import { api, session, newOperationId } from '../../model/api.js';
import * as D from '../../model/data.js';
import {
  PEOPLE,
  ARCHIVED,
  PHOTOS,
  HOUSEHOLDS,
  GROUPS,
  SACRAMENTS,
  PLEDGES,
  BATCH,
  PERSON_EXTRA,
  DUPLICATES,
  GROUP_DETAIL,
  NOTES,
  person
} from '../../model/data.js';
import {
  hh,
  IMPORT_FIELDS,
  importDraft,
  importReview,
  occupationField,
  onlineNew,
  phoneText,
  riteLabel,
  wireImport
} from './people-shared.jsx';

/* The register filters: status (Member, Visitor, or not recorded as 'none'), town, rite and the search over both
   names and every phone number. Numbered offering envelopes are no longer shown here (owner, 27 November 2026). */
const filteredPeople = () =>
  PEOPLE.filter(
    x =>
      (!S.ui.peopleStatus || S.ui.peopleStatus.includes(x.status || 'none')) &&
      (!S.ui.peopleTown || x.town === S.ui.peopleTown) &&
      (!S.ui.peopleRite || x.rite === S.ui.peopleRite) &&
      matches(
        `${x.lat} ${x.ar} ${x.phone} ${(x.phones || []).map(n => `${n.number} ${phonesText([n])}`).join(' ')}`,
        S.ui.peopleQ || ''
      )
  );

const STATUS_OPTIONS = () => [
  ['member', t('Member', 'منتسب')],
  ['visitor', t('Visitor', 'زائر')],
  ['none', t('Not recorded', 'غير مسجّل')]
];

const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;

function peopleExport() {
  const options = [
    ['GivenName', 'Given name', 'الاسم الأول'],
    ['FamilyName', 'Family name', 'اسم العائلة'],
    ['BirthDate', 'Date of birth', 'تاريخ الولادة'],
    ['Phones', 'Phone numbers', 'أرقام الهاتف'],
    ['Contact', 'Other contact', 'جهة اتصال أخرى'],
    ['Archived', 'Archived', 'مؤرشف']
  ];
  openModal({
    title: t('Export people', 'تصدير المؤمنين'),
    sub: t(
      'A CSV of the parish register. Each export is logged with who made it and when.',
      'ملف CSV بسجل الرعية. يُسجَّل كل تصدير مع اسم من أجراه ووقته.'
    ),
    body: (
      <>
        <div className="label" style={{ margin: '0 0 8px' }}>
          {t('Fields to include (up to five)', 'الحقول المطلوبة (حتى خمسة)')}
        </div>{' '}
        <div className="choice-grid">
          {options.map(([key, en, ar], i) => (
            <label key={i} className="row">
              <input type="checkbox" data-export-field={key} defaultChecked={!!(i < 4)} />
              <span>{t(en, ar)}</span>
            </label>
          ))}
        </div>{' '}
        <label className="row" style={{ marginTop: '12px' }}>
          <input type="checkbox" id="ex_archived" />
          <span>{t('Include archived people', 'مع المؤرشفين')}</span>
        </label>
        <p className="help" id="ex_preview" />
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {t('Cancel', 'إلغاء')}
        </button>
        <button className="btn btn-primary" id="export-confirm">
          {t('Download CSV', 'تنزيل CSV')}
        </button>
      </>
    ),
    onMount(el) {
      const chosen = () => [...el.querySelectorAll('[data-export-field]:checked')].map(c => c.dataset.exportField);
      const archived = () => el.querySelector('#ex_archived').checked;
      const preview = async () => {
        const note = el.querySelector('#ex_preview');
        if (!chosen().length) return (note.textContent = '');
        try {
          const r = await previewExport(chosen(), archived());
          note.textContent = `${r.count} ${t('people', 'شخصاً')} · ${t('never included', 'لا يُضمَّن أبداً')}: ${r.excluded.join(', ')}`;
        } catch (error) {
          note.textContent = error.message;
        }
      };
      el.querySelectorAll('input[type=checkbox]').forEach(c => c.addEventListener('change', preview));
      preview();
      el.querySelector('#export-confirm').addEventListener('click', async e => {
        const columns = chosen();
        if (!columns.length) return toast(t('Choose at least one field', 'اختر حقلاً واحداً على الأقل'), '', 'warning');
        if (columns.length > 5) return toast(t('Choose up to five fields', 'اختر حتى خمسة حقول'), '', 'warning');
        e.currentTarget.disabled = true;
        try {
          const csv = await exportPeople({ columns, includeArchived: archived() });
          download('parishlife-people.csv', csv);
          closeOverlays();
          toast(t('People exported', 'صُدّر المؤمنون'), '', 'success');
        } catch (error) {
          e.currentTarget.disabled = false;
          toast(t('Export failed', 'فشل التصدير'), error.message, 'danger');
        }
      });
    }
  });
}

const TABS = () => [
  ['', 'All people', 'كل المؤمنين'],
  ['duplicates', 'Duplicates', 'التكرارات', DUPLICATES.length],
  ['import', 'Import', 'استيراد'],
  ['archived', 'Archived', 'المؤرشفون', ARCHIVED.length]
];

/* ---------------- list ---------------- */
export function people(tab = '') {
  const head = (
    <>
      <PageHead
        crumbs={[{ label: t('Records', 'السجلات'), href: '#/people' }, { label: t('People', 'المؤمنون') }]}
        title={t('Parishioners', 'المؤمنون')}
        sub={
          <>
            <span dir="ltr" className="tnum">
              {num(PEOPLE.length)}
            </span>{' '}
            {t(
              `records · ${HOUSEHOLDS.length} households · updated today`,
              `سجلاً · ${HOUSEHOLDS.length} عائلة · حُدّثت اليوم`
            )}
          </>
        }
        actions={
          <>
            <button className="btn btn-secondary" id="people-directory">
              <Icon name="print" size={17} />
              {t('Print directory', 'طباعة الدليل')}
            </button>{' '}
            <button className="btn btn-secondary" id="people-export">
              <Icon name="export" size={17} />
              {t('Export people', 'تصدير المؤمنين')}
            </button>{' '}
            <C.SplitBtn label={t('New parishioner', 'مؤمن جديد')} id="newp" />
          </>
        }
      />
      <TabBar base="people" items={TABS()} active={tab} />
    </>
  );
  if (tab === 'duplicates')
    return (
      <>
        {head}
        {duplicates()}
      </>
    );
  if (tab === 'import')
    return (
      <>
        {head}
        {importView()}
      </>
    );
  if (tab === 'archived')
    return (
      <>
        {head}
        {archivedPeople()}
      </>
    );
  // Archived records are retained for history; account status is managed separately.

  /* Real pagination over what is loaded — ten rows a page, as a secretary scans a page at a time. */
  const q = S.ui.peopleQ || '',
    town = S.ui.peopleTown || '',
    rite = S.ui.peopleRite || '';
  const visible = filteredPeople();
  const PER = 10,
    pages = Math.max(1, Math.ceil(visible.length / PER));
  S.ui.peoplePage = Math.min(S.ui.peoplePage, pages - 1);
  const from = S.ui.peoplePage * PER,
    pageRows = visible.slice(from, from + PER);
  const rows = pageRows.map(p => ({
    cls: 'clickable',
    attrs: `data-ri-p="${p.id}"`,
    detail: (
      <div className="grid g3" style={{ gap: '20px' }}>
        <dl className="dl">
          <dt>{t('Household', 'العائلة')}</dt>
          <dd>{hh(p.hh) ? t(hh(p.hh).name, hh(p.hh).ar) : '—'}</dd>
          <dt>{t('Phone', 'الهاتف')}</dt>
          <dd className="mono" dir="ltr">
            {p.phones?.length ? phonesText(p.phones) : phoneText(p.phone)}
          </dd>
        </dl>{' '}
        <dl className="dl">
          <dt>{t('Groups', 'المجموعات')}</dt>
          <dd>
            {GROUPS.filter(g => GROUP_DETAIL[g.id]?.roster?.some(r => r.p === p.id))
              .map(g => t(g.name, g.ar))
              .join(', ') || '—'}
          </dd>
          <dt>{t('Born', 'الولادة')}</dt>
          <dd className="mono">{p.born}</dd>
        </dl>{' '}
        <div>
          <a className="btn btn-secondary btn-dense" href={`#/person/${p.id}`}>
            {t('Open record', 'فتح السجل')}
          </a>
        </div>
      </div>
    ),
    cells: [
      <span className="row" style={{ gap: '6px' }}>
        <C.IconBtn ico="chevR" label={t('Expand', 'توسيع')} data-expand="" aria-expanded="false" />
        <Who p={p} />
        {onlineNew(p)}
      </span>,
      <span className="dim">{hh(p.hh) ? t(hh(p.hh).name, hh(p.hh).ar) : '—'}</span>,
      <span className="dim">{t(p.town, p.townAr)}</span>,
      <span className="dim">{riteLabel(p.rite)}</span>,
      <span className="mono dim nowrap" dir="ltr">
        {p.phone === '—' ? <span className="dimmer">—</span> : phoneText(p.phone)}
      </span>,
      <Status k={p.status} />,
      <span className="rowacts">
        <C.IconBtn ico="msg" label={t('Message', 'مراسلة')} data-act={`compose:${p.id}`} />
        <C.IconBtn ico="dots" label={t('More', 'المزيد')} data-kebab={p.id} />
      </span>
    ]
  }));
  return (
    <>
      {head}{' '}
      <div className="toolbar" style={{ margin: '20px 0 16px' }}>
        <div className="grow" style={{ maxWidth: '320px' }}>
          <C.SearchClear ph={t('Name or phone', 'الاسم أو الهاتف')} id="psearch" />
        </div>{' '}
        <button className="btn btn-secondary" data-filter="" aria-haspopup="true">
          <Icon name="filter" size={17} />
          {t('Status', 'الحالة')}
          <span className="badge" style={{ marginInlineStart: '6px' }}>
            {S.ui.peopleStatus ? S.ui.peopleStatus.length : t('All', 'الكل')}
          </span>
        </button>{' '}
        <Select defaultValue={town} style={{ width: 'auto' }} id="ptown" aria-label={t('Town', 'البلدة')}>
          <option value="">{t('All towns', 'كل البلدات')}</option>
          {[...new Map(PEOPLE.filter(x => x.town).map(x => [x.town, x.townAr])).entries()].sort().map(([en, ar], i) => (
            <option key={i} value={en}>
              {t(en, ar)}
            </option>
          ))}
        </Select>{' '}
        <Select defaultValue={rite} style={{ width: 'auto' }} id="prite" aria-label={t('Rite', 'الطقس')}>
          <option value="">{t('All rites', 'كل الطقوس')}</option>
          {[...new Set(PEOPLE.map(x => x.rite).filter(Boolean))].sort().map((r, i) => (
            <option key={i} value={r}>
              {riteLabel(r)}
            </option>
          ))}
        </Select>
      </div>{' '}
      <Table
        pick={true}
        cols={[
          { label: t('Name', 'الاسم'), sort: true },
          { label: t('Household', 'العائلة'), cls: 'hide-md', sort: true },
          { label: t('Town', 'البلدة'), cls: 'hide-sm', sort: true },
          { label: t('Rite', 'الطقس'), cls: 'hide-md' },
          { label: t('Phone', 'الهاتف'), cls: 'hide-sm' },
          { label: t('Status', 'الحالة'), cls: 'shrink' },
          { label: '', cls: 'shrink' }
        ]}
        rows={rows}
        foot={
          <>
            <span className="tnum">
              {pageRows.length ? from + 1 : 0}–{from + pageRows.length} {t('of', 'من')} {visible.length}
            </span>{' '}
            <span style={{ marginInlineStart: 'auto', display: 'flex', gap: '6px', alignItems: 'center' }}>
              <button
                className="btn-icon dense"
                data-act="page:prev"
                aria-label={t('Previous page', 'الصفحة السابقة')}
                disabled={!!(S.ui.peoplePage === 0)}
              >
                <Icon name="chevL" size={15} />
              </button>{' '}
              <span className="mono t-caption" style={{ minWidth: '44px', textAlign: 'center' }}>
                {S.ui.peoplePage + 1} / {pages}
              </span>{' '}
              <button
                className="btn-icon dense"
                data-act="page:next"
                aria-label={t('Next page', 'الصفحة التالية')}
                disabled={!!(S.ui.peoplePage >= pages - 1)}
              >
                <Icon name="chevR" size={15} />
              </button>
            </span>
          </>
        }
        onBulk={n => paint(document.getElementById('bulkhost'), n ? <C.BulkBar n={n} /> : null)}
      />{' '}
      <div id="bulkhost" />
    </>
  );
}

/* The row menu from sheet 03: edit, find duplicates, certificate with a
   language submenu, archive — and permanent deletion last and apart. */
export function personMenu(anchor, pid) {
  const p = person(pid);
  if (!p) return;
  const sac = SACRAMENTS.find(s => s.person === pid);
  const cert = lang =>
    sac
      ? go(`certificate/${sac.id}/${lang}`)
      : toast(
          t('No register entry yet', 'لا قيد في السجل بعد'),
          t('Record the sacrament first.', 'سجّل السرّ أولاً.'),
          'warning'
        );
  openMenu(
    anchor,
    [
      { label: t('Edit record', 'تعديل السجل'), icon: 'edit', fn: () => personEdit(pid) },
      { label: t('Message', 'مراسلة'), icon: 'msg', fn: () => compose(pid) },
      { label: t('Find duplicates', 'البحث عن تكرار'), icon: 'family', fn: () => go('people/duplicates') },
      ...(canSee('sacraments')
        ? [
            {
              label: t('Certificate', 'شهادة'),
              icon: 'doc',
              sub: [
                { label: t('Arabic — A4', 'عربي — A4'), fn: () => cert('arabic') },
                { label: t('English — A4', 'إنكليزي — A4'), fn: () => cert('english') },
                { label: t('Bilingual — A4', 'ثنائي — A4'), fn: () => cert('bilingual') }
              ]
            }
          ]
        : []),
      ...(!(p.accountLinked || D.ACCOUNTS[pid]?.id) &&
      is('priest', 'secretary', 'super_admin', 'parish_admin', 'diocesan_admin')
        ? [{ label: t('Invite to complete account', 'دعوة لإكمال الحساب'), icon: 'mail', fn: () => inviteWithRole(p) }]
        : []),
      ...((p.accountLinked || D.ACCOUNTS[pid]?.id) &&
      is('priest', 'secretary', 'super_admin', 'parish_admin', 'diocesan_admin')
        ? [{ label: t('Unlink account', 'فكّ ربط الحساب'), icon: 'x', fn: () => unlinkAccount(p) }]
        : []),
      ...(D.ACCOUNTS[pid]?.id && is('super_admin')
        ? [
            {
              label: D.ACCOUNTS[pid].inactive
                ? t('Reinstate the account', 'إعادة تفعيل الحساب')
                : t('Suspend the account', 'تعليق الحساب'),
              icon: 'shield',
              fn: () => accountAccess(p)
            }
          ]
        : []),
      { sep: true },
      {
        label: t('Delete permanently — cannot be undone', 'حذف نهائي — لا تراجع'),
        icon: 'trash',
        danger: true,
        fn: () => deleteGuard(p)
      }
    ],
    { width: 230 }
  );
}

/* Suspending or reinstating the person's sign-in account is a platform-operator action (MFA) on
   ParishLife.Api: it keeps every record and applies in every parish. The form reads the account's
   current status and version first (features/administration/workspace-platform.jsx). */
function accountAccess(p) {
  const account = D.ACCOUNTS[p.id];
  accountStatus(account.id, () => {
    account.inactive = !account.inactive;
    bus.refresh();
  }).catch(err => toast(t('Could not update access', 'تعذّر تعديل الوصول'), err.message, 'danger'));
}

/* Destructive — typed confirmation, exactly as sheet 04 draws it. */
/** Typed confirmation before a permanent delete. dry: the style-guide specimen, which
    shows the whole flow but leaves the register untouched. */
export function deleteGuard(p, { dry = false } = {}) {
  const mentions = (value, id) =>
    value === id ||
    (Array.isArray(value) && value.some(x => mentions(x, id))) ||
    (value &&
      typeof value === 'object' &&
      Object.entries(value).some(([key, item]) => key === id || mentions(item, id)));
  const excluded = new Set([
    'PEOPLE',
    'ARCHIVED',
    'PERSON_EXTRA',
    'PHOTOS',
    'PREFS',
    'HOUSEHOLDS',
    'GROUP_DETAIL',
    'NOTES',
    'SACRAMENTS',
    'PLEDGES',
    'BATCH'
  ]);
  const otherLinks =
    Object.entries(D).filter(
      ([key, value]) => !excluded.has(key) && typeof value === 'object' && value !== null && mentions(value, p.id)
    ).length + PEOPLE.concat(ARCHIVED).filter(other => other.id !== p.id && mentions(other, p.id)).length;
  const links = [
    [t('Sacrament records', 'سجلات الأسرار'), SACRAMENTS.filter(s => s.person === p.id).length],
    [t('Households', 'العائلات'), HOUSEHOLDS.filter(h => h.members.includes(p.id)).length],
    [
      t('Group memberships', 'عضويات المجموعات'),
      Object.values(GROUP_DETAIL).filter(d => d.roster?.some(r => r.p === p.id)).length
    ],
    [t('Pastoral items', 'بنود رعوية'), NOTES.filter(n => n.p === p.id).length],
    [
      t('Offering and pledge records', 'سجلات العطاء والتعهد'),
      PLEDGES.filter(x => x.p === p.id).length + BATCH.lines.filter(x => x.p === p.id).length
    ],
    [t('Other linked records', 'سجلات مرتبطة أخرى'), otherLinks]
  ];
  const blocked = !dry && links.some(([, count]) => count);
  openModal({
    title: blocked
      ? t('Cannot permanently delete this linked record', 'لا يمكن حذف هذا السجل المرتبط نهائياً')
      : t('Permanently delete this record?', 'حذف هذا السجل نهائياً؟'),
    sub: blocked
      ? t(
          'Archive it to remove it from active lists while preserving its history.',
          'أرشفه لإزالته من اللوائح النشطة مع الحفاظ على تاريخه.'
        )
      : t('This cannot be undone. Review the record before deleting.', 'لا يمكن التراجع. راجع السجل قبل حذفه.'),
    body: (
      <>
        <div className="stack">
          {links.map(([a, b], i) => (
            <div key={i} className="listrow" style={{ paddingInline: 0 }}>
              <span className="grow">{a}</span>
              <b className="mono">{b}</b>
            </div>
          ))}
        </div>{' '}
        {blocked ? (
          ''
        ) : (
          <>
            <div className="formrow" style={{ marginTop: '16px' }}>
              <label htmlFor="dg_in" className="label">
                {t('Type', 'اكتب')} <b>{p.lat}</b> {t('to confirm', 'للتأكيد')}
              </label>{' '}
              <input className="input" id="dg_in" autoComplete="off" />
            </div>{' '}
            <span className="help help-error" id="dg_help">
              {t('The name does not match yet.', 'الاسم لا يطابق بعد.')}
            </span>
          </>
        )}
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {t('Keep record', 'الاحتفاظ بالسجل')}
        </button>{' '}
        {blocked ? (
          ''
        ) : (
          <button className="btn btn-danger" id="dg_go" disabled style={{ marginInlineStart: 'auto' }}>
            {t('Delete permanently', 'حذف نهائي')}
          </button>
        )}
      </>
    ),
    onMount(el) {
      if (blocked) return;
      const inp = el.querySelector('#dg_in'),
        b = el.querySelector('#dg_go'),
        h = el.querySelector('#dg_help');
      inp.addEventListener('input', () => {
        const okk = inp.value.trim() === p.lat;
        b.disabled = !okk;
        h.classList.toggle('help-error', !okk);
        h.classList.toggle('help-ok', okk);
        h.textContent = okk ? t('Match.', 'مطابق.') : t('The name does not match yet.', 'الاسم لا يطابق بعد.');
      });
      b.addEventListener('click', async () => {
        b.disabled = true;
        closeOverlays();
        if (dry)
          return toast(
            t('Confirmed', 'تمّ التأكيد'),
            t('Style-guide specimen — the register is untouched.', 'نموذج من دليل التصميم — السجل لم يُمَسّ.')
          );
        const source = PEOPLE.includes(p) ? PEOPLE : ARCHIVED;
        const index = source.indexOf(p);
        if (index < 0)
          return toast(
            t('Record changed', 'تغيّر السجل'),
            t('Reload and review the current record before deleting.', 'أعد التحميل وراجع السجل الحالي قبل الحذف.'),
            'warning'
          );
        source.splice(index, 1);
        delete PERSON_EXTRA[p.id];
        delete PHOTOS[p.id];
        if (!(await persist())) return;
        if (S.route === 'person') go('people');
        else bus.refresh();
        toast(t('Record deleted', 'حُذف السجل'), p.lat, 'danger');
      });
    }
  });
}

people.mount = host => {
  wireImport(host);
  host.querySelector('#people-export')?.addEventListener('click', peopleExport);
  host.querySelector('#people-directory')?.addEventListener('click', printPeopleDirectory);
  host.querySelectorAll('[data-delete-archived]').forEach(button =>
    button.addEventListener('click', () => {
      const archived = ARCHIVED.find(person => person.id === button.dataset.deleteArchived);
      if (archived) deleteGuard(archived);
    })
  );
  host.querySelectorAll('[data-ri-p]').forEach(tr =>
    tr.addEventListener('click', e => {
      if (e.target.closest('button,input,a,label')) return;
      go('person/' + tr.dataset.riP);
    })
  );
  host.querySelector('[data-split="newp"]')?.addEventListener('click', newPersonDrawer);
  host
    .querySelector('[data-splitmenu="newp"]')
    ?.addEventListener('click', e =>
      openMenu(
        e.currentTarget,
        [
          { label: t('New parishioner', 'مؤمن جديد'), icon: 'people', fn: newPersonDrawer },
          { label: t('New household', 'عائلة جديدة'), icon: 'family', fn: () => CR.create('household') },
          { label: t('Import CSV', 'استيراد CSV'), icon: 'export', fn: () => go('people/import') },
          ...(canSee('requests')
            ? [{ label: t('New certificate request', 'طلب شهادة جديد'), icon: 'doc', fn: () => go('requests') }]
            : [])
        ],
        { width: 240 }
      )
    );
  /* The status filter: the popover's content is React, so its buttons use onClick (openPopover has no onMount).
     Apply keeps the ticked statuses and closes; Clear shows everyone again and closes. */
  host.querySelector('[data-filter]')?.addEventListener('click', e => {
    const btn = e.currentTarget,
      opts = STATUS_OPTIONS(),
      current = S.ui.peopleStatus || opts.map(([k]) => k);
    const close = () => {
      S.ui.peoplePage = 0;
      closeMenu();
      bus.refresh();
      document.querySelector('[data-filter]')?.focus();
    };
    openPopover(
      btn,
      <div style={{ padding: '6px' }} data-status-filter="">
        <div
          className="head"
          style={{
            padding: '8px 10px 4px',
            font: '500 12px/1 var(--sans)',
            letterSpacing: '.09em',
            textTransform: 'uppercase',
            color: 'var(--text-3)'
          }}
        >
          {t('Status', 'الحالة')}
        </div>{' '}
        {opts.map(([k, lab], i) => (
          <label
            key={i}
            className="opt"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              minHeight: '40px',
              padding: '6px 10px',
              borderRadius: '6px',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              defaultValue={k}
              defaultChecked={!!current.includes(k)}
              style={{ accentColor: 'var(--primary)', width: '16px', height: '16px' }}
            />{' '}
            <span style={{ flex: 1 }}>{lab}</span>
            <span className="mono t-caption dimmer">{PEOPLE.filter(x => (x.status || 'none') === k).length}</span>
          </label>
        ))}{' '}
        <div
          style={{
            display: 'flex',
            gap: '8px',
            padding: '8px 6px 4px',
            borderTop: '1px solid var(--border)',
            marginTop: '6px'
          }}
        >
          <button
            type="button"
            className="btn btn-ghost btn-dense"
            id="fclear"
            onClick={() => {
              S.ui.peopleStatus = null;
              close();
            }}
          >
            {t('Clear', 'مسح')}
          </button>{' '}
          <button
            type="button"
            className="btn btn-primary btn-dense"
            id="fapply"
            style={{ marginInlineStart: 'auto' }}
            onClick={ev => {
              const ticked = [
                ...ev.currentTarget.closest('[data-status-filter]').querySelectorAll('input:checked')
              ].map(c => c.value);
              // every status ticked is the same as no filter
              S.ui.peopleStatus = ticked.length === opts.length ? null : ticked;
              close();
            }}
          >
            {t('Apply', 'تطبيق')}
          </button>
        </div>
      </div>,
      { width: 260 }
    );
  });
  /* search, town and rite filter the whole register (not just this page), then paging starts again */
  const ps = host.querySelector('#psearch');
  if (ps) {
    ps.value = S.ui.peopleQ || '';
    let timer;
    const apply = () => {
      S.ui.peopleQ = ps.value.trim();
      S.ui.peoplePage = 0;
      bus.refresh();
      const again = document.getElementById('psearch');
      again?.focus();
      again?.setSelectionRange(again.value.length, again.value.length);
    };
    ps.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(apply, 180);
    });
  }
  host.querySelector('#ptown')?.addEventListener('change', e => {
    S.ui.peopleTown = e.target.value;
    S.ui.peoplePage = 0;
    bus.refresh();
  });
  host.querySelector('#prite')?.addEventListener('change', e => {
    S.ui.peopleRite = e.target.value;
    S.ui.peoplePage = 0;
    bus.refresh();
  });
  host.querySelectorAll('[data-kebab]').forEach(b =>
    b.addEventListener('click', e => {
      e.stopPropagation();
      personMenu(b, b.dataset.kebab);
    })
  );
};

/* ---------------- duplicates ---------------- */
function duplicates() {
  return (
    <div className="tabbody">
      <C.InlineAlert
        tone="warning"
        title={t(`${DUPLICATES.length} possible duplicates`, `${DUPLICATES.length} تكرارات محتملة`)}
        body={t(
          'Suggested for review only. ParishLife never merges login identities automatically.',
          'مقترحة للمراجعة فقط. لا يدمج «حياة الرعية» هويات الدخول تلقائياً أبداً.'
        )}
      />{' '}
      <div className="stack" style={{ gap: '16px', marginTop: '20px' }}>
        {DUPLICATES.map((d, i) => (
          <section key={i} className="panel">
            <div className="panel-h">
              <h3>{t('Possible match', 'تطابق محتمل')}</h3>{' '}
              <span className="pill pill-warning" style={{ marginInlineStart: 'auto' }}>
                <span className="dot" />
                {(d.signals || []).join(' · ')}
              </span>
            </div>{' '}
            <div className="panel-b">
              <div className="grid g2" style={{ gap: '16px' }}>
                {[d.a, d.b].map((r, j) => {
                  const full = person(r.id) || r;
                  return (
                    <div key={j} className="card card-flat">
                      <div className="row" style={{ gap: '10px', alignItems: 'flex-start' }}>
                        <span className="avatar">
                          {(full.lat || '')
                            .split(' ')
                            .map(x => x[0])
                            .slice(0, 2)}
                        </span>{' '}
                        <span className="grow">
                          <b style={{ display: 'block' }}>{isAr() ? full.ar : full.lat}</b>{' '}
                          <small className="t-caption dim">{isAr() ? full.lat : full.ar}</small>
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-dense"
                          data-dup-compare={i}
                          onClick={() => dupCompare(i)}
                        >
                          <Icon name="family" size={15} />
                          {t('View side by side', 'عرض جنباً إلى جنب')}
                        </button>
                      </div>{' '}
                      <dl className="dl" style={{ marginTop: '12px', fontSize: '13px' }}>
                        <dt>{t('Town', 'البلدة')}</dt>
                        <dd>{full.town ? t(full.town, full.townAr || full.town) : '—'}</dd>
                        <dt>{t('Born', 'الولادة')}</dt>
                        <dd className="mono" dir="ltr">
                          {full.born ? fmtDate(full.born) : '—'}
                        </dd>
                        <dt>{t('Phone', 'الهاتف')}</dt>
                        <dd className="mono" dir="ltr">
                          {full.phones?.length ? phonesText(full.phones) : phoneText(full.phone)}
                        </dd>
                      </dl>{' '}
                      <label className="check" style={{ marginTop: '12px' }}>
                        <input type="radio" name={`keep${i}`} defaultChecked={!!(j === 0)} />{' '}
                        <span>
                          {t('Keep this record', 'الإبقاء على هذا السجل')}{' '}
                          <span className="dim t-caption">
                            {t('(the other is merged into it)', '(يُدمج الآخر فيه)')}
                          </span>
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>{' '}
              <div className="row" style={{ gap: '8px', marginTop: '16px' }}>
                <button className="btn btn-secondary" data-act={`dup-dismiss:${i}`}>
                  {t('Not a duplicate', 'ليسا مكرَّرين')}
                </button>{' '}
                <button className="btn btn-primary" style={{ marginInlineStart: 'auto' }} data-act={`dup-merge:${i}`}>
                  {t('Compare and merge', 'قارن وادمج')}
                </button>
              </div>
            </div>
          </section>
        ))}
      </div>
      <MergeHistory />
    </div>
  );
}

/* The CSV import: a short guide to the expected columns, the column mapping, then the review with each row
   marked Ready (green) or Needs correction (red) before anything is saved. */
function importView() {
  const review = importReview(),
    valid = review.filter(x => !x.errors.length),
    invalid = review.filter(x => x.errors.length);
  const duplicates = importDraft?.map.filter(Boolean).filter((x, i, a) => a.indexOf(x) !== i) || [];
  const small = { fontSize: '12px', lineHeight: '18px' };
  return (
    <div className="stack" style={{ marginTop: '20px', gap: '16px' }}>
      <Panel title={t('1 · Choose a CSV file', '١ · اختر ملف CSV')}>
        <input
          className="input"
          type="file"
          id="people-import-file"
          accept=".csv,text/csv"
          aria-label={t('Choose CSV file', 'اختر ملف CSV')}
        />{' '}
        {importDraft ? (
          <p className="help">
            {importDraft.name} · {importDraft.rows.length} {t('data rows', 'صفوف بيانات')}
          </p>
        ) : null}
        <details className="import-guide" open={!importDraft} style={{ marginTop: '12px' }} data-import-guide="">
          <summary className="t-ui" style={{ cursor: 'pointer' }}>
            {t('How to prepare the file', 'كيف تحضّر الملف')}
          </summary>
          <ol className="help" style={{ margin: '8px 0', paddingInlineStart: '20px', ...small }}>
            <li>
              {t(
                'Save the spreadsheet as CSV (comma separated), with the column names on the first row and one person per row.',
                'احفظ الجدول بصيغة CSV (مفصول بفواصل)، وأسماء الأعمدة في الصف الأول، وشخص واحد في كل صف.'
              )}
            </li>
            <li>
              {t(
                'Columns with the names below are matched automatically; for any other name, choose what it holds in step 2, or Skip it.',
                'تُطابق الأعمدة التي تحمل الأسماء أدناه تلقائياً؛ لأي اسم آخر اختر ما يحتويه في الخطوة ٢ أو تخطّه.'
              )}
            </li>
            <li>
              {t(
                'Names hold letters only. Dates are dd/mm/yyyy (or yyyy-mm-dd). Several phone numbers go in one cell, separated by ";".',
                'الأسماء أحرف فقط. التواريخ بصيغة يوم/شهر/سنة (أو سنة-شهر-يوم). أرقام الهاتف المتعددة في خانة واحدة يفصل بينها «;».'
              )}
            </li>
          </ol>
          <table className="tbl" style={{ ...small, marginTop: '6px' }}>
            <thead>
              <tr>
                <th>{t('Field', 'الحقل')}</th>
                <th>{t('Column names recognised', 'أسماء الأعمدة المعروفة')}</th>
                <th>{t('Example', 'مثال')}</th>
              </tr>
            </thead>
            <tbody>
              {IMPORT_FIELDS.map(([key, en, ar, names, example]) => (
                <tr key={key}>
                  <td>
                    {t(en, ar)}
                    {['given', 'family'].includes(key) ? <span className="req">*</span> : null}
                  </td>
                  <td className="mono" dir="ltr">
                    {names.join(', ')}
                  </td>
                  <td dir="auto">{example}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="help" style={small}>
            {t('Nothing is saved until you review the rows and confirm.', 'لا يُحفظ شيء قبل مراجعة الصفوف والتأكيد.')}
          </p>
        </details>
      </Panel>{' '}
      {importDraft ? (
        <Panel title={t('2 · Map columns', '٢ · طابق الأعمدة')} tight={true}>
          <Table
            cols={[{ label: t('File column', 'عمود الملف') }, { label: t('Save as', 'احفظ باسم') }]}
            rows={importDraft.header.map((name, i) => ({
              cells: [
                name,
                <Select
                  defaultValue={importDraft.map[i]}
                  data-import-map={i}
                  aria-label={`${t('Map column', 'طابق العمود')} ${name}`}
                >
                  <option value="">{t('Skip', 'تخطّ')}</option>
                  {IMPORT_FIELDS.map(([key, en, ar]) => (
                    <option key={key} value={key}>
                      {t(en, ar)}
                    </option>
                  ))}
                </Select>
              ]
            }))}
          />
        </Panel>
      ) : (
        ''
      )}{' '}
      {importDraft ? (
        <Panel title={t('3 · Review and save', '٣ · راجع واحفظ')} tight={true}>
          {duplicates.length ? (
            <p className="alert alert-warning">
              {t(
                'A destination field is mapped more than once. Choose each field once.',
                'حقل الهدف محدّد أكثر من مرة. اختر كل حقل مرة واحدة.'
              )}
            </p>
          ) : (
            ''
          )}{' '}
          <div className="row" style={{ gap: '8px', padding: '12px 16px', flexWrap: 'wrap' }} data-import-counts="">
            <span className="pill pill-success" style={small}>
              <span className="dot" />
              {t('Ready', 'جاهز')}: <b className="tnum">{valid.length}</b>
            </span>
            <span className={`pill ${invalid.length ? 'pill-danger' : ''}`} style={small}>
              <span className="dot" />
              {t('Needs correction', 'يحتاج تصحيحاً')}: <b className="tnum">{invalid.length}</b>
            </span>
          </div>{' '}
          <Table
            cols={[
              { label: t('Row', 'الصف'), cls: 'shrink' },
              { label: t('Name', 'الاسم') },
              { label: t('Arabic name', 'الاسم بالعربية') },
              { label: t('Result', 'النتيجة') }
            ]}
            rows={review.slice(0, 100).map(item => ({
              cells: [
                <span className="mono" style={small}>
                  {item.line}
                </span>,
                <span style={small}>{`${item.record.given || ''} ${item.record.family || ''}`.trim() || '—'}</span>,
                <span style={small} dir="auto">
                  {`${item.record.givenAr || ''} ${item.record.familyAr || ''}`.trim() || '—'}
                </span>,
                item.errors.length ? (
                  <span style={{ ...small, color: 'var(--danger)' }} data-import-result="fix">
                    {t('Needs correction', 'يحتاج تصحيحاً')}: {item.errors.join(' · ')}
                  </span>
                ) : (
                  <span style={{ ...small, color: 'var(--success)' }} data-import-result="ready">
                    {t('Ready', 'جاهز')}
                  </span>
                )
              ]
            }))}
          />{' '}
          {review.length > 100 ? (
            <p className="help">
              {t(
                'Showing the first 100 rows; every row is validated before save.',
                'تظهر أول ١٠٠ صف؛ يُفحص كل صف قبل الحفظ.'
              )}
            </p>
          ) : (
            ''
          )}{' '}
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: '14px', padding: '0 16px 16px' }}>
            <button
              className="btn btn-primary"
              id="people-import-save"
              disabled={!!(!valid.length || invalid.length || duplicates.length)}
            >
              {t('Import reviewed records', 'استيراد السجلات المراجعة')}
            </button>
          </div>
        </Panel>
      ) : (
        ''
      )}{' '}
      {importDraft?.result ? <p className="alert alert-success">{importDraft.result}</p> : ''}
    </div>
  );
}

async function printPeopleDirectory() {
  /* the parish's given Directory consents are read now; each person shows only the fields they agreed to */
  const consents = await directoryConsents().catch(() => new Map());
  const listed = PEOPLE.filter(p => consents.get(p.id)?.has('Name')).sort((a, b) => a.lat.localeCompare(b.lat));
  const shows = (p, field) => consents.get(p.id)?.has(field);
  if (!listed.length)
    return toast(
      t('Nobody to print yet', 'لا أحد للطباعة بعد'),
      t('Only people who opted in to the directory are printed.', 'لا يُطبع إلا من وافق على الإدراج في الدليل.'),
      'warning'
    );
  /* printed from a hidden frame, so the page stays where it is and no new tab opens */
  printSheet({
    title: t('Parish people directory', 'دليل مؤمني الرعية'),
    margin: '14mm',
    css: 'h1{font:600 20px/28px Inter,sans-serif;margin:0 0 4px}p{margin:0 0 14px;color:#607068}table{width:100%;border-collapse:collapse}th,td{text-align:start;padding:7px 9px;border-bottom:1px solid #EDF0E8}th{background:#F7F7F2;font:600 10px/14px Inter,sans-serif;text-transform:uppercase;letter-spacing:.05em}',
    body: (
      <>
        <h1>{t('Parish people directory', 'دليل مؤمني الرعية')}</h1>
        <p>
          {t('Only people who opted in are included.', 'يشمل فقط من وافقوا على الإدراج.')} · {listed.length}
        </p>{' '}
        <table>
          <thead>
            <tr>
              {[
                t('English name', 'الاسم بالإنكليزية'),
                t('Arabic name', 'الاسم بالعربية'),
                t('Household', 'العائلة'),
                t('Town', 'البلدة'),
                t('Phone', 'الهاتف')
              ].map((x, i) => (
                <th key={i}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {listed.map((p, i) => {
              const h = hh(p.hh);
              return (
                <tr key={i}>
                  <td dir="auto">{p.lat}</td>
                  <td dir="auto">{p.ar}</td>
                  <td>{h && shows(p, 'Household') ? t(h.name, h.ar || h.name) : ''}</td>
                  <td>{shows(p, 'Address') ? t(p.town || '', p.townAr || p.town || '') : ''}</td>
                  <td dir="ltr">{shows(p, 'Phone') && p.phone !== '—' ? p.phone : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </>
    )
  });
}

/* ---------------- new-person drawer ---------------- */
export function newPersonDrawer() {
  delete PHOTOS.new; // a photo left from a cancelled drawer does not carry over
  openDrawer({
    large: true,
    title: t('New parishioner', 'مؤمن جديد'),
    sub: t(
      'First and last name are required in English and in Arabic. The Arabic name is what a certificate prints.',
      'الاسم الأول واسم العائلة مطلوبان بالإنكليزية وبالعربية. الاسم العربي هو ما تطبعه الشهادة.'
    ),
    body: (
      <>
        <NameFields />
        <div className="formgrid">
          <BirthDateField id="newborn" />
          {occupationField('newoccupation')}
        </div>
        <PhoneList />
        <div className="divider" />
        <h4 className="t-ui" style={{ marginBottom: '12px' }}>
          {t('Address', 'العنوان')}
        </h4>
        <C.AddressCascade />
        <div className="divider" />
        <LanguagesField value={['ar']} />
        <div className="formrow">
          <label className="label">{t('Assign to existing groups', 'إسناد إلى مجموعات قائمة')}</label>
          <div className="choice-grid">
            {GROUPS.map((g, i) => (
              <label key={i} className="row">
                <input type="checkbox" id={`newgroup-${g.id}`} />
                <span>{t(g.name, g.ar)}</span>
              </label>
            ))}
          </div>
          <span className="help">
            {t(
              'Only existing groups can be assigned during registration.',
              'يمكن الإسناد إلى المجموعات القائمة فقط عند التسجيل.'
            )}
          </span>
        </div>
        <C.AvatarUpload k="new" />
        <div className="divider" />
        <h4 className="t-ui" style={{ marginBottom: '12px' }}>
          {t('Consents', 'الموافقات')}
        </h4>
        <ConsentChoices />
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {t('Cancel', 'إلغاء')}
        </button>{' '}
        <button className="btn btn-secondary" id="person-save-next">
          {t('Save & add next', 'حفظ وإضافة التالي')}
        </button>{' '}
        <button className="btn btn-primary" id="person-save" style={{ marginInlineStart: 'auto' }}>
          {t('Save parishioner', 'حفظ المؤمن')}
        </button>
      </>
    ),
    onMount(el) {
      let saving = false;
      async function save(addNext) {
        if (saving) return;
        const names = readNames(el);
        if (names.problem) return toast(t('Check the name', 'تحقّق من الاسم'), names.problem, 'warning');
        const born = readBirthDate(el, 'newborn');
        if (born.problem) {
          el.querySelector('#newborn')?.focus();
          return toast(t('Check the date of birth', 'تحقّق من تاريخ الولادة'), born.problem, 'warning');
        }
        const { phones, problem } = readPhones(el);
        if (problem) return toast(t('Check the phone number', 'تحقّق من رقم الهاتف'), problem, 'warning');
        const address = readAddressCascade(el);
        if (
          (address.governorate || address.district || address.town) &&
          (!address.governorate || !address.district || !address.town)
        )
          return toast(t('Complete the address hierarchy', 'أكمل تسلسل العنوان'), '', 'warning');
        saving = true;
        el.querySelectorAll('#person-save,#person-save-next').forEach(b => (b.disabled = true));
        const id = 'p' + Date.now().toString(36);
        const rec = {
          id,
          lat: names.lat,
          ar: names.ar,
          given: names.given,
          family: names.family,
          givenAr: names.givenAr,
          familyAr: names.familyAr,
          town: address.town || '',
          townAr: address.townAr || address.town || '',
          rite: '',
          status: '',
          phones,
          phone: phones.length ? phonesText(phones.slice(0, 1)) : '—',
          contact: '',
          born: born.iso,
          hh: null,
          tags: []
        };
        PEOPLE.unshift(rec);
        const grants = readConsents(el),
          languages = readLanguages(el);
        PERSON_EXTRA[id] = {
          address,
          grants,
          languages,
          lang: languages.find(l => ['ar', 'en', 'fr'].includes(l)) || '',
          occupation: el.querySelector('#newoccupation')?.value.trim() || '',
          channel: grants.includes('Communications') ? 'whatsapp' : '',
          skills: [],
          dates: []
        };
        el.querySelectorAll('input[id^="newgroup-"]:checked').forEach(input => {
          const gid = input.id.slice(9),
            g = GROUPS.find(x => x.id === gid);
          const detail = (GROUP_DETAIL[gid] ||= {
            roster: [],
            assistant: null,
            roles: [],
            requests: [],
            meetings: [],
            posts: [],
            files: []
          });
          detail.roster ||= [];
          if (!detail.roster.some(r => r.p === id))
            detail.roster.push({
              p: id,
              role: 'Member',
              roleAr: 'عضو',
              joined: new Date().getFullYear().toString(),
              att: 0
            });
          if (g) g.members = detail.roster.length;
        });
        if (PHOTOS.new) {
          // the photo chosen in the form goes to the new person once it exists
          const image = PHOTOS.new;
          delete PHOTOS.new;
          savePhoto(id, image).then(
            () => {
              PHOTOS[id] = image;
              bus.refresh();
            },
            e => toast(t('The photo was not saved', 'لم تُحفظ الصورة'), e.message, 'warning')
          );
        }
        if (!(await persist())) {
          saving = false;
          el.querySelectorAll('#person-save,#person-save-next').forEach(b => (b.disabled = false));
          return;
        }
        D.PARISH.people = PEOPLE.length;
        closeOverlays();
        toast(t('Parishioner saved', 'حُفظ المؤمن'), `${names.lat} · ${names.ar}`, 'success');
        if (addNext) {
          bus.refresh();
          newPersonDrawer();
        } else go('person/' + createdId(id));
      }
      el.querySelector('#person-save').addEventListener('click', () => save(false));
      el.querySelector('#person-save-next').addEventListener('click', () => save(true));
    }
  });
}

/* ---------------- archived ----------------
   Archiving takes a person out of the active lists and keeps their history; here they can be
   restored, or reviewed for permanent deletion. */
function archivedPeople() {
  return (
    <div className="tabbody">
      <C.InlineAlert
        tone="info"
        title={t('Archived records remain restorable', 'تبقى السجلات المؤرشفة قابلة للاسترجاع')}
        body={t(
          'Archive removes a person from active lists and preserves linked history. Permanent deletion requires an unlinked record and typed confirmation.',
          'تزيل الأرشفة الشخص من اللوائح النشطة وتحفظ السجلات المرتبطة به. يتطلّب الحذف النهائي سجلاً بلا روابط وتأكيداً بكتابة الاسم.'
        )}
      />
      <Table
        cols={[
          { label: t('Name', 'الاسم') },
          { label: t('Archived', 'أُرشف') },
          { label: t('By', 'بواسطة'), cls: 'hide-sm' },
          { label: '', cls: 'shrink' }
        ]}
        rows={ARCHIVED.map(p => ({
          key: p.id,
          cells: [
            <a href={`#/person/${p.id}`}>
              <b>{isAr() ? p.ar : p.lat}</b>
            </a>,
            <span className="mono dim">{fmtDate(p.archived)}</span>,
            <span className="dim">{(isAr() ? person(p.archivedBy)?.ar : person(p.archivedBy)?.lat) || '—'}</span>,
            <span className="row" style={{ gap: '6px' }}>
              <button className="btn btn-secondary btn-dense" data-act={`restore:${p.id}`}>
                {t('Restore', 'استرجاع')}
              </button>{' '}
              <button className="btn btn-danger-quiet btn-dense" data-delete-archived={p.id}>
                {t('Review deletion', 'مراجعة الحذف')}
              </button>
            </span>
          ]
        }))}
        empty={
          <Empty
            glyph="people"
            title={t('Nobody is archived', 'لا أحد مؤرشف')}
            body={t(
              'Archive someone from their row menu; they can be restored here.',
              'أرشف شخصاً من قائمة صفّه؛ ويمكن استرجاعه هنا.'
            )}
          />
        }
      />
    </div>
  );
}
