/* Purpose: the parish's call switches on Settings > Calls (owner, 2 December 2026): whoever manages the parish's settings turns video
   calls and voice calls on or off for the whole parish. The chat's call buttons follow them and the API refuses a call that is off.
   Main members: CallSwitches (the panel; each switch saves at once, with the current version), canManageCalls. */
import { useState } from 'react';
import { Panel, toast } from '../../ui/ui.jsx';
import { SwitchRow } from '../../ui/components.jsx';
import { t, fmtDate } from '../../../lib/i18n.js';
import { session } from '../../model/api.js';
import { forgetCallSettings, parishCallSettings, saveParishCallSettings } from '../../model/modules/communications.js';
import { useLoad } from '../administration/use-load.js';

const L = t;

/** Whether the signed-in account manages the open parish's settings (settings.manage). */
export const canManageCalls = () =>
  !!session.parishes.find(p => p.id === session.parishId)?.capabilities?.includes('settings.manage');

export function CallSwitches() {
  const parish = session.parishId;
  const { data, error, reload } = useLoad(() => parishCallSettings(parish), [parish]);
  const [saving, setSaving] = useState(false);
  if (error) return <p className="alert alert-danger">{error}</p>;
  if (!data) return null;
  const value = data.value;
  const save = async (video, voice) => {
    setSaving(true);
    try {
      await saveParishCallSettings(parish, data.version, video, voice);
      forgetCallSettings(parish);
      toast(L('Call settings saved', 'حُفظت إعدادات المكالمات'), '', 'success');
    } catch (e) {
      toast(e.message, '', 'danger');
    } finally {
      setSaving(false);
      reload();
    }
  };
  return (
    <Panel title={L('Calls', 'المكالمات')}>
      <p className="help">
        {L(
          'Parishioners and staff can call one another from a chat. Turn off what this parish does not want; the call button disappears and the call is refused.',
          'يستطيع أبناء الرعية والموظفون الاتصال ببعضهم من المحادثة. أوقف ما لا تريده الرعية؛ فيختفي زر الاتصال وتُرفض المكالمة.'
        )}
      </p>
      <SwitchRow
        key={'video' + data.version}
        label={L('Video calls', 'مكالمات الفيديو')}
        checked={value.videoCalls}
        disabled={saving}
        data-call-switch="video"
        onChange={e => save(e.target.checked, value.voiceCalls)}
      />
      <SwitchRow
        key={'voice' + data.version}
        label={L('Voice calls', 'المكالمات الصوتية')}
        checked={value.voiceCalls}
        disabled={saving}
        data-call-switch="voice"
        onChange={e => save(value.videoCalls, e.target.checked)}
      />
      {value.updatedAt ? (
        <p className="help">
          {L('Last changed', 'آخر تغيير')}: {fmtDate(value.updatedAt)}
        </p>
      ) : null}
    </Panel>
  );
}
