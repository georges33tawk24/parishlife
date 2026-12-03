/* Purpose: the Billing tab of the workspace (owner, 2 December 2026: office access moved to Appointments; billing only, simpler).
   Top: plans and coverage (published plans; a super admin publishes one with module checkboxes, the decimal places following the
   currency). Then every church in reach (every church for a super admin), searchable, to monitor billing; choosing one shows its
   modules in force, invoices and cash, free coverage (super admin) and who pays, with transfers between parish and archdiocese.
   Routes: GET/POST /api/plans, parishes/{id}/billing/coverage, .../billing/free-coverage, .../billing/invoices, payer-schedule,
   payer-transfers (the direction sent is ToArchdiocese or ToParish, away from whoever pays now).
   The API has no list of a parish's invoices; an invoice is opened by the reference it was created with.
   Main member: AccessAndBilling. */
import { useMemo, useState } from 'react';
import { Pill, toast, openDrawer } from '../../ui/ui.jsx';
import { DrawerForm } from '../../ui/forms.jsx';
import { Select } from '../../ui/components.jsx';
import { session } from '../../model/api.js';
import * as A from '../../model/modules/administration-api.js';
import { useLoad } from './use-load.js';
import { L, Row, Rows, Section, ReferenceBox, Fields, openForm, startOfDay, shortDay } from './workspace-forms.jsx';

const money = m => (m ? `${m.amount} ${m.currency}` : '—');
const MODULES = [
  ['office', L('Office', 'المكتب')],
  ['requests', L('Requests', 'الطلبات')],
  ['sacraments', L('Sacraments', 'الأسرار')],
  ['ministries', L('Ministries', 'الأخويات')],
  ['facilities', L('Facilities', 'المرافق')],
  ['finance', L('Finance', 'المالية')]
];
const moduleName = key => (key === 'core' ? L('Core', 'الأساس') : (MODULES.find(([k]) => k === key) || [key, key])[1]);
const modulesText = list => (list || []).map(moduleName).join(', ');
const DIRECTION = {
  ToArchdiocese: L('To the archdiocese', 'إلى الأبرشية'),
  ToParish: L('To the parish', 'إلى الرعية')
};
const TRANSFER = {
  AwaitingParish: L('Awaiting the parish', 'بانتظار الرعية'),
  AwaitingArchdiocese: L('Awaiting the archdiocese', 'بانتظار الأبرشية'),
  Accepted: L('Accepted', 'مقبول'),
  Declined: L('Declined', 'مرفوض'),
  Cancelled: L('Cancelled', 'ملغى'),
  Expired: L('Expired', 'منتهٍ')
};
const PARISH_STATUS = {
  PendingVerification: [L('Pending verification', 'بانتظار التوثيق'), 'warning'],
  Verified: [L('Verified', 'موثّقة'), 'success'],
  Suspended: [L('Suspended', 'معلّقة'), 'danger'],
  Closed: [L('Closed', 'مقفلة'), '']
};
const today = () => new Date().toISOString().slice(0, 10);

