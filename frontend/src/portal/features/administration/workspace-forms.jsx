/* Purpose: small building blocks shared by the workspace tabs: a form drawn from a list of field
   descriptions, opened in a drawer and sent through DrawerForm, plus helpers for the values the
   API wants (comma lists, UTC dates) and a plain list row.
   openForm can ask "Are you sure…?" inside the form before saving (confirm), and a field can be a list of choices with one
   sentence each (type 'choice') or any node (type 'node').
   Main members: openForm, Fields, csv, startOfDay, Row, Rows, Section, ReferenceBox. */
import { createContext, useContext, useState } from 'react';
import { t } from '../../../lib/i18n.js';
import { openDrawer, Panel } from '../../ui/ui.jsx';
import { Select } from '../../ui/components.jsx';
import { DrawerForm } from '../../ui/forms.jsx';
import { PhoneInput } from '../../ui/phone-input.jsx';

export const L = (en, ar) => t(en, ar);
export const csv = text =>
  String(text || '')
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);
export const startOfDay = date => (date ? `${date}T00:00:00Z` : null);
export const shortDay = value => (value ? String(value).slice(0, 10) : '—');

/* field: { name, label, type = 'text' | 'date' | 'number' | 'password' | 'textarea' | 'select' | 'check' | 'phone' (country code + number)
   | 'choice' (radio buttons; options [[value, label, one-sentence help]]) | 'node' (node: any element),
   required = true, options = [[value, label]], value, help, step (for numbers, e.g. 'any' for decimals) } */
export function Fields({ fields }) {
  return fields.map(f =>
    f.type === 'node' ? (
      <div key={f.name}>{f.node}</div>
    ) : f.type === 'choice' ? (
      <fieldset key={f.name} className="choice-list">
        <legend className="label">{f.label}</legend>
        {f.options.map(([v, l, help], i) => (
          <label key={v} className="choice">
            <input type="radio" name={f.name} value={v} defaultChecked={f.value ? f.value === v : i === 0} required />
            <span>
              <b>{l}</b>
              {help ? <span className="help">{help}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>
    ) : f.type === 'phone' ? (
      <PhoneInput
        key={f.name}
        name={f.name}
        label={f.label}
        value={f.value}
        required={f.required !== false}
        help={f.help}
      />
    ) : (
      <label key={f.name} className={f.type === 'check' ? 'check' : 'formrow'}>
        {f.type === 'check' ? (
          <>
            <input type="checkbox" name={f.name} defaultChecked={!!f.value} />
            {f.label}
          </>
        ) : (
          <>
            <span className="label">{f.label}</span>
            {f.type === 'select' ? (
              <Select name={f.name} defaultValue={f.value} required={f.required !== false}>
                {f.options.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            ) : f.type === 'textarea' ? (
              <textarea
                className="textarea"
                name={f.name}
                defaultValue={f.value || ''}
                required={f.required !== false}
                maxLength="2000"
              />
            ) : (
              <input
                className="input"
                name={f.name}
                type={f.type || 'text'}
                step={f.step}
                defaultValue={f.value || ''}
                required={f.required !== false}
                autoComplete={f.type === 'password' ? 'current-password' : 'off'}
                dir={f.type === 'text' || !f.type ? undefined : 'ltr'}
              />
            )}
            {f.help ? <span className="help">{f.help}</span> : null}
          </>
        )}
      </label>
    )
  );
}

/* confirm(values) → { question, yes } or null: the first press asks the question inside the form ("Are you sure you want to
   suspend?", owner, 2 December 2026) and the button becomes `yes`; the second press saves. Changing the answer asks again. */
export function openForm({ title, sub, intro, fields, save, done, label, saved, confirm }) {
  openDrawer({
    title,
    sub,
    body: (
      <ConfirmingForm save={save} done={done} label={label} saved={saved} confirm={confirm}>
        {intro ? <p className="help">{intro}</p> : null}
        <Fields fields={fields} />
      </ConfirmingForm>
    )
  });
}

function ConfirmingForm({ save, done, label, saved, confirm, children }) {
  const [asking, setAsking] = useState(null);
  const send = async values => {
    const ask = confirm?.(values) || null;
    if (ask && asking?.question !== ask.question) {
      setAsking(ask);
      throw new Error(''); // not saved yet: DrawerForm shows no error and the question appears
    }
    return save(values);
  };
  return (
    <DrawerForm
      save={send}
      done={done}
      label={asking ? asking.yes : label}
      saved={saved ?? L('Saved', 'حُفظ')}
      onChange={() => asking && setAsking(null)}
      buttonProps={asking ? { 'data-confirm': '' } : {}}
    >
      {children}
      {asking ? (
        <p className="alert alert-warning confirm-ask" role="alert" data-confirm-question="">
          {asking.question}
        </p>
      ) : null}
    </DrawerForm>
  );
}

/* One record: a heading, small lines, and the actions that apply to it. */
/* Inside Rows, a Row is a table row: the name with its first line, the other lines, then its actions (owner, 29 November
   2026: "I want it all to be a table"); elsewhere it stays a card. */
const InTable = createContext(false);
export const Row = ({ title, lines = [], actions = null, ...attrs }) => {
  const shown = lines.filter(Boolean);
  return useContext(InTable) ? (
    <tr {...attrs}>
      <td>
        <b>{title}</b>
        {shown[0] ? (
          <small className="dim" style={{ display: 'block' }}>
            {shown[0]}
          </small>
        ) : null}
      </td>
      <td className="dim">
        {shown.slice(1).map((line, i) => (
          <span key={i} style={{ display: 'block' }}>
            {line}
          </span>
        ))}
      </td>
      <td className="shrink">{actions ? <span className="row rows-actions">{actions}</span> : null}</td>
    </tr>
  ) : (
    <article {...attrs}>
      <div>
        <h3>{title}</h3>
        {shown.map((line, i) => (
          <p key={i} className={i ? 'help' : undefined}>
            {line}
          </p>
        ))}
      </div>
      {actions ? <div className="account-actions">{actions}</div> : null}
    </article>
  );
};

/* A list of Rows as a table with its column names (default: name, details, actions). */
export const Rows = ({ head, children }) => (
  <div className="tablewrap">
    <div className="tablescroll">
      <table className="tbl rows-table">
        <thead>
          <tr>
            {(head || [t('Name', 'الاسم'), t('Details', 'التفاصيل'), '']).map((h, i) => (
              <th key={i} className={i === 2 ? 'shrink' : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <InTable.Provider value={true}>{children}</InTable.Provider>
        </tbody>
      </table>
    </div>
  </div>
);

export const Section = ({ title, actions, children }) => (
  <Panel title={title} more={actions}>
    {children}
  </Panel>
);

/* Open a record by its reference: the API has no list for it, so its reference is what the account holds. */
export function ReferenceBox({ label, onOpen, extra = null }) {
  const [value, setValue] = useState(''),
    [error, setError] = useState('');
  const go = async e => {
    e.preventDefault();
    setError('');
    try {
      await onOpen(value.trim());
      setValue('');
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <form className="toolbar" onSubmit={go}>
      <input
        className="input"
        value={value}
        onChange={e => setValue(e.target.value)}
        placeholder={label}
        aria-label={label}
        required
      />
      {extra}
      <button className="btn btn-secondary btn-dense">{L('Open', 'فتح')}</button>
      {error ? (
        <span className="help-error" role="alert">
          {error}
        </span>
      ) : null}
    </form>
  );
}
