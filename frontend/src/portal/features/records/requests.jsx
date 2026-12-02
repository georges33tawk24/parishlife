/* The Requests page: the sacrament and certificate queue; the other review queues (memberships, guest
   requests, profile corrections) fold under one line that opens downwards. */
import { t } from '../../../lib/i18n.js';
import { S } from '../../model/store.js';
import { MEMBER_REQUESTS } from '../../model/data.js';
import { openOnlineRequest } from './online-requests.jsx';
import { sacraments } from './sacraments.jsx';

const L = (en, ar) => t(en, ar);

export const requests = () =>
  sacraments(
    'requests',
    /* the other review queues fold under one line (owner, 28 November 2026): open it to see them */
    <details className="request-queues-fold">
      <summary>
        {L('Other requests: memberships, guests, profile corrections', 'طلبات أخرى: العضويات، الزوّار، تصحيحات الملفات')}{' '}
        <span data-queue-count="guestrequests" />
      </summary>
      <div className="account-actions request-queues">
        <a className="btn btn-secondary" href="#/membershipreviews">
          {L('Parish memberships', 'عضويات الرعية')} <span data-queue-count="membershipreviews" />
        </a>
        <a className="btn btn-secondary" href="#/guestrequests">
          {L('Guest requests · no account', 'طلبات الزوّار · دون حساب')} <span data-queue-count="guestrequests" />
        </a>
        <a className="btn btn-secondary" href="#/profilereviews">
          {t('Profile corrections', 'تصحيحات الملفات')} <span data-queue-count="profilereviews" />
        </a>
      </div>
    </details>
  );

/* #/requests/online/<id> opens that online request over the list; the address then settles back on Requests. */
requests.mount = (host, first, second) => {
  /* Only the guest queue is counted here (from the loaded cases); the membership and profile queues
     belong to the People module and show no count until it provides one. */
  const waiting = MEMBER_REQUESTS.filter(r => r.origin === 'Guest' && r.status === 'submitted').length;
  host.querySelectorAll('[data-queue-count="guestrequests"]').forEach(el => {
    el.textContent = waiting ? String(waiting) : '';
  });
  sacraments.mount(host);
  if (first === 'online' && second) {
    S.params = [];
    history.replaceState(null, '', '#/requests');
    openOnlineRequest(second);
  }
};
