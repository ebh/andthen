import { describe, expect, it } from "vitest";

import { cleanErrorMessage, cleanErrorProperties } from "./errorReport";

describe("cleanErrorMessage", () => {
  it.each([
    ["keeps a plain message", "Clerk has not loaded", "Clerk has not loaded"],
    [
      "keeps a code name in single quotes",
      "Cannot read properties of undefined (reading 'length')",
      "Cannot read properties of undefined (reading 'length')",
    ],
    [
      "drops text in double quotes",
      `Unexpected token 'O', "Once upon a "... is not valid JSON`,
      `Unexpected token 'O', "…"... is not valid JSON`,
    ],
    ["drops a passage that holds quotes", `Bad text "She said "hi" to me"`, `Bad text "…"`],
    ["drops text in curly quotes", "Bad text “Once upon”", "Bad text “…”"],
    ["drops text in backticks", "Bad text `Once upon`", "Bad text `…`"],
    ["drops a sentence in single quotes", "Bad text 'Once upon a time'", "Bad text '…'"],
    [
      "drops an address",
      "Failed to load https://app.andthen.page/abc12?x=1 now",
      "Failed to load [address] now",
    ],
    ["drops a story's path", "No route for /abc12.", "No route for /[story]."],
    ["drops a story's path in capitals", "No route for /ABC12", "No route for /[story]"],
    ["keeps a file's path", "No module at /index.js", "No module at /index.js"],
    ["drops text after a quote that never closes", 'Bad text "Once upon', 'Bad text "…"'],
    ["drops text after an open single quote", "Bad text 'Once upon", "Bad text '…'"],
    ["keeps an apostrophe", "Sam's story couldn't load", "Sam's story couldn't load"],
    ["drops text quoted after an apostrophe", "can't parse 'Once upon", "can't parse '…'"],
    ["drops quoted text that holds an apostrophe", "Bad 'Sam's dog ran home' text", "Bad '…' text"],
    [
      "keeps a name quoted after an apostrophe",
      "Couldn't read 'name' of x",
      "Couldn't read 'name' of x",
    ],
    [
      "keeps a column's name",
      "Not unique: participants.user_id",
      "Not unique: participants.user_id",
    ],
    ["keeps what follows a curly quote", "Text “Once upon” is bad", "Text “…” is bad"],
    ["keeps what follows a backtick", "Text `Once upon` is bad", "Text `…` is bad"],
    ["drops text after an open curly quote", "Bad text “Once upon", "Bad text “…”"],
    ["drops text after an open backtick", "Bad text `Once upon", "Bad text `…`"],
    ["drops an email address", "No account for sam@example.com", "No account for [email]"],
    ["drops a Clerk user's ID", "No user user_2abCdE", "No user [id]"],
    ["drops a push token", "Bad ExponentPushToken[abc-1]", "Bad [token]"],
    ["drops a push token in its short form", "Bad ExpoPushToken[abc-1]", "Bad [token]"],
    ["drops any other token", `Bad token ${"aB3_".repeat(8)}`, "Bad token [token]"],
    [
      "drops a story's ID from our own messages",
      "Story abc12 has no opening passage",
      "Story [story] has no opening passage",
    ],
    [
      "drops the ID of a user and a story",
      "User 0b9d1c7e-52f3-4a86-9d0e-6f1b2c3d4e5f is not a participant of story abc12",
      "User [id] is not a participant of story [story]",
    ],
    [
      "drops an ID that a migration made",
      "No participant for 0123456789abcdef0123456789abcdef",
      "No participant for [id]",
    ],
  ])("%s", (_name, message, expected) => {
    expect(cleanErrorMessage(message)).toBe(expected);
  });

  it("cuts a long message to 300 characters", () => {
    expect(cleanErrorMessage("a ".repeat(151))).toBe("a ".repeat(150));
  });

  it("drops quoted text whose closing quote is past the part that is checked", () => {
    expect(cleanErrorMessage(`Bad text "${"a ".repeat(2000)}"`)).toBe('Bad text "…"');
  });
});

describe("cleanErrorProperties", () => {
  it("keeps what identifies the build and the device's kind", () => {
    const properties = { $app_version: "1.0.0", $os: "iOS", $session_id: "s", source: "web" };

    expect(cleanErrorProperties(properties)).toStrictEqual(properties);
  });

  it("drops every field it does not know", () => {
    expect(
      cleanErrorProperties({
        $current_url: "https://app.andthen.page/abc12",
        $pathname: "/abc12",
        $referrer: "https://example.com",
        $exception_values: ["Once upon a time"],
        $device_name: "Sam's iPhone",
      }),
    ).toStrictEqual({});
  });

  it("cleans each exception and its frames", () => {
    expect(
      cleanErrorProperties({
        $exception_list: [
          {
            type: "SyntaxError",
            value: `"Once upon" is not valid JSON`,
            mechanism: { handled: false },
            extra: "Once upon a time",
            stacktrace: {
              type: "raw",
              frames: [
                {
                  filename: "https://app.andthen.page/_expo/entry-1a2b.js?v=abc12",
                  function: "parse",
                  lineno: 1,
                  colno: 2,
                  context_line: "const passage = 'Once upon a time'",
                },
                { filename: "https://app.andthen.page/abc12", function: "?" },
                { function: "native" },
              ],
            },
          },
        ],
      }),
    ).toStrictEqual({
      $exception_list: [
        {
          type: "SyntaxError",
          value: `"…" is not valid JSON`,
          mechanism: { handled: false },
          stacktrace: {
            type: "raw",
            frames: [
              {
                filename: "https://app.andthen.page/_expo/entry-1a2b.js",
                function: "parse",
                lineno: 1,
                colno: 2,
              },
              { filename: "[page]", function: "?" },
              { function: "native" },
            ],
          },
        },
      ],
    });
  });

  it("keeps an exception that has only a type", () => {
    expect(cleanErrorProperties({ $exception_list: [{ type: "Error" }] })).toStrictEqual({
      $exception_list: [{ type: "Error" }],
    });
  });

  it("cleans a type that holds quoted text", () => {
    expect(cleanErrorProperties({ $exception_list: [{ type: '"Once upon"' }] })).toStrictEqual({
      $exception_list: [{ type: '"…"' }],
    });
  });

  it("keeps how an error was caught, and nothing else a mechanism holds", () => {
    const kept = {
      type: "generic",
      handled: true,
      synthetic: false,
      exception_id: 1,
      parent_id: 0,
    };

    expect(
      cleanErrorProperties({
        $exception_list: [{ mechanism: { ...kept, data: "Once upon a time" } }],
      }),
    ).toStrictEqual({ $exception_list: [{ mechanism: kept }] });
  });

  it("leaves out an exception list it cannot read", () => {
    expect(cleanErrorProperties({ $exception_list: "Once upon a time" })).toStrictEqual({});
  });
});
