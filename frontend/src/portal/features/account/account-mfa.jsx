/* Purpose: two-factor sign-in on My account: whether an authenticator app is on, setting one up or replacing it,
   and replacing the recovery codes.
   Main members: Mfa (the panel section), SetupForm (with QrCode and Foot), CodesForm, RecoveryCodes (opened by showCodes).

   Routes: GET auth/mfa/status, POST auth/mfa/enrollment (stage a new authenticator), POST
   auth/mfa/enrollment/complete (prove it with a code from it), POST auth/mfa/recovery-codes. The API shows the
   recovery codes once and signs every session out when a method changes, so the codes screen ends in sign-in. It is a
   dialog of its own that only its button closes (hold): the next background request finds the session over and draws
   the sign-in page behind it, which must not take the codes away.
   Setup is one dialog with Cancel and Next (owner, 11 December 2026): confirm it is you, then a single screen of three
   numbered steps (install an app, scan the QR code drawn here by lib/qr.js, enter the code; the key is under "Can't scan
   the QR code?"), then the recovery codes. A wrong code says why and can be retried or started over. An account without
   a password confirms with a recent sign-in instead (ProofFields). */
import { useState } from 'react';
import { beginMfa, completeMfa, replaceRecoveryCodes } from '../../model/account.js';
import { ProofFields, proofOf, endSession } from './account-security.jsx';
import { t } from '../../../lib/i18n.js';
import { qrMatrix, qrSvgPath } from '../../../lib/qr.js';
import { Icon, openDrawer, openModal, toast } from '../../ui/ui.jsx';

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

/* Show new codes in a dialog that stays until the person says they are saved. */
const showCodes = (codes, turnedOn = false) =>
  openModal({
    title: t('Recovery codes', 'رموز الاسترداد'),
    wide: true,
    hold: true,
    body: (
      <div data-mfa-done="">
        {turnedOn ? (
          <p className="mfa-success" role="status">
            {t('Two-factor sign-in is on.', 'المصادقة الثنائية مفعّلة.')}
          </p>
        ) : null}
        <RecoveryCodes codes={codes} />
      </div>
    )
  });

/* The dialog's closing row: Cancel on one side, Next on the other. */
function Foot({ busy }) {
  return (
    <div className="mfa-foot">
      <button type="button" className="btn btn-ghost" data-close="">
        {t('Cancel', 'إلغاء')}
      </button>
      <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>
        {t('Next', 'التالي')}
      </button>
    </div>
  );
}

/* A phone's keyboard would cover the QR code, so only a mouse-and-keyboard screen starts in the code field. */
const startInField = () => window.matchMedia?.('(pointer: fine)').matches ?? false;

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
    [staged, setStaged] = useState(null); // MfaEnrollmentDto, and the proof for the second step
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
      showCodes(result.recoveryCodes || [], true);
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
  if (staged)
    return (
      <form data-mfa-complete="" onSubmit={second}>
        <ol className="mfa-list">
          <li>{t('Install an authenticator app on your mobile device', 'ثبّت تطبيق مصادقة على هاتفك')}</li>
          <li>
            {t('Scan the following QR code in your authenticator app', 'امسح رمز QR التالي بتطبيق المصادقة')}
            <div className="mfa-scan">
              <QrCode uri={staged.authenticatorUri} />
            </div>
          </li>
          <li>
            <label htmlFor="mfa-code">
              {t('Enter the code from your authenticator app below', 'أدخل أدناه الرمز الظاهر في تطبيق المصادقة')}
            </label>
            <input
              id="mfa-code"
              className="input mfa-code"
              name="authenticator"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t('6-digit code', 'رمز من ٦ أرقام')}
              aria-describedby="mfa-error"
              aria-invalid={error ? true : undefined}
              required
              minLength="6"
              maxLength="12"
              dir={document.documentElement.dir === 'rtl' ? 'auto' : 'ltr'}
              autoFocus={startInField()}
            />
            <p className="help-error" id="mfa-error" role="alert">
              {error}
            </p>
            {error ? (
              <button
                type="button"
                className="btn btn-secondary btn-dense"
                data-mfa-restart=""
                disabled={busy}
                onClick={restart}
              >
                {t('Start over', 'البدء من جديد')}
              </button>
            ) : null}
            <details className="mfa-manual" data-mfa-manual="">
              <summary>
                {t('Can’t scan the QR code? Follow alternative steps', 'لا يمكنك مسح الرمز؟ اتبع خطوات بديلة')}
                <Icon name="chevD" size={16} />
              </summary>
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
          </li>
        </ol>
        <Foot busy={busy} />
      </form>
    );
  return (
    <form data-mfa-begin="" onSubmit={first}>
      <p className="help">
        {t(
          'You will need an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.',
          'ستحتاج إلى تطبيق مصادقة على هاتفك، مثل Google Authenticator أو Microsoft Authenticator.'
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
      <Foot busy={busy} />
    </form>
  );
}

function CodesForm({ mfa }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      showCodes((await replaceRecoveryCodes(proofOf(e.currentTarget))).recoveryCodes || []);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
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
            openModal({
              title: t('Mobile app authentication', 'المصادقة عبر تطبيق الهاتف'),
              wide: true,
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