/* Publishing a plan: name, currency (its decimal places follow), price with a grey example, term, modules as checkboxes. */
function PlanForm({ done }) {
  const [currency, setCurrency] = useState(A.PLAN_CURRENCIES[0][0]);
  const example = (A.PLAN_CURRENCIES.find(([c]) => c === currency) || A.PLAN_CURRENCIES[0])[1];
  return (
    <DrawerForm
      saved={L('Plan published', 'نُشرت الباقة')}
      done={done}
      save={async (v, form) => {
        const modules = ['core', ...new FormData(form).getAll('module')];
        if (modules.length < 2) throw new Error(L('Tick at least one module.', 'اختر وحدة واحدة على الأقل.'));
        return A.publishPlan({
          name: v.name,
          amount: Number(v.amount),
          currency,
          termMonths: Number(v.termMonths),
          modules
        });
      }}
    >
      <Fields fields={[{ name: 'name', label: L('Name', 'الاسم') }]} />
      <label className="formrow">
        <span className="label">{L('Currency', 'العملة')}</span>
        <Select name="currency" value={currency} onChange={e => setCurrency(e.target.value)} data-plan-currency="">
          {A.PLAN_CURRENCIES.map(([c]) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </label>
      <label className="formrow">
        <span className="label">{L('Price', 'السعر')}</span>
        <input
          className="input"
          name="amount"
          type="number"
          min="0"
          step={currency === 'LBP' ? '1' : '0.01'}
          placeholder={example}
          required
          dir="ltr"
          data-plan-price=""
        />
        <span className="help">{L('For example', 'مثلاً') + ' ' + example + ' ' + currency}</span>
      </label>
      <Fields
        fields={[{ name: 'termMonths', label: L('Term in months', 'المدة بالأشهر'), type: 'number', value: 12 }]}
      />
      <fieldset className="formrow" data-plan-modules="">
        <legend className="label">{L('Modules', 'الوحدات')}</legend>
        <label className="check">
          <input type="checkbox" checked disabled readOnly />
          {L('Core (always included)', 'الأساس (مشمول دائماً)')}
        </label>
        {MODULES.map(([key, label]) => (
          <label key={key} className="check">
            <input type="checkbox" name="module" value={key} defaultChecked />
            {label}
          </label>
        ))}
      </fieldset>
    </DrawerForm>
  );
}

function Plans({ plans, operator, reload }) {
  const publish = () => openDrawer({ title: L('Publish a plan', 'نشر باقة'), body: <PlanForm done={reload} /> });
  return (
    <Section
      title={L('Plans and coverage', 'الباقات والتغطية')}
      actions={
        operator ? (
          <button className="btn btn-secondary btn-dense" data-plan-publish="" onClick={publish}>
            {L('Publish a plan', 'نشر باقة')}
          </button>
        ) : null
      }
    >
      <Rows head={[L('Plan', 'الباقة'), L('Details', 'التفاصيل'), '']}>
        {plans.map(p => (
          <Row
            key={p.id}
            title={p.name}
            lines={[`${money(p.price)} · ${p.termMonths} ${L('months', 'أشهر')}`, modulesText(p.modules)]}
          />
        ))}
      </Rows>
      {!plans.length ? <p>{L('No plan has been published.', 'لم تُنشر باقة.')}</p> : null}
    </Section>
  );
}

function Billing({ parish, archdioceses, operator, plans }) {
  // A billing account is the parish itself or an archdiocese: show its name, with the reference only as a fallback.
  const payerName = id =>
    id === parish.id ? parish.name : archdioceses.find(a => a.id === id)?.name || `${L('Account', 'الحساب')} ${id}`;
  const { data, error, reload } = useLoad(async () => {
    const [coverage, schedule, transfers] = await Promise.all([
      A.orEmpty(A.parishCoverage(parish.id)),
      A.orEmpty(A.payerSchedule(parish.id), null),
      A.orEmpty(A.listPayerTransfers(parish.id))
    ]);
    return { coverage, schedule, transfers };
  }, [parish.id]);
  /* Free coverage: every module ticked by default; core is always included. */
  const grantFree = () =>
    openForm({
      title: L('Grant free coverage', 'منح تغطية مجانية'),
      sub: parish.name,
      intro: L(
        'Free of charge: no invoice, receipt or payment. It is recorded with your name and reason, and cannot overlap other coverage.',
        'مجاناً: بلا فاتورة أو إيصال أو دفع. تُسجَّل باسمك وسببك، ولا يمكن أن تتداخل مع تغطية أخرى.'
      ),
      fields: [
        ...MODULES.map(([name, label]) => ({ name: 'module-' + name, label, type: 'check', value: true })),
        { name: 'startsAt', label: L('Starts', 'تبدأ'), type: 'date', value: today() },
        {
          name: 'endsAt',
          label: L('Ends (optional, empty = no end)', 'تنتهي (اختياري، فارغ = بلا نهاية)'),
          type: 'date',
          required: false
        },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }
      ],
      save: v =>
        A.grantFreeCoverage(parish.id, {
          modules: MODULES.map(([name]) => name).filter(name => v['module-' + name]),
          startsAt: startOfDay(v.startsAt),
          endsAt: startOfDay(v.endsAt),
          reason: v.reason
        }),
      done: reload
    });
  const newInvoice = () =>
    openForm({
      title: L('Create an invoice', 'إنشاء فاتورة'),
      sub: parish.name,
      fields: [
        {
          name: 'planId',
          label: L('Plan', 'الباقة'),
          type: 'select',
          options: plans.map(p => [p.id, `${p.name} · ${money(p.price)} · ${p.termMonths} ${L('months', 'أشهر')}`])
        },
        { name: 'startsAt', label: L('Coverage starts', 'تبدأ التغطية'), type: 'date', value: today() }
      ],
      save: async v => {
        const inv = await A.createInvoice(parish.id, { planId: v.planId, startsAt: startOfDay(v.startsAt) });
        toast(L('Invoice created', 'أُنشئت الفاتورة'), `${L('Reference', 'المرجع')}: ${inv.id}`, 'success');
      },
      done: reload
    });
  const openInvoice = async id => {
    const s = await A.getInvoice(parish.id, id);
    const inv = s.invoice.value;
    openForm({
      title: `${inv.planName} · ${inv.status}`,
      intro: `${L('Total', 'المجموع')} ${money(inv.total)} · ${L('paid', 'مدفوع')} ${inv.paid} · ${L('coverage', 'التغطية')} ${shortDay(inv.startsAt)} → ${shortDay(inv.endsAt)} · ${s.activationStatus}. ${s.receipts.length} ${L('cash receipts', 'إيصالات نقدية')}.`,
      label: L('Record cash received', 'تسجيل نقد مستلم'),
      fields: [
        { name: 'amount', label: L('Amount', 'المبلغ'), type: 'number', step: 'any' },
        { name: 'receivedAt', label: L('Received on', 'تاريخ الاستلام'), type: 'date', value: today() },
        { name: 'payerName', label: L('Paid by', 'دافع المبلغ') },
        { name: 'collectedBy', label: L('Collected by', 'جامع المبلغ') },
        { name: 'receiptReference', label: L('Receipt number', 'رقم الإيصال') }
      ],
      save: v =>
        A.recordCash(parish.id, id, {
          version: s.invoice.version,
          amount: Number(v.amount),
          currency: inv.total.currency,
          receivedAt: startOfDay(v.receivedAt),
          payerName: v.payerName,
          collectedBy: v.collectedBy,
          receiptReference: v.receiptReference
        }),
      done: reload
    });
  };
  /* A payer change moves billing away from whoever pays now; either side may propose it, the other side answers. */
  const current = data?.schedule?.currentAccountId || parish.id;
  const direction = A.payerDirection(current, parish.id);
  const offer = side => {
    const toArchdiocese = direction === 'ToArchdiocese';
    const choices = [
      ...archdioceses.map(a => [a.id, a.name]),
      ...(parish.jurisdictionArchdioceseId && !archdioceses.some(a => a.id === parish.jurisdictionArchdioceseId)
        ? [[parish.jurisdictionArchdioceseId, parish.jurisdictionArchdioceseName || L('Its archdiocese', 'أبرشيتها')]]
        : [])
    ];
    if (toArchdiocese && !choices.length)
      return toast(L('No archdiocese in reach', 'لا أبرشية في النطاق'), '', 'warning');
    openForm({
      title:
        side === 'parish'
          ? toArchdiocese
            ? L('Hand billing to an archdiocese', 'تسليم الفوترة إلى أبرشية')
            : L('Take billing back to the parish', 'استعادة الفوترة إلى الرعية')
          : toArchdiocese
            ? L('Take over this parish’s billing', 'تولّي فوترة الرعية')
            : L('Return billing to the parish', 'إعادة الفوترة إلى الرعية'),
      sub: parish.name,
      intro: L(
        'The other side must accept. Coverage already paid stays as it is; the change applies from the date below.',
        'على الطرف الآخر أن يقبل. تبقى التغطية المدفوعة كما هي؛ ويسري التغيير من التاريخ أدناه.'
      ),
      fields: [
        ...(toArchdiocese
          ? [
              {
                name: 'archdioceseId',
                label: L('Archdiocese', 'الأبرشية'),
                type: 'select',
                options: choices,
                value: parish.jurisdictionArchdioceseId || choices[0][0]
              }
            ]
          : []),
        { name: 'effectiveFrom', label: L('Effective from', 'ابتداءً من'), type: 'date' },
        { name: 'acceptBy', label: L('Other side must answer by', 'على الطرف الآخر الردّ قبل'), type: 'date' },
        { name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }
      ],
      save: v => {
        const archdioceseId = toArchdiocese ? v.archdioceseId : current;
        const body = {
          direction,
          effectiveFrom: startOfDay(v.effectiveFrom),
          acceptBy: startOfDay(v.acceptBy),
          reason: v.reason
        };
        return side === 'parish'
          ? A.proposeTransferToArchdiocese(parish.id, archdioceseId, body)
          : A.proposeTransferToParish(archdioceseId, parish.id, body);
      },
      done: reload
    });
  };
  const decide = t =>
    openForm({
      title: L('Answer the payer change', 'الردّ على تغيير الدافع'),
      intro: `${DIRECTION[t.direction] || t.direction} · ${TRANSFER[t.status] || t.status} · ${t.reason}`,
      fields: [
        {
          name: 'accept',
          label: L('Decision', 'القرار'),
          type: 'select',
          options: [
            ['true', L('Accept', 'قبول')],
            ['false', L('Decline', 'رفض')]
          ]
        },
        { name: 'reason', label: L('Reason (optional)', 'السبب (اختياري)'), required: false }
      ],
      save: async v => {
        const fresh = await A.getPayerTransfer(parish.id, t.id);
        return A.decideTransfer(parish.id, t.id, {
          version: fresh.version,
          accept: v.accept === 'true',
          reason: v.reason || null
        });
      },
      done: reload
    });
  const cancel = t =>
    openForm({
      title: L('Cancel the payer change', 'إلغاء تغيير الدافع'),
      fields: [{ name: 'reason', label: L('Reason', 'السبب'), type: 'textarea' }],
      save: async v =>
        A.cancelTransfer(parish.id, t.id, {
          version: (await A.getPayerTransfer(parish.id, t.id)).version,
          reason: v.reason
        }),
      done: reload
    });
  return (
    <div data-billing-for={parish.id}>
      {error ? <p className="alert alert-danger">{error}</p> : null}
      <Section
        title={L('Billing', 'الفوترة') + ' · ' + parish.name}
        actions={
          <>
            <button
              className="btn btn-primary btn-dense"
              data-invoice-new=""
              disabled={!plans.length}
              onClick={newInvoice}
            >
              {L('Create invoice', 'إنشاء فاتورة')}
            </button>{' '}
            {operator ? (
              <button className="btn btn-secondary btn-dense" data-free-coverage="" onClick={grantFree}>
                {L('Grant free coverage', 'منح تغطية مجانية')}
              </button>
            ) : null}
          </>
        }
      >
        {data ? (
          <>
            <h3>{L('Modules in force', 'الوحدات السارية')}</h3>
            {data.coverage.length ? (
              <Rows head={[L('Coverage', 'التغطية'), L('Details', 'التفاصيل'), '']}>
                {data.coverage.map(c => (
                  <Row
                    key={c.id}
                    title={modulesText(c.modules)}
                    lines={[
                      `${shortDay(c.startsAt)} → ${
                        String(c.endsAt).startsWith('9999') ? L('no end', 'بلا نهاية') : shortDay(c.endsAt)
                      }`,
                      c.complimentary
                        ? `${L('Free (granted by a ParishLife administrator)', 'مجانية (منحها مشرف ParishLife)')}${
                            c.grantReason ? ' · ' + c.grantReason : ''
                          }`
                        : `${L('Invoice', 'الفاتورة')}: ${c.invoiceId}`
                    ]}
                  />
                ))}
              </Rows>
            ) : (
              <p>{L('No coverage recorded for this parish.', 'لا تغطية مسجّلة لهذه الرعية.')}</p>
            )}
            <ReferenceBox label={L('Open an invoice by reference', 'فتح فاتورة بمرجعها')} onOpen={openInvoice} />
          </>
        ) : null}
      </Section>
      <Section
        title={L('Who pays', 'من يدفع')}
        actions={
          <>
            <button className="btn btn-secondary btn-dense" data-payer-parish="" onClick={() => offer('parish')}>
              {direction === 'ToArchdiocese'
                ? L('Hand to archdiocese', 'تسليم إلى أبرشية')
                : L('Take back to the parish', 'استعادة إلى الرعية')}
            </button>{' '}
            <button
              className="btn btn-secondary btn-dense"
              data-payer-archdiocese=""
              onClick={() => offer('archdiocese')}
            >
              {direction === 'ToArchdiocese'
                ? L('Archdiocese takes over', 'الأبرشية تتولّى')
                : L('Archdiocese returns it', 'الأبرشية تعيدها')}
            </button>
          </>
        }
      >
        {data?.schedule ? (
          <>
            <p>
              {L('Pays now', 'يدفع الآن')}: <b>{payerName(data.schedule.currentAccountId)}</b>
            </p>
            {data.schedule.periods.length ? (
              <Rows head={[L('From', 'من'), L('Payer', 'الدافع'), '']}>
                {data.schedule.periods.map((p, i) => (
                  <Row key={i} title={shortDay(p.effectiveFrom)} lines={[payerName(p.billingAccountId)]} />
                ))}
              </Rows>
            ) : null}
          </>
        ) : (
          <p>{L('The payer schedule is not available to this account.', 'جدول الدافع غير متاح لهذا الحساب.')}</p>
        )}
        {data?.transfers?.length ? (
          <Rows head={[L('Change', 'التغيير'), L('Details', 'التفاصيل'), '']}>
            {data.transfers.map(t => (
              <Row
                key={t.id}
                data-transfer={t.id}
                title={
                  <>
                    {DIRECTION[t.direction] || t.direction} <Pill label={TRANSFER[t.status] || t.status} />
                  </>
                }
                lines={[
                  `${L('Effective', 'سريان')} ${shortDay(t.effectiveFrom)} · ${L('answer by', 'الردّ قبل')} ${shortDay(t.acceptBy)}`,
                  t.reason,
                  t.decisionReason
                ]}
                actions={
                  String(t.status).startsWith('Awaiting') ? (
                    <>
                      <button className="btn btn-primary btn-dense" onClick={() => decide(t)}>
                        {L('Answer', 'ردّ')}
                      </button>
                      <button className="btn btn-secondary btn-dense" onClick={() => cancel(t)}>
                        {L('Cancel', 'إلغاء')}
                      </button>
                    </>
                  ) : null
                }
              />
            ))}
          </Rows>
        ) : null}
      </Section>
    </div>
  );
}

/* Every church in reach (all of them for a super admin), searchable by name or place; choosing one shows its billing. */
function Churches({ churches, selected, onSelect }) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    return churches.filter(
      p => !text || `${p.name} ${p.locality || ''} ${p.jurisdictionArchdioceseName || ''}`.toLowerCase().includes(text)
    );
  }, [churches, q]);
  return (
    <Section title={L('Churches', 'الكنائس')}>
      <div className="toolbar ws-bar">
        <input
          className="input"
          type="search"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={L('Search by name or place', 'ابحث بالاسم أو المكان')}
          aria-label={L('Search churches', 'ابحث في الكنائس')}
          data-billing-search=""
        />
        <span className="help">
          {shown.length} / {churches.length}
        </span>
      </div>
      <div data-billing-churches="">
        <Rows head={[L('Church', 'الكنيسة'), L('Details', 'التفاصيل'), '']}>
          {shown.map(p => (
            <Row
              key={p.id}
              aria-current={p.id === selected ? 'true' : undefined}
              data-billing-church={p.id}
              title={
                <>
                  {p.name}{' '}
                  {PARISH_STATUS[p.status] ? (
                    <Pill label={PARISH_STATUS[p.status][0]} tone={PARISH_STATUS[p.status][1]} />
                  ) : null}
                </>
              }
              lines={[p.locality, p.jurisdictionArchdioceseName]}
              actions={
                <button
                  className={'btn btn-dense ' + (p.id === selected ? 'btn-primary' : 'btn-secondary')}
                  onClick={() => onSelect(p.id)}
                >
                  {L('Billing', 'الفوترة')}
                </button>
              }
            />
          ))}
        </Rows>
      </div>
      {!shown.length ? <p>{L('No church matches.', 'لا كنيسة مطابقة.')}</p> : null}
    </Section>
  );
}

