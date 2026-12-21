import { z } from "zod";

function isOrigin(value: string, allowHttp: boolean): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  const schemeAllowed = url.protocol === "https:" || (allowHttp && url.protocol === "http:");

  return schemeAllowed && url.origin === value;
}

/**
 * The Worker's origin that a store app sends its requests to, from `EXPO_PUBLIC_API_ORIGIN`.
 * Throws when it is missing or not an origin, because a build without one can reach nothing.
 * Only a development build may use `http:`, the local Worker's scheme: a release build that
 * fell back to that local value would start and then fail on every request.
 */
export function parseApiOrigin(value: unknown, allowHttp: boolean): string {
  const parsed = z
    .string()
    .refine((origin) => isOrigin(origin, allowHttp))
    .safeParse(value);
  if (!parsed.success) {
    const expected = allowHttp ? "an origin" : "an https origin";
    throw new Error(
      `EXPO_PUBLIC_API_ORIGIN must be ${expected} such as https://app.andthen.page, with no path; got ${JSON.stringify(value)}`,
    );
  }

  return parsed.data;
}
