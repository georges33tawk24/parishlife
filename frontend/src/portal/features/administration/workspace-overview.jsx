/* The platform operator's site analytics, on the Analytics tab of Administration. It reuses the Insights page's part on the same API
   call (GET /api/administration/insights). The parish follow-up (CRM) is no longer a separate list here: it is a column of the
   Organizations parish table, each row opening its CRM record (owner, 2 December 2026); the full follow-up list stays in Insights.
   Nothing new is counted or stored here.
   Main member: PlatformOverview. */
import { t } from '../../../lib/i18n.js';
import { Visits } from './insights.jsx';

const L = (en, ar) => t(en, ar);

export function PlatformOverview() {
  return (
    <div data-platform-overview="">
      <section aria-labelledby="overview-site">
        <div className="panel-h" style={{ marginTop: 8 }}>
          <h2 id="overview-site">{L('Site analytics', 'تحليلات الموقع')}</h2>
          <div className="more">
            <a className="btn btn-ghost btn-dense" href="#/insights">
              {L('Open in Insights', 'فتح في المؤشرات')}
            </a>
          </div>
        </div>
        <Visits />
      </section>
    </div>
  );
}
