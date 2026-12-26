import { H2, Paragraph } from "tamagui";

import { SimplePage } from "./SimplePage";
import { bodyTextStyle, pageTitleStyle } from "./textStyles";
import { UpdateAction, type UpdateActionProps } from "./UpdateAction";

/**
 * The update screen, shown on both platforms. An update that has been downloaded fixes a refused
 * build, so the screen offers that. With none waiting, only a newer store build helps in a store
 * app, and this tells the reader to install it. Where the app has a store page to open
 * (`openStore`), a button opens it.
 */
export function UpdateRequiredScreen({ updateReady, applyUpdate, openStore }: UpdateActionProps) {
  return (
    <SimplePage
      alone
      action={
        updateReady || openStore !== undefined ? (
          <UpdateAction updateReady={updateReady} applyUpdate={applyUpdate} openStore={openStore} />
        ) : undefined
      }
    >
      <H2 {...pageTitleStyle}>Update to carry on</H2>
      <Paragraph {...bodyTextStyle}>
        This version of the app is out of date. {whatToDo(updateReady, openStore !== undefined)}
      </Paragraph>
    </SimplePage>
  );
}

function whatToDo(updateReady: boolean, hasStore: boolean): string {
  if (updateReady) {
    return "The new one is ready.";
  }

  return hasStore ? "Get the latest one from the App Store." : "Install the latest one.";
}
