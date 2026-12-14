import { describe, expect, it } from "vitest";

import { failureMessage } from "./customUiComponentGuard.ts";

describe("failureMessage", () => {
  it.each(["Write", "Edit"])("blocks a %s that mentions the folder", (tool) => {
    const stdin = JSON.stringify({
      tool_name: tool,
      tool_input: { file_path: "src/ui/custom-ui-components/A.tsx" },
    });

    expect(failureMessage(stdin, new Error("boom"))).toContain("boom");
  });

  it("blocks a Write to a guard script", () => {
    const stdin =
      '{"tool_name":"Write","tool_input":{"file_path":"scripts/customUiComponentGuard.ts"}';

    expect(failureMessage(stdin, "text error")).toContain("text error");
  });

  it("blocks a Bash command that mentions the folder, whatever its letter case", () => {
    const stdin =
      '{"tool_name":"Bash","tool_input":{"command":"cp a.tsx src/ui/Custom-UI-Components/"}}';

    expect(failureMessage(stdin, new Error("boom"))).toContain("boom");
  });

  it("blocks a Write to the settings file that holds the hook", () => {
    const stdin = '{"tool_name":"Write","tool_input":{"file_path":".claude/settings.json"}';

    expect(failureMessage(stdin, new Error("boom"))).toContain("boom");
  });

  it("lets other calls through", () => {
    const write = '{"tool_name":"Write","tool_input":{"file_path":"src/ui/Other.tsx"}}';
    const read =
      '{"tool_name":"Read","tool_input":{"file_path":"src/ui/custom-ui-components/A.tsx"}}';

    expect(failureMessage(write, new Error("boom"))).toBeUndefined();
    const bash = '{"tool_name":"Bash","tool_input":{"command":"ls src/ui"}}';

    expect(failureMessage(read, new Error("boom"))).toBeUndefined();
    expect(failureMessage(bash, new Error("boom"))).toBeUndefined();
  });
});
