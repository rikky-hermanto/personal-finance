import { test as setup } from '@playwright/test';
import { createUser, verifyApiUsesDisposableDatabase } from './support/stack';
import { SPEC_USERS, sessionFile, signIn } from './support/session';

setup('the API reads the disposable database', async () => {
  await verifyApiUsesDisposableDatabase();
});

for (const name of SPEC_USERS) {
  setup(`sign in the ${name} user`, async ({ page }) => {
    const user = await createUser(name);
    await page.goto('/login');
    await signIn(page, user);
    await page.context().storageState({ path: sessionFile(name) });
  });
}
