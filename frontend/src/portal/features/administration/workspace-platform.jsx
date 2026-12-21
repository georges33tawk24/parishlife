/* Purpose: the workspace's Platform tab for platform operators (MFA): every sign-in account in one table, with suspension and
   reinstatement, making someone a super admin, deleting an account that never verified, and each account's status history.
   Owner, 2 December 2026: the parish and archdiocese lists moved to Organizations, the clergy titles next to Appointments
   (clergy-titles.jsx); the search and the status filter share one row; the name has the email once below it, the status its own
   column, super admins first on a light green row, the verification and authenticator with their dates, the reference kept, and a
   red Suspend button at the end of the row. Reasons are optional and a suspension asks "Are you sure…?" first.
   Every list read is audited by the API. Suspending an account keeps all its records; it ends the account's sessions and stops
   sign-in until it is reinstated. Operator accounts, and your own, are not suspended or deleted here. Each row offers only Suspend (or
   Reinstate) and Delete (owner, 15 December 2026: "a user can either be suspend or delete"). Delete removes an account that never verified;
   a verified one is closed for good through the API's closure (signed out, name, email and private notes erased), shown as Deleted.
   Reset sign-in (owner, 21 December 2026: "the super admin can change the password of any user … they dont have their gmail"): for a
   verified account that is not a super admin's or your own, the super admin types a new password, may put in a new email and may remove
   the authenticator, with their own password and code; the person is signed out everywhere.
   Main members: Platform (the tab), accountStatus (the suspend/reinstate form, also used by the people list), superAdmin,
   resetSignIn, closeAccount, deleteAccount and PlatformAccounts. */
import { useState } from 'react';
import { Pill, openDrawer, toast, ListSkeleton, Table } from '../../ui/ui.jsx';
import { Icon } from '../../ui/icons.jsx';
import { Select } from '../../ui/components.jsx';
import { session } from '../../model/api.js';
import * as A from '../../model/modules/administration-api.js';
import { proofFields } from '../../ui/proof-box.jsx';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, openForm, shortDay } from './workspace-forms.jsx';

const ACCOUNT_STATUS = {
  Active: [L('Active', 'فعّال'), 'success'],
  Suspended: [L('Suspended', 'معلّق'), 'danger'],
  Pending: [L('Registration not finished', 'التسجيل غير مكتمل'), 'warning'],
  Closed: [L('Deleted', 'محذوف'), '']
};

const Loading = ({ state }) =>
  state.error ? <p className="alert alert-danger">{state.error}</p> : !state.data ? <ListSkeleton /> : null;

const reasonField = {
  name: 'reason',
  label: L('Reason (optional)', 'السبب (اختياري)'),
  type: 'textarea',
  required: false
};
const verified = a => a.emailConfirmed || a.identityVerified;

/* Suspend or reinstate one account. The account is read first, for its current status and version. */
export async function accountStatus(accountId, done) {
  const { value: account, version } = await A.platformAccount(accountId);
  const suspend = account.status === 'Active';
  openForm({
    title: suspend ? L('Suspend the account', 'تعليق الحساب') : L('Reinstate the account', 'إعادة تفعيل الحساب'),
    sub: account.displayName || account.userName,
    intro: suspend
      ? L(
          'Every record is kept. The account is signed out everywhere and cannot sign in, in any parish, until it is reinstated.',
          'تبقى جميع السجلات محفوظة. يُسجَّل خروج الحساب من كل مكان ولا يمكنه الدخول في أي رعية حتى تُعاد تفعيله.'
        )
      : L(
          'The account can sign in again. Its earlier sessions stay ended.',
          'يمكن للحساب الدخول مجدداً. تبقى جلساته السابقة منتهية.'
        ),
    fields: [reasonField],
    label: suspend ? L('Suspend', 'تعليق') : L('Reinstate', 'إعادة التفعيل'),
    confirm: () =>
      suspend
        ? {
            question: L('Are you sure you want to suspend this account?', 'هل أنت متأكد أنك تريد تعليق هذا الحساب؟'),
            yes: L('Yes, suspend', 'نعم، علّق')
          }
        : null,
    save: v =>
      suspend
        ? A.suspendAccount(accountId, version, v.reason)
        : account.status === 'Suspended'
          ? A.reinstateAccount(accountId, version, v.reason)
          : Promise.reject(
              new Error(
                account.status === 'Closed'
                  ? L('This account was deleted for good.', 'حُذف هذا الحساب نهائياً.')
                  : L('This account has not finished registering.', 'لم يُكمل هذا الحساب التسجيل.')
              )
            ),
    done
  });
}

