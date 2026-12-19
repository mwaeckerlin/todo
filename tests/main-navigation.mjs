export async function openAccountMenu(page) {
  const trigger = page.locator('header.top button.account-button');
  await trigger.waitFor();
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
}

/** Opens a destination in the shared main navigation or account menu. */
export async function openView(page, name) {
  const header = page.locator('header.top');
  await header.waitFor();
  const link = header.getByRole('link', { name, exact: true });
  if (!await link.isVisible()) {
    if (name === 'Settings') await openAccountMenu(page);
    else {
      const trigger = header.locator('button.menu-button');
      if (await trigger.isVisible() && await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
    }
  }
  await link.click();
}
