/* Purpose: folders and albums in the music library (owner, 2 December 2026): a row of folders above the list to filter by one,
   a drawer to create, rename and delete them, and on a hymn's page the folders and albums it is in. Whoever manages the music
   library (music.manage) organises it; everyone who reads the library filters by folder.
   Main members: FolderBar, manageFolders, HymnFolders, canOrganise. */
import { useState } from 'react';
import { t } from '../../../lib/i18n.js';
import { Icon, openDrawer, toast } from '../../ui/ui.jsx';
import { S, bus, is } from '../../model/store.js';
import { session } from '../../model/api.js';
import { MUSIC_FOLDERS } from '../../model/data.js';
import { hydrate } from '../../model/persist.js';
import { saveMusicFolder, removeMusicFolder, setHymnFolders } from '../../model/modules/calendar.js';
import { confirmAction } from '../../shared/dialogs.jsx';

const L = t;
const kindText = kind => (kind === 'Album' ? L('Album', 'ألبوم') : L('Folder', 'مجلّد'));
const glyph = kind => (kind === 'Album' ? 'music' : 'box');

/** Whether the signed-in account organises the music library (music.manage, or the priest). */
export const canOrganise = () =>
  is('priest') || !!session.parishes.find(p => p.id === session.parishId)?.capabilities?.includes('music.manage');

/* After a change: read the library again so the counts, the list and every hymn's folders agree with the API. */
const reload = async () => {
  await hydrate();
  bus.refresh();
};

/** The folders above the library: "All", then each folder and album with its number of songs; one press filters. */
export function FolderBar() {
  const chosen = (S.ui.music || {}).folder || '';
  const pick = id => {
    S.ui.music = { ...(S.ui.music || {}), folder: id };
    bus.refresh();
  };
  if (!MUSIC_FOLDERS.length && !canOrganise()) return null;
  return (
    <div className="row" style={{ gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }} data-music-folders="">
      <button type="button" className="chip" aria-pressed={!chosen} onClick={() => pick('')}>
        {L('All songs', 'كل الألحان')}
      </button>
      {MUSIC_FOLDERS.map(f => (
        <button
          key={f.id}
          type="button"
          className="chip"
          aria-pressed={chosen === f.id}
          onClick={() => pick(chosen === f.id ? '' : f.id)}
          title={kindText(f.kind)}
        >
          <Icon name={glyph(f.kind)} size={14} />
          <bdi>{f.name}</bdi> <span className="dim">{f.count}</span>
        </button>
      ))}
      {canOrganise() ? (
        <button type="button" className="btn btn-ghost btn-dense" onClick={manageFolders} data-music-folders-manage="">
          <Icon name="edit" size={15} />
          {L('Folders and albums', 'المجلّدات والألبومات')}
        </button>
      ) : null}
    </div>
  );
}

function FolderRow({ folder }) {
  const [name, setName] = useState(folder.name),
    [busy, setBusy] = useState(false);
  const rename = async e => {
    e.preventDefault();
    if (!name.trim() || name.trim() === folder.name) return;
    setBusy(true);
    try {
      await saveMusicFolder(folder, name.trim());
      toast(L('Renamed', 'أُعيدت التسمية'), '', 'success');
      await reload();
      manageFolders();
    } catch (error) {
      toast(error.message, '', 'danger');
      setBusy(false);
    }
  };
  const remove = () =>
    confirmAction({
      title: L('Delete this folder?', 'حذف هذا المجلّد؟'),
      body: L(
        `"${folder.name}" is deleted. Its songs stay in the library.`,
        `يُحذف «${folder.name}». تبقى ألحانه في المكتبة.`
      ),
      cta: L('Delete', 'حذف'),
      danger: true,
      onBack: manageFolders,
      then: async () => {
        try {
          await removeMusicFolder(folder);
          if ((S.ui.music || {}).folder === folder.id) S.ui.music = { ...S.ui.music, folder: '' };
          toast(L('Folder deleted', 'حُذف المجلّد'), '', 'success');
          await reload();
          manageFolders();
        } catch (error) {
          toast(error.message, '', 'danger');
        }
      }
    });
  return (
    <form className="listrow" style={{ paddingInline: 0, gap: '8px' }} onSubmit={rename}>
      <Icon name={glyph(folder.kind)} size={16} />
      <input
        className="input grow"
        value={name}
        maxLength="100"
        required
        onChange={e => setName(e.target.value)}
        aria-label={L('Name of', 'اسم') + ' ' + folder.name}
      />
      <span className="dim" style={{ whiteSpace: 'nowrap' }}>
        {kindText(folder.kind)} · {folder.count}
      </span>
      <button type="submit" className="btn btn-secondary btn-dense" disabled={busy || name.trim() === folder.name}>
        {L('Rename', 'إعادة تسمية')}
      </button>
      <button
        type="button"
        className="iconbtn"
        onClick={remove}
        aria-label={L('Delete', 'حذف') + ' ' + folder.name}
        title={L('Delete', 'حذف')}
      >
        <Icon name="trash" size={16} />
      </button>
    </form>
  );
}

