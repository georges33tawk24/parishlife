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
  DocTable,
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
import { archivePeople, personEdit } from './people-dialogs.jsx';
import { cannotDelete } from '../../shared/dialogs.jsx';
import { compose } from '../communicate/messaging-dialogs.jsx';
import { download } from '../../shell/actions.jsx';
import { persist, refreshParts } from '../../model/persist.js';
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
import { requestJoins } from '../parish-life/groups-dialogs.jsx';
import { api, parishAPI, session, newOperationId } from '../../model/api.js';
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
        <div className="label u-mx-0 u-mt-0 u-mb-8">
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
        <label className="row u-mt-12">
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
      <div className="grid g3 u-gap-16">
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
      <span className="row u-gap-8">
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
      <div className="toolbar u-mx-0 u-mt-16 u-mb-16">
        <div className="grow u-maxw-320">
          <C.SearchClear ph={t('Name or phone', 'الاسم أو الهاتف')} id="psearch" />
        </div>{' '}
        <button className="btn btn-secondary" data-filter="" aria-haspopup="true">
          <Icon name="filter" size={17} />
          {t('Status', 'الحالة')}
          <span className="badge u-ms-4">{S.ui.peopleStatus ? S.ui.peopleStatus.length : t('All', 'الكل')}</span>
        </button>{' '}
        <Select utility="u-w-auto" defaultValue={town} id="ptown" aria-label={t('Town', 'البلدة')}>
          <option value="">{t('All towns', 'كل البلدات')}</option>
          {[...new Map(PEOPLE.filter(x => x.town).map(x => [x.town, x.townAr])).entries()].sort().map(([en, ar], i) => (
            <option key={i} value={en}>
              {t(en, ar)}
            </option>
          ))}
        </Select>{' '}
        <Select utility="u-w-auto" defaultValue={rite} id="prite" aria-label={t('Rite', 'الطقس')}>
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
            <span className="u-push u-flex u-gap-8 u-center">
              <button
                className="btn-icon dense"
                data-act="page:prev"
                aria-label={t('Previous page', 'الصفحة السابقة')}
                disabled={!!(S.ui.peoplePage === 0)}
              >
                <Icon name="chevL" size={15} />
              </button>{' '}
              <span className="mono t-caption u-minw-44 u-text-center">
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
/** Typed confirmation before a permanent delete. */
export function deleteGuard(p) {
  const person = { label: t('Open the record', 'فتح السجل'), fn: () => go('person/' + p.id) };
  const households = HOUSEHOLDS.filter(h => h.members.includes(p.id));
  const groups = Object.entries(GROUP_DETAIL).filter(([, d]) => d.roster?.some(r => r.p === p.id));
  const count = (title, n, body, action) =>
    n ? [{ title: n > 1 ? `${title} (${num(n)})` : title, body, action }] : [];
  // what the record is linked to: why each keeps it, and where to undo it
  const reasons = [
    // registered sacraments only, as the API counts them: a certificate request, cancelled or not, keeps nothing (owner, 10 December
    // 2026: a record stayed undeletable after its request was cancelled)
    ...count(
      t('Sacrament records', 'سجلات الأسرار'),
      SACRAMENTS.filter(s => s.person === p.id && s.kind !== 'certificate').length,
      t(
        'The sacrament register is kept for good, so this person can only be archived.',
        'سجل الأسرار محفوظ دائماً، فلا يمكن إلا أرشفة هذا الشخص.'
      )
    ),
    ...count(
      t('Households', 'العائلات'),
      households.length,
      t(
        `Remove this person from ${households[0]?.name} first.`,
        `أزل هذا الشخص من ${households[0]?.ar || households[0]?.name} أولاً.`
      ),
      { label: t('Open the household', 'فتح العائلة'), fn: () => go('household/' + households[0].id) }
    ),
    ...count(
      t('Group memberships', 'عضويات المجموعات'),
      groups.length,
      t('End the membership in the group first.', 'أنهِ العضوية في المجموعة أولاً.'),
      { label: t('Open the group', 'فتح المجموعة'), fn: () => go('groups/' + groups[0][0]) }
    ),
    ...count(
      t('Pastoral items', 'بنود رعوية'),
      NOTES.filter(n => n.p === p.id).length,
      t('Pastoral notes are kept with the person.', 'الملاحظات الرعوية محفوظة مع الشخص.'),
      person
    ),
    ...count(
      t('Offering and pledge records', 'سجلات العطاء والتعهد'),
      PLEDGES.filter(x => x.p === p.id).length + BATCH.lines.filter(x => x.p === p.id).length,
      t(
        'Money records are kept for the accounts, so this person can only be archived.',
        'تُحفظ سجلات المال للحسابات، فلا يمكن إلا أرشفة هذا الشخص.'
      )
    ),
    ...count(
      t('Linked sign-in account', 'حساب دخول مرتبط'),
      p.accountLinked ? 1 : 0,
      t('Unlink the account first. The account itself is kept.', 'افصل الحساب أولاً. يبقى الحساب نفسه.'),
      { label: t('Unlink account', 'فكّ ربط الحساب'), fn: () => unlinkAccount(p) }
    )
  ];
  if (reasons.length)
    return cannotDelete({
      name: isAr() ? p.ar || p.lat : p.lat,
      reasons,
      instead: p.archived
        ? null
        : { label: t('Archive instead', 'الأرشفة بدلاً من ذلك'), fn: () => archivePeople([p.id]) }
    });
  openModal({
    title: t('Permanently delete this record?', 'حذف هذا السجل نهائياً؟'),
    sub: t('This cannot be undone. Review the record before deleting.', 'لا يمكن التراجع. راجع السجل قبل حذفه.'),
    body: (
      <>
        <div className="formrow">
          <label htmlFor="dg_in" className="label">
            {t('Type', 'اكتب')} <b>{p.lat}</b> {t('to confirm', 'للتأكيد')}
          </label>{' '}
          <input className="input" id="dg_in" autoComplete="off" />
        </div>{' '}
        <span className="help help-error" id="dg_help">
          {t('The name does not match yet.', 'الاسم لا يطابق بعد.')}
        </span>
      </>
    ),
    foot: (
      <>
        <button className="btn btn-secondary" data-close="">
          {t('Keep record', 'الاحتفاظ بالسجل')}
        </button>{' '}
        <button className="btn btn-danger u-push" id="dg_go" disabled>
          {t('Delete permanently', 'حذف نهائي')}
        </button>
      </>
    ),
    onMount(el) {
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
        /* the API deletes only a record with nothing linked (no sacrament, household or account) and says why otherwise */
        try {
          const fresh = await parishAPI(`people/${encodeURIComponent(p.id)}`);
          await parishAPI(`people/${encodeURIComponent(p.id)}/erase`, 'POST', {
            operationId: newOperationId(),
            version: fresh.version,
            confirmName: `${fresh.value.givenName || ''} ${fresh.value.familyName || ''}`.trim()
          });
        } catch (e) {
          return toast(t('The record was not deleted', 'لم يُحذف السجل'), e.message, 'danger');
        }
        await refreshParts('PEOPLE').catch(() => {}); // read the register again: the record is gone there
        if (S.route === 'person') go('people');
        else bus.refresh();
        toast(t('Record deleted', 'حُذف السجل'), p.lat, 'success');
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
      <div className="menu-list u-py-4 u-px-4" data-status-filter="">
        <div className="head">{t('Status', 'الحالة')}</div>{' '}
        {opts.map(([k, lab], i) => (
          <label key={i} className="opt">
            <input
              className="u-accent u-w-16 u-h-16"
              type="checkbox"
              defaultValue={k}
              defaultChecked={!!current.includes(k)}
            />{' '}
            <span className="u-grow">{lab}</span>
            <span className="mono t-caption dimmer">{PEOPLE.filter(x => (x.status || 'none') === k).length}</span>
          </label>
        ))}{' '}
        <div className="foot">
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
            className="btn btn-primary btn-dense u-push"
            id="fapply"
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
      <div className="stack u-gap-16 u-mt-16">
        {DUPLICATES.map((d, i) => (
          <section key={i} className="panel">
            <div className="panel-h">
              <h3>{t('Possible match', 'تطابق محتمل')}</h3>{' '}
              <span className="pill pill-warning u-push">
                <span className="dot" />
                {(d.signals || []).join(' · ')}
              </span>
            </div>{' '}
            <div className="panel-b">
              <div className="grid g2 u-gap-16">
                {[d.a, d.b].map((r, j) => {
                  const full = person(r.id) || r;
                  return (
                    <div key={j} className="card card-flat">
                      <div className="row u-gap-12 u-top">
                        <span className="avatar">
                          {(full.lat || '')
                            .split(' ')
                            .map(x => x[0])
                            .slice(0, 2)}
                        </span>{' '}
                        <span className="grow">
                          <b className="u-block">{isAr() ? full.ar : full.lat}</b>{' '}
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
                      <dl className="dl u-mt-12 u-meta-size">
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
                      <label className="check u-mt-12">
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
              <div className="row u-gap-8 u-mt-16">
                <button className="btn btn-secondary" data-act={`dup-dismiss:${i}`}>
                  {t('Not a duplicate', 'ليسا مكرَّرين')}
                </button>{' '}
                <button className="btn btn-primary u-push" data-act={`dup-merge:${i}`}>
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
  return (
    <div className="stack u-mt-16 u-gap-16">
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
        <details className="import-guide u-mt-12" open={!importDraft} data-import-guide="">
          <summary className="t-ui u-pointer">{t('How to prepare the file', 'كيف تحضّر الملف')}</summary>
          <ol className="help u-fine u-mx-0 u-mt-8 u-mb-8 u-ps-24">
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
          <Table
            id="import-fields"
            manual
            className="u-fine"
            cols={[
              { label: t('Field', 'الحقل') },
              { label: t('Column names recognised', 'أسماء الأعمدة المعروفة'), cls: 'mono' },
              { label: t('Example', 'مثال') }
            ]}
            rows={IMPORT_FIELDS.map(([key, en, ar, names, example]) => ({
              key,
              cells: [
                <>
                  {t(en, ar)}
                  {['given', 'family'].includes(key) ? <span className="req">*</span> : null}
                </>,
                <span dir="ltr">{names.join(', ')}</span>,
                <span dir="auto">{example}</span>
              ]
            }))}
          />
          <p className="help u-fine">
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
          <div className="row u-gap-8 u-py-12 u-px-16 u-wrap" data-import-counts="">
            <span className="pill pill-success u-fine">
              <span className="dot" />
              {t('Ready', 'جاهز')}: <b className="tnum">{valid.length}</b>
            </span>
            <span className={`pill u-fine ${invalid.length ? 'pill-danger' : ''}`}>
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
                <span className="mono u-fine">{item.line}</span>,
                <span className="u-fine">
                  {`${item.record.given || ''} ${item.record.family || ''}`.trim() || '—'}
                </span>,
                <span className="u-fine" dir="auto">
                  {`${item.record.givenAr || ''} ${item.record.familyAr || ''}`.trim() || '—'}
                </span>,
                item.errors.length ? (
                  <span className="u-fine u-danger" data-import-result="fix">
                    {t('Needs correction', 'يحتاج تصحيحاً')}: {item.errors.join(' · ')}
                  </span>
                ) : (
                  <span className="u-fine u-success" data-import-result="ready">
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
          <div className="row u-end u-mt-12 u-pt-0 u-px-16 u-pb-16">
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
        <DocTable
          cols={[
            { label: t('English name', 'الاسم بالإنكليزية'), dir: 'auto' },
            { label: t('Arabic name', 'الاسم بالعربية'), dir: 'auto' },
            { label: t('Household', 'العائلة') },
            { label: t('Town', 'البلدة') },
            { label: t('Phone', 'الهاتف'), dir: 'ltr' }
          ]}
          rows={listed.map(p => {
            const h = hh(p.hh);
            return [
              p.lat,
              p.ar,
              h && shows(p, 'Household') ? t(h.name, h.ar || h.name) : '',
              shows(p, 'Address') ? t(p.town || '', p.townAr || p.town || '') : '',
              shows(p, 'Phone') && p.phone !== '—' ? p.phone : ''
            ];
          })}
        />
      </>
    )
  });
}

/* ---------------- new-person drawer ---------------- */
export function newPersonDrawer() {
  delete PHOTOS.new; // a photo left from a cancelled drawer does not carry over
  openDrawer({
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
        <h4 className="t-ui u-mb-12">{t('Address', 'العنوان')}</h4>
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
              'Each ticked group gets a join request on their behalf, which a priest then approves.',
              'كل مجموعة محدّدة يُقدَّم إليها طلب انتساب باسمه، ثم يعتمده كاهن.'
            )}
          </span>
        </div>
        <C.Field
          label={t('Their instruction or consent to join (evidence)', 'تعليماتهم أو موافقتهم على الانتساب (إثبات)')}
          id="group-join-evidence"
          help={t('Needed only when a group is ticked.', 'مطلوب فقط عند تحديد مجموعة.')}
        />
        <C.AvatarUpload k="new" />
        <div className="divider" />
        <h4 className="t-ui u-mb-12">{t('Consents', 'الموافقات')}</h4>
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
        <button className="btn btn-primary u-push" id="person-save">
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
        const joinGroups = [...el.querySelectorAll('input[id^="newgroup-"]:checked')].map(input => input.id.slice(9));
        const joinEvidence = el.querySelector('#group-join-evidence')?.value.trim() || '';
        if (joinGroups.length && !joinEvidence) {
          el.querySelector('#group-join-evidence')?.focus();
          return toast(t('Record the evidence for the groups', 'سجّل إثبات الانتساب إلى المجموعات'), '', 'warning');
        }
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
          lang: languages.find(l => ['ar', 'en'].includes(l)) || '',
          occupation: el.querySelector('#newoccupation')?.value.trim() || '',
          channel: grants.includes('Communications') ? 'whatsapp' : '',
          skills: [],
          dates: []
        };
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
        /* the person exists in the API now: the ticked groups get join requests under the API's id */
        const joinFailed = joinGroups.length ? await requestJoins([createdId(id)], joinGroups, joinEvidence) : [];
        closeOverlays();
        toast(t('Parishioner saved', 'حُفظ المؤمن'), [names.lat, names.ar].filter(Boolean).join(' · '), 'success');
        if (joinGroups.length && !joinFailed.length)
          toast(
            t('Join requests created', 'أُنشئت طلبات الانتساب'),
            t('A priest approves each one.', 'يعتمد الكاهن كلّاً منها.'),
            'success'
          );
        if (joinFailed.length)
          toast(t('The join requests were not sent', 'لم تُرسَل طلبات الانتساب'), joinFailed.join(' '), 'danger');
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
            <span className="row u-gap-8">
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
