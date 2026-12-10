/* The record editor: one definition per kind of record (its fields, how they are checked and
   saved) and the drawers that create, edit and delete any of them, plus the actions button on each
   row. */
import { Fragment } from 'react';
import { Select } from '../ui/components.jsx';
import { CheckList, checkedValues } from '../ui/check-list.jsx';
import { htmlAttrs, nodesOr, paint } from '../ui/html.js';
import { t } from '../../lib/i18n.js';
import { bus, S, go, me } from '../model/store.js';
import { Icon, toast, openDrawer, closeOverlays, openMenu } from '../ui/ui.jsx';
import * as C from '../ui/components.jsx';
import * as D from '../model/data.js';
import { cannotDelete, confirmAction, need } from './dialogs.jsx';
import { hydrate, pendingRoutes, persist } from '../model/persist.js';
import { withdrawMusic } from '../model/modules/calendar.js';
import { householdCandidates } from '../model/modules/people-workflows.js';
import { PeopleSearch, selectedIds } from './people-search.jsx';
import { RELS } from '../features/records/people-dialogs.jsx';
import { eligibleEvents, eventById } from '../model/event-workflows.js';
import { MeetingScheduleField, readSchedule, scheduleProblem } from '../features/parish-life/meeting-schedule.jsx';
import { todayIso } from '../../lib/dates.js';

const L = (en, ar) => t(en, ar);

const refresh = () => bus.refresh();

const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

/* the values volunteers already hold for a list field (skills, training…), offered as tick boxes */
const used = key => [...new Set(D.VOLUNTEERS.flatMap(v => v[key] || []).filter(Boolean))];
/* the usual times a volunteer can serve; stored as before ('Sun AM'), shown in the reader's language */
const AVAILABILITY = [
  ['Sun AM', 'Sunday morning', 'الأحد صباحاً'],
  ['Sun PM', 'Sunday evening', 'الأحد مساءً'],
  ['Sat AM', 'Saturday morning', 'السبت صباحاً'],
  ['Sat PM', 'Saturday evening', 'السبت مساءً'],
  ['Weekday AM', 'Weekday mornings', 'صباح أيام الأسبوع'],
  ['Weekday PM', 'Weekday evenings', 'مساء أيام الأسبوع']
];
const availabilityLabel = v => {
  const known = AVAILABILITY.find(([k]) => k === v);
  return [v, known ? L(known[1], known[2]) : v];
};

/* option lists read the data when the form opens, so a room added a minute ago is offered */
const people = () => D.PEOPLE.map(p => [p.id, p.lat, p.ar]);

const venues = () => D.VENUES.map(v => [v.id, v.name, v.ar]);

const funds = () => D.FUNDS.map(f => [f.id, f.name, f.ar]);

const groupsOrNone = () => [['', 'None', 'بلا'], ...D.GROUPS.map(g => [g.id, g.name, g.ar])];

const yesNo = () => [
  ['yes', 'Yes', 'نعم'],
  ['no', 'No', 'لا']
];

const bool = {
  get: k => x => (x[k] ? 'yes' : 'no'),
  set: k => (x, v) => {
    x[k] = v === 'yes';
  }
};

/* A bilingual name: English first, Arabic second. */
const pair = (k, ak, en, enAr, ar, arAr, { req = true, full = false } = {}) => [
  { k, label: L(en, enAr), req, full },
  { k: ak, label: L(ar, arAr), dir: 'rtl', ar: true, fallback: k, full, opt: true }
];

export const FIELD_TYPES = {
  text: ['Text', 'نص'],
  choice: ['Choice', 'اختيار'],
  person: ['Person', 'شخص'],
  date: ['Date', 'تاريخ'],
  file: ['File', 'ملف']
};

/* who headed a household before its form changed it, so the save can re-anchor relationships */
const priorHead = new WeakMap();

const HEAD_INVERSE = {
  spouse: 'spouse',
  child: 'parent',
  son: 'parent',
  daughter: 'parent',
  parent: 'child',
  father: 'child',
  mother: 'child',
  sibling: 'sibling'
};

