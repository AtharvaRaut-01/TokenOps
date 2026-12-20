import type { Session } from "./api";

// This timer is a UI convenience. JWT verification and API 401s remain authoritative.
export function scheduleSessionExpiration(
  session: Pick<Session, "expiresIn">,
  onExpired: () => void,
) {
  const timeout = setTimeout(onExpired, session.expiresIn * 1000);
  return () => clearTimeout(timeout);
}
