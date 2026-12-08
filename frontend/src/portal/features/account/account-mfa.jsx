/* Purpose: two-factor sign-in on My account: whether an authenticator app is on, setting one up or replacing it,
   and replacing the recovery codes.
   Main members: Mfa (the panel section), SetupForm (with Steps and QrCode), CodesForm, RecoveryCodes.

   Routes: GET auth/mfa/status, POST auth/mfa/enrollment (stage a new authenticator), POST
   auth/mfa/enrollment/complete (prove it with a code from it), POST auth/mfa/recovery-codes. The API shows the
   recovery codes once and signs every session out when a method changes, so the codes screen ends in sign-in.
   Setup is four steps (owner, 8 December 2026): get an app, scan the QR code (drawn here by lib/qr.js; the key is the
   fallback), enter the code (wrong codes say why and can be retried, Start over restarts), save the recovery codes. An
   account without a password confirms with a recent sign-in instead (ProofFields). */
import { useState } from 'react';
import { beginMfa, completeMfa, replaceRecoveryCodes } from '../../model/account.js';
import { ProofFields, proofOf, endSession } from './account-security.jsx';
import { t } from '../../../lib/i18n.js';
import { qrMatrix, qrSvgPath } from '../../../lib/qr.js';
import { openDrawer, toast } from '../../ui/ui.jsx';

