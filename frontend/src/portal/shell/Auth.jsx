/* Sign in and sign up, beside the church window of the public site. Signing in takes one field (an
   email or a username) or a passkey, or Google or Microsoft where this deployment has them; signing up keeps
   every check of the account form on one screen, with the password rules shown before typing.
   An account whose email is not confirmed yet can confirm it here with a code, once the API has a delivery
   provider (GET auth/capabilities). Passkeys, email codes and external providers appear only when the
   capabilities report them. With a delivery provider, a forgotten password is reset here with an emailed code
   (plus the authenticator code for an account that has one); nobody is signed in by it. Signing up, by form or
   with a provider, needs the "13 or older" box (owner decision, 21 November 2026).
   The way this device last signed in (passkey, Google or Microsoft) carries a "Last used" tag, and a refused password
   reminds the person that an account made with Google or Microsoft has no password here (owner, 16 December 2026). */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { signIn, completeTwoFactor, register, requestPasswordReset, confirmPasswordReset } from '../model/api.js';
import { t, isAr } from '../../lib/i18n.js';
import { applyTheme } from '../../lib/theme.js';
import { signInWithPasskey, passkeyMessage, passkeysSupported } from '../model/passkeys.js';
import {
  loadCapabilities,
  featuresOf,
  requestVerificationCode,
  confirmVerificationCode,
  externalSignInPath,
  externalSignUpPath,
  pendingExternalChallenge,
  takeExternalStatus,
  postToProvider
} from '../model/account.js';
import { mountTurnstile } from '../../lib/turnstile.js';
import { tryingSignIn, lastSignIn } from '../../lib/last-signin.js';

/* What a provider round trip that did not sign anyone in came back with (ExternalSignInController.Complete). */
export const externalMessage = status =>
  ({
    'not-linked': t(
      'No ParishLife account uses that sign-in yet. Choose “Sign up” to make one with it, or sign in another way and link it under My account.',
      'لا يستخدم أي حساب في ParishLife هذا الدخول بعد. اختر «إنشاء حساب» لتنشئ حساباً به، أو ادخل بطريقة أخرى واربطه من «حسابي».'
    ),
    'email-in-use': t(
      'An account already uses that email address, so no new account was made. Sign in to it normally, then link Google or Microsoft under My account.',
      'يستخدم حسابٌ هذا البريد الإلكتروني، فلم يُنشأ حساب جديد. ادخل إليه كالمعتاد ثم اربط Google أو Microsoft من «حسابي».'
    ),
    'not-verified': t(
      'That provider did not confirm an email address for the account, so no account was made. Sign up with an email and password instead.',
      'لم يؤكّد هذا المزوّد بريداً إلكترونياً للحساب، فلم يُنشأ حساب. أنشئ حساباً ببريد وكلمة مرور بدلاً من ذلك.'
    ),
    'in-use': t(
      'That Google or Microsoft account is already linked to another ParishLife account.',
      'حساب Google أو Microsoft هذا مربوط بحساب آخر في ParishLife.'
    ),
    'check-failed': t(
      'The security check did not go through. Complete the check again, then press the button once.',
      'لم ينجح فحص الأمان. أكمل الفحص من جديد، ثم اضغط الزر مرّة واحدة.'
    ),
    'age-required': t(
      'Accounts are for people aged 13 or older. Tick the box to confirm your age, then press the button again.',
      'الحسابات لمن بلغوا ١٣ سنة أو أكثر. أشِر إلى المربّع لتأكيد عمرك، ثم اضغط الزر مجدداً.'
    ),
    'check-unavailable': t(
      'The security check is not available right now. Try again in a few minutes.',
      'فحص الأمان غير متاح حالياً. حاول مجدداً بعد بضع دقائق.'
    )
  })[status] ||
  t('Signing in with that provider did not work. Try again.', 'لم ينجح الدخول عبر هذا المزوّد. حاول مجدداً.');

/* What was typed survives a switch of tab or language; passwords never do. */
const state = { tab: '', values: {}, shown: false };
const Brand = () => (
  <svg viewBox="0 0 28 34" fill="none" aria-hidden="true" focusable="false">
    <path d="M4 32V14a10 10 0 0 1 20 0v18" stroke="currentColor" strokeWidth="1.8" />
    <path d="M1 32.5h26" stroke="currentColor" strokeWidth="1.8" />
    <circle cx="14" cy="20" r="3.2" fill="#D7A548" />
  </svg>
);
const Eye = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const Key = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="8" cy="12" r="4" />
    <path d="M12 12h9m-3 0v3m-3-3v2" />
  </svg>
);
/* The providers' own marks, as their sign-in branding guides draw them: Google's four-colour G and Microsoft's four squares. */
const PROVIDER_NAMES = { google: 'Google', microsoft: 'Microsoft' };
function ProviderLogo({ provider }) {
  if (provider === 'google')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" className="auth-logo">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
    );
  if (provider === 'microsoft')
    return (
      <svg viewBox="0 0 21 21" aria-hidden="true" focusable="false" className="auth-logo">
        <rect x="1" y="1" width="9" height="9" fill="#F25022" />
        <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
        <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
        <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
      </svg>
    );
  return null;
}
const Tick = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

