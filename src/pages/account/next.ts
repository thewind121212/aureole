import { paths } from "@/app/paths";

/** Only a path inside this app, so a crafted link cannot send the viewer elsewhere after signing in. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/sign-in")) return paths.home;
  return next;
}