const ENT = {
  field: {
    list: () => D.FORM_FIELDS,
    name: f => L(f.label, f.labelAr),
    nw: ['Add a field', 'إضافة حقل'],
    ed: ['Edit field', 'تعديل الحقل'],
    del: ['Remove this field?', 'إزالة هذا الحقل؟'],
    fields: () => [
      ...pair('label', 'labelAr', 'Label', 'التسمية', 'Label (Arabic)', 'التسمية (عربي)'),
      {
        k: 'type',
        label: L('Type', 'النوع'),
        type: 'select',
        options: () => Object.entries(FIELD_TYPES).map(([k, [en, ar]]) => [k, en, ar])
      },
      {
        k: 'req',
        label: L('Required', 'مطلوب'),
        type: 'select',
        options: yesNo,
        get: bool.get('req'),
        set: bool.set('req')
      },
      ...pair('note', 'noteAr', 'Help text', 'نص المساعدة', 'Help text (Arabic)', 'نص المساعدة (عربي)', {
        req: false,
        full: false
      })
    ],
    blank: () => ({ id: uid('ff'), label: '', labelAr: '', type: 'text', req: false, note: '', noteAr: '' }),
    delNote: ['Answers already given to it are kept with those requests.', 'الأجوبة المعطاة سابقاً تبقى مع طلباتها.'],
    canDelete: f =>
      D.FORM_RULES.some(r => r.show === f.id || r.when === f.id)
        ? L('A rule depends on this field. Remove the rule first.', 'تعتمد قاعدة على هذا الحقل. أزل القاعدة أولاً.')
        : true
  },
  household: {
    list: () => D.HOUSEHOLDS,
    name: h => L(h.name, h.ar),
    nw: ['New household', 'عائلة جديدة'],
    ed: ['Edit household', 'تعديل العائلة'],
    del: ['Delete this household?', 'حذف هذه العائلة؟'],
    sub: [
      'Select several existing people and enter the shared address once.',
      'اختر عدة أشخاص مسجّلين وأدخل العنوان المشترك مرة واحدة.'
    ],
    fields: x => [
      ...pair(
        'name',
        'ar',
        'Household name (English)',
        'اسم العائلة (إنكليزي)',
        'Household name (Arabic)',
        'اسم العائلة (عربي)'
      ),
      // typed, as the address is: a fixed list of six Baabda-area towns left a Beirut church no town to choose (I-07)
      ...pair('town', 'townAr', 'Town (English)', 'البلدة (إنكليزي)', 'Town (Arabic)', 'البلدة (عربي)'),
      ...pair(
        'address',
        'addressAr',
        'Shared address (English)',
        'العنوان المشترك (إنكليزي)',
        'Shared address (Arabic)',
        'العنوان المشترك (عربي)',
        { req: false }
      ),
      {
        /* A search, not a list of everyone: the server answers from two characters, a page at a time, and
           names the household a person already belongs to (they must leave it first). */
        k: 'members',
        type: 'custom',
        full: true,
        render: () => (
          <PeopleSearch
            id="cf_members"
            label={L('Choose existing members', 'اختر الأفراد المسجّلين')}
            help={L(
              'Search by name in either script. Someone already in another household must be removed from it first. No records are merged automatically.',
              'ابحث بالاسم بأي حرف. من ينتمي إلى عائلة أخرى يجب إخراجه منها أولاً. لا تُدمج السجلات تلقائياً.'
            )}
            initial={x.members.map(id => ({ id, name: L(D.person(id)?.lat || id, D.person(id)?.ar || id) }))}
            search={async (q, cursor) => {
              const page = await householdCandidates(q, cursor);
              return {
                next: page.continuationToken || null,
                items: (page.items || []).map(p => {
                  const lat = `${p.givenName} ${p.familyName}`.trim(),
                    ar = [p.givenNameAr, p.familyNameAr].filter(Boolean).join(' ');
                  const elsewhere = p.householdId && p.householdId !== x.id;
                  return {
                    id: p.id,
                    name: L(lat, ar || lat),
                    alt: ar && ar !== lat ? L(ar, lat) : '',
                    note: elsewhere
                      ? L('Already in ', 'منتمٍ إلى ') +
                        L(p.householdName || '', p.householdNameAr || p.householdName || '')
                      : p.birthDate || '',
                    disabled: !!elsewhere
                  };
                })
              };
            }}
          />
        ),
        read: node => selectedIds(node),
        set: (record, v) => {
          record.members = [...new Set(v)];
        }
      },
      {
        k: 'head',
        label: L('Household contact / head', 'المسؤول عن العائلة'),
        help: L(
          'Required once members are chosen: pick the contact from them.',
          'مطلوب بعد اختيار الأفراد: اختر المسؤول من بينهم.'
        ),
        type: 'select',
        full: true,
        options: () => [
          ['', 'Not set', 'غير محدّد'],
          ...x.members
            .map(id => D.person(id))
            .filter(Boolean)
            .map(p => [p.id, p.lat, p.ar])
        ],
        set: (record, v) => {
          priorHead.set(record, record.head);
          record.head = v || null;
        }
      },
      {
        /* every member's role in one form, instead of one save per member on the household's page (I-08) */
        k: 'roles',
        type: 'custom',
        full: true,
        render: () => <div id="cf_roles" className="u-col-full" />,
        read: node =>
          Object.fromEntries(
            [...node.querySelectorAll('select')].filter(s => s.value).map(s => [s.dataset.memberRole, s.value])
          ),
        set: (record, v) => {
          record.roles = v;
        }
      }
    ],
    blank: () => ({
      id: uid('h'),
      name: '',
      ar: '',
      head: null,
      members: [],
      family: null,
      branch: null,
      town: '',
      townAr: '',
      envelope: '',
      address: '',
      addressAr: ''
    }),
    /* The API refuses digits in a new or changed name and members without a contact among them; the form
       says so first. */
    check: (v, x) =>
      /\p{Nd}/u.test(v.name) && v.name !== x.name
        ? ['name', L('A household name cannot contain digits.', 'لا يمكن أن يحتوي اسم العائلة على أرقام.')]
        : /\p{Nd}/u.test(v.ar) && v.ar !== x.ar
          ? ['ar', L('A household name cannot contain digits.', 'لا يمكن أن يحتوي اسم العائلة على أرقام.')]
          : (v.head && !v.members.includes(v.head)) || (!D.HOUSEHOLDS.includes(x) && v.members.length && !v.head)
            ? [
                'head',
                L('Choose the household contact from selected members.', 'اختر مسؤول العائلة من الأفراد المحددين.')
              ]
            : Object.values(v.roles).filter(r => r === 'head').length > 1
              ? ['head', L('Only one member can be the head.', 'فرد واحد فقط يكون رب العائلة.')]
              : null,
    prepare: x => {
      const selected = new Set(x.members),
        was = priorHead.get(x);
      priorHead.delete(x);
      /* A new head must not scramble the family: relationships recorded against the old head keep
         naming them, and the old head is described from the new head's side (a spouse stays a spouse). */
      if (was && x.head && was !== x.head && selected.has(was)) {
        const nh = D.person(x.head),
          oh = D.person(was);
        for (const p of D.PEOPLE)
          if (selected.has(p.id) && p.id !== was && p.id !== x.head && !p.relativeTo) p.relativeTo = was;
        const inverse = !nh.relativeTo || nh.relativeTo === was ? HEAD_INVERSE[nh.rel] : null;
        if (oh) {
          oh.rel = inverse || 'relative';
          oh.relativeTo = x.head;
        }
      }
      for (const p of D.PEOPLE) {
        if (p.hh === x.id && !selected.has(p.id)) {
          p.hh = null;
          if (p.rel === 'head') p.rel = 'relative';
          p.relativeTo = null;
        }
        if (selected.has(p.id)) {
          p.hh = x.id;
          p.rel = p.id === x.head ? 'head' : p.rel === 'head' ? 'relative' : p.rel || 'relative';
          if (p.id === x.head) p.relativeTo = null;
        }
      }
    },
    onMount: (el, x, isNew) => {
      const head = el.querySelector('#cf_head'),
        members = el.querySelector('#cf_members'),
        save = el.querySelector('#cf_save');
      /* Digits are refused as they are typed (and again on save and by the API). */
      for (const id of ['#cf_name', '#cf_ar']) {
        const input = el.querySelector(id);
        input?.addEventListener('input', () => {
          if (!/\p{Nd}/u.test(input.value)) return;
          input.value = input.value.replace(/\p{Nd}/gu, '');
          need(
            el,
            id,
            L('A household name cannot contain digits.', 'لا يمكن أن يحتوي اسم العائلة على أرقام.'),
            () => false,
            false
          );
        });
      }
      /* A new household with members cannot be created before its contact is chosen from them. */
      const gate = () => {
        if (isNew) save.disabled = selectedIds(members).length > 0 && !head.value;
      };
      const sync = () => {
        const keep = head.value,
          chosen = selectedIds(members);
        paint(
          head,
          <>
            <option value="">{L('Not set', 'غير محدّد')}</option>
            {chosen.map(id => (
              <option key={id} value={id}>
                {L(D.person(id)?.lat || id, D.person(id)?.ar || D.person(id)?.lat || id)}
              </option>
            ))}
          </>
        );
        head.value = chosen.includes(keep) ? keep : '';
        const box = el.querySelector('#cf_roles'),
          picked = Object.fromEntries([...box.querySelectorAll('select')].map(s => [s.dataset.memberRole, s.value]));
        paint(
          box,
          chosen.length ? (
            <fieldset className="choice-list">
              <legend className="label">{L('Role of each member', 'دور كل فرد')}</legend>
              <div className="formgrid">
                {chosen.map(id => (
                  <label key={id} className="formrow">
                    <span className="label">
                      {L(D.person(id)?.lat || id, D.person(id)?.ar || D.person(id)?.lat || id)}
                    </span>
                    <Select id={`cf_role-${id}`} data-member-role={id} defaultValue={picked[id] ?? x.roles?.[id] ?? ''}>
                      <option value="">{L('Not recorded', 'غير مسجّل')}</option>
                      {RELS.filter(([v]) => v !== 'guardian').map(([v, en, ar]) => (
                        <option key={v} value={v}>
                          {L(en, ar)}
                        </option>
                      ))}
                    </Select>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null
        );
        gate();
      };
      members.addEventListener('change', sync);
      head.addEventListener('change', gate);
      sync();
    },
    delNote: [
      'The people stay in the register; they are simply no longer grouped as a household.',
      'يبقى الأشخاص في السجل؛ لكنهم لا يعودون مجموعين كعائلة.'
    ],
    onDelete: h => {
      const was = D.PEOPLE.filter(p => p.hh === h.id);
      was.forEach(p => {
        p.hh = null;
      });
      return () =>
        was.forEach(p => {
          p.hh = h.id;
        });
    }
  },
  group: {
    list: () => D.GROUPS,
    name: g => L(g.name, g.ar || g.name),
    nw: ['New group', 'مجموعة جديدة'],
    ed: ['Edit group', 'تعديل المجموعة'],
    del: ['Archive this group?', 'أرشفة هذه المجموعة؟'],
    fields: () => [
      { k: 'name', label: L('Name', 'الاسم'), req: true, full: true },
      { k: 'ar', label: L('Arabic name', 'الاسم العربي'), full: true },
      {
        k: 'cat',
        label: L('Kind', 'النوع'),
        type: 'select',
        options: () => [
          ['Ministry', 'Ministry', 'خدمة'],
          ['Choir', 'Choir', 'جوقة'],
          ['Class', 'Class', 'صف'],
          ['Committee', 'Committee', 'لجنة'],
          ['Team', 'Team', 'فريق']
        ],
        set: (x, v) => {
          x.cat = v;
          x.catAr = { Ministry: 'خدمة', Choir: 'جوقة', Class: 'صف', Committee: 'لجنة', Team: 'فريق' }[v];
        }
      },
      { k: 'purpose', label: L('Purpose', 'الغاية'), type: 'textarea', req: true, full: true },
      { k: 'purposeAr', label: L('Purpose (Arabic)', 'الغاية بالعربية'), type: 'textarea', full: true },
      { k: 'publicInformation', label: L('Public information', 'معلومات عامة'), type: 'textarea', full: true },
      {
        k: 'publicInformationAr',
        label: L('Public information (Arabic)', 'معلومات عامة بالعربية'),
        type: 'textarea',
        full: true
      },
      /* the usual meetings as days, time, frequency and place; the API writes the English and Arabic texts (owner,
         2 December 2026, who also removed the eligibility policy reference from this form) */
      {
        k: 'schedule',
        type: 'custom',
        full: true,
        render: x => <MeetingScheduleField schedule={x.schedule || null} legacy={L(x.meets, x.meetsAr)} />,
        read: node => readSchedule(node),
        set: (x, v) => {
          x.schedule = v;
        }
      }
    ],
    check: v => {
      const problem = scheduleProblem(v.schedule);
      return problem ? ['schedule', problem] : null;
    },
    blank: () => ({
      id: uid('g'),
      name: '',
      ar: '',
      cat: 'Ministry',
      catAr: 'خدمة',
      purpose: '',
      purposeAr: '',
      publicInformation: '',
      publicInformationAr: '',
      eligibilityPolicyReference: '',
      members: 0,
      meets: '',
      meetsAr: '',
      schedule: null,
      vis: 'private'
    }),
    delNote: [
      'Members keep their records. The group is archived, not erased.',
      'يحتفظ الأعضاء بسجلاتهم. تُؤرشف المجموعة ولا تُمحى.'
    ],
    onDelete: g => {
      const d = D.GROUP_DETAIL[g.id];
      delete D.GROUP_DETAIL[g.id];
      return () => {
        if (d) D.GROUP_DETAIL[g.id] = d;
      };
    },
    home: 'groups'
  },
  venue: {
    list: () => D.VENUES,
    name: v => L(v.name, v.ar),
    nw: ['New room', 'قاعة جديدة'],
    ed: ['Edit room', 'تعديل القاعة'],
    del: ['Delete this room?', 'حذف هذه القاعة؟'],
    fields: () => [
      ...pair('name', 'ar', 'Name (English)', 'الاسم (إنكليزي)', 'Name (Arabic)', 'الاسم (عربي)'),
      { k: 'cap', label: L('Capacity', 'السعة'), type: 'number', min: 1 },
      {
        k: 'kind',
        label: L('Kind', 'النوع'),
        type: 'select',
        options: () => [
          ['Worship', 'Worship', 'عبادة'],
          ['Hall', 'Hall', 'قاعة'],
          ['Classroom', 'Classroom', 'صف'],
          ['Office', 'Office', 'مكتب'],
          ['Outdoor', 'Outdoor', 'خارجي']
        ],
        set: (x, v) => {
          x.kind = v;
          x.kindAr = { Worship: 'عبادة', Hall: 'قاعة', Classroom: 'صف', Office: 'مكتب', Outdoor: 'خارجي' }[v];
        }
      },
      {
        k: 'access',
        label: L('Step-free access', 'دخول بلا درج'),
        type: 'select',
        options: yesNo,
        get: bool.get('access'),
        set: bool.set('access')
      }
    ],
    blank: () => ({ id: uid('v'), name: '', ar: '', cap: 40, kind: 'Hall', kindAr: 'قاعة', access: true }),
    canDelete: v =>
      D.RESERVATIONS.some(r => r.venue === v.id && r.status !== 'rejected') || D.EVENTS.some(e => e.venue === v.id)
        ? L(
            'This room has bookings or events. Move or cancel them first.',
            'لهذه القاعة حجوزات أو أحداث. انقلها أو ألغها أولاً.'
          )
        : true
  },
  equipment: {
    list: () => D.EQUIPMENT,
    name: e => L(e.name, e.ar),
    nw: ['New equipment', 'تجهيز جديد'],
    ed: ['Edit equipment', 'تعديل التجهيز'],
    del: ['Delete this equipment?', 'حذف هذا التجهيز؟'],
    fields: () => [
      ...pair('name', 'ar', 'Name (English)', 'الاسم (إنكليزي)', 'Name (Arabic)', 'الاسم (عربي)'),
      { k: 'qty', label: L('How many', 'العدد'), type: 'number', min: 1 },
      {
        k: 'cond',
        label: L('Condition', 'الحالة'),
        type: 'select',
        options: () => [
          ['good', 'Good', 'جيدة'],
          ['fair', 'Fair', 'مقبولة'],
          ['poor', 'Poor', 'سيئة']
        ]
      }
    ],
    blank: () => ({ id: uid('e'), name: '', ar: '', qty: 1, out: 0, cond: 'good' }),
    check: (v, x) =>
      +v.qty < (x.out || 0) ? ['qty', L(`${x.out} are out on loan right now`, `${x.out} معارة حالياً`)] : null,
    canDelete: e =>
      e.out > 0 ? L('Some are out on loan. Wait until they are back.', 'بعضها معار. انتظر حتى تعود.') : true
  },
  reservation: {
    list: () => D.RESERVATIONS,
    name: r => L(r.title, r.titleAr),
    nw: ['New room request', 'طلب قاعة جديد'],
    ed: ['Edit room request', 'تعديل طلب القاعة'],
    del: ['Cancel this reservation?', 'إلغاء هذا الحجز؟'],
    sub: [
      'Goes to the secretary first, then the priest. Conflicts are checked when it is saved.',
      'يذهب إلى أمانة السرّ أولاً ثم الكاهن. ويُفحص التعارض عند الحفظ.'
    ],
    fields: () => [
      ...pair('title', 'titleAr', 'What it is for', 'الغرض', 'Arabic title', 'العنوان بالعربية', { full: false }),
      { k: 'venue', label: L('Room', 'القاعة'), type: 'select', options: venues },
      { k: 'date', label: L('Date', 'التاريخ'), type: 'date', req: true },
      { k: 'from', label: L('From', 'من'), type: 'time', req: true },
      { k: 'to', label: L('To', 'إلى'), type: 'time', req: true },
      { k: 'by', label: L('Requested by', 'مقدَّم من'), type: 'select', options: people },
      {
        k: 'group',
        label: L('For group', 'لمجموعة'),
        type: 'select',
        options: groupsOrNone,
        set: (x, v) => {
          x.group = v || null;
        }
      },
      { k: 'setup', label: L('Set-up time (minutes)', 'وقت التجهيز (دقائق)'), type: 'number', min: 0 }
    ],
    blank: () => ({
      id: uid('r'),
      ref: '',
      venue: D.VENUES[0]?.id || null,
      by: me()?.id || null,
      group: null,
      title: '',
      titleAr: '',
      date: todayIso(),
      from: '10:00',
      to: '12:00',
      status: 'pending',
      stage: 'secretary',
      setup: 0
    }),
    check: v => (v.from >= v.to ? ['to', L('Ends before it starts', 'ينتهي قبل أن يبدأ')] : null),
    delNote: ['The slot is freed. Nothing is sent automatically.', 'يتحرّر الوقت. لا يُرسَل شيء تلقائياً.']
  },
  fund: {
    list: () => D.FUNDS,
    name: f => L(f.name, f.ar),
    nw: ['New fund', 'صندوق جديد'],
    ed: ['Edit fund', 'تعديل الصندوق'],
    del: ['Delete this fund?', 'حذف هذا الصندوق؟'],
    fields: () => [
      { k: 'name', label: L('Name', 'الاسم'), req: true, full: true },
      { k: 'nameAr', label: L('Name (Arabic)', 'الاسم (عربي)'), dir: 'rtl', ar: true, opt: true, full: true },
      { k: 'purpose', label: L('What it is for', 'الغرض منه'), req: true, full: true },
      {
        k: 'purposeAr',
        label: L('What it is for (Arabic)', 'الغرض منه (عربي)'),
        dir: 'rtl',
        ar: true,
        opt: true,
        full: true
      },
      {
        k: 'restricted',
        label: L('Restricted', 'مقيّد'),
        type: 'select',
        options: yesNo,
        get: bool.get('restricted'),
        set: bool.set('restricted')
      }
    ],
    blank: () => ({
      id: uid('f'),
      name: '',
      ar: '',
      nameAr: '',
      purpose: '',
      purposeAr: '',
      restricted: false,
      budget: 0,
      actual: 0,
      budgets: [],
      balances: []
    }),
    canDelete: () =>
      L(
        'A fund cannot be deleted, and its restriction cannot change; money is recorded against it. Its names can be corrected.',
        'لا يُحذف الصندوق ولا يتغيّر تقييده؛ فالأموال تُسجَّل عليه. ويمكن تصحيح اسمه.'
      )
  },
  expense: {
    list: () => D.EXPENSES,
    name: x => x.what,
    nw: ['New expense', 'مصروف جديد'],
    ed: ['Edit expense', 'تعديل المصروف'],
    del: ['Delete this expense?', 'حذف هذا المصروف؟'],
    fields: () => [
      { k: 'what', label: L('What was bought', 'ما الذي اشتُري'), req: true, full: true },
      {
        k: 'descriptionAr',
        label: L('What was bought (Arabic)', 'ما الذي اشتُري (عربي)'),
        dir: 'rtl',
        ar: true,
        opt: true,
        full: true
      },

      { k: 'payee', label: L('Paid to', 'المدفوع له'), req: true },
      { k: 'amount', label: L('Amount', 'المبلغ'), type: 'number', min: 0.01, req: true },
      {
        k: 'currency',
        label: L('Currency', 'العملة'),
        type: 'select',
        options: () => [
          ['USD', 'USD'],
          ['LBP', 'LBP'],
          ['EUR', 'EUR']
        ]
      },
      { k: 'fund', label: L('Fund', 'الصندوق'), type: 'select', options: funds },
      { k: 'd', label: L('Date', 'التاريخ'), type: 'date', req: true },
      { k: 'evidence', label: L('Receipt or invoice reference', 'مرجع الإيصال أو الفاتورة'), opt: true },
      { k: 'missingEvidence', label: L('Reason there is no receipt', 'سبب غياب الإيصال'), opt: true, full: true }
    ],
    check: v =>
      !v.evidence && !v.missingEvidence
        ? ['evidence', L('Give a reference, or the reason there is none', 'أدخل مرجعاً أو سبب غيابه')]
        : v.evidence && v.missingEvidence
          ? ['missingEvidence', L('Give one or the other, not both', 'أدخل أحدهما لا كلاهما')]
          : null,
    blank: () => ({
      id: uid('x'),
      d: todayIso(),
      what: '',
      descriptionAr: '',
      payee: '',
      fund: D.FUNDS[0]?.id || '',
      amount: '',
      currency: 'USD',
      evidence: '',
      missingEvidence: '',
      status: 'draft',
      apiStatus: 'Draft'
    }),
    canDelete: () =>
      L('An expense is cancelled with a reason, using Cancel on its row.', 'يُلغى المصروف بسبب، بزر «إلغاء» في سطره.')
  },
  pledge: {
    list: () => D.PLEDGES,
    name: p => L(D.person(p.p)?.lat || '—', D.person(p.p)?.ar || '—'),
    nw: ['New pledge', 'تعهّد جديد'],
    ed: ['Edit pledge', 'تعديل التعهّد'],
    del: ['Delete this pledge?', 'حذف هذا التعهّد؟'],
    fields: () => [
      {
        k: 'p',
        label: L('Donor', 'المتبرّع'),
        type: 'select',
        req: true,
        choose: L('Choose the donor', 'اختر المتبرّع'),
        options: people
      },
      { k: 'fund', label: L('Fund', 'الصندوق'), type: 'select', options: funds },
      { k: 'pledged', label: L('Pledged', 'المتعهَّد به'), type: 'number', min: 1, req: true },
      {
        k: 'currency',
        label: L('Currency', 'العملة'),
        type: 'select',
        options: () => [
          ['USD', 'USD'],
          ['LBP', 'LBP'],
          ['EUR', 'EUR']
        ]
      },
      { k: 'schedule', label: L('Schedule, if any', 'الجدول إن وُجد'), opt: true, full: true }
    ],
    blank: () => ({
      id: uid('pl'),
      p: '',
      pledged: '',
      paid: 0,
      currency: 'USD',
      schedule: '',
      starts: todayIso(),
      fund: D.FUNDS[0]?.id || ''
    }),
    canDelete: () => L('A pledge cannot be deleted or edited once recorded.', 'لا يُحذف التعهّد ولا يُعدَّل بعد تسجيله.')
  },
  campaign: {
    list: () => D.CAMPAIGNS,
    name: c => c.name,
    nw: ['New appeal', 'حملة جديدة'],
    ed: ['Edit appeal', 'تعديل الحملة'],
    del: ['Delete this appeal?', 'حذف هذه الحملة؟'],
    fields: () => [
      { k: 'name', label: L('Name', 'الاسم'), req: true, full: true },
      { k: 'nameAr', label: L('Name (Arabic)', 'الاسم (عربي)'), dir: 'rtl', ar: true, opt: true, full: true },
      { k: 'purpose', label: L('What it is for', 'الغرض منها'), req: true, full: true },
      {
        k: 'purposeAr',
        label: L('What it is for (Arabic)', 'الغرض منها (عربي)'),
        dir: 'rtl',
        ar: true,
        opt: true,
        full: true
      },

      { k: 'fund', label: L('Fund', 'الصندوق'), type: 'select', options: funds },
      {
        k: 'currency',
        label: L('Currency', 'العملة'),
        type: 'select',
        options: () => [
          ['USD', 'USD'],
          ['LBP', 'LBP'],
          ['EUR', 'EUR']
        ]
      },
      {
        k: 'goal',
        label: L('Goal', 'الهدف'),
        type: 'number',
        min: 1,
        req: true,
        get: c => Object.values(c.targets || {})[0] ?? '',
        set: (c, v) => {
          c.targets = { [c.currency || 'USD']: v };
        }
      },
      { k: 'starts', label: L('Starts', 'تبدأ'), type: 'date', req: true },
      { k: 'ends', label: L('Ends', 'تنتهي'), type: 'date', opt: true }
    ],
    blank: () => ({
      id: uid('ca'),
      name: '',
      ar: '',
      nameAr: '',
      purpose: '',
      purposeAr: '',
      fund: D.FUNDS[0]?.id || '',
      currency: 'USD',
      starts: todayIso(),
      ends: '',
      targets: {},
      received: {},
      pledged: {}
    }),
    canDelete: () =>
      L(
        'An appeal cannot be deleted. Its names, dates and goal can be corrected; its fund cannot change.',
        'لا تُحذف الحملة. ويمكن تصحيح اسمها وتواريخها وهدفها؛ ولا يتغيّر صندوقها.'
      )
  },
  hymn: {
    list: () => D.MUSIC,
    name: m => L(m.title, m.ar),
    nw: ['New hymn', 'ترنيمة جديدة'],
    ed: ['Edit hymn', 'تعديل الترنيمة'],
    del: ['Withdraw this hymn?', 'سحب هذه الترنيمة؟'],
    removed: ['Hymn withdrawn', 'سُحبت الترنيمة'],
    remove: m => withdrawMusic(m.id, 'Removed from the library by the parish team'),
    fields: () => [
      ...pair('title', 'ar', 'Title (English)', 'العنوان (إنكليزي)', 'Title (Arabic)', 'العنوان (عربي)'),
      ...pair('occasion', 'occasionAr', 'Occasion', 'المناسبة', 'Occasion (Arabic)', 'المناسبة (عربي)', { req: false }),
      {
        k: 'part',
        label: L('Part of the liturgy', 'الجزء من الليتورجيا'),
        type: 'select',
        options: () => ['Entrance', 'Trisagion', 'Offertory', 'Communion', 'Veneration', 'Recessional'].map(x => [x, x])
      },
      { k: 'key', label: L('Key', 'المقام'), ph: 'D minor', dir: 'ltr' },
      {
        k: 'rights',
        label: L('Rights — why the parish may use it', 'الحقوق — أساس استعمال الرعية له'),
        req: true,
        full: true,
        ph: L('Public domain, or permission from the composer', 'ملك عام، أو إذن من الملحّن')
      },
      {
        k: 'linkType',
        label: L('Add a link', 'إضافة رابط'),
        type: 'select',
        full: true,
        get: () => '',
        set: () => {},
        options: () => [
          ['', 'Choose a link type', 'اختر نوع الرابط'],
          ['youtubeUrl', 'YouTube', 'YouTube'],
          ['anghamiUrl', 'Anghami', 'Anghami'],
          ['otherUrl', 'Other link', 'رابط آخر']
        ]
      },
      {
        k: 'youtubeUrl',
        label: L('YouTube link (optional)', 'رابط يوتيوب (اختياري)'),
        type: 'url',
        full: true,
        ph: 'https://www.youtube.com/watch?v=...'
      },
      {
        k: 'anghamiUrl',
        label: L('Anghami link (optional)', 'رابط أنغامي (اختياري)'),
        type: 'url',
        full: true,
        ph: 'https://play.anghami.com/...'
      },
      {
        k: 'otherUrl',
        label: L('Other music link (optional)', 'رابط موسيقي آخر (اختياري)'),
        type: 'url',
        full: true,
        ph: 'https://...'
      },
      {
        k: 'lang',
        label: L('Language', 'اللغة'),
        type: 'select',
        options: () => [
          ['Arabic', 'Arabic', 'عربي'],
          ['Syriac', 'Syriac', 'سرياني'],
          ['English', 'English', 'إنكليزي'],
          ['French', 'French', 'فرنسي']
        ]
      }
    ],
    onMount: el => {
      const chooser = el.querySelector('#cf_linkType');
      const keys = ['youtubeUrl', 'anghamiUrl', 'otherUrl'];
      const shown = new Set(keys.filter(key => el.querySelector(`#cf_${key}`)?.value.trim()));
      const update = () => {
        if (keys.includes(chooser.value)) shown.add(chooser.value);
        keys.forEach(key => {
          const field = el.querySelector(`#cf_${key}`)?.closest('.formrow');
          if (field) field.hidden = !shown.has(key);
        });
      };
      chooser.addEventListener('change', update);
      update();
    },
    blank: () => ({
      id: uid('m'),
      title: '',
      ar: '',
      occasion: '',
      occasionAr: '',
      part: 'Entrance',
      key: '',
      lang: 'Arabic',
      youtubeUrl: '',
      anghamiUrl: '',
      otherUrl: '',
      rights: '',
      sheet: false,
      audio: false
    }),
    check: vals => {
      for (const key of ['youtubeUrl', 'anghamiUrl', 'otherUrl'])
        if (vals[key]) {
          let url;
          try {
            url = new URL(vals[key]);
          } catch {
            return [key, L('Enter a valid link', 'أدخل رابطاً صالحاً')];
          }
          if (url.protocol !== 'https:') return [key, L('Use an HTTPS link', 'استخدم رابط HTTPS')];
          if (
            key === 'youtubeUrl' &&
            !['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname.toLowerCase())
          )
            return [key, L('Use a YouTube link', 'استخدم رابط يوتيوب')];
          if (
            key === 'anghamiUrl' &&
            !(url.hostname.toLowerCase() === 'anghami.com' || url.hostname.toLowerCase().endsWith('.anghami.com'))
          )
            return [key, L('Use an Anghami link', 'استخدم رابط أنغامي')];
        }
      return null;
    },
    delNote: [
      'It leaves the library and plans stop offering it. The record is kept.',
      'تخرج من المكتبة وتتوقف الخطط عن عرضها. ويبقى السجل محفوظاً.'
    ],
    home: 'music',
    onDelete: m => {
      const had = D.SETLISTS.filter(s => s.items.includes(m.id)).map(s => [s, s.items.indexOf(m.id)]);
      had.forEach(([s, i]) => s.items.splice(i, 1));
      return () => had.forEach(([s, i]) => s.items.splice(i, 0, m.id));
    }
  },
  setlist: {
    list: () => D.SETLISTS,
    name: s => L(s.name, s.ar),
    nw: ['New setlist', 'لائحة ترانيم جديدة'],
    ed: ['Edit setlist', 'تعديل لائحة الترانيم'],
    del: ['Delete this setlist?', 'حذف لائحة الترانيم؟'],
    fields: () => [
      ...pair('name', 'ar', 'Name (English)', 'الاسم (إنكليزي)', 'Name (Arabic)', 'الاسم (عربي)'),
      {
        k: 'items',
        label: L('Hymns, in order', 'الترانيم بالترتيب'),
        type: 'multi',
        full: true,
        options: () => D.MUSIC.map(m => [m.id, m.title, m.ar])
      }
    ],
    blank: () => ({ id: uid('sl'), name: '', ar: '', items: [], service: null })
  },
  message: {
    list: () => D.MESSAGES,
    name: m => L(m.subject, m.subjectAr),
    nw: ['New message', 'رسالة جديدة'],
    ed: ['Edit message', 'تعديل الرسالة'],
    del: ['Delete this message?', 'حذف هذه الرسالة؟'],
    fields: () => [
      ...pair('subject', 'subjectAr', 'Subject', 'الموضوع', 'Arabic subject', 'الموضوع بالعربية', { full: true }),
      ...pair('audience', 'audienceAr', 'Audience', 'الجمهور', 'Audience (Arabic)', 'الجمهور (عربي)'),
      {
        k: 'channel',
        label: L('Channel', 'القناة'),
        type: 'select',
        options: () => [
          ['whatsapp', 'WhatsApp', 'واتساب'],
          ['email', 'Email', 'بريد'],
          ['sms', 'SMS', 'رسالة قصيرة'],
          ['app', 'In the app', 'داخل التطبيق']
        ]
      },
      { k: 'date', label: L('Send on', 'يُرسل في'), type: 'date', get: x => (x.when || '').slice(0, 10), set: () => {} },
      { k: 'time', label: L('At', 'عند'), type: 'time', get: x => (x.when || '').slice(11, 16), set: () => {} }
    ],
    blank: () => ({
      id: uid('mg'),
      subject: '',
      subjectAr: '',
      audience: 'All households',
      audienceAr: 'كل العائلات',
      channel: 'whatsapp',
      status: 'scheduled',
      when: `${todayIso()} 09:00`,
      reach: 0
    }),
    prepare: (x, v) => {
      if (v.date) x.when = `${v.date} ${v.time || '09:00'}`;
    },
    delNote: [
      'A scheduled message will not go out. A sent one is removed from this list only.',
      'الرسالة المجدولة لن تُرسل. والمرسلة تُزال من هذه اللائحة فقط.'
    ]
  },
  notice: {
    list: () => D.NOTICES,
    name: n => L(n.title, n.ar),
    nw: ['New notice', 'إعلان جديد'],
    ed: ['Edit notice', 'تعديل الإعلان'],
    del: ['Delete this notice?', 'حذف هذا الإعلان؟'],
    fields: () => [
      ...pair('title', 'ar', 'Title', 'العنوان', 'Arabic title', 'العنوان بالعربية', { full: true }),
      {
        k: 'pri',
        label: L('Priority', 'الأولوية'),
        type: 'select',
        options: () => [
          ['normal', 'Normal', 'عادية'],
          ['urgent', 'Urgent', 'عاجلة']
        ]
      },
      {
        k: 'audience',
        label: L('Audience', 'الجمهور'),
        type: 'select',
        options: () => [
          ['Parish', 'Parish', 'الرعية'],
          ['Parents', 'Parents', 'الأهالي'],
          ['Youth', 'Youth', 'الشبيبة'],
          ['Volunteers', 'Volunteers', 'المتطوّعون'],
          ...D.GROUPS.map(g => [`group:${g.id}`, `Group: ${g.name}`, `مجموعة: ${g.ar}`])
        ],
        get: x => (x.groupId ? `group:${x.groupId}` : x.audience),
        set: (x, v) => {
          x.groupId = v.startsWith('group:') ? v.slice(6) : null;
          x.audience = x.groupId ? 'Group' : v;
          x.audienceAr = x.groupId
            ? D.GROUPS.find(g => g.id === x.groupId)?.ar || 'مجموعة'
            : { Parish: 'الرعية', Parents: 'الأهالي', Youth: 'الشبيبة', Volunteers: 'المتطوّعون' }[v];
        }
      }
    ],
    blank: () => ({
      id: uid('n'),
      title: '',
      ar: '',
      pri: 'normal',
      by: me()?.id || null,
      at: todayIso(),
      audience: 'Parish',
      audienceAr: 'الرعية',
      groupId: null
    }),
    delNote: ['It comes off the board and out of this week’s bulletin.', 'يُزال عن اللوحة ومن نشرة هذا الأسبوع.']
  },
  prayer: {
    list: () => D.PRAYERS,
    name: p => L(p.body, p.bodyAr).slice(0, 60),
    ed: ['Edit prayer request', 'تعديل طلب الصلاة'],
    del: ['Remove this prayer request?', 'إزالة طلب الصلاة؟'],
    fields: () => [
      {
        k: 'body',
        label: L('Request', 'الطلب'),
        type: 'textarea',
        req: true,
        full: true,
        set: (x, v) => {
          x.body = v;
          x.bodyAr = v;
        }
      }
    ],
    blank: () => ({
      id: uid('pr'),
      by: null,
      body: '',
      bodyAr: '',
      vis: 'moderated',
      status: 'pending',
      at: todayIso()
    })
  },
  registration: {
    list: () => D.REGISTRATIONS,
    name: r => L(r.event, r.eventAr),
    nw: ['New registration form', 'استمارة تسجيل جديدة'],
    ed: ['Edit registration', 'تعديل التسجيل'],
    del: ['Delete this registration?', 'حذف هذا التسجيل؟'],
    sub: [
      'Registration signs people up for one selected event. Check-in records arrival at that same event.',
      'التسجيل يضيف الأشخاص إلى حدث محدّد، والتسجيل عند الباب يثبت وصولهم إلى الحدث نفسه.'
    ],
    fields: () => [
      {
        k: 'eventId',
        label: L('Event', 'الحدث'),
        type: 'select',
        req: true,
        full: true,
        options: () => [
          ['', 'Select an event', 'اختر حدثاً'],
          ...eligibleEvents().map(e => [e.id, `${e.title} · ${e.d} ${e.t}`, `${e.titleAr} · ${e.d} ${e.t}`])
        ]
      },
      { k: 'cap', label: L('Places', 'المقاعد'), type: 'number', min: 1, req: true },
      { k: 'fee', label: L('Fee', 'الرسم'), type: 'number', min: 0 },
      {
        k: 'currency',
        label: L('Currency', 'العملة'),
        type: 'select',
        options: () => [
          ['USD', 'USD', 'دولار'],
          ['LBP', 'LBP', 'ليرة']
        ],
        get: x => x.currency || 'USD'
      },
      {
        k: 'parentalConsent',
        label: L('Require parental consent for under-18s', 'موافقة الأهل لمن دون ١٨'),
        type: 'select',
        options: yesNo,
        get: bool.get('parentalConsent'),
        set: bool.set('parentalConsent')
      },
      {
        k: 'ownTransport',
        label: L('Offer own transport', 'إتاحة النقل الخاص'),
        type: 'select',
        options: yesNo,
        get: x => ((x.transportOptions || []).some(o => o.id === 'own') ? 'yes' : 'no'),
        set: (x, v) => (x.ownTransport = v === 'yes')
      },
      {
        k: 'busTransport',
        label: L('Offer parish bus', 'توفير باص الرعية'),
        type: 'select',
        options: yesNo,
        get: x => ((x.transportOptions || []).some(o => o.id === 'bus') ? 'yes' : 'no'),
        set: (x, v) => (x.busTransport = v === 'yes')
      },
      {
        k: 'busFee',
        label: L('Bus fee (event currency)', 'رسم الباص (عملة الحدث)'),
        type: 'number',
        min: 0,
        get: x => (x.transportOptions || []).find(o => o.id === 'bus')?.fee || 0
      },
      { k: 'deadline', label: L('Closes', 'يقفل'), type: 'date', req: true },
      {
        k: 'open',
        label: L('Open for registration', 'مفتوح للتسجيل'),
        type: 'select',
        options: yesNo,
        get: bool.get('open'),
        set: bool.set('open')
      }
    ],
    blank: () => ({
      id: uid('rg'),
      eventId: '',
      event: '',
      eventAr: '',
      open: true,
      cap: 40,
      taken: 0,
      fee: 0,
      deadline: '',
      waiting: 0,
      fields: [],
      discounts: [],
      installments: []
    }),
    check: (v, x) =>
      !eventById(v.eventId) || !eligibleEvents().some(e => e.id === v.eventId)
        ? ['eventId', L('Choose an eligible event', 'اختر حدثاً صالحاً')]
        : +v.cap < (x.taken || 0)
          ? ['cap', L(`${x.taken} people are already registered`, `${x.taken} مسجّلون أصلاً`)]
          : null,
    prepare: x => {
      const event = eventById(x.eventId);
      x.event = event.title;
      x.eventAr = event.titleAr;
      x.transportOptions = [
        ...(x.transportOptions || []).filter(o => !['own', 'bus'].includes(o.id)),
        ...(x.ownTransport ? [{ id: 'own', name: 'Own transport', nameAr: 'نقل خاص', fee: 0 }] : []),
        ...(x.busTransport ? [{ id: 'bus', name: 'Parish bus', nameAr: 'باص الرعية', fee: Number(x.busFee) || 0 }] : [])
      ];
      delete x.ownTransport;
      delete x.busTransport;
      delete x.busFee;
    },
    canDelete: r =>
      r.taken > 0
        ? L(
            'People have registered. Close it instead, so their records and refunds stay traceable.',
            'هناك مسجّلون. أقفله بدل حذفه كي تبقى سجلاتهم والمبالغ المستردّة قابلة للتتبّع.'
          )
        : true
  },
  sheet: {
    list: () => D.SIGNUP_SHEETS,
    name: s => L(s.what, s.whatAr),
    nw: ['New sign-up sheet', 'لائحة تطوّع جديدة'],
    ed: ['Edit sign-up sheet', 'تعديل لائحة التطوّع'],
    del: ['Delete this sign-up sheet?', 'حذف لائحة التطوّع؟'],
    fields: () => [
      ...pair('what', 'whatAr', 'What people sign up for', 'ما يتطوّع له الناس', 'Arabic title', 'العنوان بالعربية', {
        full: true
      }),
      { k: 'slots', label: L('Places', 'المراكز'), type: 'number', min: 1, req: true },
      { k: 'deadline', label: L('Closes', 'يقفل'), type: 'date', req: true }
    ],
    blank: () => ({ id: uid('ss'), what: '', whatAr: '', slots: 6, taken: 0, deadline: '2026-11-15' }),
    check: (v, x) =>
      +v.slots < (x.taken || 0) ? ['slots', L(`${x.taken} places are already taken`, `${x.taken} مراكز مأخوذة`)] : null
  },
  workflow: {
    list: () => D.WORKFLOWS,
    name: w => L(w.name, w.ar),
    nw: ['New workflow', 'مسار جديد'],
    ed: ['Edit workflow', 'تعديل المسار'],
    del: ['Delete this workflow?', 'حذف هذا المسار؟'],
    fields: () => [
      ...pair('name', 'ar', 'Name (English)', 'الاسم (إنكليزي)', 'Name (Arabic)', 'الاسم (عربي)'),
      {
        k: 'steps',
        label: L('Steps, one per line', 'الخطوات، واحدة في كل سطر'),
        type: 'textarea',
        full: true,
        req: true,
        get: x => (x.steps || []).join('\n'),
        set: (x, v) => {
          x.steps = v
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean);
          x.stepsAr = x.steps.slice();
        }
      }
    ],
    blank: () => ({
      id: uid('w'),
      name: '',
      ar: '',
      open: 0,
      avg: '—',
      avgAr: '—',
      steps: ['Request', 'Review', 'Decision', 'Done'],
      stepsAr: ['الطلب', 'المراجعة', 'القرار', 'تمّ']
    }),
    canDelete: w =>
      D.RUNS.some(r => r.wf === w.id)
        ? L(
            'Tasks are still open in it. Finish or cancel them, or pause the workflow instead.',
            'ما زالت فيه مهام مفتوحة. أنجزها أو ألغِها، أو أوقف المسار مؤقتاً بدلاً من ذلك.'
          )
        : true
  },
  issue: {
    list: () => D.ISSUES,
    name: i => L(i.what, i.whatAr),
    nw: ['Report an issue', 'الإبلاغ عن عطل'],
    ed: ['Edit issue', 'تعديل العطل'],
    del: ['Delete this issue?', 'حذف هذا العطل؟'],
    fields: () => [
      ...pair('what', 'whatAr', 'What is wrong', 'ما العطل', 'Arabic description', 'الوصف بالعربية', { full: true }),
      { k: 'venue', label: L('Where', 'أين'), type: 'select', options: venues },
      {
        k: 'status',
        label: L('Status', 'الحالة'),
        type: 'select',
        options: () => [
          ['awaiting-approval', 'Awaiting approval', 'بانتظار الموافقة'],
          ['approved', 'Assigned', 'مُسنَد'],
          ['closed', 'Fixed', 'أُصلح']
        ]
      }
    ],
    blank: () => ({
      id: uid('is'),
      venue: D.VENUES[0]?.id || null,
      what: '',
      whatAr: '',
      by: me()?.id || null,
      at: todayIso(),
      status: 'awaiting-approval'
    })
  },
  volunteer: {
    key: 'p',
    list: () => D.VOLUNTEERS,
    name: v => L(D.person(v.p)?.lat || '—', D.person(v.p)?.ar || '—'),
    nw: ['Add a volunteer', 'إضافة متطوّع'],
    ed: ['Edit volunteer', 'تعديل المتطوّع'],
    del: ['Remove this volunteer?', 'إزالة هذا المتطوّع؟'],
    sub: [
      'Add a parishioner to the rota. If they need to sign in, give them a member account; ministry membership is optional.',
      'أضف مؤمناً إلى المناوبة. إذا احتاج إلى الدخول، أنشئ له حساب عضو؛ الانضمام إلى خدمة اختياري.'
    ],
    fields: (x, isNew) => [
      isNew
        ? {
            k: 'p',
            label: L('Parishioner', 'المؤمن'),
            type: 'select',
            full: true,
            req: true,
            choose: L('Choose a parishioner', 'اختر مؤمناً'),
            options: () => people().filter(([id]) => !D.VOLUNTEERS.some(v => v.p === id))
          }
        : { k: 'p', label: L('Parishioner', 'المؤمن'), type: 'select', full: true, options: people, disabled: true },
      {
        k: 'skills',
        label: L('Skills', 'المهارات'),
        type: 'checks',
        full: true,
        options: () => used('skills'),
        get: x => x.skills || [],
        set: (x, v) => {
          x.skills = v;
          x.skillsAr = x.skills.slice();
        }
      },
      {
        k: 'avail',
        label: L('Available', 'التوفّر'),
        type: 'checks',
        full: true,
        options: () => [...new Set([...AVAILABILITY.map(([v]) => v), ...used('avail')])].map(v => availabilityLabel(v)),
        get: x => x.avail || [],
        set: (x, v) => {
          x.avail = v;
        }
      },
      {
        k: 'clearance',
        label: L('Safeguarding clearance', 'إفادة الحماية'),
        type: 'select',
        options: () => [
          ['valid', 'Valid', 'سارية'],
          ['expiring', 'Expiring', 'تنتهي قريباً'],
          ['missing', 'Missing', 'ناقصة']
        ]
      },
      {
        k: 'until',
        label: L('Clearance expires', 'انتهاء الإفادة'),
        type: 'date',
        set: (x, v) => {
          x.until = v || null;
        }
      },
      {
        k: 'training',
        label: L('Training completed', 'التدريب المُنجَز'),
        type: 'checks',
        full: true,
        options: () => used('training'),
        get: x => x.training || [],
        set: (x, v) => {
          x.training = v;
        }
      }
    ],
    blank: () => ({
      p: '',
      skills: [],
      skillsAr: [],
      clearance: 'missing',
      until: null,
      training: [],
      avail: ['Sun AM'],
      hours: 0,
      assignments: 0
    }),
    check: (v, x) =>
      v.clearance !== 'missing' && !v.until
        ? ['until', L('Add the expiry date of the clearance', 'أضف تاريخ انتهاء الإفادة')]
        : null,
    delNote: [
      'Their parish record stays. They are taken off the volunteer list and out of future rotas.',
      'يبقى سجلهم في الرعية. ويُزالون من لائحة المتطوّعين ومن المناوبات القادمة.'
    ]
  }
};

/* ---------- the shared form ---------- */
function fieldHTML(f, x) {
  const id = 'cf_' + f.k,
    raw = f.get ? f.get(x) : x[f.k],
    v = raw ?? '';
  const span = f.full ? ' style="grid-column:1/-1"' : '';
  const label = (
    <label className="label" htmlFor={id}>
      {f.label}
      {f.req ? <span className="req">*</span> : ''}
      {f.opt ? <span className="opt">{L('(optional)', '(اختياري)')}</span> : ''}
    </label>
  );
  /* a field that draws itself (f.render) and says what it holds (f.read) */
  if (f.type === 'custom') return f.render(x);
  if (f.type === 'select')
    return (
      <div className="formrow" {...htmlAttrs(span)}>
        {label}{' '}
        <Select id={id} defaultValue={v == null ? undefined : String(v)} disabled={!!f.disabled}>
          {f.choose ? <option value="">{f.choose}</option> : null}
          {f.options().map(([ov, en, ar], i) => (
            <option key={i} value={ov}>
              {L(en, ar ?? en)}
            </option>
          ))}
        </Select>
        {f.help ? <span className="help">{f.help}</span> : ''}
      </div>
    );
  if (f.type === 'textarea')
    return (
      <div className="formrow" {...htmlAttrs(span)}>
        {label} <textarea className="textarea" id={id} rows="5" defaultValue={v} />
      </div>
    );
  /* several free values (skills, availability…) as tick boxes, with "Add another" for one not offered */
  if (f.type === 'checks')
    return (
      <div className="formrow" {...htmlAttrs(span)}>
        <CheckList
          id={id}
          name={f.k}
          label={f.label}
          options={f.options()}
          value={Array.isArray(raw) ? raw : []}
          allowOther={f.other !== false}
          help={f.help}
          columns={180}
        />
      </div>
    );
  if (f.type === 'multi')
    return (
      <div className="formrow" {...htmlAttrs(span)}>
        {label}
        <div className="cf-multi u-grid u-cols-220 u-gap-8" id={id}>
          {nodesOr(
            f.options().map(([ov, en, ar], i) => (
              <label key={i} className="check">
                <input type="checkbox" defaultValue={ov} defaultChecked={!!(raw || []).includes(ov)} />{' '}
                <span>{L(en, ar ?? en)}</span>
              </label>
            )),
            <span className="help">{L('Nothing to choose from yet.', 'لا شيء للاختيار بعد.')}</span>
          )}
        </div>
        {f.help ? <span className="help">{f.help}</span> : ''}
      </div>
    );
  return (
    <div className="formrow" {...htmlAttrs(span)}>
      {label}
      <div className="fieldwrap">
        <input
          className={f.ar ? 'input u-arabic' : 'input'}
          id={id}
          type={f.type || 'text'}
          defaultValue={v}
          placeholder={f.ph ? f.ph : undefined}
          dir={f.dir ? f.dir : undefined}
          inputMode={f.type === 'number' ? 'decimal' : undefined}
          min={f.type === 'number' ? (f.min ?? 0) : undefined}
          step={f.type === 'number' ? 'any' : undefined}
          disabled={!!f.disabled}
        />
      </div>
      {f.help ? <span className="help">{f.help}</span> : ''}
    </div>
  );
}

function read(el, fields) {
  const out = {};
  for (const f of fields) {
    const node = el.querySelector('#cf_' + f.k);
    if (f.type === 'custom') out[f.k] = f.read(node);
    else if (f.type === 'multi') out[f.k] = [...node.querySelectorAll('input:checked')].map(c => c.value);
    else if (f.type === 'checks') out[f.k] = checkedValues(node);
    else if (f.type === 'number') out[f.k] = node.value === '' ? 0 : +node.value;
    else out[f.k] = node.value.trim();
  }
  for (const f of fields) if (f.fallback && !out[f.k]) out[f.k] = out[f.fallback];
  return out;
}

function valid(el, fields, ent, vals, x) {
  let ok = true;
  for (const f of fields) {
    if (f.disabled) continue;
    if (
      f.req &&
      !need(
        el,
        '#cf_' + f.k,
        L('This is required', 'هذا الحقل مطلوب'),
        f.type === 'number' ? v => v !== '' && +v >= (f.min ?? 0) : undefined,
        false
      )
    )
      ok = false;
    else if (
      f.type === 'number' &&
      !need(
        el,
        '#cf_' + f.k,
        f.min > 0 ? L(`At least ${f.min}`, `على الأقل ${f.min}`) : L('Cannot be negative', 'لا يمكن أن يكون سالباً'),
        v => v === '' || +v >= (f.min ?? 0),
        false
      )
    )
      ok = false;
  }
  const bad = ok && ent.check?.(vals, x);
  if (bad) {
    need(el, '#cf_' + bad[0], bad[1], () => false, false);
    ok = false;
  }
  if (!ok) el.querySelector('[aria-invalid=true]')?.focus();
  return ok;
}

function apply(ent, x, fields, vals) {
  for (const f of fields) {
    if (f.disabled) continue;
    if (f.set) f.set(x, vals[f.k]);
    else x[f.k] = vals[f.k];
  }
  ent.prepare?.(x, vals);
}

const keyOf = (ent, x) => String(x[ent.key || 'id']);

/** After a save, point at the record that changed: a brief highlight, scrolled into view if it is off screen. */
function flash(kind, id) {
  const el = document
    .querySelector(`#view [data-act="rec-menu:${kind}|${id}"]`)
    ?.closest('tr, .listrow, .panel, .card');
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
  const r = el.getBoundingClientRect();
  if (r.top < 64 || r.bottom > innerHeight)
    el.scrollIntoView({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
}

const findRec = (kind, id) => ENT[kind].list().find(x => keyOf(ENT[kind], x) === String(id));

function form(kind, x, isNew) {
  const ent = ENT[kind],
    fields = ent.fields(x, isNew);
  const [title, titleAr] = isNew ? ent.nw : ent.ed;
  openDrawer({
    title: L(title, titleAr),
    sub: ent.sub ? L(...ent.sub) : isNew ? '' : ent.name(x),
    body: (
      <>
        <div className="formgrid">
          {fields.map((f, i) => (
            <Fragment key={i}>{fieldHTML(f, x)}</Fragment>
          ))}
        </div>
        {ent.extra ? ent.extra(x, isNew) : ''}
      </>
    ),
    foot: (
      <>
        {isNew ? (
          ''
        ) : (
          <button className="btn btn-danger-quiet" id="cf_del">
            <Icon name="trash" size={16} />
            {L('Delete', 'حذف')}
          </button>
        )}{' '}
        <button className="btn btn-secondary u-push" data-close="">
          {L('Cancel', 'إلغاء')}
        </button>{' '}
        <button className="btn btn-primary" id="cf_save">
          {isNew ? L('Create', 'إنشاء') : L('Save changes', 'حفظ التعديلات')}
        </button>
      </>
    ),
    onMount(el) {
      ent.onMount?.(el, x, isNew);
      const save = async () => {
        const saveButton = el.querySelector('#cf_save');
        if (saveButton.disabled) return;
        const vals = read(el, fields);
        if (!valid(el, fields, ent, vals, x)) return;
        if (kind === 'household') {
          saveButton.disabled = true;
          const before = structuredClone(x);
          apply(ent, x, fields, vals);
          if (isNew) ent.list().unshift(x);
          refresh();
          if (!(await persist())) {
            if (isNew) {
              const i = ent.list().indexOf(x);
              if (i >= 0) ent.list().splice(i, 1);
            } else {
              Object.keys(x).forEach(k => delete x[k]);
              Object.assign(x, before);
            }
            saveButton.disabled = false;
            return toast(
              L('Household was not saved', 'لم تُحفظ العائلة'),
              L('Review the fields and try again.', 'راجع الحقول وحاول من جديد.'),
              'danger'
            );
          }
          closeOverlays();
          refresh();
          flash(kind, keyOf(ent, x));
          toast(
            isNew ? L('Household created', 'أُنشئت العائلة') : L('Changes saved', 'حُفظت التعديلات'),
            ent.name(x),
            'success'
          );
          return;
        }
        const before = structuredClone(x);
        apply(ent, x, fields, vals);
        closeOverlays();
        if (isNew) {
          ent.list().unshift(x);
          refresh();
          flash(kind, keyOf(ent, x));
          toast(L('Created', 'تمّ الإنشاء'), ent.name(x), 'success', {
            action: {
              label: L('Undo', 'تراجع'),
              fn: () => {
                const i = ent.list().indexOf(x);
                if (i > -1) ent.list().splice(i, 1);
                refresh();
              }
            }
          });
        } else {
          refresh();
          flash(kind, keyOf(ent, x));
          toast(L('Changes saved', 'حُفظت التعديلات'), ent.name(x), 'success', {
            action: {
              label: L('Undo', 'تراجع'),
              fn: () => {
                Object.keys(x).forEach(k => delete x[k]);
                Object.assign(x, before);
                refresh();
              }
            }
          });
        }
      };
      el.querySelector('#cf_save').addEventListener('click', save);
      el.querySelectorAll('input.input').forEach(i =>
        i.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
          }
        })
      );
      el.querySelector('#cf_del')?.addEventListener('click', () => remove(kind, keyOf(ent, x)));
    }
  });
}

/* Money is always given to or spent from a fund. A church with none yet is told so, with a button to add the first, instead
   of an empty list (I-20). */
export function fundReady() {
  if (D.FUNDS.length || pendingRoutes.has('finance')) return true;
  confirmAction({
    title: L('Add a fund first', 'أضف صندوقاً أولاً'),
    body: L(
      'This church has no fund yet. Every gift, pledge, appeal and expense belongs to one, for example a general fund.',
      'لا صندوق لهذه الكنيسة بعد. كل عطاء وتعهّد وحملة ومصروف يتبع صندوقاً، كالصندوق العام مثلاً.'
    ),
    cta: L('Add a fund', 'إضافة صندوق'),
    then: () => create('fund')
  });
  return false;
}
const FROM_A_FUND = ['expense', 'pledge', 'campaign'];

export const create = (kind, pre = {}) =>
  (!FROM_A_FUND.includes(kind) || fundReady()) && form(kind, Object.assign(ENT[kind].blank(), pre), true);

export function edit(kind, id) {
  const x = findRec(kind, id);
  if (x) form(kind, x, false);
}

export function remove(kind, id) {
  const ent = ENT[kind],
    x = findRec(kind, id);
  if (!x) return;
  const allowed = ent.canDelete ? ent.canDelete(x) : true;
  if (allowed !== true) {
    closeOverlays();
    return cannotDelete({ name: ent.name(x), reasons: [{ body: allowed }] });
  }
  confirmAction({
    title: L(...ent.del),
    danger: true,
    cta: L('Delete', 'حذف'),
    body: `${ent.name(x)}. ${ent.delNote ? L(...ent.delNote) : L('You can undo this straight after.', 'يمكنك التراجع فوراً بعد الحذف.')}`,
    then: async () => {
      if (ent.remove) {
        // a record the API cannot delete (a hymn is withdrawn) is changed by its own call, then reloaded
        try {
          await ent.remove(x);
          await hydrate();
          go(ent.home && S.route === ent.home ? ent.home : S.route);
          refresh();
          toast(L(...ent.removed), ent.name(x), 'success');
        } catch (error) {
          toast(L('That did not work', 'لم تنجح العملية'), error.message, 'warning');
        }
        return;
      }
      const arr = ent.list(),
        i = arr.indexOf(x);
      if (i < 0) return;
      arr.splice(i, 1);
      const undoSide = ent.onDelete?.(x);
      if (ent.home && S.route === ent.home && S.params[0] === String(id))
        go(ent.home); // it was open on its own page
      else refresh();
      toast(L('Deleted', 'حُذف'), ent.name(x), '', {
        action: {
          label: L('Undo', 'تراجع'),
          fn: () => {
            arr.splice(i, 0, x);
            undoSide?.();
            refresh();
          }
        }
      });
    }
  });
}

/** The ⋯ menu on a record: Edit, anything the view adds, Delete. */
export function menu(anchor, kind, id, extra = []) {
  openMenu(
    anchor,
    [
      ...(ENT[kind].fields ? [{ label: L('Edit', 'تعديل'), icon: 'edit', fn: () => edit(kind, id) }] : []),
      ...extra,
      { sep: true },
      { label: L('Delete', 'حذف'), icon: 'trash', danger: true, fn: () => remove(kind, id) }
    ],
    { width: 200 }
  );
}

/** The ⋯ button a view puts on a row or card. */
export const recBtn = (kind, id, label = L('Actions', 'إجراءات')) => (
  <button className="btn-icon dense rec" aria-label={label} aria-haspopup="menu" data-act={`rec-menu:${kind}|${id}`}>
    <Icon name="dots" size={17} />
  </button>
);
