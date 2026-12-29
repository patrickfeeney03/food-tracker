import { page } from "vitest/browser";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import EstimateFields from "./EstimateFields.svelte";

const destination = { diaryDate: "2026-07-18", mealSlot: "dinner" as const };
const values = { name: "Burrito", energyKcal: "800", proteinG: "40", carbsG: "", fatG: "30" };

describe("EstimateFields", () => {
  it("asks for calories, with optional macros and no amount", async () => {
    render(EstimateFields, { ...destination, values });

    await expect.element(page.getByLabelText("Calories")).toBeRequired();
    await expect.element(page.getByLabelText("Carbs")).not.toBeRequired();
    await expect.element(page.getByLabelText("Amount")).not.toBeInTheDocument();
  });

  it("scales the guess with the amount, whatever is typed on the way", async () => {
    render(EstimateFields, {
      ...destination, values: { ...values, amount: "400" }, amountUnit: "g" as const,
    });

    for (const amount of ["2", "", "200"]) await page.getByLabelText("Amount").fill(amount);
    await expect.element(page.getByLabelText("Calories")).toHaveValue(400);
    await expect.element(page.getByLabelText("Protein")).toHaveValue(20);
    await expect.element(page.getByLabelText("Carbs")).toHaveValue(null);

    await page.getByLabelText("Calories").fill("500");
    await page.getByLabelText("Amount").fill("400");
    await expect.element(page.getByLabelText("Calories")).toHaveValue(1000);
  });
});
