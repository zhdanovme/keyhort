import { expect, test } from "@playwright/test";
import {
  bootstrapBrowser,
  cleanupBrowserFixtures,
  connectBrowser,
  startFixture,
} from "./admin-browser-helpers.js";

test.afterEach(cleanupBrowserFixtures);

test("matrix header follows page scrolling without a vertical table scroller", async ({
  page,
}) => {
  const fixture = await startFixture();
  await connectBrowser(page, fixture.web.origin, fixture.vault.url);
  await bootstrapBrowser(page);
  // Extend the rendered table without creating unrelated encrypted records.
  await page.locator(".access-matrix tbody").evaluate((body) => {
    for (let index = 0; index < 60; index++) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.textContent = `Layout fixture ${index}`;
      cell.style.height = "40px";
      row.append(cell);
      body.prepend(row);
    }
  });

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator(".access-matrix table").evaluate((table) => {
      window.scrollTo(
        0,
        table.getBoundingClientRect().top + window.scrollY + 400,
      );
    });
    await expect
      .poll(async () => {
        const box = await page.locator(".access-matrix thead").boundingBox();
        return Math.abs(box!.y);
      })
      .toBeLessThan(2);
    expect(
      await page
        .locator(".matrix-scroll")
        .evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeLessThanOrEqual(1);
    await expect(page.getByRole("button", { name: "New key" })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect
      .poll(async () =>
        page
          .locator(".access-matrix thead")
          .evaluate((header) => header.style.transform),
      )
      .toBe("translateY(0px)");
  }
});