function NewFolder() {
  const [name, setName] = useState(''),
    [kind, setKind] = useState('Folder'),
    [busy, setBusy] = useState(false);
  const create = async e => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await saveMusicFolder(null, name.trim(), kind);
      toast(kind === 'Album' ? L('Album created', 'أُنشئ الألبوم') : L('Folder created', 'أُنشئ المجلّد'), '', 'success');
      await reload();
      manageFolders();
    } catch (error) {
      toast(error.message, '', 'danger');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={create} style={{ marginTop: '16px' }} data-music-folder-new="">
      <div className="formrow">
        <label className="label" htmlFor="mf-name">
          {L('New folder or album', 'مجلّد أو ألبوم جديد')}
        </label>
        <input
          id="mf-name"
          className="input"
          value={name}
          maxLength="100"
          required
          placeholder={L('For example: Christmas, Marian hymns', 'مثلاً: الميلاد، تراتيل العذراء')}
          onChange={e => setName(e.target.value)}
        />
      </div>
      <fieldset className="formrow" style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
        <legend className="label">{L('Kind', 'النوع')}</legend>
        <div className="row" style={{ gap: '16px' }}>
          {['Folder', 'Album'].map(k => (
            <label key={k} className="row" style={{ gap: '6px' }}>
              <input type="radio" name="mf-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              {kindText(k)}
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
        <Icon name="plus" size={16} />
        {L('Create', 'إنشاء')}
      </button>
    </form>
  );
}

/** The drawer where the library's folders and albums are created, renamed and deleted. */
export function manageFolders() {
  openDrawer({
    title: L('Folders and albums', 'المجلّدات والألبومات'),
    sub: L(
      'Organise hymns and songs. A song can be in several folders and albums; open a song to choose where it goes.',
      'نظّم التراتيل والألحان. يمكن أن يكون اللحن في عدّة مجلّدات وألبومات؛ افتح اللحن لتختار مكانه.'
    ),
    body: (
      <>
        {MUSIC_FOLDERS.length ? (
          MUSIC_FOLDERS.map(f => <FolderRow key={f.id + f.version} folder={f} />)
        ) : (
          <p className="help">{L('No folders or albums yet.', 'لا مجلّدات أو ألبومات بعد.')}</p>
        )}
        <NewFolder />
      </>
    )
  });
}

/** On a hymn's page: the folders and albums its song is in, ticked and saved at once by whoever organises the library. */
export function HymnFolders({ hymn }) {
  const [chosen, setChosen] = useState(() => new Set(hymn.folders || [])),
    [busy, setBusy] = useState(false);
  const organise = canOrganise();
  const placed = MUSIC_FOLDERS.filter(f => (hymn.folders || []).includes(f.id));
  if (!organise)
    return placed.length ? (
      <p className="t-caption dim" style={{ marginTop: '8px' }}>
        {L('In', 'في')}: {placed.map(f => f.name).join(' · ')}
      </p>
    ) : null;
  const dirty =
    chosen.size !== (hymn.folders || []).length || [...chosen].some(id => !(hymn.folders || []).includes(id));
  const save = async () => {
    setBusy(true);
    try {
      await setHymnFolders(hymn.id, [...chosen]);
      toast(L('Folders saved', 'حُفظت المجلّدات'), '', 'success');
      await reload();
    } catch (error) {
      toast(error.message, '', 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <fieldset className="card card-flat" style={{ padding: '12px 16px', margin: '12px 0 0' }} data-hymn-folders="">
      <legend className="label">{L('Folders and albums', 'المجلّدات والألبومات')}</legend>
      {MUSIC_FOLDERS.length ? (
        <div className="row" style={{ gap: '8px 18px', flexWrap: 'wrap' }}>
          {MUSIC_FOLDERS.map(f => (
            <label key={f.id} className="row" style={{ gap: '6px' }}>
              <input
                type="checkbox"
                checked={chosen.has(f.id)}
                onChange={e => {
                  const next = new Set(chosen);
                  if (e.target.checked) next.add(f.id);
                  else next.delete(f.id);
                  setChosen(next);
                }}
              />
              <Icon name={glyph(f.kind)} size={14} />
              <bdi>{f.name}</bdi>
            </label>
          ))}
          <button type="button" className="btn btn-secondary btn-dense" disabled={busy || !dirty} onClick={save}>
            {L('Save', 'حفظ')}
          </button>
        </div>
      ) : (
        <p className="help">
          {L('No folders or albums yet.', 'لا مجلّدات أو ألبومات بعد.')}{' '}
          <button type="button" className="btn btn-ghost btn-dense" onClick={manageFolders}>
            {L('Create one', 'أنشئ واحداً')}
          </button>
        </p>
      )}
    </fieldset>
  );
}
