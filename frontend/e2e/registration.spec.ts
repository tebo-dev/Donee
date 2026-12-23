import { test } from './fixtures';
import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

function email() {
  return `verify_${crypto.randomUUID().slice(0, 8)}@example.com`;
}

test('registration verifies email before showing credentials and keeps proof out of browser storage', async ({
  page,
}) => {
  let proof = '';
  page.on('response', async (response) => {
    if (
      response.url().endsWith('/auth/verify-registration-code') &&
      response.ok()
    ) {
      proof = (await response.json()).registration_token as string;
    }
  });
  await page.goto('/register');
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await page.getByLabel('Email address', { exact: true }).fill(email());
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByRole('button', { name: /Resend in/ })).toBeDisabled();
  await page.getByLabel('Verification code').fill('000000');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Code is invalid or expired.',
  );
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.getByLabel('Verification code').fill('654321');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
  await expect(
    page.getByLabel('Email address', { exact: true }),
  ).toHaveAttribute('readonly', '');
  await expect(
    page.getByRole('heading', { name: 'Make yourself at home.' }),
  ).toBeFocused();
  expect(proof.length).toBe(64);
  const storage = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(sessionStorage),
      Object.entries(localStorage),
    ]),
  );
  expect(storage).not.toContain(proof);
  expect(page.url()).not.toContain(proof);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Send verification code' }),
  ).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
});

test('registration email delivery errors offer retry without advancing the form', async ({
  page,
}) => {
  await page.goto('/register');
  await page.route('**/auth/registration-code', (route) =>
    route.fulfill({
      status: 503,
      json: { detail: 'Email service is unavailable. Please try again later.' },
    }),
  );
  const address = email();
  await page.getByLabel('Email address', { exact: true }).fill(address);
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Donee could not complete that request',
  );
  await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(
    address,
  );
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await page.unroute('**/auth/registration-code');
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await expect(
    page.getByRole('button', { name: 'Send verification code' }),
  ).toBeVisible();
});
