// Eleventy ships no types. This declares only what the help docs build uses.
declare module "@11ty/eleventy" {
  export type UserConfig = {
    readonly directories: { input: string };
    setIncludesDirectory(path: string): void;
    addPlugin<Options>(
      plugin: (config: UserConfig, options?: Options) => void,
      options?: Options,
    ): void;
    getFilter(name: "slugify"): (text: string) => string;
    setLibrary(extension: string, library: { render(text: string): string }): void;
    addGlobalData(key: string, value: unknown): void;
  };

  export const IdAttributePlugin: (
    config: UserConfig,
    options?: { slugify?: (text: string) => string },
  ) => void;

  export class Eleventy {
    constructor(
      input?: string,
      output?: string,
      options?: { configPath?: string; quietMode?: boolean },
    );
    write(): Promise<unknown>;
  }
}
