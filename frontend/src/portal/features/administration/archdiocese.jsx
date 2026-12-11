/* Purpose: the Archdiocese page: what a bishop sets for all his parishes. Calendar (archdiocese-calendar.jsx: the liturgical
   calendar versions and who may prepare them), Checklists (archdiocese-checklists.jsx: what each sacrament needs) and Billing
   (who acts for the archdiocese when a parish's payer changes, and the changes waiting for that person).
   Open to the bishop, to a super admin in his place, and, for their own part only, to a calendar delegate or the billing
   representative he named. Address: #/archdiocese/<calendar | checklists | billing>/<archdiocese>.
   Main member: ArchdiocesePage. */
import { useState } from 'react';
import { PageHead, Empty, ListSkeleton, Pill } from '../../ui/ui.jsx';
import { Select } from '../../ui/components.jsx';
import { session } from '../../model/api.js';
import { go } from '../../model/store.js';
import * as A from '../../model/modules/administration-api.js';
import * as D from '../../model/modules/archdiocese.js';
import { fmtDate } from '../../../lib/i18n.js';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, openForm, shortDay } from './workspace-forms.jsx';
import { AccountSearch, pickedAccount } from './appointment-fields.jsx';
import { CalendarSection } from './archdiocese-calendar.jsx';
import { ChecklistSection } from './archdiocese-checklists.jsx';

/* The archdioceses this account may open here, each with what it may do there. */
async function loadReach() {
  const scopes = await A.myScopes();
  const reach = new Map();
  const add = (id, name, part) => reach.set(id, { id, name, ...reach.get(id), ...part });
  if (scopes.operator)
    for (const a of await A.platformArchdioceses()) if (a.verified) add(a.id, a.name, { bishop: true });
  for (const a of scopes.archdioceses) if (a.kinds.includes('Bishop')) add(a.id, a.name, { bishop: true });
  await D.loadDuties();
  for (const d of session.archDuties)
    add(d.archdioceseId, d.name, { delegate: d.calendarDelegate, representative: d.billingRepresentative });
  return [...reach.values()].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}

const TABS = a => [
  ...(a.bishop || a.delegate ? [['calendar', L('Liturgical calendar', 'الروزنامة الطقسية')]] : []),
  ...(a.bishop ? [['checklists', L('Sacrament checklists', 'لوائح الأسرار')]] : []),
  ...(a.bishop || a.representative ? [['billing', L('Billing representative', 'ممثّل الفوترة')]] : [])
];

