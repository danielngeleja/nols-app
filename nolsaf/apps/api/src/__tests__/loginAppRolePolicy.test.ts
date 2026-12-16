import { describe, expect, it } from 'vitest';
import {
  getDriverWebAppGate,
  getLoginAppRoleError,
  normalizeLoginAppContext,
} from '../lib/loginAppRolePolicy.js';

describe('loginAppRolePolicy', () => {
  it.each(['CUSTOMER', 'OWNER', 'AGENT', 'NRMS_AGENT', 'DRIVER', 'ADMIN'])(
    'allows %s through the unified web gate when no native app context is sent',
    (role) => {
      expect(getLoginAppRoleError(role, undefined)).toBeNull();
      expect(getLoginAppRoleError(role, null)).toBeNull();
      expect(getLoginAppRoleError(role, 'WEB')).toBeNull();
    },
  );

  it.each([
    ['CUSTOMER_APP', 'CUSTOMER'],
    ['DRIVER_APP', 'DRIVER'],
    ['PARTNERS_APP', 'OWNER'],
    ['PARTNERS_APP', 'AGENT'],
    ['PARTNERS_APP', 'NRMS_AGENT'],
    ['ADMIN_APP', 'ADMIN'],
  ])('allows explicit %s access for the matching %s role', (loginApp, role) => {
    expect(getLoginAppRoleError(role, loginApp)).toBeNull();
  });

  it('keeps explicit native app contexts role-restricted', () => {
    expect(getLoginAppRoleError('CUSTOMER', 'DRIVER_APP')).toMatchObject({
      code: 'WRONG_LOGIN_APP',
      action: 'use_customer_account',
    });
    expect(getLoginAppRoleError('ADMIN', 'PARTNERS_APP')).toMatchObject({
      code: 'WRONG_LOGIN_APP',
      action: 'use_admin_portal',
    });
  });

  it('does not treat an unknown or web context as a native app gate', () => {
    expect(normalizeLoginAppContext('WEB')).toBeNull();
    expect(normalizeLoginAppContext('unknown')).toBeNull();
  });
});

describe('driver web app gate', () => {
  const approved = { role: 'DRIVER', kycStatus: 'APPROVED_KYC', suspendedAt: null, isDisabled: false, name: 'NAYMAN James' };
  const withSwitch = (value: string | undefined, run: () => void) => {
    const before = process.env.DRIVER_APP_ONLY_LOGIN;
    if (value === undefined) delete process.env.DRIVER_APP_ONLY_LOGIN;
    else process.env.DRIVER_APP_ONLY_LOGIN = value;
    try { run(); } finally {
      if (before === undefined) delete process.env.DRIVER_APP_ONLY_LOGIN;
      else process.env.DRIVER_APP_ONLY_LOGIN = before;
    }
  };

  it('does nothing while the switch is off', () => {
    withSwitch(undefined, () => expect(getDriverWebAppGate(approved, undefined, undefined)).toBeNull());
  });

  it('sends an approved driver on the website to the app', () => {
    withSwitch('1', () => {
      expect(getDriverWebAppGate(approved, undefined, undefined)).toMatchObject({ code: 'DRIVER_APP_ONLY', firstName: 'NAYMAN' });
      expect(getDriverWebAppGate(approved, 'WEB', 'WEB')).toMatchObject({ code: 'DRIVER_APP_ONLY' });
    });
  });

  it('never blocks the native apps', () => {
    withSwitch('1', () => {
      expect(getDriverWebAppGate(approved, undefined, 'DRIVER_APP')).toBeNull();
      expect(getDriverWebAppGate(approved, 'DRIVER_APP', undefined)).toBeNull();
    });
  });

  it.each([
    ['in review', { kycStatus: 'PENDING_KYC' }],
    ['rejected', { kycStatus: 'REJECTED_KYC' }],
    ['not yet submitted', { kycStatus: null }],
    ['revoked', { suspendedAt: new Date() }],
    ['disabled', { isDisabled: true }],
    ['not a driver', { role: 'OWNER' }],
  ])('keeps the website for a driver who is %s', (_label, change) => {
    withSwitch('1', () => expect(getDriverWebAppGate({ ...approved, ...change }, undefined, undefined)).toBeNull());
  });
});