const day = value => {
  const d = new Date(value);
  return Number.isNaN(+d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

/* The new recovery codes, shown once. Continuing ends the session, as the API has already done. */
function RecoveryCodes({ codes }) {
  return (
    <div data-recovery-codes="">
      <p className="help">
        {t(
          'Keep these recovery codes somewhere safe. Each works once if you lose your authenticator app. They are shown only now, and any earlier codes no longer work.',
          'احتفظ برموز الاسترداد هذه في مكان آمن. يصلح كل رمز مرة واحدة إن فقدت تطبيق المصادقة. تظهر الآن فقط، والرموز السابقة لم تعد صالحة.'
        )}
      </p>
      <ul className="recovery-codes" dir="ltr">
        {codes.map(c => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ul>
      <p className="help">
        {t('Every session was signed out. Sign in again to continue.', 'تم إنهاء كل الجلسات. ادخل من جديد للمتابعة.')}
      </p>
      <div className="account-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() =>
            navigator.clipboard?.writeText(codes.join('\n')).then(
              () => toast(t('Copied', 'تم النسخ'), '', 'success'),
              () => {}
            )
          }
        >
          {t('Copy codes', 'نسخ الرموز')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-codes-saved=""
          onClick={() =>
            endSession(
              t(
                'Sign in again; you will then be asked for a code from your authenticator app.',
                'ادخل من جديد؛ سيُطلب منك بعدها رمز من تطبيق المصادقة.'
              )
            )
          }
        >
          {t('I have saved them', 'حفظتها')}
        </button>
      </div>
    </div>
  );
}

/* The setup's four steps, shown above each screen so a person always knows where they are. */
const STEPS = () => [
  t('Get an app', 'احصل على تطبيق'),
  t('Scan the code', 'امسح الرمز'),
  t('Enter the code', 'أدخل الرمز'),
  t('Save recovery codes', 'احفظ رموز الاسترداد')
];
function Steps({ at }) {
  return (
    <ol className="mfa-steps" data-mfa-step={at}>
      {STEPS().map((label, i) => (
        <li
          key={label}
          className={i < at ? 'is-done' : i === at ? 'is-current' : ''}
          aria-current={i === at ? 'step' : undefined}
        >
          <span className="mfa-step-n" aria-hidden="true">
            {i + 1}
          </span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}

/* The key in groups of four, easier to type into an app by hand. */
const grouped = key => String(key || '').replace(/(.{4})(?=.)/g, '$1 ');

/* The scannable otpauth link, drawn here (lib/qr.js) so the secret never goes to an image service. */
function QrCode({ uri }) {
  let matrix = null;
  try {
    matrix = qrMatrix(uri);
  } catch {
    return null;
  }
  const size = matrix.length + 8;
  return (
    <svg
      className="mfa-qr"
      data-mfa-qr=""
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={t('QR code to scan with your authenticator app', 'رمز QR لمسحه بتطبيق المصادقة')}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={qrSvgPath(matrix)} fill="#000" />
    </svg>
  );
}

function SetupForm({ mfa }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [staged, setStaged] = useState(null), // MfaEnrollmentDto, and the proof for the second step
    [codes, setCodes] = useState(null);
  const first = async e => {
    e.preventDefault();
    const credentials = proofOf(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      setStaged({ ...(await beginMfa(credentials)), credentials });
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const restart = () => {
    setStaged(null);
    setError('');
    setBusy(false);
  };
  const second = async e => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError('');
    try {
      const result = await completeMfa(
        staged.credentials,
        staged.enrollmentId,
        String(new FormData(form).get('authenticator') || '')
      );
      setCodes(result.recoveryCodes || []);
    } catch (err) {
      setError(
        err.code === 'credentials_invalid'
          ? t(
              'That code did not match. Use the newest code ParishLife shows in your app (it changes every 30 seconds), check that your phone sets its time automatically, and try again.',
              'لم يتطابق هذا الرمز. استخدم أحدث رمز يعرضه التطبيق لـ ParishLife (يتغيّر كل ٣٠ ثانية)، وتأكّد أن هاتفك يضبط الوقت تلقائياً، ثم حاول مجدداً.'
            )
          : err.code === 'mfa_enrollment_unavailable'
            ? t(
                'This setup has expired or was replaced. Start over to get a new code; remove the old ParishLife entry from your app.',
                'انتهت صلاحية هذا الإعداد أو استُبدل. ابدأ من جديد للحصول على رمز جديد، واحذف إدخال ParishLife القديم من التطبيق.'
              )
            : err.message
      );
      setBusy(false);
      form.querySelector('[name="authenticator"]')?.select();
    }
  };
  if (codes)
    return (
      <div data-mfa-done="">
        <Steps at={3} />
        <p className="mfa-success" role="status">
          {t('Two-factor sign-in is on.', 'المصادقة الثنائية مفعّلة.')}
        </p>
        <RecoveryCodes codes={codes} />
      </div>
    );
  if (staged)
    return (
      <form data-mfa-complete="" onSubmit={second}>
        <Steps at={1} />
        <div className="mfa-scan">
          <QrCode uri={staged.authenticatorUri} />
          <div>
            <p className="help">
              {t(
                'Open your authenticator app, tap “Add” or “+”, choose “Scan a QR code”, and point the camera at this code.',
                'افتح تطبيق المصادقة، واضغط «إضافة» أو «+»، واختر «مسح رمز QR»، ووجّه الكاميرا إلى هذا الرمز.'
              )}
            </p>
            <details className="mfa-manual" data-mfa-manual="">
              <summary>{t('Can’t scan? Enter a key instead', 'لا يمكنك المسح؟ أدخل مفتاحاً بدلاً منه')}</summary>
              <p className="help">
                {t(
                  'In the app choose “Enter a setup key”. Account: ParishLife. Key type: time-based. Then type this key:',
                  'اختر في التطبيق «إدخال مفتاح الإعداد». الحساب: ParishLife. النوع: حسب الوقت. ثم اكتب هذا المفتاح:'
                )}
              </p>
              <p className="mfa-key">
                <code dir="ltr" data-shared-key="">
                  {grouped(staged.sharedKey)}
                </code>
                <button
                  type="button"
                  className="btn btn-secondary btn-dense"
                  onClick={() =>
                    navigator.clipboard?.writeText(staged.sharedKey).then(
                      () => toast(t('Key copied', 'نُسخ المفتاح'), '', 'success'),
                      () => {}
                    )
                  }
                >
                  {t('Copy key', 'نسخ المفتاح')}
                </button>
              </p>
              <p className="help">
                <a href={staged.authenticatorUri}>
                  {t('On this phone? Open it in your authenticator app', 'على هذا الهاتف؟ افتحه في تطبيق المصادقة')}
                </a>
              </p>
            </details>
          </div>
        </div>
        <h4 className="mfa-h">{t('Then type the code', 'ثم اكتب الرمز')}</h4>
        <label className="formrow">
          <span className="label">{t('The 6-digit code from the app', 'الرمز المؤلّف من ٦ أرقام من التطبيق')}</span>
          <span className="help">
            {t(
              'The app now lists ParishLife with a 6-digit code that changes every 30 seconds. Type the code shown now. Nothing changes until it matches.',
              'يعرض التطبيق الآن ParishLife مع رمز من ٦ أرقام يتغيّر كل ٣٠ ثانية. اكتب الرمز الظاهر الآن. لا يتغيّر شيء قبل أن يتطابق.'
            )}
          </span>
          <input
            className="input"
            name="authenticator"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            minLength="6"
            maxLength="12"
            dir="ltr"
            autoFocus
          />
        </label>
        <p className="help">
          {t(`This setup works until ${day(staged.expiresAt)}.`, `يصلح هذا الإعداد حتى ${day(staged.expiresAt)}.`)}
        </p>
        <p className="help-error" role="alert">
          {error}
        </p>
        <div className="account-actions">
          <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>
            {t('Check the code and turn on', 'تحقّق من الرمز وفعّل')}
          </button>
          <button type="button" className="btn btn-secondary" data-mfa-restart="" disabled={busy} onClick={restart}>
            {t('Start over', 'البدء من جديد')}
          </button>
        </div>
      </form>
    );
  return (
    <form data-mfa-begin="" onSubmit={first}>
      <Steps at={0} />
      <p className="help">
        {t(
          'Two-factor sign-in asks for a 6-digit code from an app on your phone after you sign in, so a stolen password or Google or Microsoft account alone cannot open ParishLife.',
          'تطلب المصادقة الثنائية رمزاً من ٦ أرقام من تطبيق على هاتفك بعد الدخول، فلا تكفي كلمة مرور مسروقة أو حساب Google أو Microsoft وحده لفتح ParishLife.'
        )}
      </p>
      <p className="help">
        {t(
          'Install a free authenticator app if you do not have one: Google Authenticator, Microsoft Authenticator, or any app that shows 6-digit time-based codes (Apple Passwords, 1Password, Authy…).',
          'ثبّت تطبيق مصادقة مجانياً إن لم يكن لديك: Google Authenticator أو Microsoft Authenticator أو أي تطبيق يعرض رموزاً حسب الوقت من ٦ أرقام (Apple Passwords وAuthy و1Password…).'
        )}
      </p>
      <p className="help">
        {mfa?.enabled
          ? t(
              'To replace your current authenticator, confirm it is you with a code from it. At the end you get new recovery codes and every session is signed out.',
              'لاستبدال تطبيق المصادقة الحالي، أكّد هويتك برمز منه. في النهاية تحصل على رموز استرداد جديدة وتنتهي كل الجلسات.'
            )
          : t(
              'Confirm it is you to start. At the end you get recovery codes, and every session is signed out.',
              'أكّد هويتك للبدء. في النهاية تحصل على رموز استرداد وتنتهي كل الجلسات.'
            )}
      </p>
      <ProofFields mfa={mfa} />
      <p className="help-error" role="alert">
        {error}
      </p>
      <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>
        {t('I have an app, continue', 'لديّ تطبيق، تابع')}
      </button>
    </form>
  );
}

function CodesForm({ mfa }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [codes, setCodes] = useState(null);
  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setCodes((await replaceRecoveryCodes(proofOf(e.currentTarget))).recoveryCodes || []);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  if (codes) return <RecoveryCodes codes={codes} />;
  return (
    <form data-mfa-codes="" onSubmit={submit}>
      <p className="help">
        {t(
          'New recovery codes replace the old ones. Every session is signed out afterwards.',
          'تحلّ رموز الاسترداد الجديدة محل القديمة. تنتهي كل الجلسات بعد ذلك.'
        )}
      </p>
      <ProofFields mfa={mfa} />
      <p className="help-error" role="alert">
        {error}
      </p>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {t('Get new recovery codes', 'الحصول على رموز استرداد جديدة')}
      </button>
    </form>
  );
}

export function Mfa({ mfa }) {
  return (
    <div className="account-mfa" data-mfa="">
      <h3>{t('Two-factor sign-in', 'تسجيل الدخول بخطوتين')}</h3>
      {mfa ? (
        <p className="help">
          {mfa.enabled
            ? t(
                `On. ${mfa.recoveryCodesRemaining} recovery codes left.`,
                `مفعّلة. بقي ${mfa.recoveryCodesRemaining} من رموز الاسترداد.`
              )
            : t(
                'Off. An authenticator app adds a second step to signing in.',
                'غير مفعّلة. يضيف تطبيق المصادقة خطوة ثانية لتسجيل الدخول.'
              )}
          {mfa.recoverySession
            ? ' ' + t('This is a restricted recovery sign-in.', 'هذا دخول استرداد محدود الصلاحيات.')
            : ''}
        </p>
      ) : (
        <p className="help">{t('Two-factor status could not be read.', 'تعذّرت قراءة حالة المصادقة الثنائية.')}</p>
      )}
      <div className="account-actions">
        <button
          type="button"
          className="btn btn-secondary"
          data-mfa-setup=""
          onClick={() =>
            openDrawer({
              title: mfa?.enabled
                ? t('Replace authenticator', 'استبدال تطبيق المصادقة')
                : t('Set up two-factor', 'إعداد المصادقة الثنائية'),
              body: <SetupForm mfa={mfa} />
            })
          }
        >
          {mfa?.enabled
            ? t('Replace authenticator', 'استبدال تطبيق المصادقة')
            : t('Set up two-factor', 'إعداد المصادقة الثنائية')}
        </button>
        {mfa?.enabled ? (
          <button
            type="button"
            className="btn btn-secondary"
            data-mfa-recovery=""
            onClick={() => openDrawer({ title: t('Recovery codes', 'رموز الاسترداد'), body: <CodesForm mfa={mfa} /> })}
          >
            {t('New recovery codes', 'رموز استرداد جديدة')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
