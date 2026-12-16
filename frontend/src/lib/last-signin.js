/* Purpose: remembers on this device only how the person last signed in (password, passkey, Google or Microsoft), so the
   sign-in screen can mark that button "Last used" (owner, 16 December 2026). Only the method word is kept, never an email,
   name or secret, and nothing goes to the server. A method is noted as tried when pressed (it survives the trip to Google or
   Microsoft in this tab) and becomes the last used only once the portal really signed in.
   Main functions: tryingSignIn, confirmSignIn and lastSignIn. */
const LAST = 'pl-last-signin';
const TRYING = 'pl-signin-trying';
const METHODS = ['password', 'passkey', 'google', 'microsoft'];

export function tryingSignIn(method) {
  try {
    if (METHODS.includes(method)) sessionStorage.setItem(TRYING, method);
  } catch {
    /* storage blocked: the label is only a convenience */
  }
}

export function confirmSignIn() {
  try {
    const method = sessionStorage.getItem(TRYING);
    sessionStorage.removeItem(TRYING);
    if (METHODS.includes(method)) localStorage.setItem(LAST, method);
  } catch {
    /* storage blocked */
  }
}

export function lastSignIn() {
  try {
    const method = localStorage.getItem(LAST);
    return METHODS.includes(method) ? method : '';
  } catch {
    return '';
  }
}
