// Eleventy ships no types. This declares only what the builds use.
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
    addPassthroughCopy(targets: Record<string, string>): void;
    addGlobalData(key: string, value: unknown): void;
    addTemplate(inputPath: string, content: string, data: Record<string, unknown>): void;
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