/* It opens on the church named in its address (#/workspace/access/<id>: the setup checklist, Parish settings), else the church
   being worked in, else none until one is chosen (owner, 30 November 2026: the checklist opened another church's billing). */
export function AccessAndBilling({ data, parishId = '' }) {
  const operator = !!data.scopes.operator;
  const loaded = useLoad(async () => {
    const [plans, churches] = await Promise.all([
      A.listPlans(),
      operator ? A.platformParishes().catch(() => data.parishes) : Promise.resolve(data.parishes)
    ]);
    return { plans, churches };
  }, [operator, data]);
  const churches = loaded.data?.churches || data.parishes;
  const known = x => (churches.some(p => p.id === x) ? x : '');
  const [chosen, setChosen] = useState('');
  const id = chosen || known(parishId) || known(session.parishId) || '';
  const parish = churches.find(p => p.id === id);
  return (
    <>
      {loaded.error ? <p className="alert alert-danger">{loaded.error}</p> : null}
      <Plans plans={loaded.data?.plans || []} operator={operator} reload={loaded.reload} />
      {churches.length ? (
        <Churches churches={churches} selected={id} onSelect={setChosen} />
      ) : (
        <p>
          {L(
            'No parish in reach. Open one by its reference in Organizations.',
            'لا رعية في النطاق. افتح واحدة بمرجعها في المؤسسات.'
          )}
        </p>
      )}
      {parish ? (
        <Billing
          key={parish.id}
          parish={parish}
          archdioceses={data.archdioceses}
          operator={operator}
          plans={loaded.data?.plans || []}
        />
      ) : churches.length ? (
        <p className="help">{L('Choose a church to see its billing.', 'اختر كنيسة لترى فوترتها.')}</p>
      ) : null}
    </>
  );
}
