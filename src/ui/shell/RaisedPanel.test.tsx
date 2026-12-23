import { Text } from "tamagui";
import { expect, it } from "vitest";

import { renderPage } from "../testing/testRender";
import { RaisedPanel } from "./RaisedPanel";

// Pins that the page behind keeps its own colour. The panel brings its own theme provider, and one
// that writes to the document paints the whole page in the panel's colour.
it("leaves the page's own theme alone", () => {
  renderPage(<Text>The story</Text>);
  const before = [document.documentElement.className, document.body.className];

  renderPage(
    <RaisedPanel
      shape="panel"
      content={{ title: "The story", tall: false, showing: "details", header: null, body: null }}
      onClose={() => undefined}
    />,
  );

  expect([document.documentElement.className, document.body.className]).toEqual(before);
});