/* Make another account a super admin (it then passes every check, in every parish), or take that away. No reason is asked
   (owner, 2 December 2026); the history and audit keep a default one. */
async function superAdmin(accountId, done) {
  const { value: account, version } = await A.platformAccount(accountId);
  const grant = !account.platformOperator;
  openForm({
    title: grant ? L('Make super admin', 'تعيين مشرفاً عاماً') : L('Remove super admin', 'إزالة المشرف العام'),
    sub: account.displayName || account.userName,
    intro: grant
      ? L(
          'A super admin can do anything in ParishLife, in every parish. They need the authenticator turned on in My account.',
          'يستطيع المشرف العام فعل أي شيء في ParishLife وفي كل رعية. يلزمه تفعيل المصادقة في حسابي.'
        )
      : L(
          'They keep their account and everything they belong to, without the super admin powers.',
          'يحتفظ بحسابه وبكل ما ينتمي إليه، من دون صلاحيات المشرف العام.'
        ),
    fields: [],
    label: grant ? L('Make super admin', 'تعيين مشرفاً عاماً') : L('Remove super admin', 'إزالة المشرف العام'),
    save: () => (grant ? A.makeSuperAdmin(accountId, version) : A.removeSuperAdmin(accountId, version)),
    done
  });
}

/* Reset sign-in for a person who cannot get in: a new password the super admin types and tells them, a new email when the old one is
   lost, and no authenticator when they lost that too. The browser is told the password is a new one, so it never fills in your own. */
async function resetSignIn(accountId, done) {
  const { value: account, version } = await A.platformAccount(accountId);
  openForm({
    title: L('Reset sign-in', 'إعادة ضبط الدخول'),
    sub: account.displayName || account.userName,
    intro: L(
      'For someone who cannot sign in. Only do this once you are sure it is really them. They are signed out everywhere; give them the new password in person or by phone, and ask them to change it in My account.',
      'لمن لا يستطيع الدخول. لا تفعل ذلك إلا بعد التأكد أنه هو فعلاً. يُسجَّل خروجه من كل مكان؛ أعطه كلمة المرور الجديدة شخصياً أو بالهاتف، واطلب منه تغييرها من «حسابي».'
    ),
    fields: [
      {
        name: 'newPassword',
        label: L('New password', 'كلمة المرور الجديدة'),
        type: 'password',
        autoComplete: 'new-password',
        help: L('At least 8 characters.', '٨ أحرف على الأقل.')
      },
      {
        name: 'confirmNewPassword',
        label: L('New password again', 'كلمة المرور الجديدة مرة أخرى'),
        type: 'password',
        autoComplete: 'new-password'
      },
      {
        name: 'newEmail',
        label: L('New email (optional)', 'بريد إلكتروني جديد (اختياري)'),
        type: 'email',
        required: false,
        help: account.email
          ? L(
              `Only if they can no longer use ${account.email}. Leave it empty to keep it.`,
              `فقط إن لم يعد بإمكانه استخدام ${account.email}. اتركه فارغاً لإبقائه.`
            )
          : L('Leave it empty to keep their email.', 'اتركه فارغاً لإبقاء بريده.')
      },
      ...(account.twoFactorEnabled
        ? [
            {
              name: 'removeAuthenticator',
              label: L(
                'Also remove their authenticator (they lost the app or phone)',
                'أزل أيضاً تطبيق المصادقة (فقدوا التطبيق أو الهاتف)'
              ),
              type: 'check'
            }
          ]
        : []),
      reasonField,
      ...proofFields()
    ],
    label: L('Reset sign-in', 'إعادة ضبط الدخول'),
    saved: L('Sign-in reset', 'أُعيد ضبط الدخول'),
    confirm: v => {
      if (v.newPassword !== v.confirmNewPassword)
        throw new Error(L('The two new passwords do not match.', 'كلمتا المرور الجديدتان غير متطابقتين.'));
      return {
        question: L(
          'Are you sure? They will be signed out everywhere and must use the new password.',
          'هل أنت متأكد؟ سيُسجَّل خروجه من كل مكان وعليه استخدام كلمة المرور الجديدة.'
        ),
        yes: L('Yes, reset it', 'نعم، أعد الضبط')
      };
    },
    save: v =>
      A.resetSignIn(
        accountId,
        version,
        v.reason,
        {
          newPassword: v.newPassword,
          newEmail: (v.newEmail || '').trim() || null,
          removeAuthenticator: !!v.removeAuthenticator
        },
        { currentPassword: v.currentPassword || null, currentCode: v.currentCode }
      ),
    done
  });
}

