/* Purpose: grouped permission checkboxes for office access. Ticking an area (People, Finance, …) ticks all
   its permissions; opening the area lets single permissions be unticked. A role (administrator, secretary,
   treasurer…) ticks its usual set in one press, which can then be adjusted. The priest's approval of requests
   (clergy.approve) can be handed to office staff (owner, 28 November 2026); grant administration is not offered.
   The same grouped boxes choose a priest's or archdiocese staff member's duties, and the permissions a grant refuses
   (owner, 2 December 2026: checkboxes everywhere, nothing comma separated or hidden under "Advanced").
   Main members: PERMISSION_GROUPS, ROLES, PRIEST_DUTY_GROUPS, PRIEST_ROLES, ARCHDIOCESE_DUTY_GROUPS and PermissionPicker
   (checkboxes named `allow` by default, or the given name, read with FormData.getAll). */
import { useState } from 'react';
import { L } from './workspace-forms.jsx';

export const PERMISSION_GROUPS = [
  [
    L('People', 'الأشخاص'),
    [
      ['people.read', L('See people', 'رؤية الأشخاص')],
      ['people.write', L('Add and edit people', 'إضافة الأشخاص وتعديلهم')]
    ]
  ],
  [
    L('Requests and sacraments', 'الطلبات والأسرار'),
    [
      ['requests.manage', L('Handle requests', 'معالجة الطلبات')],
      ['clergy.approve', L('Approve for the priest', 'الموافقة عن الكاهن')],
      ['sacraments.record', L('Record sacraments', 'تسجيل الأسرار')],
      ['documents.release', L('Release documents', 'تسليم الوثائق')]
    ]
  ],
  [
    L('Calendar and facilities', 'التقويم والمرافق'),
    [
      ['schedule.read', L('See the calendar', 'رؤية التقويم')],
      ['schedule.manage', L('Edit the calendar', 'تعديل التقويم')],
      ['schedule.publish', L('Publish the calendar', 'نشر التقويم')],
      ['facilities.manage', L('Manage facilities', 'إدارة المرافق')]
    ]
  ],
  [L('Ministries', 'الأخويات'), [['ministries.manage', L('Manage ministries', 'إدارة الأخويات')]]],
  [
    L('Registrations', 'التسجيلات'),
    [
      ['registrations.manage', L('Manage registrations', 'إدارة التسجيلات')],
      ['registrations.checkin', L('Check people in', 'تسجيل الحضور')]
    ]
  ],
  [
    L('Finance', 'المالية'),
    [
      ['finance.read', L('See finances', 'رؤية المالية')],
      ['finance.enter', L('Enter amounts', 'إدخال المبالغ')],
      ['finance.approve', L('Approve', 'الموافقة')],
      ['finance.post', L('Post to the books', 'الترحيل إلى الدفاتر')]
    ]
  ],
  [
    L('Communication', 'التواصل'),
    [
      ['communications.manage', L('Send messages', 'إرسال الرسائل')],
      ['publishing.manage', L('Edit the public page', 'تعديل الصفحة العامة')]
    ]
  ],
  [
    L('Administration', 'الإدارة'),
    [
      ['parish.manage', L('Parish details', 'تفاصيل الرعية')],
      ['settings.manage', L('Settings', 'الإعدادات')],
      ['billing.read', L('See billing', 'رؤية الفوترة')],
      ['billing.manage', L('Manage billing', 'إدارة الفوترة')],
      ['reports.read', L('Reports', 'التقارير')],
      ['audit.read', L('Audit history', 'سجل التدقيق')],
      ['imports.manage', L('Imports', 'الاستيراد')],
      ['exports.manage', L('Exports', 'التصدير')],
      ['workflows.manage', L('Workflows', 'سير العمل')]
    ]
  ]
];

const all = PERMISSION_GROUPS.flatMap(([, items]) => items.map(([k]) => k));
/* The usual set for each office role; the boxes stay editable after choosing one. */
export const ROLES = [
  [L('Parish administrator', 'مشرف الرعية'), all.filter(k => k !== 'clergy.approve')],
  [
    L('Secretary', 'أمين السرّ'),
    [
      'people.read',
      'people.write',
      'requests.manage',
      'sacraments.record',
      'documents.release',
      'schedule.read',
      'schedule.manage',
      'facilities.manage',
      'registrations.manage',
      'registrations.checkin',
      'communications.manage'
    ]
  ],
  [
    L('Treasurer', 'أمين الصندوق'),
    ['people.read', 'finance.read', 'finance.enter', 'finance.approve', 'finance.post', 'reports.read']
  ],
  [L('Communications', 'التواصل'), ['people.read', 'communications.manage', 'publishing.manage', 'schedule.read']],
  [L('Reception / check-in', 'الاستقبال / الحضور'), ['people.read', 'registrations.checkin', 'schedule.read']]
];

/* The duties a bishop may give a parish priest (the API's StaffAppointmentRules.PriestDuties), grouped like the office
   permissions (owner, 2 December 2026: checkboxes, not a comma-separated list). */
