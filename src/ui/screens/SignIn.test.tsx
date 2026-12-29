import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { addDeviceUserToAccount } from "../../client/services/account";
import type { StartAppleFlow } from "../../client/services/appleSignIn";
import type { StartSSOFlow } from "../../client/services/googleSignIn";
import { storyAfterSignIn } from "../../client/services/storyAfterSignIn";
import { clerk, resetClerk, setSignedIn } from "../testing/clerkStub";
import { dismissTo, params, routerStub } from "../testing/routerStub";
import { SignIn } from "./SignIn";
import { SignIn as NativeSignIn } from "./SignIn.native";
import { renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";

const clerkSignIn = vi.hoisted(() => vi.fn<(props: unknown) => void>());
const startSSOFlow = vi.hoisted(() => vi.fn<StartSSOFlow>());
const startAppleFlow = vi.hoisted(() => vi.fn<StartAppleFlow>());

vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("@clerk/expo/web", () => ({
  SignIn: (props: unknown) => {
    clerkSignIn(props);

    return <div data-testid="clerk-sign-in" />;
  },
}));
vi.mock("@clerk/expo/apple", () => ({
  useSignInWithApple: () => ({ startAppleAuthenticationFlow: startAppleFlow }),
}));
// Apple's button is a native view, which jsdom can't draw. The stub is not a `button` element,
// because the view around it is one on react-native-web while it is disabled.
vi.mock("expo-apple-authentication", () => ({
  AppleAuthenticationButtonStyle: { BLACK: 2, WHITE: 0 },
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButton: ({ onPress }: { onPress: () => void }) => (
    <div role="button" tabIndex={0} onClick={onPress} onKeyDown={onPress}>
      Continue with Apple
    </div>
  ),
}));
// The tests run as the web platform, which the app does not offer Apple on.
vi.mock("../../client/platform/platformAppleSignIn", () => ({ offersAppleSignIn: true }));
vi.mock("@clerk/expo/experimental", () => ({ useSSO: () => ({ startSSOFlow }) }));
vi.mock("expo-router", () => routerStub);
// The store app's form asks how tall the header is; jsdom has no navigation stack to say.
vi.mock("expo-router/react-navigation", async () => ({
  HeaderHeightContext: (await import("react")).createContext(0),
}));
vi.mock("../../client/services/account", () => ({
  addDeviceUserToAccount: vi.fn<() => Promise<void>>(),
}));

// What the page hands Clerk's form: how it routes, where it goes afterwards, and how it is drawn.
// A colour or a style is checked only to be set, because the theme owns its value.
const colour = z.string().min(1);
const style = z.record(z.string(), z.unknown()).refine((css) => Object.keys(css).length > 0);
// Clerk's own borders are too faint to see a field by, and its focus halo is replaced by a ring.
const outlined = z.looseObject({
  "&&": z.looseObject({ border: z.string().regex(/^1px solid \S/), boxShadow: z.literal("none") }),
});
const ring = z.object({ outline: z.string().regex(/^2px solid \S/), outlineOffset: z.number() });
const providerButton = outlined.extend({
  minHeight: z.number(),
  color: colour,
  "&&:focus-visible": ring,
  "&&:hover, &&:focus, &&:active": z.object({ backgroundColor: colour, color: colour }),
});
const clerkProps = z.strictObject({
  routing: z.literal("hash"),
  withSignUp: z.literal(true),
  // Back to this page, which adds the device's stories before it opens the next one.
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
    elements: z
      .object({
        formFieldInput: outlined.extend({
          minHeight: z.number(),
          "&&:focus": ring,
          "&&[aria-invalid=true]": z.object({ borderColor: colour }),
        }),
        socialButtonsBlockButton__apple: providerButton,
        socialButtonsBlockButton__google: providerButton,
      })
      .catchall(style),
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
  delete params["from"];
  clerkSignIn.mockClear();
  startSSOFlow.mockReset();
  setViewport(375, 800);
  window.location.hash = "";
  startAppleFlow.mockReset();
  vi.mocked(addDeviceUserToAccount).mockReset().mockResolvedValue(undefined);
});

/** What holds both the form and the page's heading, and so sets one beside or above the other. */
function sideBySide(form: HTMLElement): HTMLElement | null {
  const heading = screen.getByRole("heading", { level: 1 });
  let holder = form.parentElement;
  while (holder !== null && !holder.contains(heading)) {
    holder = holder.parentElement;
  }

  return holder;
}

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

    expect(screen.getByRole("heading", { name: /^Write it together/ })).toHaveTextContent(
      "Write it together, one turn at a time.",
    );
    expect(screen.getByText("Your email stays private")).toBeInTheDocument();
    expect(screen.getAllByText(PRIVACY_NOTE)).toHaveLength(1);
    expect(screen.getByText("An account is optional")).toBeInTheDocument();
    expect(screen.getByText("You can write in a story without signing in.")).toBeInTheDocument();

    goTo("#/create");
    expect(screen.getByText("Choosing a password")).toBeInTheDocument();
    expect(screen.getByText(/^Use at least 15 characters/)).toBeInTheDocument();
    goTo("#/factor-one");
    expect(screen.getByText("Waiting for a code?")).toBeInTheDocument();
    expect(screen.getByText("Check your spam folder, or send a new one.")).toBeInTheDocument();
    expect(screen.queryByText("Choosing a password")).not.toBeInTheDocument();

    act(() => {
      setViewport(375, 800);
    });
    expect(screen.queryByText("Waiting for a code?")).not.toBeInTheDocument();
    expect(screen.queryByText(PRIVACY_NOTE)).not.toBeInTheDocument();

    // A phone on its side is as wide as a tablet, and is still a phone. Turning a device keeps
    // Clerk's form, with what was typed in it.
    const form = screen.getByTestId("clerk-sign-in");
    expect(sideBySide(form)?.lastElementChild).not.toHaveStyle({ flexBasis: "0px" });
    act(() => {
      setViewport(844, 390);
    });
    expect(screen.queryByText("Waiting for a code?")).not.toBeInTheDocument();
    expect(sideBySide(form)).toHaveStyle({ flexDirection: "column" });
    act(() => {
      setViewport(834, 1210);
    });
    expect(screen.getByText("Waiting for a code?")).toBeInTheDocument();
    expect(sideBySide(form)).toHaveStyle({ flexDirection: "row" });
    // Beside the help, the form's column takes what is left; above it, only what it needs.
    expect(sideBySide(form)?.lastElementChild).toHaveStyle({ flexBasis: "0px" });
    expect(screen.getByTestId("clerk-sign-in")).toBe(form);

    // A browser's keyboard takes height only from what is visible, and the page keeps its
    // arrangement while somebody types.
    vi.stubGlobal("visualViewport", { width: 834, height: 450, scale: 1 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(sideBySide(form)).toHaveStyle({ flexDirection: "row" });
    vi.unstubAllGlobals();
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

  // Pins the way back for a reader sent here from a story, from Clerk's own redirect too: a sign-in
  // with Google leaves the page and opens it again.
  it("goes back to the story that asked for the sign-in", async () => {
    params["from"] = "story";
    storyAfterSignIn.keep("abc12");
    renderPage(<SignIn />);
    expect(clerkSignIn.mock.lastCall?.[0]).toMatchObject({
      fallbackRedirectUrl: "/sign-in?from=story",
      signUpFallbackRedirectUrl: "/sign-in?from=story",
    });

    act(() => {
      setSignedIn(true);
    });

    await waitFor(() => {
      expect(dismissTo).toHaveBeenCalledExactlyOnceWith("/abc12");
    });
  });
});

describe("SignIn on native", () => {
  // Pins the store apps' wiring: our email form stands where Clerk's web form does, a failed step
  // shows our sentence for it, a refused code is replaced by the next digit typed, a new code can
  // be asked for after the wait, and the code step finishes the session. The merge and redirect
  // once signed in belong to `SignInPage`, which the web tests above cover. The branches of the
  // flow are tested in `emailSignIn.test.ts`.
  it("signs a known address in with an emailed code, through a refusal and a resend", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(clerk.signInAttempt.create).mockResolvedValueOnce({
      error: {
        code: "api_response_error",
        message: "m",
        longMessage: "Clerk’s own text.",
        errors: [{ code: "form_param_format_invalid", meta: { paramName: "identifier" } }],
      },
    });
    vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mockResolvedValueOnce({
      error: { code: "form_code_incorrect", message: "m" },
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderPage(<NativeSignIn />);

    expect(screen.queryByTestId("clerk-sign-in")).not.toBeInTheDocument();

    // Enter sends the field, which keeps focus so that a refused value can be typed over.
    await user.type(screen.getByLabelText("Email"), "nope{Enter}");

    expect(
      await screen.findByText("That email address doesn’t look right. Check it and try again."),
    ).toHaveAttribute("role", "alert");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Email")).toHaveFocus();

    await user.clear(screen.getByLabelText("Email"));
    await user.type(screen.getByLabelText("Email"), "writer@example.com ");
    await user.click(screen.getByRole("button", { name: "Continue with email" }));

    const code = await screen.findByLabelText("Code");
    expect(screen.getByText("writer@example.com").textContent).toBe("writer@example.com");
    expect(screen.queryByRole("button", { name: "Continue with Google" })).not.toBeInTheDocument();
    expect(clerk.signInAttempt.create).toHaveBeenCalledTimes(2);

    // A code refused for being short is finished off rather than started again.
    vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mockResolvedValueOnce({
      error: { code: "form_code_incorrect", message: "m" },
    });
    await user.type(code, "42424");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.type(code, "2");
    expect(code).toHaveValue("424242");
    await user.clear(code);

    await user.type(code, "111111");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(code).toHaveValue("111111");
    await user.type(code, "4");
    expect(code).toHaveValue("4");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    expect(screen.getByRole("button", { name: /^Send a new code in \d+s$/ })).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    // A new code that Clerk refuses, or that never reaches it, says so and can be asked for again.
    vi.mocked(clerk.signInAttempt.emailCode.sendCode)
      .mockResolvedValueOnce({ error: { code: "api_response_error", message: "m" } })
      .mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Send a new code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t send a new code. Try again.",
    );
    await user.click(screen.getByRole("button", { name: "Send a new code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t reach the sign-in service. Try again.",
    );
    // While a new code is on its way the rest of the form waits for it.
    const sent = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signInAttempt.emailCode.sendCode).mockReturnValueOnce(sent.promise);
    const verifications = vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Send a new code" }));

    expect(screen.getByRole("button", { name: "Sending…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Use a different email" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
    await user.type(code, "99{Enter}");
    expect(code).toHaveValue("4");
    expect(clerk.signInAttempt.emailCode.verifyCode).toHaveBeenCalledTimes(verifications);

    sent.resolve({ error: null });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "New code sent. Use the newest one.",
    );
    expect(code).toHaveValue("");
    expect(screen.getByRole("button", { name: "Send a new code in 30s" })).toBeDisabled();
    expect(clerk.signInAttempt.emailCode.sendCode).toHaveBeenCalledTimes(4);

    // Asking again takes down what was said about the last code, sent or refused.
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mockResolvedValueOnce({
      error: { code: "form_code_incorrect", message: "m" },
    });
    await user.type(code, "333333");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const again = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signInAttempt.emailCode.sendCode).mockReturnValueOnce(again.promise);
    await user.click(screen.getByRole("button", { name: "Send a new code" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    again.resolve({ error: null });
    expect(await screen.findByRole("status")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    const third = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signInAttempt.emailCode.sendCode).mockReturnValueOnce(third.promise);
    await user.click(screen.getByRole("button", { name: "Send a new code" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    third.resolve({ error: null });
    await screen.findByRole("status");
    await user.clear(code);

    // A second press while the code is being checked asks nothing more of Clerk.
    const verified = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signInAttempt.emailCode.verifyCode).mockReturnValueOnce(verified.promise);
    await user.type(code, "424242");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Signing in…" }));
    expect(clerk.signInAttempt.emailCode.verifyCode).toHaveBeenCalledTimes(verifications + 2);
    verified.resolve({ error: null });

    await waitFor(() => {
      expect(clerk.signInAttempt.finalize).toHaveBeenCalledOnce();
    });
    expect(clerk.signInAttempt.create).toHaveBeenLastCalledWith({
      identifier: "writer@example.com",
    });
    expect(clerk.signInAttempt.emailCode.verifyCode).toHaveBeenLastCalledWith({ code: "424242" });
    vi.useRealTimers();
  });

  // Pins the sign-up path: a new address is asked for a password, which can be shown, then a
  // code. It also pins that each button names the work under way, that the address can be changed
  // part-way, and that an unreachable service says so without marking the field wrong.
  it("signs a new address up, naming the work under way, and lets the address be changed", async () => {
    vi.mocked(clerk.signInAttempt.create).mockResolvedValue({
      error: { code: "form_identifier_not_found", message: "Not found" },
    });
    const held = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signUpAttempt.password).mockReturnValueOnce(held.promise);
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    // What is typed while the address is being checked does not reach the next step.
    const checked = Promise.withResolvers<{ error: { code: string; message: string } }>();
    vi.mocked(clerk.signInAttempt.create).mockReturnValueOnce(checked.promise);
    await user.type(screen.getByLabelText("Email"), " typo@example.com ");
    await user.click(screen.getByRole("button", { name: "Continue with email" }));
    await user.type(screen.getByLabelText("Email"), "x");
    expect(screen.getByLabelText("Email")).toHaveValue(" typo@example.com ");
    checked.resolve({ error: { code: "form_identifier_not_found", message: "Not found" } });
    expect(await screen.findByText("typo@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use a different email" }));
    await user.clear(screen.getByLabelText("Email"));
    await user.type(screen.getByLabelText("Email"), "new@example.com");
    await user.click(screen.getByRole("button", { name: "Continue with email" }));

    const password = await screen.findByLabelText("Password");
    expect(screen.getByText("At least 15 characters.")).toBeInTheDocument();
    expect(password).toHaveValue("");
    expect(password).toHaveAttribute("autocorrect", "off");
    await user.type(password, "a-password-long-enough");
    // jsdom's field does not hide what is typed, so only the button's two states show here.
    expect(screen.getByRole("button", { name: "Show password" })).toHaveTextContent("Show");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveTextContent("Hide");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(screen.getByRole("button", { name: "Show password" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("button", { name: "Checking…" })).toHaveAttribute("aria-busy", "true");
    held.resolve({ error: null });

    // The address can be changed from the code step too, which starts the fields again.
    await user.type(await screen.findByLabelText("Code"), "12");
    vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockResolvedValueOnce({
      error: { code: "form_code_incorrect", message: "m" },
    });
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue with email" }));
    expect(await screen.findByLabelText("Password")).toHaveValue("");
    await user.type(screen.getByLabelText("Password"), "a-password-long-enough");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    const emptied = await screen.findByLabelText("Code");
    expect(emptied).toHaveValue("");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    // With nothing refused, a digit past the last one does not start the code again.
    await user.type(emptied, "4242427");
    expect(emptied).toHaveValue("4242427");
    await user.clear(emptied);
    await user.type(emptied, "424242");
    vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockClear();
    const checking = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockReturnValueOnce(
      checking.promise,
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.click(screen.getByRole("button", { name: "Creating account…" }));
    expect(clerk.signUpAttempt.verifications.verifyEmailCode).toHaveBeenCalledOnce();
    checking.resolve({ error: null });
    await waitFor(() => {
      expect(clerk.signUpAttempt.finalize).toHaveBeenCalledOnce();
    });
    vi.mocked(clerk.signUpAttempt.finalize).mockClear();
    vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockRejectedValueOnce(
      new Error("offline"),
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t reach the sign-in service. Try again.",
    );
    expect(screen.getByLabelText("Code")).not.toHaveAttribute("aria-invalid", "true");

    const retried = Promise.withResolvers<{ error: null }>();
    vi.mocked(clerk.signUpAttempt.verifications.verifyEmailCode).mockReturnValueOnce(
      retried.promise,
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    retried.resolve({ error: null });
    await waitFor(() => {
      expect(clerk.signUpAttempt.finalize).toHaveBeenCalledOnce();
    });
    expect(clerk.signUpAttempt.password).toHaveBeenCalledTimes(2);
  });
});

describe("A password-only account on the store apps' sign-in", () => {
  // Pins the store reviewer's way in: the step asks for the account's own password, in its own
  // words, and the password signs them in. Without it the step could show the sign-up wording, or
  // the phone could offer to make a new password.
  it("asks for the account's password instead of a code, and signs in with it", async () => {
    clerk.signInAttempt.supportedFirstFactors = [{ strategy: "password" }];
    vi.mocked(clerk.signInAttempt.password).mockResolvedValueOnce({
      error: { code: "form_password_incorrect", message: "m" },
    });
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    await user.type(screen.getByLabelText("Email"), "writer@example.com");
    await user.click(screen.getByRole("button", { name: "Continue with email" }));

    const password = await screen.findByLabelText("Password");
    expect(screen.getByRole("heading", { name: "Enter your password" })).toBeInTheDocument();
    expect(password).toHaveAttribute("autocomplete", "current-password");
    expect(screen.queryByText("At least 15 characters.")).not.toBeInTheDocument();

    await user.type(password, "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That password isn’t right. Check it and try again.",
    );

    await user.clear(password);
    await user.type(password, "right");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => {
      expect(clerk.signInAttempt.finalize).toHaveBeenCalledOnce();
    });
    expect(clerk.signInAttempt.password).toHaveBeenLastCalledWith({ password: "right" });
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

  // Pins that the page says what it is waiting for, and that no way of signing in can be pressed
  // while Google's page is open. Without it a second tap would start a second flow.
  it("says it is waiting for Google, and holds both buttons, while Clerk's flow runs", async () => {
    const flow = Promise.withResolvers<Awaited<ReturnType<StartSSOFlow>>>();
    startSSOFlow.mockReturnValueOnce(flow.promise);
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue with email" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for Google…");

    flow.resolve({ createdSessionId: null, authSessionResult: { type: "dismiss" } });

    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });
});

describe("Apple on the store apps' sign-in", () => {
  // Pins the button's wiring: Apple comes first; while its sheet is open the page says so and the
  // other ways in are disabled; an attempt that Clerk made and could not finish shows why, while a
  // closed sheet says nothing; and a finished one activates the session. Without it a sign-in could
  // fail in silence, or two could run at once. The outcomes are tested in `appleSignIn.test.ts`.
  it("waits on Apple with the rest disabled, shows a failure but not a closed sheet, and signs in", async () => {
    const setActive = vi.fn<(params: { session: string }) => Promise<void>>().mockResolvedValue();
    const noSession = { createdSessionId: null, setActive };
    const sheet = Promise.withResolvers<Awaited<ReturnType<StartAppleFlow>>>();
    startAppleFlow.mockReturnValueOnce(sheet.promise);
    const user = userEvent.setup();
    renderPage(<NativeSignIn />);

    const [first] = screen.getAllByRole("button", { name: /^Continue with/ });
    expect(first).toHaveAccessibleName("Continue with Apple");

    await user.click(screen.getByRole("button", { name: "Continue with Apple" }));

    expect(screen.getByRole("status")).toHaveTextContent("Waiting for Apple…");
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue with email" })).toBeDisabled();
    // The view around Apple's button stands in for it, as one disabled button.
    expect(screen.getAllByRole("button", { name: "Continue with Apple" })[0]).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    // Clerk made a sign-up and no session.
    clerk.attemptIds = { signIn: undefined, signUp: "sua_1" };
    sheet.resolve(noSession);

    expect(
      await screen.findByText("Apple didn’t finish signing you in. Try again."),
    ).toHaveAttribute("role", "alert");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();

    // The sheet is closed: no new attempt, so nothing to say.
    startAppleFlow.mockResolvedValueOnce(noSession);
    await user.click(screen.getByRole("button", { name: "Continue with Apple" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    startAppleFlow.mockResolvedValueOnce({ createdSessionId: "sess_1", setActive });
    await user.click(screen.getByRole("button", { name: "Continue with Apple" }));

    await waitFor(() => {
      expect(setActive).toHaveBeenCalledWith({ session: "sess_1" });
    });
  });

  // Pins the way back for a reader sent here from a story: Apple signs in without leaving the page,
  // so nothing but the page's own address says where to go.
  it("goes back to the story that asked for the sign-in", async () => {
    params["from"] = "story";
    storyAfterSignIn.keep("abc12");
    startAppleFlow.mockResolvedValueOnce({
      createdSessionId: "sess_1",
      setActive: () => {
        setSignedIn(true);
        return Promise.resolve();
      },
    });
    renderPage(<NativeSignIn />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Continue with Apple" }));

    await waitFor(() => {
      expect(dismissTo).toHaveBeenCalledExactlyOnceWith("/abc12");
    });
  });
});
