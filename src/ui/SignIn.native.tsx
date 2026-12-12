import { EmailSignIn } from "./EmailSignIn";
import { SignInPage } from "./SignInPage";

/** The store apps' `/sign-in`: Clerk's prebuilt form is web-only, so it holds our email form. */
export function SignIn() {
  return <SignInPage form={<EmailSignIn />} />;
}