export const PRIEST_DUTY_GROUPS = [
  [
    L('People', 'الأشخاص'),
    [
      ['people.read', L('See people', 'رؤية الأشخاص')],
      ['people.write', L('Add and edit people', 'إضافة الأشخاص وتعديلهم')],
      ['people.medical.manage', L('Medical and safety notes', 'الملاحظات الطبية والسلامة')]
    ]
  ],
  [
    L('Requests and sacraments', 'الطلبات والأسرار'),
    [
      ['requests.manage', L('Handle requests', 'معالجة الطلبات')],
      ['sacraments.record', L('Record sacraments', 'تسجيل الأسرار')],
      ['documents.release', L('Release documents', 'تسليم الوثائق')]
    ]
  ],
  [
    L('Calendar and facilities', 'التقويم والمرافق'),
    [
      ['schedule.read', L('See the calendar', 'رؤية التقويم')],
      ['schedule.manage', L('Edit the calendar', 'تعديل التقويم')],
      ['schedule.publish', L('Publish the calendar', 'نشر التقويم')],
      ['music.manage', L('Music and hymns', 'الموسيقى والتراتيل')],
      ['facilities.manage', L('Manage facilities', 'إدارة المرافق')]
    ]
  ],
  [
    L('Ministries', 'الأخويات'),
    [
      ['ministries.manage', L('Manage ministries', 'إدارة الأخويات')],
      ['ministries.attendance.record', L('Record attendance', 'تسجيل الحضور')],
      ['ministries.attendance.review', L('Review attendance', 'مراجعة الحضور')],
      ['ministries.rsvp.private.read', L('See private replies', 'رؤية الردود الخاصة')],
      ['ministries.formation.record', L('Record formation', 'تسجيل التنشئة')],
      ['ministries.formation.review', L('Review formation', 'مراجعة التنشئة')],
      ['ministries.resources.manage', L('Manage resources', 'إدارة الموارد')],
      ['ministries.volunteers.manage', L('Manage volunteers', 'إدارة المتطوعين')]
    ]
  ],
  [
    L('Registrations', 'التسجيلات'),
    [
      ['registrations.manage', L('Manage registrations', 'إدارة التسجيلات')],
      ['registrations.checkin', L('Check people in', 'تسجيل الحضور')]
    ]
  ],
  [
    L('Incidents', 'الحوادث'),
    [
      ['incidents.record', L('Record incidents', 'تسجيل الحوادث')],
      ['incidents.manage', L('Manage incidents', 'إدارة الحوادث')]
    ]
  ],
  [
    L('Communication and reports', 'التواصل والتقارير'),
    [
      ['publishing.manage', L('Edit the public page', 'تعديل الصفحة العامة')],
      ['reports.read', L('Reports', 'التقارير')]
    ]
  ]
];
export const PRIEST_ROLES = [
  [L('All parish duties', 'كل مهام الرعية'), PRIEST_DUTY_GROUPS.flatMap(([, items]) => items.map(([k]) => k))]
];
/* An archdiocese staff member's duties (StaffAppointmentRules.ArchdioceseDuties). */
export const ARCHDIOCESE_DUTY_GROUPS = [
  [
    L('Archdiocese', 'الأبرشية'),
    [
      ['archdiocese.read', L('See the archdiocese', 'رؤية الأبرشية')],
      ['archdiocese.appointments.read', L('See its appointments', 'رؤية تعييناتها')]
    ]
  ]
];

/* groups: [[title, [[key, label]]]]; name: the checkbox name read with FormData.getAll; roles: preset buttons ([] for none);
   legend: the question above the boxes; initial: keys ticked at first. */
export function PermissionPicker({
  groups = PERMISSION_GROUPS,
  name = 'allow',
  roles = ROLES,
  legend = L('What this person may do', 'ما يمكن لهذا الشخص فعله'),
  help = '',
  initial = []
} = {}) {
  const [chosen, setChosen] = useState(() => new Set(initial));
  const toggle = (keys, on) =>
    setChosen(prev => {
      const next = new Set(prev);
      keys.forEach(k => (on ? next.add(k) : next.delete(k)));
      return next;
    });
  return (
    <fieldset className="perm-picker" data-picker={name}>
      <legend className="label">{legend}</legend>
      {help ? <p className="help">{help}</p> : null}
      <div
        className="perm-roles"
        role="group"
        aria-label={L('Start from a role', 'ابدأ من دور')}
        hidden={!roles.length || undefined}
      >
        {roles.map(([label, keys]) => (
          <button
            key={label}
            type="button"
            className="btn btn-secondary btn-dense"
            aria-pressed={keys.length === chosen.size && keys.every(k => chosen.has(k))}
            onClick={() => setChosen(new Set(keys))}
            data-role-preset=""
          >
            {label}
          </button>
        ))}
      </div>
      {groups.map(([title, items]) => {
        const keys = items.map(([k]) => k);
        const count = keys.filter(k => chosen.has(k)).length;
        return (
          <details key={title} className="perm-group">
            <summary>
              <label className="check" onClick={e => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={count === keys.length}
                  ref={el => el && (el.indeterminate = count > 0 && count < keys.length)}
                  onChange={e => toggle(keys, e.target.checked)}
                />
                {title}
              </label>
              <span className="help">
                {count}/{keys.length}
              </span>
            </summary>
            {items.map(([key, label]) => (
              <label key={key} className="check perm-item">
                <input
                  type="checkbox"
                  name={name}
                  value={key}
                  checked={chosen.has(key)}
                  onChange={e => toggle([key], e.target.checked)}
                />
                {label}
              </label>
            ))}
          </details>
        );
      })}
    </fieldset>
  );
}
