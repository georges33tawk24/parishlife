/* Purpose: one tick box per choice for a field that holds several values, in place of a text box where
   people typed values separated by commas (owner, 2 December 2026).
   Main members: CheckList (options or groups of options → checkboxes sharing one name, optional "Add another"
   for values not offered), checkedValues (the ticked values under an element), formValues (a form's values
   with every CheckList as an array, read with FormData.getAll).

   Usage: <CheckList name="skills" label="Skills" options={[['music', 'Music'], 'Reading']} value={['music']} allowOther />
   In a form: new FormData(form).getAll('skills'), or formValues(form).skills. A value already held that is not
   among the options is still shown, ticked, so editing never drops it. */
import { useRef, useState } from 'react';
import { t } from '../../lib/i18n.js';

/* [value, label] or a plain string (used as both) → { value, label } */
const norm = o =>
  Array.isArray(o) ? { value: String(o[0]), label: o[1] ?? String(o[0]) } : { value: String(o), label: String(o) };

/** The values ticked inside root (a CheckList, or any element holding one). */
export const checkedValues = root =>
  root ? [...root.querySelectorAll('input[type=checkbox][data-check-item]:checked')].map(c => c.value) : [];

/** Object.fromEntries(FormData) for a form, except that each CheckList's name holds the array of ticked values
    (empty when none is ticked, so "untick everything" is sent too). */
export function formValues(form) {
  const data = new FormData(form),
    out = Object.fromEntries(data);
  for (const box of form.querySelectorAll('[data-check-list]')) {
    const name = box.getAttribute('data-check-list');
    if (name) out[name] = data.getAll(name).map(String);
  }
  return out;
}

export function CheckList({
  name,
  id,
  label,
  options = [],
  groups = null,
  value = [],
  allowOther = false,
  otherLabel,
  help,
  columns = 220,
  onChange,
  empty
}) {
  const held = new Set((value || []).map(String));
  const sets = groups ? groups.map(([title, items]) => [title, items.map(norm)]) : [[null, options.map(norm)]];
  const offered = new Set(sets.flatMap(([, items]) => items.map(o => o.value)));
  /* values already held but not offered, then any added with "Add another" */
  const [extra, setExtra] = useState(() => [...held].filter(v => !offered.has(v)).map(v => ({ value: v, label: v })));
  const [typed, setTyped] = useState('');
  const box = useRef(null);
  const changed = () => onChange?.(checkedValues(box.current));
  const add = () => {
    const v = typed.trim();
    if (!v) return;
    setTyped('');
    if (offered.has(v) || extra.some(o => o.value === v)) {
      // already a choice: tick it instead of adding it twice
      const input = [...box.current.querySelectorAll('[data-check-item]')].find(c => c.value === v);
      if (input && !input.checked) {
        input.checked = true;
        changed();
      }
      return;
    }
    setExtra(list => [...list, { value: v, label: v, added: true }]);
    queueMicrotask(changed);
  };
  const tick = (o, i) => (
    <label key={o.value + i} className="check">
      <input
        type="checkbox"
        name={name}
        value={o.value}
        data-check-item=""
        defaultChecked={o.added || held.has(o.value)}
        onChange={changed}
      />
      <span>{o.label}</span>
    </label>
  );
  const grid = { gridTemplateColumns: `repeat(auto-fill,minmax(min(100%,${columns}px),1fr))` };
  const allSets = extra.length ? [...sets, [groups ? t('Other', 'غير ذلك') : null, extra]] : sets;
  const nothing = allSets.every(([, items]) => !items.length);
  return (
    <fieldset className="checklist" id={id} data-check-list={name} ref={box}>
      {label ? <legend className="label">{label}</legend> : null}
      {nothing && !allowOther ? (
        <p className="help">{empty || t('Nothing to choose from yet.', 'لا شيء للاختيار بعد.')}</p>
      ) : null}
      {allSets.map(([title, items], g) =>
        items.length ? (
          <div key={g} className="checklist-group">
            {title ? <div className="checklist-title">{title}</div> : null}
            <div className="checklist-items" style={grid}>
              {items.map(tick)}
            </div>
          </div>
        ) : null
      )}
      {allowOther ? (
        <div className="checklist-other">
          <input
            className="input"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault(); // Enter adds the value; it does not send the form
                add();
              }
            }}
            placeholder={otherLabel || t('Add another…', 'أضف غير ذلك…')}
            aria-label={otherLabel || t('Add another', 'أضف غير ذلك')}
            maxLength="120"
          />
          <button type="button" className="btn btn-secondary btn-dense" onClick={add} disabled={!typed.trim()}>
            {t('Add', 'إضافة')}
          </button>
        </div>
      ) : null}
      {help ? <span className="help">{help}</span> : null}
    </fieldset>
  );
}
