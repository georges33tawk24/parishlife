/* Purpose: the operator-kept list of clergy titles and the title given to an account, shown where clergy are appointed (owner,
   2 December 2026: moved out of Platform, next to Appointments). The list starts empty: only titles a super admin types in exist. A
   title is shown with the name and gives no authority. A title is given by the person's username or email (looked up in the
   platform's account list), so there is no account list to scroll.
   Main members: ClergyTitles (the section, for super admins) and clergyTitleForm (give or clear one account's title). */
import * as A from '../../model/modules/administration-api.js';
import { ListSkeleton, toast } from '../../ui/ui.jsx';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, openForm } from './workspace-forms.jsx';

/* Give an account its title, or clear it. account: { accountId, displayName, userName }. */
export async function clergyTitleForm(account, done) {
  const [titles, current] = await Promise.all([A.listClergyTitles(), A.clergyTitleOf(account.accountId)]);
  openForm({
    title: L('Clergy title', 'اللقب الكنسي'),
    sub: account.displayName || account.userName,
    intro: titles.length
      ? L('A title is shown with the name; it gives no authority.', 'يظهر اللقب مع الاسم ولا يمنح أي صلاحية.')
      : L('The title list is empty. Add titles first.', 'قائمة الألقاب فارغة. أضف الألقاب أولاً.'),
    fields: [
      {
        name: 'clergyTitleId',
        label: L('Title', 'اللقب'),
        type: 'select',
        required: false,
        value: current.value.clergyTitleId || '',
        options: [
          ['', L('No title', 'بلا لقب')],
          ...titles.map(({ value: x }) => [x.id, [x.title, x.titleAr].filter(Boolean).join(' / ')])
        ]
      }
    ],
    save: v => A.assignClergyTitle(account.accountId, current.version, v.clergyTitleId || null),
    done
  });
}

/* The account named by its exact username or email, from the platform list (super admins only). */
async function findAccount(text) {
  const wanted = text.trim().toLowerCase();
  const rows = await A.platformAccounts({ q: wanted });
  const hit = rows.find(({ value: a }) => a.userName?.toLowerCase() === wanted || a.email?.toLowerCase() === wanted);
  if (!hit) throw new Error(L('No account has that username or email.', 'لا حساب بهذا الاسم أو البريد.'));
  return hit.value;
}

export function ClergyTitles() {
  const state = useLoad(() => A.listClergyTitles(true), []);
  const edit = row =>
    openForm({
      title: row ? L('Change the title', 'تعديل اللقب') : L('Add a title', 'إضافة لقب'),
      intro: L(
        'Type the title in English, Arabic or both. Neither is filled in from the other.',
        'اكتب اللقب بالإنكليزية أو العربية أو كليهما. لا يُملأ أحدهما من الآخر.'
      ),
      fields: [
        { name: 'title', label: L('Title (English)', 'اللقب (إنكليزي)'), required: false, value: row?.value.title },
        { name: 'titleAr', label: L('Title (Arabic)', 'اللقب (عربي)'), required: false, value: row?.value.titleAr },
        ...(row ? [{ name: 'retired', label: L('Retired', 'متوقف'), type: 'check', value: row.value.retired }] : [])
      ],
      save: v => {
        const body = { title: v.title || null, titleAr: v.titleAr || null, retired: !!v.retired };
        return row ? A.updateClergyTitle(row.value.id, { ...body, version: row.version }) : A.createClergyTitle(body);
      },
      done: state.reload
    });
  const give = () =>
    openForm({
      title: L('Give a clergy title', 'منح لقب كنسي'),
      intro: L(
        'Name the priest or bishop by their username or email.',
        'سمِّ الكاهن أو المطران باسم المستخدم أو البريد.'
      ),
      fields: [{ name: 'account', label: L('Username or email', 'اسم المستخدم أو البريد') }],
      label: L('Next', 'التالي'),
      saved: '',
      save: async v => {
        const account = await findAccount(v.account);
        // the title form opens once this one has closed
        setTimeout(() =>
          clergyTitleForm(account).catch(err => toast(L('Could not open', 'تعذّر الفتح'), err.message, 'danger'))
        );
      }
    });
  return (
    <Section
      title={L('Clergy titles', 'الألقاب الكنسية')}
      actions={
        <>
          <button className="btn btn-secondary btn-dense" data-give-clergy-title="" onClick={give}>
            {L('Give a title', 'منح لقب')}
          </button>
          <button className="btn btn-secondary btn-dense" data-new-clergy-title="" onClick={() => edit(null)}>
            {L('Add a title', 'إضافة لقب')}
          </button>
        </>
      }
    >
      {state.error ? <p className="alert alert-danger">{state.error}</p> : !state.data ? <ListSkeleton /> : null}
      {state.data && !state.data.length ? (
        <p>
          {L(
            'No title yet. The list holds only the titles you add.',
            'لا لقب بعد. لا تضم القائمة إلا الألقاب التي تضيفها.'
          )}
        </p>
      ) : null}
      {state.data?.length ? (
        <Rows head={[L('Title', 'اللقب'), L('Details', 'التفاصيل'), '']}>
          {state.data.map(row => (
            <Row
              key={row.value.id}
              data-clergy-title-row={row.value.id}
              title={[row.value.title, row.value.titleAr].filter(Boolean).join(' / ')}
              lines={[row.value.retired ? L('Retired', 'متوقف') : L('In use', 'مستخدم')]}
              actions={
                <button className="btn btn-secondary btn-dense" onClick={() => edit(row)}>
                  {L('Change', 'تعديل')}
                </button>
              }
            />
          ))}
        </Rows>
      ) : null}
    </Section>
  );
}
