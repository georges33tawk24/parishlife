/* Purpose: pick one item from a list by typing its name instead of opening a long dropdown (owner, 2 December 2026: "type the
   archdiocese name, pick from matches; not a dropdown"; the same for the parish a person is added to). The matches show as buttons
   under the search box; the picked one shows with a way to change it. A hidden input carries the picked id under `name`.
   Main member: SearchPick ({ items: [{ id, name, sub }], name, label, placeholder, value, onPick, autoFocus }). */
import { useState } from 'react';
import { t, matches } from '../../../lib/i18n.js';

export function SearchPick({ items, name, label, placeholder, value = '', onPick, autoFocus = false, onText }) {
  const [picked, setPicked] = useState(value),
    [q, setQ] = useState('');
  const chosen = items.find(i => i.id === picked);
  const pick = id => {
    setPicked(id);
    setQ('');
    onPick?.(id);
  };
  const found = q.trim() ? items.filter(i => matches([i.name, i.sub].filter(Boolean).join(' '), q)).slice(0, 8) : [];
  return (
    <div className="search-pick" data-search-pick={name || ''}>
      {name ? <input type="hidden" name={name} value={picked} /> : null}
      {chosen ? (
        <div className="search-pick-chosen">
          <span>
            <b>{chosen.name}</b>
            {chosen.sub ? <small className="dim"> · {chosen.sub}</small> : null}
          </span>
          <button type="button" className="btn btn-ghost btn-dense" onClick={() => pick('')}>
            {t('Change', 'تغيير')}
          </button>
        </div>
      ) : (
        <>
          <input
            className="input"
            type="search"
            value={q}
            aria-label={label}
            placeholder={placeholder || label}
            autoFocus={autoFocus}
            onChange={e => {
              setQ(e.target.value);
              onText?.(e.target.value);
            }}
          />
          {q.trim() ? (
            found.length ? (
              <ul className="search-pick-list" role="listbox" aria-label={label}>
                {found.map(i => (
                  <li key={i.id}>
                    <button type="button" role="option" aria-selected="false" onClick={() => pick(i.id)}>
                      <b>{i.name}</b>
                      {i.sub ? <small className="dim"> · {i.sub}</small> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="help">{t('No match.', 'لا نتيجة مطابقة.')}</p>
            )
          ) : null}
        </>
      )}
    </div>
  );
}
