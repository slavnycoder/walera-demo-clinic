import type { ButtonHTMLAttributes } from "react";

/** One that is `off` ignores clicks. Not `disabled`: that would throw the keyboard focus back to the top of the page. */
export function Button({ off, onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { off: boolean }) {
  return <button type="button" {...rest} aria-disabled={off} onClick={off ? undefined : onClick} />;
}
