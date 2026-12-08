/* Purpose: the "your password" and "authenticator code" confirmation that super-admin, bishop and account
   changes ask for, always drawn in its own bordered box so it reads apart from the form's own fields
   (owner, 2 December 2026).
   Main members: ProofBox (the box, for hand-written forms), proofFields (the two field descriptions for a
   Fields list, already marked to be boxed), isProofField (which descriptions Fields groups into the box), accountHasPassword and FreshSignInNote (an account
   without a ParishLife password is never asked for one: its recent sign-in stands in, owner, 8 December 2026). */
import { t } from '../../lib/i18n.js';
import { session, signOut } from '../model/api.js';

/** The bordered box. children: the password and code inputs; title: optional heading. */
export function ProofBox({ title, note, children }) {
  return (
    <fieldset className="proofbox">
      <legend>{title || t('Confirm it is you', 'تأكيد هويتك')}</legend>
      {note ? <p className="help">{note}</p> : null}
      {children}
    </fieldset>
  );
}

/** A Fields description that belongs inside the box: marked proof, or one of the API's proof names. */
export const isProofField = f => !!f && (f.proof === true || f.name === 'currentPassword' || f.name === 'currentCode');

/** The two fields most confirmations send as currentPassword and currentCode, ready for a Fields list. */
export const proofFields = () => [
  { name: 'currentPassword', label: t('Your password', 'كلمة مرورك'), type: 'password', proof: true },
  { name: 'currentCode', label: t('Authenticator code', 'رمز المصادقة'), type: 'code', proof: true }
];

/* Whether the signed-in account has a ParishLife password (auth/me hasPassword); an account made with Google, Microsoft
   or a passkey has none and is never asked for one. */
export const accountHasPassword = () => session.accountUser?.hasPassword !== false;

/* For an account without a password: its recent sign-in stands in (the API allows 15 minutes); otherwise sign in again. */
export function FreshSignInNote() {
  return (
    <div className="proof-fresh" data-fresh-sign-in="">
      <p className="help">
        {t(
          'This account has no ParishLife password, so your sign-in confirms it is you: it works within 15 minutes of signing in with Google, Microsoft or your passkey. Signed in earlier? Sign in again first.',
          'لا كلمة مرور ParishLife لهذا الحساب، فدخولك يؤكّد أنك أنت: يصلح خلال ١٥ دقيقة من الدخول عبر Google أو Microsoft أو مفتاح المرور. دخلت قبل ذلك؟ ادخل من جديد أولاً.'
        )}
      </p>
      <button
        type="button"
        className="btn btn-secondary btn-dense"
        data-sign-in-again=""
        onClick={async () => {
          await signOut().catch(() => {});
          location.assign('index.html');
        }}
      >
        {t('Sign in again', 'الدخول من جديد')}
      </button>
    </div>
  );
}
