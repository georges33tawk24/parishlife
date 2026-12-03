/* Purpose: the "Register a parish" form (owner, 2 December 2026): the parish name first, its place, the church's contact numbers (as
   many landlines or mobiles as it has, each with its country code), and a "Link it to an archdiocese" button that opens a search box
   (type the archdiocese's name, pick it from the matches). Left unlinked, the parish is independent; a name typed but not picked is
   kept as the declared archdiocese. A bishop or archdiocese administrator must link it (the API requires it of them).
   The numbers are stored in the parish's one contact field, joined with " · " (at most 320 characters, as the API allows).
   Main member: openRegisterParish({ archdioceses, operator, save, done }). */
import { useState } from 'react';
import { t } from '../../../lib/i18n.js';
import { openDrawer } from '../../ui/ui.jsx';
import { DrawerForm } from '../../ui/forms.jsx';
import { PhoneInput } from '../../ui/phone-input.jsx';
import { SearchPick } from './search-pick.jsx';

const L = (en, ar) => t(en, ar);
const MAX_CONTACT = 320;

/* Several numbers, one row each; the first is required. Each row submits contact0, contact1, … */
function ContactNumbers() {
  const [rows, setRows] = useState([0]),
    [next, setNext] = useState(1);
  return (
    <fieldset className="contact-rows" data-church-contact="">
      <legend className="label">{L('Church contact', 'أرقام الكنيسة')}</legend>
      <p className="help">
        {L(
          'A landline or a mobile; add as many numbers as the church has.',
          'هاتف أرضي أو خلوي؛ أضف كل أرقام الكنيسة.'
        )}
      </p>
      {rows.map((id, i) => (
        <div key={id} className="contact-row">
          <PhoneInput name={'contact' + id} label={L('Number', 'الرقم') + ' ' + (i + 1)} required={i === 0} />
          {i ? (
            <button
              type="button"
              className="btn btn-ghost btn-dense"
              aria-label={L('Remove number', 'إزالة الرقم') + ' ' + (i + 1)}
              onClick={() => setRows(r => r.filter(x => x !== id))}
            >
              {L('Remove', 'إزالة')}
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className="btn btn-secondary btn-dense"
        data-add-number=""
        onClick={() => {
          setRows(r => [...r, next]);
          setNext(n => n + 1);
        }}
      >
        {L('Add another number', 'إضافة رقم آخر')}
      </button>
    </fieldset>
  );
}

/* Not linked until the button is pressed; then a search box over the archdioceses this account may register under. */
function ArchdioceseLink({ archdioceses, required }) {
  const [open, setOpen] = useState(required),
    [typed, setTyped] = useState('');
  if (!open)
    return (
      <div className="formrow" data-archdiocese-link="">
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
          {L('Link it to an archdiocese', 'ربطها بأبرشية')}
        </button>
        <span className="help">{L('Not linked, the parish is independent.', 'من دون ربط، تكون الرعية مستقلة.')}</span>
      </div>
    );
  return (
    <div className="formrow" data-archdiocese-link="">
      <span className="label">{L('Archdiocese', 'الأبرشية')}</span>
      <SearchPick
        name="archdioceseId"
        label={L('Type the archdiocese name', 'اكتب اسم الأبرشية')}
        items={archdioceses.map(a => ({ id: a.id, name: a.name || a.id, sub: a.locality }))}
        onText={setTyped}
        autoFocus
      />
      <input type="hidden" name="declaredArchdiocese" value={typed} />
      {required ? null : (
        <button
          type="button"
          className="btn btn-ghost btn-dense"
          onClick={() => {
            setOpen(false);
            setTyped('');
          }}
        >
          {L('Keep it independent', 'إبقاؤها مستقلة')}
        </button>
      )}
      <span className="help">
        {L(
          'Pick it from the matches. Not registered yet? Type its name: it is kept as the declared archdiocese.',
          'اخترها من النتائج. غير مسجّلة بعد؟ اكتب اسمها: يُحفظ كأبرشية معلنة.'
        )}
      </span>
    </div>
  );
}

export function openRegisterParish({ archdioceses, operator, save, done }) {
  openDrawer({
    title: L('Register a parish', 'تسجيل رعية'),
    body: (
      <DrawerForm
        data-register-parish=""
        label={L('Register', 'تسجيل')}
        saved={L('Parish registered', 'سُجّلت الرعية')}
        save={v => {
          const contact = Object.keys(v)
            .filter(k => /^contact\d+$/.test(k) && v[k])
            .map(k => v[k])
            .join(' · ');
          if (contact.length > MAX_CONTACT)
            throw new Error(L('Too many numbers for one church.', 'عدد الأرقام كبير جداً لكنيسة واحدة.'));
          if (!operator && !v.archdioceseId)
            throw new Error(L('Pick the archdiocese it belongs to.', 'اختر الأبرشية التي تتبع لها.'));
          return save({
            name: v.name,
            locality: v.locality,
            contact,
            archdioceseId: v.archdioceseId || '',
            // a typed name is kept only when no registered archdiocese was picked
            declaredArchdiocese: v.archdioceseId ? '' : (v.declaredArchdiocese || '').trim()
          });
        }}
        done={done}
      >
        <p className="help">
          {L(
            'Only ParishLife administrators, the bishop or his archdiocese administrators register a church. Linked to its archdiocese it is verified at once; then appoint its priest and hand him control.',
            'لا يسجّل الكنيسة إلا مشرفو ParishLife أو المطران أو مشرفو أبرشيته. إذا رُبطت بأبرشيتها تُوثَّق فوراً؛ ثم عيّن كاهنها وسلّمه الإدارة.'
          )}
        </p>
        <label className="formrow">
          <span className="label">{L('Parish name', 'اسم الرعية')}</span>
          <input className="input" name="name" required maxLength="200" autoComplete="off" />
        </label>
        <label className="formrow">
          <span className="label">{L('Locality', 'البلدة')}</span>
          <input className="input" name="locality" required maxLength="200" autoComplete="off" />
        </label>
        <ContactNumbers />
        <ArchdioceseLink archdioceses={archdioceses} required={!operator} />
      </DrawerForm>
    )
  });
}
