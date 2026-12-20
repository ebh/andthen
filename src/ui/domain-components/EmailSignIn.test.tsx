// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EmailStep, StepOutcome } from "../../client/services/emailSignIn";
import { EmailSignIn } from "./EmailSignIn";
import { renderPage } from "../testing/testRender";

const clerk = vi.hoisted(() => ({
  submitStep: vi.fn<(step: EmailStep) => Promise<StepOutcome>>(),
}));
vi.mock("@clerk/expo", () => ({
  useSignIn: () => ({ signIn: {} }),
  useSignUp: () => ({ signUp: {} }),
}));
vi.mock("../../client/services/emailSignIn", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../client/services/emailSignIn")>()),
  submitStep: clerk.submitStep,
}));

afterEach(() => {
  clerk.submitStep.mockReset();
});

describe("EmailSignIn", () => {
  // Pins that the button names the work in progress for each step, that the code step says where
  // the code went, and that an unreachable sign-in service says so and frees the button. Without
  // it the form shows no sign of what it is doing while Clerk answers, or why it stopped.
  it("names the work under way on each step and says when the service can't be reached", async () => {
    const user = userEvent.setup();
    const pending: { resolve: (outcome: StepOutcome) => void; reject: (cause: Error) => void }[] =
      [];
    clerk.submitStep.mockImplementation(
      () => new Promise<StepOutcome>((resolve, reject) => pending.push({ resolve, reject })),
    );
    renderPage(<EmailSignIn />);

    await user.type(screen.getByRole("textbox", { name: "Email" }), "ana@example.com");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    pending.shift()?.resolve({ step: { type: "password" }, error: null });

    await user.click(await screen.findByRole("button", { name: "Create account" }));
    expect(screen.getByRole("button", { name: "Creating account…" })).toBeDisabled();
    pending.shift()?.resolve({ step: { type: "code", flow: "sign-up" }, error: null });

    expect(await screen.findByText("Enter the code sent to ana@example.com.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    pending.shift()?.reject(new Error("offline"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t reach the sign-in service. Try again.",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });
});