export function ArchdiocesePage({ params: [tab = '', id = ''] = [] }) {
  const reach = useLoad(loadReach, []);
  const list = reach.data || [];
  const here = list.find(a => a.id === id) || list[0];
  const tabs = here ? TABS(here) : [];
  const on = tabs.find(([slug]) => slug === tab)?.[0] || tabs[0]?.[0];
  const open = (slug, a) => go(`archdiocese/${slug}/${a}`);
  return (
    <>
      <PageHead
        title={here?.name || L('Archdiocese', 'الأبرشية')}
        sub={L('What the archdiocese sets for all its parishes.', 'ما تحدّده الأبرشية لجميع رعاياها.')}
      />
      <div data-workspace="" data-archdiocese-page="">
        {reach.error ? <p className="alert alert-danger">{reach.error}</p> : null}
        {reach.loading && !reach.data ? <ListSkeleton /> : null}
        {reach.data && !here ? (
          <Empty
            glyph="shield"
            title={L('No archdiocese to manage', 'لا أبرشية لإدارتها')}
            body={L('This page is for the bishop, and for the people he names.', 'هذه الصفحة للمطران ولمن يسمّيهم.')}
          />
        ) : null}
        {list.length > 1 ? (
          <div className="toolbar u-mx-0 u-mb-16">
            <label htmlFor="arch-pick">{L('Archdiocese', 'الأبرشية')}</label>
            <Select id="arch-pick" value={here.id} onChange={ev => open(on, ev.target.value)}>
              {list.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {tabs.length > 1 ? (
          <div className="seg arch-tabs" role="group" aria-label={L('Section', 'القسم')}>
            {tabs.map(([slug, label]) => (
              <button
                key={slug}
                type="button"
                aria-pressed={slug === on}
                data-arch-tab={slug}
                onClick={() => open(slug, here.id)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {on === 'calendar' ? <CalendarSection key={here.id} archdiocese={here} /> : null}
        {on === 'checklists' ? <ChecklistSection key={here.id} archdiocese={here} /> : null}
        {on === 'billing' ? <BillingRepresentative key={here.id} archdiocese={here} /> : null}
      </div>
    </>
  );
}

function BillingRepresentative({ archdiocese }) {
  const { data, error, reload } = useLoad(async () => {
    const [current, waiting] = await Promise.all([
      D.getRepresentative(archdiocese.id),
      D.waitingTransfers(archdiocese.id)
    ]);
    return { current, waiting };
  }, [archdiocese.id]);
  const [busy, setBusy] = useState(false);
  const name = () =>
    openForm({
      title: L('Name the billing representative', 'تسمية ممثّل الفوترة'),
      sub: archdiocese.name,
      intro: L(
        'They answer for the archdiocese when a parish wants to change who pays. They need a verified account that signs in with an authenticator.',
        'يجيب باسم الأبرشية عندما تريد رعية تغيير من يدفع. يلزمه حساب موثّق يدخل بتطبيق المصادقة.'
      ),
      fields: [{ name: 'who', type: 'node', node: <AccountSearch archdioceseId={archdiocese.id} /> }],
      save: v => D.setRepresentative(archdiocese.id, data.current.version, pickedAccount(v)),
      done: reload
    });
  const answer = async t => {
    setBusy(true);
    const fresh = await A.getPayerTransfer(t.parishId, t.id).catch(() => null);
    setBusy(false);
    if (!fresh) return reload();
    openForm({
      title: L('Answer the billing change', 'الردّ على تغيير الفوترة'),
      sub: t.parishName,
      intro: `${directionText(t)} ${L('From', 'ابتداءً من')} ${shortDay(t.effectiveFrom)}. ${t.reason || ''}`,
      fields: [
        {
          name: 'accept',
          label: L('Your answer', 'جوابك'),
          type: 'choice',
          options: [
            ['true', L('Accept', 'قبول')],
            ['false', L('Decline', 'رفض')]
          ]
        },
        { name: 'reason', label: L('Reason (optional)', 'السبب (اختياري)'), required: false }
      ],
      save: v =>
        A.decideTransfer(t.parishId, t.id, {
          version: fresh.version,
          accept: v.accept === 'true',
          reason: v.reason || null
        }),
      done: reload
    });
  };
  if (error) return <p className="alert alert-danger">{error}</p>;
  if (!data) return <ListSkeleton />;
  const mine = data.current.accountId === session.accountUser?.id;
  return (
    <>
      <Section
        title={L('Billing representative', 'ممثّل الفوترة')}
        actions={
          archdiocese.bishop ? (
            <button type="button" className="btn btn-primary btn-dense" data-rep-set="" onClick={name}>
              {data.current.named ? L('Change', 'تغيير') : L('Name someone', 'تسمية شخص')}
            </button>
          ) : null
        }
      >
        <p data-rep={data.current.named ? 'named' : 'default'}>
          <b>{data.current.displayName || L('Unknown account', 'حساب غير معروف')}</b>{' '}
          {mine ? <Pill label={L('You', 'أنت')} tone="info" /> : null}
        </p>
        <p className="help">
          {data.current.named
            ? L(
                'Answers for the archdiocese when a parish wants to change who pays for ParishLife.',
                'يجيب باسم الأبرشية عندما تريد رعية تغيير من يدفع لـParishLife.'
              )
            : L(
                'Nobody is named yet, so the account that registered the archdiocese answers for it.',
                'لم يُسمَّ أحد بعد، لذا يجيب عنها الحساب الذي سجّل الأبرشية.'
              )}
        </p>
      </Section>
      {data.waiting ? (
        <Section title={L('Billing changes to answer', 'تغييرات فوترة بانتظار الردّ')}>
          <Rows
            head={[L('Parish', 'الرعية'), L('Details', 'التفاصيل'), '']}
            empty={L('Nothing is waiting.', 'لا شيء بالانتظار.')}
          >
            {data.waiting.map(t => (
              <Row
                key={t.id}
                data-waiting={t.id}
                title={t.parishName}
                lines={[
                  directionText(t),
                  `${L('From', 'ابتداءً من')} ${fmtDate(t.effectiveFrom)} · ${L('answer by', 'الردّ قبل')} ${fmtDate(t.acceptBy)}`,
                  t.reason
                ]}
                actions={
                  t.status === 'AwaitingArchdiocese' ? (
                    <button className="btn btn-primary btn-dense" disabled={busy} onClick={() => answer(t)}>
                      {L('Answer', 'ردّ')}
                    </button>
                  ) : (
                    <Pill label={L('Waiting for the parish', 'بانتظار الرعية')} tone="warning" />
                  )
                }
              />
            ))}
          </Rows>
        </Section>
      ) : null}
    </>
  );
}

const directionText = t =>
  t.direction === 'ToArchdiocese'
    ? L('The archdiocese would pay for the parish.', 'تدفع الأبرشية عن الرعية.')
    : L('The parish would pay for itself.', 'تدفع الرعية عن نفسها.');
