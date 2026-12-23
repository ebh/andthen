import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { addDeviceUserToAccount } from "../../client/services/account";
import type { StartSSOFlow } from "../../client/services/googleSignIn";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { dismissTo, routerStub } from "../testing/routerStub";
import { SignIn } from "./SignIn";
import { SignIn as NativeSignIn } from "./SignIn.native";
import { renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";

const clerkSignIn = vi.hoisted(() => vi.fn<(props: unknown) => void>());
const startSSOFlow = vi.hoisted(() => vi.fn<StartSSOFlow>());

vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("@clerk/expo/web", () => ({
  SignIn: (props: unknown) => {
    clerkSignIn(props);

    return <div data-testid="clerk-sign-in" />;
  },
}));
vi.mock("@clerk/expo/experimental", () => ({ useSSO: () => ({ startSSOFlow }) }));
vi.mock("expo-router", () => routerStub);
vi.mock("../../client/services/account", () => ({
  addDeviceUserToAccount: vi.fn<() => Promise<void>>(),
}));

// What the page hands Clerk's form: how it routes, where it goes afterwards, and how it is drawn.
// A colour or a style is checked only to be set, because the theme owns its value.
const colour = z.string().min(1);
const style = z.record(z.string(), z.unknown()).refine((css) => Object.keys(css).length > 0);
const clerkProps = z.strictObject({
  routing: z.literal("hash"),
  withSignUp: z.literal(true),
  // Back to this page, which adds the device's stories before it opens the home page.
  fallbackRedirectUrl: z.literal("/sign-in"),
  signUpFallbackRedirectUrl: z.literal("/sign-in"),
  appearance: z.strictObject({
    options: z.strictObject({
      elevation: z.literal("flush"),
      termsPageUrl: z.literal("/legal/terms-of-service"),
      privacyPageUrl: z.literal("/legal/privacy-policy"),
    }),
    variables: z.strictObject({
      colorBackground: colour,
      colorForeground: colour,
      colorMutedForeground: colour,
      colorNeutral: colour,
      colorPrimary: colour,
      colorPrimaryForeground: colour,
      colorDanger: colour,
      colorBorder: colour,
      colorInput: colour,
      colorInputForeground: colour,
      fontFamily: z.literal("Inter_400Regular, system-ui, sans-serif"),
    }),
    elements: z.record(z.string(), style),
  }),
});

const PRIVACY_NOTE = /Other writers see the name you pick/;

/** Moves Clerk's form to another step, which it names in the address. */
function goTo(hash: string): void {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

beforeEach(() => {
  resetClerk();
  dismissTo.mockClear();
  clerkSignIn.mockClear();
  startSSOFlow.mockReset();
  setViewport(375, 800);
  window.location.hash = "";
  vi.mocked(addDeviceUserToAccount).mockReset().mockResolvedValue(undefined);
});

describe("SignIn", () => {
  // Pins the page's whole life: Clerk's form, set up with the app's colours and font, while
  // nobody is signed in; then, with a session, the status line, the device's stories added to
  // the account once Clerk has loaded, and only after that the home page. Without it a sign-in
  // could open the home page before the merge, or never leave this page.
  it("hosts Clerk's form until someone signs in, then adds the device's stories and opens the home page", async () => {
    setSignedIn(undefined);
    renderPage(<SignIn />);

    // Clerk is still loading: the form shows, set up for sign-in or sign-up.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("And then…");
    expect(screen.getByText(PRIVACY_NOTE)).toBeInTheDocument();
    expect(screen.getByTestId("clerk-sign-in")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(() => clerkProps.parse(clerkSignIn.mock.lastCall?.[0])).not.toThrow();
    expect(addDeviceUserToAccount).not.toHaveBeenCalled();
    expect(dismissTo).not.toHaveBeenCalled();

    // Someone signs in and the merge is held: the status line replaces the form, the merge starts
    // once, and the page stays put until it finishes.
    const added = Promise.withResolvers<undefined>();
    vi.mocked(addDeviceUserToAccount).mockReturnValue(added.promise);
    act(() => {
      setSignedIn(true);
    });

    expect(
      within(screen.getByRole("status", { name: "Signing you in" })).getByRole("progressbar", {
        name: "Signing you in",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("clerk-sign-in")).not.toBeInTheDocument();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("And then…");
    expect(screen.getByRole("status", { name: "Signing you in" })).not.toContainElement(heading);
    expect(addDeviceUserToAccount).toHaveBeenCalledOnce();
    expect(dismissTo).not.toHaveBeenCalled();

    added.resolve(undefined);

    await waitFor(() => {
      expect(dismissTo).toHaveBeenCalledWith("/");
    });
    expect(addDeviceUserToAccount).toHaveBeenCalledOnce();
  });

  // Pins what sits beside Clerk's form as it moves between its steps, which it names in the
  // address. Without it a reader on the code step would still be told about passwords.
  it("changes the help beside the form with Clerk's step, and drops the phone note after the first", () => {
    setViewport(1280, 800);
    renderPage(<SignIn />);

    expect(screen.getByText("Your email stays private")).toBeInTheDocument();
    expect(screen.getAllByText(PRIVACY_NOTE)).toHaveLength(1);

    goTo("#/create");
    expect(screen.getByText("Choosing a password")).toBeInTheDocument();
    goTo("#/factor-one");
    expect(screen.getByText("Waiting for a code?")).toBeInTheDocument();
    expect(screen.queryByText("Choosing a password")).not.toBeInTheDocument();

    act(() => {
      setViewport(375, 800);
    });
    expect(screen.queryByText("Waiting for a code?")).not.toBeInTheDocument();
    expect(screen.queryByText(PRIVACY_NOTE)).not.toBeInTheDocument();
  });

  // Pins that a wait that goes on says so. Without it a slow merge looks like a frozen page.
  it("says when adding the device's stories is taking a while", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(addDeviceUserToAccount).mockReturnValue(Promise.withResolvers<undefined>().promise);
    setSignedIn(true);
    renderPage(<SignIn />);

    expect(screen.queryByText(/taking longer than usual/)).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(8000));
    expect(screen.getByText(/taking longer than usual/)).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("SignIn on native", () => {
  // Pins the store apps' wiring: our email form stands where Clerk's web form does, a failed step
  // shows our sentence for it and can be retried, and the code step finishes the session. The merge
  // and redirect once signed in belong to `SignInPage`, which the web test above covers. The
  // branches of the flow are tested in `emailSignIn.test.ts`.
  it("shows a failed step's message, then signs in with an emailed code", async () => {
    vi.mocked(clerk.signInAttempt.create).mockResolvedValueOnce({
      error: {
        code: "api_response_error",
        message: "m",
        longMessage: "Clerk’s own text.",
        errors: [{ code: "form_param_format_invalid", meta: { paramName: "identifier" } }],
      },
    });
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    expect(screen.queryByTestId("clerk-sign-in")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      await screen.findByText("That email address doesn’t look right. Check it and try again."),
    ).toHaveAttribute("role", "alert");

    await user.clear(screen.getByLabelText("Email"));
    await user.type(screen.getByLabelText("Email"), "writer@example.com");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText("Code"), "424242");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(clerk.signInAttempt.finalize).toHaveBeenCalledOnce();
    });
    expect(clerk.signInAttempt.create).toHaveBeenLastCalledWith({
      identifier: "writer@example.com",
    });
    expect(clerk.signInAttempt.emailCode.verifyCode).toHaveBeenCalledWith({ code: "424242" });
  });

  it("asks a new address for a password, then a code", async () => {
    vi.mocked(clerk.signInAttempt.create).mockResolvedValue({
      error: { code: "form_identifier_not_found", message: "Not found" },
    });
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    await user.type(screen.getByLabelText("Email"), "new@example.com");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText("Password"), "a-password-long-enough");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.type(await screen.findByLabelText("Code"), "424242");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(clerk.signUpAttempt.finalize).toHaveBeenCalledOnce();
    });
  });
});

describe("Google on the store apps' sign-in", () => {
  // Pins the button's wiring: it asks Clerk for Google, shows why a failed attempt failed, and
  // says nothing when the writer closes the browser. The outcomes are tested in
  // `googleSignIn.test.ts`.
  it("asks Clerk for Google and shows a failure, but not a closed browser", async () => {
    startSSOFlow
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({ createdSessionId: null, authSessionResult: { type: "dismiss" } });
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(startSSOFlow).toHaveBeenCalledWith({ strategy: "oauth_google" });
    await waitFor(() => {
      expect(screen.getByText("Couldn’t sign in with Google. Try again.")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => {
      expect(
        screen.queryByText("Couldn’t sign in with Google. Try again."),
      ).not.toBeInTheDocument();
    });
    expect(startSSOFlow).toHaveBeenCalledTimes(2);
  });

  // Pins that the button names what it is doing and can't be pressed twice while Google's page is
  // open. Without it a second tap would start a second flow.
  it("says it is signing in, and is disabled, while Clerk's flow runs", async () => {
    const flow = Promise.withResolvers<Awaited<ReturnType<StartSSOFlow>>>();
    startSSOFlow.mockReturnValueOnce(flow.promise);
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();

    flow.resolve({ createdSessionId: null, authSessionResult: { type: "dismiss" } });

    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });
});
