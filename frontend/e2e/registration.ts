import { expect, type APIRequestContext, type Page } from '@playwright/test';

export async function verifyEmail(request: APIRequestContext, email: string) {
  const sent = await request.post('/api/auth/registration-code', {
    data: { email },
  });
  expect(sent.status()).toBe(200);
  const verified = await request.post('/api/auth/verify-registration-code', {
    data: {
      email,
      challenge_id: (await sent.json()).challenge_id,
      code: '654321',
    },
  });
  expect(verified.status()).toBe(200);
  return (await verified.json()).registration_token as string;
}

export async function verifyEmailInBrowser(page: Page, email: string) {
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByLabel('Verification code')).toBeVisible();
  await page.getByLabel('Verification code').fill('654321');
  await page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
}
