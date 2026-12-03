/* Purpose: the "your password" and "authenticator code" confirmation that super-admin, bishop and account
   changes ask for, always drawn in its own bordered box so it reads apart from the form's own fields
   (owner, 2 December 2026).
   Main members: ProofBox (the box, for hand-written forms), proofFields (the two field descriptions for a
   Fields list, already marked to be boxed), isProofField (which descriptions Fields groups into the box). */
import { t } from '../../lib/i18n.js';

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