/* Delete a verified account for good (the API's closure), as its owner could in My account. The API refuses one that still holds a church, a ministry
   or an appointment, and says which. */
async function closeAccount(accountId, done) {
  const { value: account, version } = await A.platformAccount(accountId);
  openForm({
    title: L('Delete the account', 'حذف الحساب'),
    sub: account.displayName || account.userName,
    intro: L(
      'Deleting is for good and cannot be undone: they are signed out, can no longer sign in, and their name, email and private notes are erased. What parishes recorded about them stays with those parishes. To stop sign-in for a while, suspend instead.',
      'الحذف نهائي ولا يمكن التراجع عنه: يُسجَّل خروج صاحب الحساب ولا يمكنه الدخول بعدها، ويُمحى اسمه وبريده وملاحظاته الخاصة. ويبقى عند الرعايا ما سجّلته عنه. لوقف الدخول مؤقتاً، علّق الحساب بدلاً من ذلك.'
    ),
    fields: [reasonField, ...proofFields()],
    label: L('Delete the account', 'حذف الحساب'),
    saved: L('Account deleted', 'حُذف الحساب'),
    confirm: () => ({
      question: L(
        'Are you sure you want to delete this account? This cannot be undone.',
        'هل أنت متأكد أنك تريد حذف هذا الحساب؟ لا يمكن التراجع عن ذلك.'
      ),
      yes: L('Yes, delete it', 'نعم، احذفه')
    }),
    save: v =>
      A.closeAccount(accountId, version, v.reason, {
        currentPassword: v.currentPassword || null,
        currentCode: v.currentCode
      }),
    done
  });
}

/* Delete an account that never verified its email: nothing in a parish can refer to it. */
export async function deleteAccount(accountId, done) {
  const { value: account, version } = await A.platformAccount(accountId);
  openForm({
    title: L('Delete the account', 'حذف الحساب'),
    sub: account.displayName || account.userName,
    intro: L(
      'This account never verified its email, so it holds nothing in any parish. It is deleted for good and its email can register again; the record of who deleted it stays.',
      'لم يوثّق هذا الحساب بريده قط، فلا شيء له في أي رعية. يُحذف نهائياً ويمكن لبريده التسجيل من جديد؛ ويبقى سجل من حذفه.'
    ),
    fields: [reasonField],
    label: L('Delete', 'حذف'),
    saved: L('Account deleted', 'حُذف الحساب'),
    confirm: () => ({
      question: L(
        'Are you sure you want to delete this account? This cannot be undone.',
        'هل أنت متأكد أنك تريد حذف هذا الحساب؟ لا يمكن التراجع عن ذلك.'
      ),
      yes: L('Yes, delete', 'نعم، احذف')
    }),
    save: v => A.deleteAccount(accountId, version, v.reason),
    done
  });
}

