/** Puts another name into a token of Django's `signing` and leaves the signature as it is. */
export function forge(token: string, user: string): string {
  const [payload = "", ...rest] = token.split(":");
  const claims = JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")));
  const forged = btoa(JSON.stringify({ ...claims, user }));
  return [forged.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""), ...rest].join(":");
}
