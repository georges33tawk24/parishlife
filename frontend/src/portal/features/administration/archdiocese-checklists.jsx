/* Purpose: the archdiocese's checklist for each sacrament: what a family must bring or do first, in English and Arabic. A saved
   list replaces each parish's own list for that sacrament; an empty one clears it, and parishes use their own again. Nothing is
   suggested: the archdiocese types every line.
   Main member: ChecklistSection. */
import { useState } from 'react';
import { ListSkeleton, Pill, toast } from '../../ui/ui.jsx';
import { IconBtn } from '../../ui/components.jsx';
import * as D from '../../model/modules/archdiocese.js';
import { kindLabel } from '../records/records-shared.jsx';
import { useLoad } from './use-load.js';
import { L, Section } from './workspace-forms.jsx';

const MAX = 30;
/* the portal's own word for each sacrament of the API (records-shared.jsx KIND) */
const nameOf = s => kindLabel(s === 'FirstCommunion' ? 'communion' : s.toLowerCase());
const asItems = set => (set?.items || []).map(i => ({ key: i.key, label: i.label || '', labelAr: i.labelAr || '' }));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function ChecklistSection({ archdiocese }) {
  const { data, error, reload } = useLoad(() => D.listChecklists(archdiocese.id), [archdiocese.id]);
  const [sacrament, setSacrament] = useState(D.SACRAMENTS[0]);
  // edits not saved yet, by sacrament, so looking at another sacrament loses nothing
  const [edits, setEdits] = useState({});
  if (error && !data) return <p className="alert alert-danger">{error}</p>;
  if (!data) return <ListSkeleton />;
  const saved = data.find(s => s.sacrament === sacrament);
  const clean = { items: asItems(saved), block: !!saved?.blockSchedulingUntilMet };
  const edit = edits[sacrament] || clean;
  const put = next => setEdits(all => ({ ...all, [sacrament]: next }));
  const drop = () => setEdits(({ [sacrament]: _, ...rest }) => rest);
  return (
    <Section title={L('Sacrament checklists', 'لوائح الأسرار')}>
      <p className="help">
        {L(
          'What a family must bring or do before each sacrament. Every parish uses your list instead of its own.',
          'ما على العائلة إحضاره أو القيام به قبل كل سرّ. تعتمد كل رعية لائحتك بدل لائحتها.'
        )}
      </p>
      <div className="seg arch-tabs" role="group" aria-label={L('Sacrament', 'السرّ')}>
        {D.SACRAMENTS.map(s => (
          <button
            key={s}
            type="button"
            aria-pressed={s === sacrament}
            data-sacrament={s}
            onClick={() => setSacrament(s)}
          >
            {nameOf(s)}
            <span className="badge">{data.find(x => x.sacrament === s)?.items.length || 0}</span>
            {edits[s] ? (
              <>
                {' '}
                <span aria-hidden="true">•</span>
                <span className="sr-only">{L('not saved', 'غير محفوظ')}</span>
              </>
            ) : null}
          </button>
        ))}
      </div>
      <Checklist
        key={sacrament}
        archdiocese={archdiocese}
        sacrament={sacrament}
        saved={saved}
        edit={edit}
        dirty={!same(edit, clean)}
        put={put}
        drop={drop}
        done={async () => {
          await reload();
          drop();
        }}
      />
    </Section>
  );
}

function Checklist({ archdiocese, sacrament, saved, edit, dirty, put, drop, done }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [asking, setAsking] = useState(false);
  const items = edit.items;
  const set = (i, part) => put({ ...edit, items: items.map((x, n) => (n === i ? { ...x, ...part } : x)) });
  const move = (i, by) => {
    const next = [...items];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    put({ ...edit, items: next });
  };
  const save = async ev => {
    ev.preventDefault();
    const filled = items.filter(x => x.label.trim() || x.labelAr.trim());
    // clearing a list that parishes use now is asked once
    if (!filled.length && saved && !asking) return setAsking(true);
    setBusy(true);
    setError('');
    try {
      await D.saveChecklist(archdiocese.id, { sacrament, version: saved?.version, items: filled, block: edit.block });
      setAsking(false);
      await done();
      toast(
        filled.length ? L('Checklist saved', 'حُفظت اللائحة') : L('Checklist cleared', 'مُحيت اللائحة'),
        '',
        'success'
      );
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  return (
    <form className="arch-checklist" data-checklist={sacrament} onSubmit={save} onChange={() => setAsking(false)}>
      <p className="help">
        {saved ? (
          <Pill label={L('In use in every parish', 'معتمدة في كل الرعايا')} tone="success" />
        ) : (
          L('No list yet: each parish uses its own.', 'لا لائحة بعد: تعتمد كل رعية لائحتها.')
        )}
      </p>
      {items.length ? (
        <ol className="arch-items">
          {items.map((x, i) => (
            <li key={x.key}>
              <span className="arch-n">{i + 1}</span>
              <input
                className="input"
                value={x.label}
                maxLength="200"
                dir="ltr"
                placeholder={L('In English', 'بالإنكليزية')}
                aria-label={L('In English', 'بالإنكليزية') + ' ' + (i + 1)}
                onChange={ev => set(i, { label: ev.target.value })}
              />
              <input
                className="input"
                value={x.labelAr}
                maxLength="200"
                dir="rtl"
                lang="ar"
                placeholder={L('In Arabic', 'بالعربية')}
                aria-label={L('In Arabic', 'بالعربية') + ' ' + (i + 1)}
                onChange={ev => set(i, { labelAr: ev.target.value })}
              />
              <span className="arch-acts">
                <button
                  type="button"
                  className="btn btn-ghost btn-dense"
                  disabled={i === 0}
                  aria-label={L('Move up', 'إلى الأعلى') + ' ' + (i + 1)}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-dense"
                  disabled={i === items.length - 1}
                  aria-label={L('Move down', 'إلى الأسفل') + ' ' + (i + 1)}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <IconBtn
                  type="button"
                  ico="trash"
                  label={L('Remove', 'إزالة') + ' ' + (i + 1)}
                  onClick={() => put({ ...edit, items: items.filter((_, n) => n !== i) })}
                />
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      <p>
        <button
          type="button"
          className="btn btn-secondary btn-dense"
          data-item-add=""
          disabled={items.length >= MAX}
          onClick={() => put({ ...edit, items: [...items, { key: D.newKey(), label: '', labelAr: '' }] })}
        >
          {L('Add a line', 'إضافة سطر')}
        </button>
      </p>
      <label className="check">
        <input type="checkbox" checked={edit.block} onChange={ev => put({ ...edit, block: ev.target.checked })} />
        {L('The date is confirmed only when every line is done', 'لا يُؤكَّد الموعد إلا بعد إتمام كل الأسطر')}
      </label>
      {asking ? (
        <p className="alert alert-warning" role="alert">
          {L(
            'This clears the list. Each parish goes back to its own. Press again to clear it.',
            'هذا يمحو اللائحة وتعود كل رعية إلى لائحتها. اضغط مجدداً لمحوها.'
          )}
        </p>
      ) : null}
      <p className="help-error" role="alert">
        {error}
      </p>
      <p className="arch-foot">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || !dirty || (!items.length && !saved)}
          data-checklist-save=""
        >
          {asking ? L('Clear the list', 'محو اللائحة') : L('Save', 'حفظ')}
        </button>
        {dirty ? (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={drop}>
            {L('Undo changes', 'تراجع عن التغييرات')}
          </button>
        ) : null}
      </p>
    </form>
  );
}