const ACTIONS = {
  MadeSuperAdmin: ['Made super admin', 'عُيّن مشرفاً عاماً'],
  RemovedSuperAdmin: ['Super admin removed', 'أُزيل المشرف العام'],
  Suspended: ['Suspended', 'عُلّق'],
  Reinstated: ['Reinstated', 'أُعيد تفعيله'],
  Closed: ['Deleted', 'حُذف'],
  SignInReset: ['Sign-in reset', 'أُعيد ضبط الدخول'],
  Deleted: ['Deleted', 'حُذف']
};

function historyDrawer(account, names) {
  const Body = () => {
    const state = useLoad(() => A.accountStatusHistory(account.accountId), []);
    return (
      <>
        <Loading state={state} />
        {state.data && !state.data.length ? <p>{L('No status change yet.', 'لا تغيير في الحالة بعد.')}</p> : null}
        <Rows head={[L('Change', 'التغيير'), L('Details', 'التفاصيل'), '']}>
          {(state.data || []).map(c => (
            <Row
              key={c.id}
              title={`${ACTIONS[c.action] ? L(...ACTIONS[c.action]) : c.action} · ${shortDay(c.at)}`}
              lines={[c.reason, `${L('By', 'بواسطة')}: ${names.get(c.by) || c.by}`]}
            />
          ))}
        </Rows>
      </>
    );
  };
  openDrawer({ title: L('Account status history', 'سجل حالة الحساب'), sub: account.userName, body: <Body /> });
}

/* A check with its date below the name of the check: a tick or shield when done, a warning when not. */
const Mark = ({ on, icon, children, at }) => (
  <span className={'acct-mark ' + (on ? 'is-on' : 'is-off')}>
    <Icon name={on ? icon : 'warn'} size={13} />
    <span>
      {children}
      {on && at ? <small className="acct-date">{shortDay(at)}</small> : null}
    </span>
  </span>
);

const fail = err => toast(L('Could not open', 'تعذّر الفتح'), err.message, 'danger');