/* A password field with its eye: pressing it shows what was typed. */
function Secret(props) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <input {...props} type={shown ? 'text' : 'password'} />
      <button
        type="button"
        className="af-eye"
        data-reveal-pass
        aria-label={shown ? t('Hide password', 'إخفاء كلمة المرور') : t('Show password', 'إظهار كلمة المرور')}
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
      >
        <Eye />
      </button>
    </>
  );
}

/* A staff appointment invitation link opened before signing in (Portal.jsx keeps it): the person most likely has no account yet. */
const staffInviteHeld = () => {
  try {
    return !!sessionStorage.getItem('pl-staff-invite');
  } catch {
    return false;
  }
};

export function Auth({ enter, error = '', onLanguage }) {
  state.tab ||= new URLSearchParams(location.search).has('signup') || staffInviteHeld() ? 'signup' : 'login';
  const [tab, setTab] = useState(state.tab);
  const [first] = useState(() => !state.shown);
  const [alert, setAlert] = useState(error);
  const [busy, setBusy] = useState({ submit: false, passkey: false, code: false, provider: false });
  const [last] = useState(lastSignIn); // how this device signed in last time, read once (lib/last-signin.js)
  const lastTag = (
    <span className="auth-last" data-last-used aria-hidden="true">
      {t('Last used', 'آخر استخدام')}
    </span>
  );
  const lastSaid = method => (last === method ? t(' (last used)', ' (آخر استخدام)') : '');
  const [forgot, setForgot] = useState(false);
  const [challenge, setChallenge] = useState(null); // set when the API asks for an authenticator code
  const [verify, setVerify] = useState(null); // set while confirming an email with a code
  const [reset, setReset] = useState(null); // set while resetting a forgotten password with an emailed code
  const [features, setFeatures] = useState(() => featuresOf(null));
  const [note, setNote] = useState(() => {
    /* A security change that ended every session leaves its explanation here for the next sign-in. */
    try {
      const saved = sessionStorage.getItem('pl-notice') || '';
      sessionStorage.removeItem('pl-notice');
      return saved;
    } catch {
      return '';
    }
  });
  const [pass, setPass] = useState({ password: '', again: '' });
  const [ageAsk, setAgeAsk] = useState(''); // the provider waiting for a 13+ confirmation on the sign-up tab
  const form = useRef(null),
    tabs = useRef(null),
    ink = useRef(null),
    box = useRef(null),
    check = useRef(null),
    ageConfirm = useRef(null);
  const up = tab === 'signup',
    v = state.values,
    passkeys = features.passkeys && passkeysSupported();
  state.shown = true;
  /* the age question takes the focus when it opens, and closes when the tab changes */
  useEffect(() => {
    if (ageAsk) ageConfirm.current?.focus();
  }, [ageAsk]);
  useEffect(() => setAgeAsk(''), [tab]);
  useEffect(() => {
    let live = true;
    loadCapabilities().then(c => live && setFeatures(featuresOf(c)));
    /* back from Google or Microsoft: the API put a status word in the address (never a secret) */
    const back = takeExternalStatus();
    if (back === 'two-factor')
      pendingExternalChallenge().then(
        c => live && setChallenge(c),
        () => live && setAlert(t('Sign in again.', 'سجّل الدخول مجدداً.'))
      );
    else if (back && !['signed-in', 'signed-up', 'linked'].includes(back)) setAlert(externalMessage(back));
    return () => {
      live = false;
    };
  }, []);
  useLayoutEffect(() => {
    applyTheme(null);
  }, []);
  const remember = () => {
    if (form.current)
      state.values = Object.fromEntries(
        [...new FormData(form.current)].filter(
          ([k]) => !['password', 'confirmPassword', 'code', 'authenticator', 'ageConfirmed'].includes(k)
        )
      );
  };
  /* the gold ink under the chosen tab */
  useLayoutEffect(() => {
    const place = () => {
      const current = tabs.current.querySelector('[aria-pressed=true]'),
        r = current.getBoundingClientRect(),
        b = tabs.current.getBoundingClientRect();
      ink.current.style.width = r.width + 'px';
      ink.current.style.transform = `translateX(${r.left - b.left - 4}px)`;
    };
    place();
    const ready = requestAnimationFrame(() => tabs.current?.classList.add('is-ready'));
    addEventListener('resize', place, { passive: true });
    return () => {
      cancelAnimationFrame(ready);
      removeEventListener('resize', place);
    };
  }, [tab, isAr()]);
  useEffect(() => {
    check.current = null;
    let live = true;
    mountTurnstile(box.current, isAr() ? 'ar' : 'en').then(state => {
      if (live) check.current = state;
    });
    return () => {
      live = false;
    };
  }, [up, isAr()]);
  const leave = () => {
    state.values = {};
  };
  const switchTab = next => {
    if (next === tab) return;
    remember();
    state.tab = next;
    setTab(next);
    setAlert('');
    setPass({ password: '', again: '' });
  };

  let n = 0;
  /* keyed by name: a step that swaps one field for another (the password form for the authenticator code) gets a new
     input, not the old one with its text still in it, and autoFocus applies */
  const field = (name, label, type = 'text', extra = {}, hint = '', prefix = null) => (
    <label className="af" style={{ '--i': n++ }} key={name}>
      <span className="af-label">
        {label}
        {hint ? (
          <>
            {' '}
            <small>{hint}</small>
          </>
        ) : null}
      </span>
      <span className={'af-box' + (prefix ? ' has-prefix' : '')}>
        {prefix}
        {type === 'password' ? (
          <Secret
            name={name}
            {...extra}
            onInput={e => setPass(p => ({ ...p, [name === 'password' ? 'password' : 'again']: e.target.value }))}
          />
        ) : (
          <input name={name} type={type} defaultValue={v[name] || ''} {...extra} />
        )}
      </span>
    </label>
  );
  /* When Turnstile is on, its check must have finished before a bot-checked request is sent: the API
     refuses one without a token, and each token works once. */
  const pending = () => !!check.current && !check.current.token;
  const notChecked = () => t('Complete the check first.', 'أكمل التحقّق أولاً.');
  const ageNeeded = () =>
    t('Confirm that you are 13 or older to create an account.', 'أكّد أن عمرك ١٣ سنة أو أكثر لإنشاء حساب.');
  const ageTicked = () => !!form.current?.querySelector('[data-age]')?.checked;
  const signInWithKey = async () => {
    if (pending()) return setAlert(notChecked());
    setAlert('');
    setBusy({ ...busy, passkey: true });
    tryingSignIn('passkey');
    try {
      const result = await signInWithPasskey(check.current?.token);
      check.current?.reset(); // spent, whatever comes next
      if (result.twoFactor) {
        setChallenge(result.twoFactor);
        return setBusy({ ...busy, passkey: false });
      }
      leave();
      await enter();
    } catch (err) {
      setAlert(passkeyMessage(err, t));
      setBusy({ ...busy, passkey: false });
      check.current?.reset();
    }
  };
  /* Google or Microsoft, to sign in or (on the sign-up tab) to make an account: a real form post the browser
     follows to the provider, which sends the person back here (?external=...). The bot-check token rides in the form. */
  /* One press only: the buttons stay disabled while the browser leaves (the check's token works once). */
  /* On the sign-up tab, Google and Microsoft give no age (Google's sign-in token has no birthdate; its birthday needs a
     sensitive extra permission and is self-entered; Microsoft has no reliable claim), so a person who has not ticked
     the box confirms 13+ with one tap in a small question under the buttons. The API still refuses without it. */
  const continueWithProvider = async (provider, ageConfirmed = false) => {
    if (busy.provider) return;
    if (up && !ageConfirmed && !ageTicked()) {
      setAlert('');
      setAgeAsk(provider);
      return;
    }
    if (pending()) return setAlert(notChecked());
    setAlert('');
    setBusy(b => ({ ...b, provider: true }));
    tryingSignIn(provider);
    try {
      await postToProvider(up ? externalSignUpPath(provider) : externalSignInPath(provider), [
        ...(check.current?.token ? [['turnstileToken', check.current.token]] : []),
        ...(up ? [['ageConfirmed', 'true']] : [])
      ]);
    } catch (err) {
      setAlert(err.message);
      setBusy(b => ({ ...b, provider: false }));
      check.current?.reset();
    }
  };
  /* Back from Google or Microsoft with the browser's restored copy of this page: the token was spent, so the check
     starts again and the buttons work again. */
  useEffect(() => {
    const restored = event => {
      if (!event.persisted) return;
      setBusy(b => ({ ...b, provider: false }));
      check.current?.reset();
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);
  /* Ask for an email code. The reply is the same whether or not the address belongs to an account waiting for one. */
  const fresh = useRef(null); // { email, password } from this sign-up, in memory only, until the code is accepted
  const sentNote = afterSignUp =>
    afterSignUp
      ? t(
          'If this email is new, your account is created and a code is on its way to it. It works for 15 minutes. Already have an account with this email? Sign in, or reset your password.',
          'إن كان هذا البريد جديداً فقد أُنشئ حسابك والرمز في الطريق إليه، ويصلح ١٥ دقيقة. لديك حساب بهذا البريد من قبل؟ ادخل، أو أعد تعيين كلمة المرور.'
        )
      : t(
          'If an account with this email is waiting to be verified, a code is on its way. It works for 15 minutes. No email? Create the account first under “Sign up”. Already verified? Sign in, or reset your password.',
          'إن كان حساب بهذا البريد ينتظر التحقّق فالرمز في الطريق، ويصلح ١٥ دقيقة. لم يصلك شيء؟ أنشئ الحساب أولاً من «حساب جديد». تحقّقت من قبل؟ ادخل، أو أعد تعيين كلمة المرور.'
        );
  const sendCode = async (typed = '', afterSignUp = false) => {
    const email = String(typed || new FormData(form.current).get('email') || '').trim();
    if (!email) return setAlert(t('Enter the email address of your account.', 'أدخل البريد الإلكتروني لحسابك.'));
    if (pending()) return setAlert(notChecked());
    setBusy(b => ({ ...b, code: true }));
    setAlert('');
    try {
      await requestVerificationCode(email, check.current?.token);
      setVerify(x => ({ ...(x || {}), sent: true }));
      setNote(sentNote(afterSignUp));
    } catch (err) {
      setAlert(err.message);
    }
    setBusy(b => ({ ...b, code: false }));
    check.current?.reset();
  };
  /* Right after "Create account" the first code is sent without a press (owner, 2 December 2026). The sign-up spent the
     bot check's token, so with Turnstile on this waits for the check to pass again (usually on its own, in a second or
     two); if it asks the person for something, the note says so and "Send a new code" sends it once the check is done. */
  const sendFirstCode = async email => {
    for (let waited = 0; pending() && waited < 30000; waited += 250) await new Promise(ok => setTimeout(ok, 250));
    if (pending()) {
      setNote(
        t(
          'Your account is created if this email is new. Complete the check below, then press “Send a new code” to get your code by email.',
          'إن كان هذا البريد جديداً فقد أُنشئ حسابك. أكمل التحقّق أدناه، ثم اضغط «إرسال رمز جديد» ليصلك الرمز بالبريد.'
        )
      );
      return;
    }
    await sendCode(email, true);
  };
  /* Forgotten password: the reply is the same whether or not the address belongs to an account. */
  const sendResetCode = async () => {
    const email = String(new FormData(form.current).get('email') || '').trim();
    if (!email) return setAlert(t('Enter the email address of your account.', 'أدخل البريد الإلكتروني لحسابك.'));
    if (pending()) return setAlert(notChecked());
    setBusy({ ...busy, code: true });
    setAlert('');
    try {
      await requestPasswordReset(email, check.current?.token);
      setReset({ sent: true });
      setNote(
        t(
          'If this email belongs to an account, a code is on its way. It works for 15 minutes.',
          'إن كان هذا البريد لحساب، فقد أُرسل إليه رمز. يصلح الرمز ١٥ دقيقة.'
        )
      );
    } catch (err) {
      setAlert(err.message);
    }
    setBusy({ ...busy, code: false });
    check.current?.reset();
  };
  const submit = async e => {
    e.preventDefault();
    remember();
    const f = form.current,
      q = Object.fromEntries(new FormData(f));
    setBusy({ ...busy, submit: true });
    setAlert('');
    try {
      if (up && !verify) {
        for (const input of f.querySelectorAll('[required]'))
          if (!String(input.value).trim()) {
            input.focus();
            throw new Error(t('Fill in every field marked as required.', 'املأ كل الحقول المطلوبة.'));
          }
        if (q.password.length < 8)
          throw new Error(t('Choose a password of at least 8 characters.', 'اختر كلمة مرور من ٨ أحرف على الأقل.'));
        if (q.password !== q.confirmPassword)
          throw new Error(t('The passwords do not match.', 'كلمتا المرور غير متطابقتين.'));
        if (!q.ageConfirmed) throw new Error(ageNeeded());
        if (pending()) throw new Error(notChecked());
        await register({
          email: q.email.trim(),
          password: q.password,
          displayName: `${q.firstName.trim()} ${q.lastName.trim()}`,
          ageConfirmed: true,
          turnstile: check.current?.token
        });
        setBusy({ ...busy, submit: false });
        check.current?.reset();
        if (features.verification) {
          /* The code step opens here, on the sign-up tab, and the first code goes out by itself (owner, 2 December 2026). A check
             token works once, so it waits for a fresh one. The new password stays only in this screen's memory, so the person is
             signed in once the code is accepted (never stored). */
          const email = q.email.trim();
          fresh.current = { email, password: q.password };
          state.values = { ...state.values, email };
          setVerify({ sent: false, signUp: true });
          setNote(t('Sending your code…', 'جارٍ إرسال الرمز…'));
          sendFirstCode(email);
          return;
        }
        setNote(
          t(
            'Thank you. Once this account is verified, sign in here with your email and password.',
            'شكراً. بعد التحقّق من الحساب، ادخل هنا ببريدك وكلمة المرور.'
          )
        );
        return switchTab('login');
      }
      if (reset) {
        if (String(q.password || '').length < 8)
          throw new Error(t('Choose a password of at least 8 characters.', 'اختر كلمة مرور من ٨ أحرف على الأقل.'));
        await confirmPasswordReset({
          email: q.email.trim(),
          code: q.code.trim(),
          newPassword: q.password,
          currentCode: q.authenticator
        });
        setReset(null);
        setForgot(false);
        setNote(
          t(
            'Your password is changed and every signed-in device was signed out. Sign in with the new password.',
            'تغيّرت كلمة المرور وخرجت كل الأجهزة. ادخل بكلمة المرور الجديدة.'
          )
        );
        return setBusy({ ...busy, submit: false });
      }
      if (verify) {
        await confirmVerificationCode(q.email.trim(), q.code);
        setVerify(null);
        // Signed straight in after the code, with the password just chosen: an ordinary sign-in (bot check, authenticator step if any).
        const just = fresh.current;
        fresh.current = null;
        if (just && just.email.toLowerCase() === q.email.trim().toLowerCase() && !pending()) {
          try {
            const result = await signIn(just.email, just.password, check.current?.token);
            check.current?.reset();
            if (result.twoFactor) {
              setChallenge(result.twoFactor);
              if (up) switchTab('login'); // the authenticator step is drawn on the sign-in tab
              return setBusy({ ...busy, submit: false });
            }
            leave();
            return await enter();
          } catch {
            check.current?.reset();
            /* not signed in (for example an existing account with another password): the person signs in by hand */
          }
        }
        setNote(
          t(
            'Your email is verified. Sign in with your email and password.',
            'تم التحقّق من بريدك. ادخل ببريدك وكلمة المرور.'
          )
        );
        if (up) switchTab('login');
        return setBusy({ ...busy, submit: false });
      }
      if (challenge) await completeTwoFactor(challenge, q.code);
      else {
        // a username is letters only, as when accounts are made; an email (with @) may hold digits and signs (owner, 30 November 2026)
        const id = String(q.username || '').trim();
        if (!id.includes('@') && !/^\p{L}+$/u.test(id)) {
          setAlert(
            t(
              'A username has letters only. To sign in with your email, enter all of it, with “@”.',
              'اسم المستخدم أحرف فقط. للدخول ببريدك، أدخله كاملاً مع «@».'
            )
          );
          return setBusy({ ...busy, submit: false });
        }
        if (pending()) throw new Error(notChecked());
        tryingSignIn('password');
        const result = await signIn(q.username, q.password, check.current?.token).catch(err => {
          // a Google or Microsoft account has no password here: say so, still without saying whether the account exists
          if (err.status === 401 && features.external.length)
            err.message +=
              ' ' +
              t(
                'If you joined with Google or Microsoft, use that button below instead.',
                'إن انضممت عبر Google أو Microsoft، فاستخدم ذلك الزر أدناه بدلاً من ذلك.'
              );
          throw err;
        });
        check.current?.reset(); // spent: "Use another account" after the code step needs a fresh check
        if (result.twoFactor) {
          setChallenge(result.twoFactor);
          return setBusy({ ...busy, submit: false });
        }
      }
      leave();
      await enter();
    } catch (err) {
      setAlert(err.message);
      setBusy({ ...busy, submit: false });
      check.current?.reset();
    }
  };

  /* The email-code step, after "Create account" (on the sign-up tab) or from "Verify my email with a code" (sign-in tab):
     what happened first, then the email with "Send a new code" beside it, the code, and the Verify button right under them. */
  const verifyStep = () => (
    <div className="af-verify">
      {note ? (
        <p className="af-help af-verify-note" role="status" data-verify-note>
          {note}
        </p>
      ) : null}
      <div className="af-with-link">
        {field('email', t('Email', 'البريد الإلكتروني'), 'email', {
          autoFocus: !verify.signUp,
          required: true,
          autoComplete: 'email',
          maxLength: 254,
          dir: 'ltr',
          autoCapitalize: 'none',
          spellCheck: 'false'
        })}
        <button
          type="button"
          className="af-link af-side"
          data-send-code
          disabled={busy.code}
          onClick={() => sendCode('', !!verify.signUp)}
        >
          {verify.sent || verify.signUp ? t('Send a new code', 'إرسال رمز جديد') : t('Send code', 'إرسال الرمز')}
        </button>
      </div>
      {field('code', t('Code from your email', 'الرمز الذي وصلك بالبريد'), 'text', {
        autoFocus: !!verify.signUp,
        required: true,
        inputMode: 'numeric',
        autoComplete: 'one-time-code',
        minLength: 6,
        maxLength: 12,
        dir: 'ltr'
      })}
    </div>
  );

  return (
    <div id="app" className={'account-auth' + (first ? ' is-first' : '')}>
      <div className="auth-shell">
        <aside className="auth-art" aria-hidden="true">
          {/* a photograph of a church, as on the public site's home page (A3) */}
          <span className="auth-shade"></span>
          <blockquote className="auth-quote">
            <p>{t('“Let your light shine before others.”', '«فليُضِئ نورُكم هكذا قدّام الناس»')}</p>
            <cite>{t('Matthew 5:16', 'متّى ٥: ١٦')}</cite>
          </blockquote>
        </aside>
        <main className="auth-main" id="well" tabIndex="-1">
          <div className="auth-card">
            <div className="auth-top">
              <a className="auth-brand" href="public.html">
                <Brand />
                <span>ParishLife</span>
              </a>
              <div className="auth-actions">
                <button
                  type="button"
                  className="auth-lang"
                  data-lang
                  lang={isAr() ? 'en' : 'ar'}
                  onClick={() => {
                    remember();
                    onLanguage();
                  }}
                >
                  {t('العربية', 'English')}
                </button>
              </div>
            </div>
            <h1>
              {up && verify
                ? t('Confirm your email', 'أكّد بريدك الإلكتروني')
                : up
                  ? t('Create your account', 'إنشاء حساب')
                  : t('Welcome back', 'أهلاً بعودتك')}
            </h1>
            <p className="auth-lede">
              {up
                ? t(
                    'Your account connects you to the parishes you choose. It takes a minute.',
                    'حسابك يربطك بالرعايا التي تختارها. يستغرق دقيقة واحدة.'
                  )
                : t('Your account connects you to the parishes you choose.', 'حسابك يربطك بالرعايا التي تختارها.')}
            </p>
            {staffInviteHeld() ? (
              <p className="auth-note" data-staff-invite-note="">
                {t(
                  'You were invited to serve. Sign up with the email the invitation was sent to (or sign in if you already have that account); the invitation then waits in My account.',
                  'أنت مدعوّ للخدمة. سجّل بالبريد الذي وصلتك عليه الدعوة (أو ادخل إن كان لديك هذا الحساب)؛ تنتظرك الدعوة بعدها في حسابي.'
                )}
              </p>
            ) : null}
            <div className="auth-tabs" role="group" aria-label={t('Account', 'الحساب')} ref={tabs}>
              <button type="button" data-tab="login" aria-pressed={!up} onClick={() => switchTab('login')}>
                {t('Sign in', 'دخول')}
              </button>
              <button type="button" data-tab="signup" aria-pressed={up} onClick={() => switchTab('signup')}>
                {t('Sign up', 'حساب جديد')}
              </button>
              <span className="auth-tabs-ink" aria-hidden="true" ref={ink}></span>
            </div>
            <form id="account-auth-form" className="auth-form" ref={form} onSubmit={submit} key={tab}>
              {up && verify ? (
                verifyStep()
              ) : up ? (
                <>
                  <div className="af-row">
                    {field('firstName', t('First name', 'الاسم'), 'text', {
                      required: true,
                      maxLength: 60,
                      autoComplete: 'given-name'
                    })}
                    {field('lastName', t('Last name', 'الشهرة'), 'text', {
                      required: true,
                      maxLength: 60,
                      autoComplete: 'family-name'
                    })}
                  </div>
                  <div className="af-row">
                    {field('email', t('Email', 'البريد الإلكتروني'), 'email', {
                      required: true,
                      autoComplete: 'email',
                      maxLength: 254,
                      dir: 'ltr',
                      autoCapitalize: 'none',
                      spellCheck: 'false'
                    })}
                  </div>
                  <div className="af-row">
                    {field('password', t('Create password', 'إنشاء كلمة مرور'), 'password', {
                      required: true,
                      minLength: 8,
                      maxLength: 200,
                      autoComplete: 'new-password',
                      'aria-describedby': 'af-rules'
                    })}
                    {field('confirmPassword', t('Confirm password', 'تأكيد كلمة المرور'), 'password', {
                      required: true,
                      minLength: 8,
                      maxLength: 200,
                      autoComplete: 'new-password'
                    })}
                  </div>
                  {/* The password rules tick themselves off as they are met. */}
                  <ul className="af-rules" id="af-rules" style={{ '--i': n++ }}>
                    <li data-rule="length" className={pass.password.length >= 8 ? 'is-met' : undefined}>
                      <Tick />
                      {t('At least 8 characters', '٨ أحرف على الأقل')}
                    </li>
                    <li data-rule="match" className={pass.again && pass.again === pass.password ? 'is-met' : undefined}>
                      <Tick />
                      {t('Both passwords match', 'كلمتا المرور متطابقتان')}
                    </li>
                    <li className="af-rules-tip">
                      {t(
                        'A short sentence is easy to remember and hard to guess.',
                        'الجملة القصيرة سهلة التذكّر وصعبة التخمين.'
                      )}
                    </li>
                  </ul>
                  <div className="auth-honeypot" aria-hidden="true">
                    <input name="website" tabIndex="-1" autoComplete="off" />
                  </div>
                  <label className="af-check" style={{ '--i': n++ }}>
                    <input type="checkbox" name="ageConfirmed" value="true" required data-age />{' '}
                    <span>{t('I am 13 or older.', 'عمري ١٣ سنة أو أكثر.')}</span>
                  </label>
                </>
              ) : (
                <>
                  {reset ? (
                    <>
                      {field('email', t('Email', 'البريد الإلكتروني'), 'email', {
                        autoFocus: true,
                        required: true,
                        autoComplete: 'email',
                        maxLength: 254,
                        dir: 'ltr',
                        autoCapitalize: 'none',
                        spellCheck: 'false'
                      })}
                      <p className="af-help">
                        <button
                          type="button"
                          className="af-link"
                          data-send-reset
                          disabled={busy.code}
                          onClick={sendResetCode}
                        >
                          {reset.sent ? t('Send a new code', 'إرسال رمز جديد') : t('Send code', 'إرسال الرمز')}
                        </button>
                      </p>
                      {field('code', t('Code from your email', 'الرمز الذي وصلك بالبريد'), 'text', {
                        required: true,
                        inputMode: 'numeric',
                        autoComplete: 'one-time-code',
                        maxLength: 12,
                        dir: 'ltr'
                      })}
                      {field('password', t('New password', 'كلمة المرور الجديدة'), 'password', {
                        required: true,
                        minLength: 8,
                        maxLength: 200,
                        autoComplete: 'new-password'
                      })}
                      {field(
                        'authenticator',
                        t('Authenticator code', 'رمز المصادقة'),
                        'text',
                        { inputMode: 'numeric', autoComplete: 'off', maxLength: 12, dir: 'ltr' },
                        t('only if your account uses an authenticator app', 'فقط إن كان حسابك يستخدم تطبيق مصادقة')
                      )}
                      <p className="af-help">
                        <button type="button" className="af-link" onClick={() => setReset(null)}>
                          {t('Back to sign in', 'العودة إلى الدخول')}
                        </button>
                      </p>
                    </>
                  ) : verify ? (
                    verifyStep()
                  ) : challenge ? (
                    <>
                      {/* a step that replaces the form takes the focus with it, or the keyboard is left on the page */}
                      {field('code', t('Authenticator code', 'رمز المصادقة'), 'text', {
                        autoFocus: true,
                        required: true,
                        inputMode: 'numeric',
                        autoComplete: 'one-time-code',
                        maxLength: 12,
                        dir: 'ltr'
                      })}
                      <p className="af-help">
                        {t(
                          'Enter the 6-digit code your authenticator app shows for ParishLife.',
                          'أدخل الرمز المؤلّف من ٦ أرقام الذي يعرضه تطبيق المصادقة لحياة الرعية.'
                        )}{' '}
                        <button type="button" className="af-link" onClick={() => setChallenge(null)}>
                          {t('Use another account', 'استخدم حساباً آخر')}
                        </button>
                      </p>
                    </>
                  ) : (
                    <>
                      {field('username', t('Email or username', 'البريد أو اسم المستخدم'), 'text', {
                        required: true,
                        autoComplete: 'username',
                        maxLength: 254,
                        dir: 'auto',
                        autoCapitalize: 'none',
                        spellCheck: 'false'
                      })}
                      {field('password', t('Password', 'كلمة المرور'), 'password', {
                        required: true,
                        autoComplete: 'current-password',
                        maxLength: 200
                      })}
                    </>
                  )}
                  <div className="af-forgot-row" style={{ '--i': n++ }}>
                    <button
                      type="button"
                      className="af-link"
                      data-forgot
                      aria-expanded={forgot}
                      aria-controls="af-forgot"
                      onClick={() => setForgot(!forgot)}
                    >
                      {t('Forgot your password?', 'نسيت كلمة المرور؟')}
                    </button>
                    {features.verification && !verify && !challenge && !reset ? (
                      <button
                        type="button"
                        className="af-link"
                        data-verify-email
                        onClick={() => {
                          remember();
                          const id = String(state.values.username || '').trim();
                          state.values = { ...state.values, email: id.includes('@') ? id : '' };
                          setAlert('');
                          setNote('');
                          setVerify({ sent: false });
                        }}
                      >
                        {t('Verify my email with a code', 'التحقّق من بريدي برمز')}
                      </button>
                    ) : null}
                  </div>
                  <div className="af-forgot" id="af-forgot" hidden={!forgot}>
                    {/* no office can reset a password: the emailed code is the way, and the privacy address otherwise */}
                    <p>
                      {features.verification ? (
                        <>
                          <button
                            type="button"
                            className="af-link"
                            data-reset-password
                            onClick={() => {
                              remember();
                              const id = String(state.values.username || '').trim();
                              state.values = { ...state.values, email: id.includes('@') ? id : '' };
                              setAlert('');
                              setNote('');
                              setVerify(null);
                              setReset({ sent: false });
                            }}
                          >
                            {t('Reset it with a code sent to your email.', 'أعد تعيينها برمز يُرسَل إلى بريدك.')}
                          </button>{' '}
                        </>
                      ) : null}
                      {t('If you cannot receive email, write to ', 'وإذا لم يصلك البريد، راسلنا على ')}
                      <a href="mailto:privacy@parish-life.org" dir="ltr">
                        privacy@parish-life.org
                      </a>
                      .
                    </p>
                    <a href="public.html#directory">{t('Find your parish office', 'ابحث عن مكتب رعيتك')}</a>
                    {passkeys ? (
                      <p>
                        {t(
                          'Added a passkey on this device? Sign in with it below.',
                          'أضفت مفتاح مرور على هذا الجهاز؟ ادخل به أدناه.'
                        )}
                      </p>
                    ) : null}
                  </div>
                </>
              )}
              <div className="af-turnstile" data-turnstile hidden ref={box}></div>
              <p className="af-help" role="status" hidden={!note || up || !!verify}>
                {note}
              </p>
              <p className="auth-error" role="alert" data-error hidden={!alert}>
                {alert}
              </p>
              <button
                type="submit"
                className="auth-submit"
                style={{ '--i': n++ }}
                disabled={busy.submit || busy.provider}
                aria-busy={busy.submit || undefined}
              >
                {verify
                  ? t('Verify email', 'تحقّق من البريد')
                  : up
                    ? t('Create account', 'إنشاء الحساب')
                    : reset
                      ? t('Set new password', 'تعيين كلمة المرور الجديدة')
                      : t('Sign in', 'تسجيل الدخول')}
              </button>
              {verify ? (
                <p className="af-help af-verify-back">
                  <button type="button" className="af-link" onClick={() => setVerify(null)}>
                    {up ? t('Back to sign up', 'العودة إلى إنشاء الحساب') : t('Back to sign in', 'العودة إلى الدخول')}
                  </button>
                </p>
              ) : null}
            </form>
            {!verify && !challenge && !reset && ((!up && passkeys) || features.external.length) ? (
              <>
                <div className="auth-or" style={{ '--i': n++ }}>
                  <span>{t('or', 'أو')}</span>
                </div>
                {/* One row: Passkey | Google | Microsoft, each a logo and its name (owner, 8 December 2026); the full
                    action is the button's accessible name. Narrow screens wrap the row rather than shrinking it. */}
                <div className="auth-providers" data-providers style={{ '--i': n++ }}>
                  {!up && passkeys ? (
                    <button
                      type="button"
                      className="auth-provider"
                      data-passkey
                      aria-label={t('Sign in with a passkey', 'الدخول باستخدام مفتاح مرور') + lastSaid('passkey')}
                      disabled={busy.passkey || busy.provider}
                      onClick={signInWithKey}
                    >
                      <Key />
                      <span>{t('Passkey', 'مفتاح مرور')}</span>
                      {last === 'passkey' ? lastTag : null}
                    </button>
                  ) : null}
                  {features.external.map(provider => {
                    const name = PROVIDER_NAMES[provider] || provider;
                    return (
                      <button
                        type="button"
                        className="auth-provider"
                        data-external={provider}
                        key={provider}
                        aria-label={
                          up
                            ? t(`Sign up with ${name}`, `إنشاء حساب عبر ${name}`)
                            : t(`Sign in with ${name}`, `الدخول عبر ${name}`) + lastSaid(provider)
                        }
                        aria-expanded={up && ageAsk === provider ? true : undefined}
                        disabled={busy.provider}
                        aria-busy={busy.provider}
                        onClick={() => continueWithProvider(provider)}
                      >
                        <ProviderLogo provider={provider} />
                        <span>{name}</span>
                        {!up && last === provider ? lastTag : null}
                      </button>
                    );
                  })}
                </div>
                {up && ageAsk ? (
                  <div className="auth-age-ask" role="group" aria-labelledby="auth-age-ask" data-age-ask={ageAsk}>
                    <p id="auth-age-ask">
                      {t(
                        `ParishLife accounts are for people 13 or older. ${PROVIDER_NAMES[ageAsk] || ageAsk} does not tell us your age, so please confirm it.`,
                        `حسابات ParishLife لمن هم في الثالثة عشرة أو أكثر. لا يخبرنا ${PROVIDER_NAMES[ageAsk] || ageAsk} بعمرك، فأكّده من فضلك.`
                      )}
                    </p>
                    <div className="auth-age-actions">
                      <button
                        type="button"
                        className="auth-submit"
                        data-age-confirm
                        ref={ageConfirm}
                        disabled={busy.provider}
                        onClick={() => continueWithProvider(ageAsk, true)}
                      >
                        {t("I'm 13 or older, continue", 'عمري ١٣ سنة أو أكثر، تابع')}
                      </button>
                      <button type="button" className="af-link" disabled={busy.provider} onClick={() => setAgeAsk('')}>
                        {t('Cancel', 'إلغاء')}
                      </button>
                    </div>
                  </div>
                ) : null}
                {features.external.length ? (
                  <p className="af-help">
                    {up
                      ? t(
                          'Makes an account with the email address Google or Microsoft has confirmed, without a password. You can add one later under My account. If an account already uses that email, sign in to it and link the provider instead.',
                          'يُنشئ حساباً بالبريد الذي أكّدته Google أو Microsoft، دون كلمة مرور. يمكنك إضافتها لاحقاً من «حسابي». وإن كان حسابٌ يستخدم هذا البريد، فادخل إليه واربط المزوّد بدلاً من ذلك.'
                        )
                      : t(
                          'Works for an account made with that provider or linked to it.',
                          'يعمل للحساب الذي أُنشئ عبر هذا المزوّد أو رُبط به.'
                        )}
                  </p>
                ) : null}
              </>
            ) : null}
            <a className="auth-back" href="public.html">
              {t('Browse parishes or make a request without an account', 'تصفّح الرعايا أو قدّم طلباً دون حساب')}
            </a>
            <p className="af-help auth-legal">
              {up ? t('By creating an account you accept the ', 'بإنشاء حساب توافق على ') : t('Read the ', 'اقرأ ')}
              {/* real links to the pages, opened beside the form so what was typed is not lost */}
              <a href={isAr() ? 'terms.html?lang=ar' : 'terms.html?lang=en'} target="_blank" rel="noopener" data-terms>
                {t('Terms of use', 'شروط الاستخدام')}
              </a>
              {t(' and the ', ' و')}
              <a
                href={isAr() ? 'privacy.html?lang=ar' : 'privacy.html?lang=en'}
                target="_blank"
                rel="noopener"
                data-privacy
              >
                {t('Privacy policy', 'سياسة الخصوصية')}
              </a>
              .
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
