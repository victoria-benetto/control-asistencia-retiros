import { test, expect } from '@playwright/test';

test.describe('VULPIARE — Live Post-Deploy Read-Only Smoke Test', () => {
  test('carga la pantalla de ingreso sin errores de consola ni respuestas 5xx', async ({ page }) => {
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    page.on('response', (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const response = await page.goto('/', { waitUntil: 'networkidle' });
    expect(response, 'La página principal debe responder').not.toBeNull();
    expect(response!.status()).toBe(200);

    await expect(page.getByRole('heading', { name: 'VULPIARE' })).toBeVisible();
    await expect(page.locator('#dni')).toBeVisible();
    await expect(page.getByRole('button', { name: /Ingresar/i })).toBeVisible();

    const logo = page.locator('img[alt="VULPIARE Logo"]');
    await expect(logo).toBeVisible();
    const logoLoaded = await logo.evaluate(
      (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
    );
    expect(logoLoaded, 'El logo principal debe cargar correctamente').toBe(true);

    expect(pageErrors, `Errores JS no capturados: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(serverErrors, `Respuestas HTTP 5xx detectadas: ${serverErrors.join(' | ')}`).toEqual([]);
  });
});