function PlatformAccounts() {
  const [filter, setFilter] = useState({ q: '', status: '' });
  const state = useLoad(() => A.platformAccounts(filter), [filter.q, filter.status]);
  const me = session.accountUser?.id;
  const rows = (state.data || [])
    .map(r => r.value)
    // super admins first (the API orders them so too)
    .sort((a, b) => Number(b.platformOperator) - Number(a.platformOperator));
  const names = new Map(rows.map(a => [a.accountId, a.displayName || a.userName]));
  return (
    <Section title={L('Accounts', 'الحسابات')}>
      <form className="acct-filter" onSubmit={e => e.preventDefault()}>
        <input
          className="input"
          type="search"
          value={filter.q}
          onChange={e => setFilter({ ...filter, q: e.target.value })}
          placeholder={L('Search by name, username or email', 'ابحث بالاسم أو اسم المستخدم أو البريد')}
          aria-label={L('Search', 'بحث')}
        />
        <Select
          value={filter.status}
          onChange={e => setFilter({ ...filter, status: e.target.value })}
          aria-label={L('Status', 'الحالة')}
        >
          <option value="">{L('Any status', 'أي حالة')}</option>
          {Object.entries(ACCOUNT_STATUS).map(([k, [label]]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </form>
      <Loading state={state} />
      {state.data && !rows.length ? <p>{L('No account matches.', 'لا حساب مطابق.')}</p> : null}
      {rows.length ? (
        <Table
          id="platform-accounts"
          className="acct-table"
          cols={[
            { label: L('Account', 'الحساب') },
            { label: L('Status', 'الحالة'), cls: 'shrink' },
            { label: L('Checks', 'التحقق') },
            { label: L('Reference', 'المرجع') },
            { label: '', cls: 'shrink' }
          ]}
          rows={rows.map(a => {
            const [label, tone] = ACCOUNT_STATUS[a.status] || [a.status, ''];
            const mine = a.accountId === me;
            const changeable = !a.platformOperator && !mine && ['Active', 'Suspended'].includes(a.status);
            const closable = changeable && verified(a);
            const deletable = !a.platformOperator && !mine && !verified(a) && a.status !== 'Closed';
            return {
              key: a.accountId,
              cls: a.platformOperator ? 'is-operator' : '',
              props: { 'data-account': a.accountId },
              cells: [
                <>
                  <b>{a.displayName || a.userName}</b>
                  {a.platformOperator ? <span className="acct-role">{L('Super admin', 'مشرف عام')}</span> : null}
                  <small className="acct-sub">
                    {a.email || a.userName}
                    {a.email && a.userName && a.userName.toLowerCase() !== a.email.toLowerCase()
                      ? ` · ${a.userName}`
                      : ''}
                  </small>
                  <small className="acct-sub">{`${L('Since', 'منذ')} ${shortDay(a.createdAt)}`}</small>
                </>,
                <Pill label={label} tone={tone} />,
                <span className="acct-checks">
                  <Mark on={verified(a)} icon="check" at={a.verifiedAt}>
                    {verified(a) ? L('Verified', 'موثّق') : L('Not verified', 'غير موثّق')}
                  </Mark>
                  <Mark on={a.twoFactorEnabled} icon="shield" at={a.authenticatorEnabledAt}>
                    {a.twoFactorEnabled ? L('Authenticator', 'المصادقة') : L('No authenticator', 'بلا مصادقة')}
                  </Mark>
                </span>,
                <code className="acct-ref">{a.accountId}</code>,
                <span className="row rows-actions acct-actions">
                  <button className="btn btn-secondary btn-dense" onClick={() => historyDrawer(a, names)}>
                    {L('History', 'السجل')}
                  </button>
                  {!mine && a.status === 'Active' ? (
                    <button
                      className="btn btn-secondary btn-dense"
                      data-super-admin={a.accountId}
                      onClick={() => superAdmin(a.accountId, state.reload).catch(fail)}
                    >
                      {a.platformOperator
                        ? L('Remove super admin', 'إزالة المشرف العام')
                        : L('Make super admin', 'تعيين مشرفاً عاماً')}
                    </button>
                  ) : null}
                  {closable ? (
                    <button
                      className="btn btn-secondary btn-dense"
                      data-account-reset={a.accountId}
                      onClick={() => resetSignIn(a.accountId, state.reload).catch(fail)}
                    >
                      {L('Reset sign-in', 'إعادة ضبط الدخول')}
                    </button>
                  ) : null}
                  {deletable || closable ? (
                    <button
                      className="btn btn-danger btn-dense"
                      data-account-delete={a.accountId}
                      onClick={() => (closable ? closeAccount : deleteAccount)(a.accountId, state.reload).catch(fail)}
                    >
                      {L('Delete', 'حذف')}
                    </button>
                  ) : null}
                  {changeable ? (
                    <button
                      className={'btn btn-dense ' + (a.status === 'Active' ? 'btn-danger' : 'btn-secondary')}
                      data-account-status={a.accountId}
                      onClick={() => accountStatus(a.accountId, state.reload).catch(fail)}
                    >
                      {a.status === 'Active' ? L('Suspend', 'تعليق') : L('Reinstate', 'إعادة التفعيل')}
                    </button>
                  ) : null}
                </span>
              ]
            };
          })}
        />
      ) : null}
      <p className="help acct-note">
        {L(
          'Suspend stops sign-in for a while; Reinstate undoes it. Delete is for good and cannot be undone.',
          'التعليق يوقف الدخول مؤقتاً، وإعادة التفعيل تلغيه. أما الحذف فنهائي ولا يمكن التراجع عنه.'
        )}
      </p>
    </Section>
  );
}

export function Platform({ data }) {
  if (!data.scopes.operator)
    return <p>{L('Only platform operators see the platform lists.', 'لا يرى قوائم المنصة إلا مشغّلو المنصة.')}</p>;
  return <PlatformAccounts />;
}
