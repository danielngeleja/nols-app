export type LoginAppContext = 'DRIVER' | 'PARTNERS' | 'CUSTOMER' | 'ADMIN' | null;

export type LoginAppRoleError = {
  error: string;
  code: string;
  message: string;
  action: string;
};

export function normalizeAccountRole(input: unknown): string {
  const value = String(input ?? '').trim().toUpperCase();
  if (value === 'TRAVELLER' || value === 'TRAVELER' || value === 'USER') return 'CUSTOMER';
  return value;
}

export function normalizeLoginAppContext(input: unknown): LoginAppContext {
  const value = String(input ?? '').trim().toUpperCase();

  // The website has one shared login gate for every account role. Native apps
  // pass an explicit app context; WEB must never become a customer-only gate.
  if (!value || value === 'WEB') return null;

  if (value === 'ADMIN' || value === 'ADMIN_APP') return 'ADMIN';
  if (value === 'DRIVER' || value === 'DRIVER_APP') return 'DRIVER';
  if (
    value === 'PARTNER' ||
    value === 'PARTNERS' ||
    value === 'PARTNERS_APP' ||
    value === 'OWNER' ||
    value === 'AGENT' ||
    value === 'NRMS_AGENT'
  ) {
    return 'PARTNERS';
  }
  if (value === 'CUSTOMER' || value === 'CUSTOMER_APP') return 'CUSTOMER';
  return null;
}

/** Switch: approved drivers use the Driver app only, not the website. Off unless set. */
export function isDriverAppOnlyLoginOn(): boolean {
  return ['1', 'true', 'on', 'yes'].includes(String(process.env.DRIVER_APP_ONLY_LOGIN ?? '').trim().toLowerCase());
}

/**
 * A sign-in counts as the website only when it names no app and carries no
 * native client header. Every native app sends X-NoLSAF-Client on each request.
 */
export function isWebSignIn(loginAppInput: unknown, clientHeader: unknown): boolean {
  if (normalizeLoginAppContext(loginAppInput)) return false;
  const client = String(Array.isArray(clientHeader) ? clientHeader[0] : clientHeader ?? '').trim().toUpperCase();
  return !client || client === 'WEB';
}

export function isApprovedActiveDriver(user: { role?: unknown; kycStatus?: unknown; suspendedAt?: unknown; isDisabled?: unknown }): boolean {
  return normalizeAccountRole(user.role) === 'DRIVER' &&
    String(user.kycStatus ?? '').toUpperCase() === 'APPROVED_KYC' &&
    !user.suspendedAt && !user.isDisabled;
}

/**
 * Approved drivers who sign in on the website get pointed at the Driver app
 * instead of a session. Call it only once the person has fully proven who they
 * are (password, code or passkey, plus any second step), so it reveals nothing
 * to someone who only knows an email. Everyone else, including drivers still in
 * review, with changes requested, rejected or revoked, keeps the website.
 */
export function getDriverWebAppGate(
  user: { role?: unknown; kycStatus?: unknown; suspendedAt?: unknown; isDisabled?: unknown; name?: unknown; fullName?: unknown },
  loginAppInput: unknown,
  clientHeader: unknown,
): (LoginAppRoleError & { firstName: string | null }) | null {
  if (!isDriverAppOnlyLoginOn()) return null;
  if (!isWebSignIn(loginAppInput, clientHeader)) return null;
  if (!isApprovedActiveDriver(user)) return null;
  const firstName = String(user.fullName ?? user.name ?? '').trim().split(/\s+/)[0] || null;
  return {
    error: 'driver_app_only',
    code: 'DRIVER_APP_ONLY',
    message: 'You are approved to drive. Sign in with the NoLSAF Driver app using the same email and password.',
    action: 'use_driver_app',
    firstName,
  };
}

export function getLoginAppRoleError(
  accountRoleInput: unknown,
  loginAppInput: unknown,
): LoginAppRoleError | null {
  const loginApp = normalizeLoginAppContext(loginAppInput);
  if (!loginApp) return null;

  const accountRole = normalizeAccountRole(accountRoleInput);
  const allowed =
    loginApp === 'DRIVER' ? accountRole === 'DRIVER' :
    loginApp === 'PARTNERS' ? accountRole === 'OWNER' || accountRole === 'AGENT' || accountRole === 'NRMS_AGENT' :
    loginApp === 'ADMIN' ? accountRole === 'ADMIN' :
    accountRole === 'CUSTOMER';

  if (allowed) return null;

  if (accountRole === 'ADMIN') {
    return {
      error: 'wrong_login_app',
      code: 'WRONG_LOGIN_APP',
      message: 'This account is registered as an admin. Please sign in with the NoLSAF Admin portal.',
      action: 'use_admin_portal',
    };
  }

  if (accountRole === 'DRIVER') {
    return {
      error: 'wrong_login_app',
      code: 'WRONG_LOGIN_APP',
      message: 'This account is registered as a driver. Please sign in with the NoLSAF Driver app.',
      action: 'use_driver_app',
    };
  }

  if (accountRole === 'OWNER' || accountRole === 'AGENT' || accountRole === 'NRMS_AGENT') {
    return {
      error: 'wrong_login_app',
      code: 'WRONG_LOGIN_APP',
      message: 'This account is registered for NoLSAF Partners. Please sign in with the NoLSAF Partners app.',
      action: 'use_partners_app',
    };
  }

  return {
    error: 'wrong_login_app',
    code: 'WRONG_LOGIN_APP',
    message: 'This account is registered as a traveller. Please sign in from the main NoLSAF account app or website.',
    action: 'use_customer_account',
  };
}
